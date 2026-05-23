import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { access, mkdir, readdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, parse, relative, resolve, sep, win32 } from "node:path";

export const PLUGIN_VERSION = "0.4.1";
export const SETUP_STATE_SCHEMA = "mnemo-vault/setup-state/v1";
export const CODEX_CONFIG_SCHEMA = "mnemo-vault/codex-config/v1";
export const CODEX_CONFIG_CREATED_BY = "mnemo-vault-codex-setup";
export const CODEX_HOOKS_POINTER_SCHEMA = "mnemo-vault/codex-hooks-pointer/v1";
export const CODEX_HOOKS_POINTER_CREATED_BY = "mnemo-vault-codex-hooks";

export function nowIso() {
  return new Date().toISOString();
}

export function expandHome(input, home = homedir()) {
  if (!input) return input;
  if (input === "~") return home;
  if (input.startsWith(`~${sep}`) || input.startsWith("~/")) {
    return join(home, input.slice(2));
  }
  return input;
}

export async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function fileContentHash(path) {
  return contentHash(await readFile(path, "utf8"));
}

export function contentHash(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export async function readJsonObjectIfExists(path, label = path, issues = [], required = false) {
  if (!(await pathExists(path))) {
    if (required) issues.push(`${label} is missing`);
    return null;
  }

  try {
    const value = JSON.parse(await readFile(path, "utf8"));
    if (!value || Array.isArray(value) || typeof value !== "object") {
      issues.push(`${label} must be a JSON object`);
      return null;
    }
    return value;
  } catch (error) {
    issues.push(`${label} is invalid JSON: ${error.message}`);
    return null;
  }
}

export async function writeJsonAtomic(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const tempPath = `${path}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(tempPath, path);
}

export function codexConfigPath(home = homedir()) {
  return join(home, ".mnemo-vault", "config.json");
}

export async function readSetupState(vaultRoot) {
  const statePath = setupStatePath(vaultRoot);
  const issues = [];
  const state = await readJsonObjectIfExists(statePath, "setup-state.json", issues, true);
  return { statePath, state, issues };
}

export function setupStatePath(vaultRoot) {
  return join(vaultRoot, ".mnemo-vault", "setup-state.json");
}

export function catalogPath(vaultRoot) {
  return join(vaultRoot, ".mnemo-vault", "session-catalog.json");
}

export function defaultProjectRelativePath(projectName) {
  return `Projects/${sanitizePathSegment(projectName, "Project")}`;
}

export function normalizeVaultRelativePath(input) {
  if (typeof input !== "string" || input.length === 0) {
    throw new Error("relative path is required");
  }
  if (input.includes("\0")) {
    throw new Error(`path contains NUL byte: ${input}`);
  }
  if (isAbsolute(input) || win32.isAbsolute(input)) {
    throw new Error(`absolute paths are not allowed: ${input}`);
  }

  const segments = input.split(/[\\/]+/).filter(Boolean);
  if (segments.length === 0) {
    throw new Error("relative path must contain at least one segment");
  }
  for (const segment of segments) {
    if (segment === "." || segment === "..") {
      throw new Error(`path traversal is not allowed: ${input}`);
    }
    if (segment.includes("\0")) {
      throw new Error(`path contains NUL byte: ${input}`);
    }
  }
  return segments.join("/");
}

export async function resolveSafeVaultTarget(vaultRoot, relativePath) {
  const normalized = normalizeVaultRelativePath(relativePath);
  const vaultRealPath = await realpath(vaultRoot);
  const targetPath = join(vaultRoot, ...normalized.split("/"));
  const parentPath = dirname(targetPath);
  const parentRealPath = await realpath(parentPath);
  if (!isInsidePath(vaultRealPath, parentRealPath)) {
    throw new Error(`parent path escapes vault: ${relativePath}`);
  }
  return { normalized, targetPath, parentPath, parentRealPath, vaultRealPath };
}

export async function validatePlannedVaultTarget(vaultRoot, relativePath) {
  const normalized = normalizeVaultRelativePath(relativePath);
  const vaultRealPath = await realpath(vaultRoot);
  const targetPath = join(vaultRoot, ...normalized.split("/"));
  const segments = normalized.split("/");
  let currentPath = vaultRoot;

  for (let index = 0; index < segments.length - 1; index += 1) {
    currentPath = join(currentPath, segments[index]);
    if (await pathExists(currentPath)) {
      const currentRealPath = await realpath(currentPath);
      if (!isInsidePath(vaultRealPath, currentRealPath)) {
        throw new Error(`parent path escapes vault: ${relativePath}`);
      }
    }
  }

  const parentPath = dirname(targetPath);
  if (await pathExists(parentPath)) {
    const parentRealPath = await realpath(parentPath);
    if (!isInsidePath(vaultRealPath, parentRealPath)) {
      throw new Error(`parent path escapes vault: ${relativePath}`);
    }
  }

  return { normalized, targetPath, parentPath, vaultRealPath };
}

export function isInsidePath(rootRealPath, candidateRealPath) {
  const rel = relative(rootRealPath, candidateRealPath);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel) && !win32.isAbsolute(rel));
}

export async function assertNoSymlinkEscape(vaultRoot, relativePath) {
  return await resolveSafeVaultTarget(vaultRoot, relativePath);
}

export async function resolveVault(options = {}) {
  const env = options.env || process.env;
  const home = options.home || homedir();
  const candidates = [];
  const issues = [];
  const cwd = resolve(expandHome(options.cwd || env.PWD || process.cwd(), home));
  const inferredProjectRelativePaths = inferProjectRelativePaths(cwd);

  if (env.OBSIDIAN_VAULT) {
    for (const projectRelativePath of inferredProjectRelativePaths) {
      candidates.push({
        source: "envAutoProject",
        path: env.OBSIDIAN_VAULT,
        projectRelativePath,
        optional: true,
      });
    }
    candidates.push({ source: "env", path: env.OBSIDIAN_VAULT });
  }

  const projectPointerPath = await findCodexHooksPointer(cwd);
  if (projectPointerPath) {
    const projectPointer = await readCodexHooksPointer(projectPointerPath, "project Codex hooks pointer", issues);
    if (projectPointer) {
      candidates.push({
        source: "projectCodexPointer",
        path: projectPointer.vaultPath,
        configPath: projectPointerPath,
        pointer: projectPointer,
        projectRelativePath: projectPointer.projectRelativePath || "",
        setupStatePath: projectPointer.setupStatePath || "",
      });
    }
  }

  const userPointerPath = join(home, ".codex", "mnemo-vault.local.json");
  const userPointer = await readCodexHooksPointer(userPointerPath, "user Codex hooks pointer", issues);
  if (userPointer) {
    candidates.push({
      source: "userCodexPointer",
      path: userPointer.vaultPath,
      configPath: userPointerPath,
      pointer: userPointer,
      projectRelativePath: userPointer.projectRelativePath || "",
      setupStatePath: userPointer.setupStatePath || "",
    });
  }

  const configPath = codexConfigPath(home);
  const config = await readJsonObjectIfExists(configPath, "codex config", issues, false);
  if (
    config &&
    config.schema === CODEX_CONFIG_SCHEMA &&
    config.createdBy === CODEX_CONFIG_CREATED_BY &&
    config.approvedAt &&
    config.vaultPath
  ) {
    const defaultVaultPath = config.defaultVaultPath || config.vaultPath;
    for (const projectRelativePath of inferredProjectRelativePaths) {
      candidates.push({
        source: "codexConfigAutoProject",
        path: defaultVaultPath,
        configPath,
        pointer: config,
        projectRelativePath,
        optional: true,
      });
    }
    candidates.push({
      source: "codexConfigPointer",
      path: config.vaultPath,
      configPath,
      pointer: config,
      projectRelativePath: config.projectRelativePath || "",
      setupStatePath: config.setupStatePath || "",
    });
  } else if (config) {
    issues.push("codex config pointer exists but was not created by approved Codex setup");
  }

  let deferredEnv = null;
  for (const candidate of candidates) {
    if (deferredEnv && candidate.source !== "codexConfigAutoProject") continue;

    const candidatePath = resolve(expandHome(candidate.path, home));
    let candidateRealPath = "";
    try {
      candidateRealPath = await realpath(candidatePath);
    } catch (error) {
      issues.push(`${candidate.source} vault path cannot be resolved: ${error.message}`);
      continue;
    }

    const {
      state,
      statePath,
      projectPath,
      projectRealPath,
      vaultRootPath,
      vaultRootRealPath,
      projectRelativePath,
      issues: stateIssues,
    } = await resolveSetupStateForCandidate(candidatePath, candidateRealPath, candidate);
    if (stateIssues.length > 0 || !state) {
      if (candidate.optional) continue;
      issues.push(...stateIssues);
      continue;
    }
    if (state.schema !== SETUP_STATE_SCHEMA) {
      issues.push(`setup-state schema mismatch: ${state.schema || ""}`);
      continue;
    }
    if (state.vaultRealPath !== projectRealPath) {
      issues.push("setup-state vaultRealPath does not match candidate realpath");
      continue;
    }
    if (state.vaultRootRealPath && state.vaultRootRealPath !== vaultRootRealPath) {
      issues.push("setup-state vaultRootRealPath does not match candidate vault root");
      continue;
    }

    const resolved = {
      ok: true,
      source: candidate.source,
      vaultPath: projectPath,
      vaultRealPath: projectRealPath,
      vaultRootPath,
      vaultRootRealPath,
      projectRelativePath,
      setupStatePath: statePath,
      setupState: state,
      issues,
    };
    if (candidate.source === "env" && mismatchesInferredProject(state, projectRelativePath, inferredProjectRelativePaths)) {
      deferredEnv = resolved;
      continue;
    }
    return resolved;
  }

  if (deferredEnv) return deferredEnv;

  return {
    ok: false,
    status: "action_required_env",
    issues,
    instructions: [
      "Run the mnemo-vault setup skill.",
      "Or install repo-local Codex hooks with the project vault pointer.",
      "Or set OBSIDIAN_VAULT to the vault path in the current Codex environment.",
      "Or approve creation of ~/.mnemo-vault/config.json during setup.",
    ],
  };
}

function mismatchesInferredProject(state, projectRelativePath, inferredProjectRelativePaths) {
  const inferred = new Set(inferredProjectRelativePaths);
  const stateRelativePath = state.projectRelativePath || projectRelativePath || "";
  if (stateRelativePath && !inferred.has(stateRelativePath)) return true;
  if (state.projectName) {
    return !inferred.has(defaultProjectRelativePath(state.projectName));
  }
  return false;
}

export async function findCodexHooksPointer(startDir) {
  let current = resolve(startDir || process.cwd());
  const root = parse(current).root;
  while (true) {
    const pointerPath = join(current, ".codex", "mnemo-vault.local.json");
    if (await pathExists(pointerPath)) return pointerPath;
    const gitDir = join(current, ".git");
    if (await pathExists(gitDir)) return "";
    if (current === root) return "";
    current = dirname(current);
  }
}

export function inferProjectRelativePaths(cwd = process.cwd()) {
  const names = uniqueValues([
    remoteRepoName(cwd),
    gitRootName(cwd),
    parse(resolve(cwd)).name,
  ].filter(Boolean));
  return uniqueValues(names.map((name) => defaultProjectRelativePath(name)));
}

function remoteRepoName(cwd) {
  const remote = runGit(cwd, ["remote", "get-url", "origin"]);
  if (!remote) return "";
  const trimmed = remote.trim().replace(/\/+$/, "");
  const withoutGit = trimmed.endsWith(".git") ? trimmed.slice(0, -4) : trimmed;
  const match = withoutGit.match(/[:/]([^/:/]+)$/);
  return match ? match[1] : "";
}

function gitRootName(cwd) {
  const root = runGit(cwd, ["rev-parse", "--show-toplevel"]);
  return root ? parse(root.trim()).name : "";
}

function runGit(cwd, args) {
  const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "";
}

async function readCodexHooksPointer(pointerPath, label, issues) {
  if (!(await pathExists(pointerPath))) return null;
  const pointer = await readJsonObjectIfExists(pointerPath, label, issues, false);
  if (!pointer) return null;
  if (
    pointer.schema !== CODEX_HOOKS_POINTER_SCHEMA ||
    pointer.createdBy !== CODEX_HOOKS_POINTER_CREATED_BY ||
    !pointer.approvedAt ||
    !pointer.vaultPath
  ) {
    issues.push(`${label} exists but was not created by approved Codex hooks setup`);
    return null;
  }
  return pointer;
}

export async function resolveSetupStateForCandidate(candidatePath, candidateRealPath, candidate = {}) {
  const issues = [];
  const explicitStatePath = candidate.setupStatePath || candidate.pointer?.setupStatePath || "";
  const projectRelativePath = candidate.projectRelativePath || candidate.pointer?.projectRelativePath || "";

  if (explicitStatePath) {
    const statePath = resolve(explicitStatePath);
    const state = await readJsonObjectIfExists(statePath, "setup-state.json", issues, true);
    if (!state) return { state: null, statePath, issues };
    const located = await locateStatePaths(candidatePath, candidateRealPath, state, statePath);
    return { state, statePath, issues, ...located };
  }

  if (projectRelativePath) {
    const normalized = normalizeVaultRelativePath(projectRelativePath);
    const projectPath = join(candidatePath, ...normalized.split("/"));
    const statePath = setupStatePath(projectPath);
    const state = await readJsonObjectIfExists(statePath, "setup-state.json", issues, true);
    if (!state) return { state: null, statePath, issues };
    const located = await locateStatePaths(candidatePath, candidateRealPath, state, statePath);
    return { state, statePath, issues, ...located };
  }

  const directStatePath = setupStatePath(candidatePath);
  const directState = await readJsonObjectIfExists(directStatePath, "setup-state.json", [], false);
  if (directState) {
    const located = await locateStatePaths(candidatePath, candidateRealPath, directState, directStatePath);
    return { state: directState, statePath: directStatePath, issues, ...located };
  }

  const projectStates = await discoverProjectSetupStates(candidatePath);
  if (projectStates.length === 1) {
    const discovered = projectStates[0];
    const state = await readJsonObjectIfExists(discovered.statePath, "setup-state.json", issues, true);
    if (!state) return { state: null, statePath: discovered.statePath, issues };
    const located = await locateStatePaths(candidatePath, candidateRealPath, state, discovered.statePath);
    return { state, statePath: discovered.statePath, issues, ...located };
  }
  if (projectStates.length > 1) {
    issues.push("multiple mnemo-vault projects found; use a Codex project pointer or pass the project folder directly");
  } else {
    issues.push("setup-state.json is missing");
  }
  return { state: null, statePath: directStatePath, issues };
}

async function discoverProjectSetupStates(vaultRoot) {
  const projectsDir = join(vaultRoot, "Projects");
  if (!(await pathExists(projectsDir))) return [];
  const entries = await readdir(projectsDir, { withFileTypes: true });
  const states = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const projectPath = join(projectsDir, entry.name);
    const statePath = setupStatePath(projectPath);
    if (await pathExists(statePath)) {
      states.push({
        projectPath,
        projectRelativePath: `Projects/${entry.name}`,
        statePath,
      });
    }
  }
  return states;
}

async function locateStatePaths(candidatePath, candidateRealPath, state, statePath) {
  const projectPath = state.vaultPath
    ? resolve(expandHome(state.vaultPath))
    : resolve(dirname(dirname(statePath)));
  const projectRealPath = await realpath(projectPath);
  const vaultRootPath = state.vaultRootPath
    ? resolve(expandHome(state.vaultRootPath))
    : candidateRealPath === projectRealPath
      ? candidatePath
      : candidatePath;
  const vaultRootRealPath = state.vaultRootRealPath
    ? state.vaultRootRealPath
    : candidateRealPath === projectRealPath
      ? projectRealPath
      : candidateRealPath;
  const projectRelativePath = state.projectRelativePath || relative(vaultRootPath, projectPath).replace(/\\/g, "/");
  return {
    projectPath,
    projectRealPath,
    vaultRootPath,
    vaultRootRealPath,
    projectRelativePath,
  };
}

export function sanitizePathSegment(input, fallback = "untitled") {
  const normalized = String(input || "")
    .normalize("NFKC")
    .trim()
    .replace(/[\\/]+/g, "_")
    .replace(/[\0<>:"|?*]+/g, "")
    .replace(/\s+/g, "_")
    .replace(/^\.+$/, "")
    .replace(/^_+|_+$/g, "");
  return normalized || fallback;
}

export function slugifyAscii(input, fallback = "note") {
  const slug = String(input || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || fallback;
}

export const CATEGORY_TYPE_MAP = {
  "세션기록": "session-log",
  "의사결정": "decision",
  "트러블슈팅": "troubleshooting",
  "회의록": "meeting-notes",
  "서비스": "knowledge",
};

export function typeFromCategory(category) {
  return CATEGORY_TYPE_MAP[category] || "session-log";
}

export function basenameWithoutExtension(filepath) {
  const base = String(filepath).split(/[\\/]/).pop() || "";
  return base.replace(/\.md$/i, "");
}

export function uniqueValues(values) {
  const seen = new Set();
  const result = [];
  for (const value of values) {
    const normalized = String(value || "").trim();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

export async function isDirectory(path) {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}
