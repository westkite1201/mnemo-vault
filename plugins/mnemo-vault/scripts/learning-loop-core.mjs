import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { lstat, mkdir, readFile, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve, win32 } from "node:path";

export const PILOT_SCHEMA = "mnemo-vault/learning-loop-pilot/v1";
export const PITFALLS_SCHEMA = "mnemo-vault/learning-loop-pitfalls/v1";
export const METRICS_SCHEMA = "mnemo-vault/learning-loop-metrics/v1";
export const EVENT_SCHEMA = "mnemo-vault/learning-loop-event/v1";

const LOCK_RETRY_MS = 25;
const LOCK_TIMEOUT_MS = 250;

export function learningPaths(repoRoot) {
  const resolvedRoot = resolveGitTopLevel(repoRoot);
  const directory = join(resolvedRoot, ".mnemo");
  return {
    repoRoot: resolvedRoot,
    directory,
    pilotPath: join(directory, "pilot.json"),
    eventsPath: join(directory, "events.jsonl"),
    pitfallsPath: join(directory, "pitfalls.json"),
    markdownPath: join(directory, "pitfalls.md"),
    metricsPath: join(directory, "metrics.json"),
    gitExcludePath: resolveGitPath(resolvedRoot, "info/exclude"),
  };
}

export function phaseForTaskNumber(number) {
  return Number(number) <= 3 ? "baseline" : "intervention";
}

export function normalizeRepoRelativePath(input) {
  if (typeof input !== "string" || input.length === 0) {
    throw new Error("relative path is required");
  }
  if (input.includes("\0")) {
    throw new Error("relative path must not contain a NUL byte");
  }
  if (isAbsolute(input) || win32.isAbsolute(input) || /^[a-zA-Z]:/.test(input)) {
    throw new Error("absolute paths are not allowed");
  }

  const segments = input.split(/[\\/]/);
  if (segments.length === 0 || segments.some((segment) => segment === "." || segment === "..")) {
    throw new Error("path traversal is not allowed");
  }
  const normalized = segments.filter(Boolean);
  if (normalized.length === 0) {
    throw new Error("relative path is required");
  }
  return normalized.join("/");
}

export async function initializePilot({ repoRoot, now } = {}) {
  const paths = learningPaths(repoRoot);
  await ensureStateDirectory(paths.directory);

  const lock = await acquireLock(paths.directory);
  if (!lock.lockPath) return busyResult(paths, lock);

  try {
    const inspection = await inspectCanonicalState(paths);
    if (inspection.invalidPaths.length > 0) {
      await quarantineInvalidState(inspection.invalidPaths);
      return readOnlyResult(paths, "CORRUPT_STATE", inspection.state);
    }

    await ensureGitExclude(paths.gitExcludePath);
    const pilot = inspection.state.pilot || createPilot(paths.repoRoot, now);
    const pitfalls = inspection.state.pitfalls || { schema: PITFALLS_SCHEMA, pitfalls: [] };
    const metrics = inspection.state.metrics || createMetrics();

    if (!inspection.state.pilot) await writeJsonAtomic(paths.pilotPath, pilot);
    if (!inspection.state.events) await writeTextAtomic(paths.eventsPath, "");
    if (!inspection.state.pitfalls) await writeJsonAtomic(paths.pitfallsPath, pitfalls);
    if (!inspection.state.metrics) await writeJsonAtomic(paths.metricsPath, metrics);
    await writeTextAtomic(paths.markdownPath, renderPitfallsMarkdown(pitfalls));

    return { pilot, paths };
  } finally {
    await releaseLock(lock.lockPath);
  }
}

export async function loadLearningState(repoRoot) {
  const paths = learningPaths(repoRoot);
  const stateDirectory = await statIfExists(paths.directory);
  if (!stateDirectory) return readOnlyResult(paths, "NOT_INITIALIZED", emptyState());
  if (stateDirectory.isSymbolicLink()) throw new Error(".mnemo state directory must not be a symlink");
  if (!stateDirectory.isDirectory()) throw new Error(".mnemo state path must be a directory");

  const lock = await acquireLock(paths.directory);
  if (!lock.lockPath) return busyResult(paths, lock);
  try {
    const inspection = await inspectCanonicalState(paths);
    if (inspection.invalidPaths.length > 0) {
      await quarantineInvalidState(inspection.invalidPaths);
      return readOnlyResult(paths, "CORRUPT_STATE", inspection.state);
    }
    if (!inspection.state.pilot || !inspection.state.pitfalls || !inspection.state.metrics) {
      return readOnlyResult(paths, "NOT_INITIALIZED", inspection.state);
    }
    return { mode: "read-write", state: inspection.state, paths };
  } finally {
    await releaseLock(lock.lockPath);
  }
}

export async function writeJsonAtomic(path, value) {
  await writeTextAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
}

async function inspectCanonicalState(paths) {
  const pilot = await inspectJsonFile(paths.pilotPath, isPilot);
  const pitfalls = await inspectJsonFile(paths.pitfallsPath, isPitfalls);
  const metrics = await inspectJsonFile(paths.metricsPath, isMetrics);
  const events = await inspectRegularFile(paths.eventsPath);
  return {
    state: {
      pilot: pilot.value,
      pitfalls: pitfalls.value,
      metrics: metrics.value,
      events: events.exists,
    },
    invalidPaths: [pilot, pitfalls, metrics, events].filter((entry) => entry.invalid).map((entry) => entry.path),
  };
}

async function inspectJsonFile(path, validator) {
  const info = await statIfExists(path);
  if (!info) return { path, value: null, invalid: false };
  if (!info.isFile() || info.isSymbolicLink()) return { path, value: null, invalid: true };
  try {
    const value = JSON.parse(await readFile(path, "utf8"));
    const valid = validator(value);
    return { path, value: valid ? value : null, invalid: !valid };
  } catch {
    return { path, value: null, invalid: true };
  }
}

async function inspectRegularFile(path) {
  const info = await statIfExists(path);
  if (!info) return { path, exists: false, invalid: false };
  const valid = info.isFile() && !info.isSymbolicLink();
  return { path, exists: valid, invalid: !valid };
}

async function quarantineInvalidState(paths) {
  for (const path of paths) {
    const timestamp = Date.now();
    await rename(path, `${path}.corrupt-${timestamp}`);
  }
}

async function ensureStateDirectory(directory) {
  const existing = await statIfExists(directory);
  if (existing) {
    if (existing.isSymbolicLink()) throw new Error(".mnemo state directory must not be a symlink");
    if (!existing.isDirectory()) throw new Error(".mnemo state path must be a directory");
    return;
  }
  await mkdir(directory, { recursive: true });
}

async function acquireLock(directory) {
  const lockPath = join(directory, ".lock");
  let attempts = 0;
  for (let elapsed = 0; elapsed <= LOCK_TIMEOUT_MS; elapsed += LOCK_RETRY_MS) {
    attempts += 1;
    try {
      await mkdir(lockPath, { recursive: false });
      return { lockPath, lockAttempts: attempts, lockWaitMs: elapsed };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      if (elapsed === LOCK_TIMEOUT_MS) return { lockPath: null, lockAttempts: attempts, lockWaitMs: elapsed };
      await delay(LOCK_RETRY_MS);
    }
  }
  return { lockPath: null, lockAttempts: attempts, lockWaitMs: LOCK_TIMEOUT_MS };
}

async function releaseLock(lockPath) {
  try {
    await rmdir(lockPath);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

async function ensureGitExclude(excludePath) {
  const existing = await readTextIfExists(excludePath);
  const retained = (existing || "").split(/\r?\n/).filter((line) => line !== ".mnemo/");
  while (retained.length > 0 && retained.at(-1) === "") retained.pop();
  retained.push(".mnemo/", "");
  await mkdir(dirname(excludePath), { recursive: true });
  await writeTextAtomic(excludePath, retained.join("\n"));
}

async function writeTextAtomic(path, text) {
  const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, text, "utf8");
    await rename(temporaryPath, path);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}

function createPilot(repoRoot, now) {
  return {
    schema: PILOT_SCHEMA,
    enabled: true,
    repositoryFingerprint: createHash("sha256").update(repositoryFingerprintSource(repoRoot), "utf8").digest("hex"),
    closedTaskCount: 0,
    baselineTaskCount: 3,
    startedAt: resolveNow(now),
  };
}

function createMetrics() {
  return {
    schema: METRICS_SCHEMA,
    phaseCounters: { baseline: 0, intervention: 0 },
  };
}

function renderPitfallsMarkdown(pitfalls) {
  if (pitfalls.pitfalls.length === 0) return "# Learning Loop Pitfalls\n\n_No recorded pitfalls._\n";
  return `# Learning Loop Pitfalls\n\nRecorded pitfalls: ${pitfalls.pitfalls.length}\n`;
}

function isPilot(value) {
  return isObject(value)
    && value.schema === PILOT_SCHEMA
    && typeof value.enabled === "boolean"
    && typeof value.repositoryFingerprint === "string"
    && /^[a-f0-9]{64}$/.test(value.repositoryFingerprint)
    && Number.isInteger(value.closedTaskCount)
    && value.closedTaskCount >= 0
    && value.baselineTaskCount === 3
    && typeof value.startedAt === "string"
    && !Number.isNaN(Date.parse(value.startedAt));
}

function isPitfalls(value) {
  return isObject(value)
    && value.schema === PITFALLS_SCHEMA
    && Array.isArray(value.pitfalls)
    && value.pitfalls.every(isPitfall);
}

function isPitfall(value) {
  return isObject(value) && typeof value.id === "string" && value.id.length > 0;
}

function isMetrics(value) {
  return isObject(value)
    && value.schema === METRICS_SCHEMA
    && isObject(value.phaseCounters)
    && Number.isInteger(value.phaseCounters.baseline)
    && value.phaseCounters.baseline >= 0
    && Number.isInteger(value.phaseCounters.intervention)
    && value.phaseCounters.intervention >= 0;
}

function isObject(value) {
  return Boolean(value) && !Array.isArray(value) && typeof value === "object";
}

function resolveNow(now) {
  const value = typeof now === "function" ? now() : now || new Date();
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("now must be a valid date");
  return date.toISOString();
}

function resolveGitTopLevel(repoRoot) {
  return runGit(repoRoot, ["rev-parse", "--show-toplevel"]);
}

function resolveGitPath(repoRoot, path) {
  const output = runGit(repoRoot, ["rev-parse", "--git-path", path]);
  return isAbsolute(output) ? output : resolve(repoRoot, output);
}

function repositoryFingerprintSource(repoRoot) {
  try {
    return `${repoRoot}\n${runGit(repoRoot, ["remote", "get-url", "origin"])}`;
  } catch {
    return repoRoot;
  }
}

function runGit(repoRoot, args) {
  const result = spawnSync("git", ["-C", resolve(repoRoot || process.cwd()), ...args], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${(result.stderr || result.stdout || "unknown error").trim()}`);
  }
  return result.stdout.trim();
}

function busyResult(paths, lock) {
  return {
    ok: false,
    code: "LOCK_BUSY",
    mode: "read-only",
    lockAttempts: lock.lockAttempts,
    lockWaitMs: lock.lockWaitMs,
    paths,
  };
}

function readOnlyResult(paths, reason, state) {
  return { mode: "read-only", reason, state, paths };
}

function emptyState() {
  return { pilot: null, pitfalls: null, metrics: null, events: false };
}

async function statIfExists(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function readTextIfExists(path) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}
