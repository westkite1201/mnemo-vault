import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, readFile, readdir, realpath, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve, win32 } from "node:path";

export const PILOT_SCHEMA = "mnemo-vault/learning-loop-pilot/v1";
export const PITFALLS_SCHEMA = "mnemo-vault/learning-loop-pitfalls/v1";
export const METRICS_SCHEMA = "mnemo-vault/learning-loop-metrics/v1";
export const EVENT_SCHEMA = "mnemo-vault/learning-loop-event/v1";

const LOCK_RETRY_MS = 25;
const LOCK_TIMEOUT_MS = 250;
const STALE_LOCK_AGE_MS = 5 * 60 * 1000;

class StateIdentityChangedError extends Error {
  constructor() {
    super(".mnemo state directory identity changed");
  }
}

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
  let stateDirectory;
  let lock;
  try {
    stateDirectory = await openStateDirectory(paths.directory);
    lock = await acquireLock(stateDirectory);
    if (lock.identityChanged) return identityChangedResult(paths);
    if (!lock.lockPath) return busyResult(paths, lock);

    const localPaths = pathsForStateDirectory(paths, stateDirectory);
    const inspection = await inspectCanonicalState(localPaths, stateDirectory);
    if (inspection.invalidPaths.length > 0) {
      await quarantineInvalidState(inspection.invalidPaths, stateDirectory);
      return readOnlyResult(paths, "CORRUPT_STATE", inspection.state);
    }

    await ensureGitExclude(paths.gitExcludePath);
    const pilot = inspection.state.pilot || createPilot(paths.repoRoot, now);
    const pitfalls = inspection.state.pitfalls || { schema: PITFALLS_SCHEMA, pitfalls: [] };
    const metrics = inspection.state.metrics || createMetrics();

    if (!inspection.state.pilot) await writeJsonAtomic(localPaths.pilotPath, pilot, stateDirectory);
    if (!inspection.state.events) await writeTextAtomic(localPaths.eventsPath, "", stateDirectory);
    if (!inspection.state.pitfalls) await writeJsonAtomic(localPaths.pitfallsPath, pitfalls, stateDirectory);
    if (!inspection.state.metrics) await writeJsonAtomic(localPaths.metricsPath, metrics, stateDirectory);
    await writeTextAtomic(localPaths.markdownPath, renderPitfallsMarkdown(pitfalls), stateDirectory);

    return { pilot, paths };
  } catch (error) {
    if (error instanceof StateIdentityChangedError) return identityChangedResult(paths);
    throw error;
  } finally {
    if (lock?.lockPath && stateDirectory) await releaseLock(lock.lockPath, stateDirectory);
  }
}

export async function loadLearningState(repoRoot) {
  const paths = learningPaths(repoRoot);
  const stateDirectory = await statIfExists(paths.directory);
  if (!stateDirectory) return readOnlyResult(paths, "NOT_INITIALIZED", emptyState());
  if (stateDirectory.isSymbolicLink() || !stateDirectory.isDirectory()) return identityChangedResult(paths);
  let validatedDirectory;
  let lock;
  try {
    validatedDirectory = await openStateDirectory(paths.directory);
    lock = await acquireLock(validatedDirectory);
    if (lock.identityChanged) return identityChangedResult(paths);
    if (!lock.lockPath) return busyResult(paths, lock);

    const localPaths = pathsForStateDirectory(paths, validatedDirectory);
    const inspection = await inspectCanonicalState(localPaths, validatedDirectory);
    if (inspection.invalidPaths.length > 0) {
      await quarantineInvalidState(inspection.invalidPaths, validatedDirectory);
      return readOnlyResult(paths, "CORRUPT_STATE", inspection.state);
    }
    if (!inspection.state.pilot || !inspection.state.pitfalls || !inspection.state.metrics) {
      return readOnlyResult(paths, "NOT_INITIALIZED", inspection.state);
    }
    return { mode: "read-write", state: inspection.state, paths };
  } catch (error) {
    if (error instanceof StateIdentityChangedError) return identityChangedResult(paths);
    throw error;
  } finally {
    if (lock?.lockPath && validatedDirectory) await releaseLock(lock.lockPath, validatedDirectory);
  }
}

export async function writeJsonAtomic(path, value, stateDirectory) {
  await writeTextAtomic(path, `${JSON.stringify(value, null, 2)}\n`, stateDirectory);
}

async function inspectCanonicalState(paths, stateDirectory) {
  await assertStateDirectoryIdentity(stateDirectory);
  const pilot = await inspectJsonFile(paths.pilotPath, isPilot, stateDirectory);
  const pitfalls = await inspectJsonFile(paths.pitfallsPath, isPitfalls, stateDirectory);
  const metrics = await inspectJsonFile(paths.metricsPath, isMetrics, stateDirectory);
  const events = await inspectRegularFile(paths.eventsPath, stateDirectory);
  await assertStateDirectoryIdentity(stateDirectory);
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

async function inspectJsonFile(path, validator, stateDirectory) {
  await assertStateDirectoryIdentity(stateDirectory);
  const info = await statIfExists(path);
  if (!info) return { path, value: null, invalid: false };
  if (!info.isFile() || info.isSymbolicLink()) return { path, value: null, invalid: true };
  try {
    const text = await readFile(path, "utf8");
    await assertStateDirectoryIdentity(stateDirectory);
    const value = JSON.parse(text);
    const valid = validator(value);
    return { path, value: valid ? value : null, invalid: !valid };
  } catch (error) {
    if (error instanceof StateIdentityChangedError) throw error;
    return { path, value: null, invalid: true };
  }
}

async function inspectRegularFile(path, stateDirectory) {
  await assertStateDirectoryIdentity(stateDirectory);
  const info = await statIfExists(path);
  await assertStateDirectoryIdentity(stateDirectory);
  if (!info) return { path, exists: false, invalid: false };
  const valid = info.isFile() && !info.isSymbolicLink();
  return { path, exists: valid, invalid: !valid };
}

async function quarantineInvalidState(paths, stateDirectory) {
  for (const path of paths) {
    await assertStateDirectoryIdentity(stateDirectory);
    const timestamp = Date.now();
    await rename(path, `${path}.corrupt-${timestamp}`);
    await assertStateDirectoryIdentity(stateDirectory);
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

async function openStateDirectory(directory) {
  const before = await statIfExists(directory);
  if (!before) throw new StateIdentityChangedError();
  if (before.isSymbolicLink()) throw new Error(".mnemo state directory must not be a symlink");
  if (!before.isDirectory()) throw new Error(".mnemo state path must be a directory");

  let handle;
  try {
    let flags = fsConstants.O_RDONLY;
    if (typeof fsConstants.O_DIRECTORY === "number") flags |= fsConstants.O_DIRECTORY;
    if (typeof fsConstants.O_NOFOLLOW === "number") flags |= fsConstants.O_NOFOLLOW;
    try {
      handle = await open(directory, flags);
    } catch (error) {
      if (!["EINVAL", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) throw error;
      handle = await open(directory, fsConstants.O_RDONLY);
    }
    const after = await statIfExists(directory);
    if (!after || after.isSymbolicLink() || !after.isDirectory() || !sameFileIdentity(before, after)) {
      throw new StateIdentityChangedError();
    }
    const realDirectory = await realpath(directory);
    return { directory, realDirectory, dev: before.dev, ino: before.ino };
  } catch (error) {
    if (error?.code === "ELOOP") throw new StateIdentityChangedError();
    throw error;
  } finally {
    await handle?.close();
  }
}

// Node has no openat-style API for fd-relative writes, so mutations recheck this identity and fail closed.
async function assertStateDirectoryIdentity(stateDirectory) {
  const current = await statIfExists(stateDirectory.directory);
  if (!current || current.isSymbolicLink() || !current.isDirectory() || !sameFileIdentity(stateDirectory, current)) {
    throw new StateIdentityChangedError();
  }
}

function pathsForStateDirectory(paths, stateDirectory) {
  const directory = stateDirectory.realDirectory;
  return {
    ...paths,
    directory,
    pilotPath: join(directory, "pilot.json"),
    eventsPath: join(directory, "events.jsonl"),
    pitfallsPath: join(directory, "pitfalls.json"),
    markdownPath: join(directory, "pitfalls.md"),
    metricsPath: join(directory, "metrics.json"),
  };
}

function sameFileIdentity(first, second) {
  return first.dev === second.dev && first.ino === second.ino;
}

async function acquireLock(stateDirectory) {
  const lockPath = join(stateDirectory.realDirectory, ".lock");
  const startedAt = Date.now();
  const busyResult = (attempts) => ({
    lockPath: null,
    lockAttempts: attempts,
    lockWaitMs: Math.min(LOCK_TIMEOUT_MS, Date.now() - startedAt),
    identityChanged: false,
  });
  let attempts = 0;
  while (true) {
    if (attempts > 0 && Date.now() >= startedAt + LOCK_TIMEOUT_MS) return busyResult(attempts);
    attempts += 1;
    try {
      await assertStateDirectoryIdentity(stateDirectory);
      await mkdir(lockPath, { recursive: false });
      await assertStateDirectoryIdentity(stateDirectory);
      return {
        lockPath,
        lockAttempts: attempts,
        lockWaitMs: Math.min(LOCK_TIMEOUT_MS, Date.now() - startedAt),
        identityChanged: false,
      };
    } catch (error) {
      if (error instanceof StateIdentityChangedError) {
        return {
          lockPath: null,
          lockAttempts: attempts,
          lockWaitMs: Math.min(LOCK_TIMEOUT_MS, Date.now() - startedAt),
          identityChanged: true,
        };
      }
      if (error?.code !== "EEXIST") throw error;
      if (await removeEmptyStaleLock(lockPath, stateDirectory)) continue;
      const remainingMs = startedAt + LOCK_TIMEOUT_MS - Date.now();
      if (remainingMs <= 0) return busyResult(attempts);
      await delay(Math.min(LOCK_RETRY_MS, remainingMs));
    }
  }
}

async function removeEmptyStaleLock(lockPath, stateDirectory) {
  await assertStateDirectoryIdentity(stateDirectory);
  const before = await statIfExists(lockPath);
  if (!before || before.isSymbolicLink() || !before.isDirectory() || Date.now() - before.mtimeMs <= STALE_LOCK_AGE_MS) {
    return false;
  }
  let entries;
  try {
    entries = await readdir(lockPath);
  } catch {
    await assertStateDirectoryIdentity(stateDirectory);
    return false;
  }
  const after = await statIfExists(lockPath);
  if (!after || !sameFileIdentity(before, after) || after.isSymbolicLink() || !after.isDirectory() || entries.length > 0) {
    return false;
  }
  await assertStateDirectoryIdentity(stateDirectory);
  try {
    await rmdir(lockPath);
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTEMPTY" || error?.code === "EEXIST" || error?.code === "ENOTDIR") return false;
    throw error;
  }
  await assertStateDirectoryIdentity(stateDirectory);
  return true;
}

async function releaseLock(lockPath, stateDirectory) {
  try {
    await assertStateDirectoryIdentity(stateDirectory);
  } catch (error) {
    if (error instanceof StateIdentityChangedError) return;
    throw error;
  }
  try {
    await rmdir(lockPath);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  try {
    await assertStateDirectoryIdentity(stateDirectory);
  } catch (error) {
    if (!(error instanceof StateIdentityChangedError)) throw error;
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

async function writeTextAtomic(path, text, stateDirectory) {
  const temporaryPath = stateDirectory
    ? join(stateDirectory.realDirectory, `.${basename(path)}.${process.pid}.${randomUUID()}.tmp`)
    : `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    if (stateDirectory) await assertStateDirectoryIdentity(stateDirectory);
    await writeFile(temporaryPath, text, "utf8");
    if (stateDirectory) await assertStateDirectoryIdentity(stateDirectory);
    await rename(temporaryPath, path);
    if (stateDirectory) await assertStateDirectoryIdentity(stateDirectory);
  } catch (error) {
    await removeTemporaryFile(temporaryPath, stateDirectory);
    throw error;
  }
}

async function removeTemporaryFile(path, stateDirectory) {
  if (stateDirectory) {
    try {
      await assertStateDirectoryIdentity(stateDirectory);
    } catch {
      return;
    }
  }
  await rm(path, { force: true }).catch(() => {});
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

function identityChangedResult(paths) {
  return readOnlyResult(paths, "STATE_IDENTITY_CHANGED", emptyState());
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
