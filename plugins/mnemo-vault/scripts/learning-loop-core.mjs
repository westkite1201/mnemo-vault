import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, readFile, readdir, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve, win32 } from "node:path";

export const PILOT_SCHEMA = "mnemo-vault/learning-loop-pilot/v1";
export const PITFALLS_SCHEMA = "mnemo-vault/learning-loop-pitfalls/v1";
export const METRICS_SCHEMA = "mnemo-vault/learning-loop-metrics/v1";
export const EVENT_SCHEMA = "mnemo-vault/learning-loop-event/v1";

const LOCK_RETRY_MS = 25;
const LOCK_TIMEOUT_MS = 250;
const STALE_LOCK_AGE_MS = 5 * 60 * 1000;
const RECLAIM_GUARD_PREFIX = ".reclaim-lock";

class StateIdentityChangedError extends Error {
  constructor() {
    super(".mnemo state directory identity changed");
  }
}

class LockOwnershipLostError extends Error {
  constructor() {
    super(".mnemo lock ownership changed");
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
  if (typeof input !== "string" || input.length === 0) throw new Error("relative path is required");
  if (input.includes("\0")) throw new Error("relative path must not contain a NUL byte");
  if (isAbsolute(input) || win32.isAbsolute(input) || /^[a-zA-Z]:/.test(input)) {
    throw new Error("absolute paths are not allowed");
  }
  const segments = input.split(/[\\/]/);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new Error("path traversal is not allowed");
  }
  const normalized = segments.filter(Boolean);
  if (normalized.length === 0) throw new Error("relative path is required");
  return normalized.join("/");
}

export async function initializePilot({ repoRoot, now, onLockAcquired, onReclaimGuardAcquired } = {}) {
  const paths = learningPaths(repoRoot);
  if (!(await supportsSecureStateDirectory(paths.repoRoot))) return safetyUnsupportedResult(paths);
  await ensureStateDirectory(paths.directory);

  let stateDirectory;
  let operation;
  try {
    stateDirectory = await openStateDirectory(paths.directory);
    if (!stateDirectory) return safetyUnsupportedResult(paths);
    operation = await acquireLock(stateDirectory, { onReclaimGuardAcquired });
    if (operation.identityChanged) return identityChangedResult(paths);
    if (!operation.lockPath) return busyResult(paths, operation);

    await onLockAcquired?.({ token: operation.token });
    await assertOperationOwnership(operation);
    const localPaths = pathsForStateDirectory(paths, stateDirectory);
    const inspection = await inspectCanonicalState(localPaths, operation);
    if (inspection.invalidPaths.length > 0) {
      await quarantineInvalidState(inspection.invalidPaths, operation);
      return readOnlyResult(paths, "CORRUPT_STATE", inspection.state);
    }

    await assertOperationOwnership(operation);
    await ensureGitExclude(paths.gitExcludePath);
    await assertOperationOwnership(operation);
    const pilot = inspection.state.pilot || createPilot(paths.repoRoot, now);
    const pitfalls = inspection.state.pitfalls || { schema: PITFALLS_SCHEMA, pitfalls: [] };
    const metrics = inspection.state.metrics || createMetrics();

    if (!inspection.state.pilot) await writeJsonAtomic(localPaths.pilotPath, pilot, operation);
    if (!inspection.state.events) await writeTextAtomic(localPaths.eventsPath, "", operation);
    if (!inspection.state.pitfalls) await writeJsonAtomic(localPaths.pitfallsPath, pitfalls, operation);
    if (!inspection.state.metrics) await writeJsonAtomic(localPaths.metricsPath, metrics, operation);
    await writeTextAtomic(localPaths.markdownPath, renderPitfallsMarkdown(pitfalls), operation);

    return { pilot, paths };
  } catch (error) {
    if (error instanceof StateIdentityChangedError) return identityChangedResult(paths);
    if (error instanceof LockOwnershipLostError) return lockOwnershipLostResult(paths);
    throw error;
  } finally {
    if (operation?.token) await releaseOwnedLock(operation);
    await closeStateDirectory(stateDirectory);
  }
}

export async function loadLearningState(repoRoot, { onLockAcquired, onReclaimGuardAcquired } = {}) {
  const paths = learningPaths(repoRoot);
  if (!(await supportsSecureStateDirectory(paths.repoRoot))) return safetyUnsupportedResult(paths);
  const existing = await statIfExists(paths.directory);
  if (!existing) return readOnlyResult(paths, "NOT_INITIALIZED", emptyState());
  if (existing.isSymbolicLink() || !existing.isDirectory()) return identityChangedResult(paths);

  let stateDirectory;
  let operation;
  try {
    stateDirectory = await openStateDirectory(paths.directory);
    if (!stateDirectory) return safetyUnsupportedResult(paths);
    operation = await acquireLock(stateDirectory, { onReclaimGuardAcquired });
    if (operation.identityChanged) return identityChangedResult(paths);
    if (!operation.lockPath) return busyResult(paths, operation);

    await onLockAcquired?.({ token: operation.token });
    await assertOperationOwnership(operation);
    const localPaths = pathsForStateDirectory(paths, stateDirectory);
    const inspection = await inspectCanonicalState(localPaths, operation);
    if (inspection.invalidPaths.length > 0) {
      await quarantineInvalidState(inspection.invalidPaths, operation);
      return readOnlyResult(paths, "CORRUPT_STATE", inspection.state);
    }
    if (!inspection.state.pilot || !inspection.state.pitfalls || !inspection.state.metrics) {
      return readOnlyResult(paths, "NOT_INITIALIZED", inspection.state);
    }
    return { mode: "read-write", state: inspection.state, paths };
  } catch (error) {
    if (error instanceof StateIdentityChangedError) return identityChangedResult(paths);
    if (error instanceof LockOwnershipLostError) return lockOwnershipLostResult(paths);
    throw error;
  } finally {
    if (operation?.token) await releaseOwnedLock(operation);
    await closeStateDirectory(stateDirectory);
  }
}

export async function writeJsonAtomic(path, value, operation) {
  if (!operation) throw new Error("secure state lock operation is required");
  await writeTextAtomic(path, `${JSON.stringify(value, null, 2)}\n`, operation);
}

async function inspectCanonicalState(paths, operation) {
  await assertOperationOwnership(operation);
  const pilot = await inspectJsonFile(paths.pilotPath, isPilot, operation);
  const pitfalls = await inspectJsonFile(paths.pitfallsPath, isPitfalls, operation);
  const metrics = await inspectJsonFile(paths.metricsPath, isMetrics, operation);
  const events = await inspectRegularFile(paths.eventsPath, operation);
  await assertOperationOwnership(operation);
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

async function inspectJsonFile(path, validator, operation) {
  const leaf = await readLeafText(path, operation.stateDirectory);
  if (leaf.missing) return { path, value: null, invalid: false };
  if (leaf.invalid) return { path, value: null, invalid: true };
  try {
    const value = JSON.parse(leaf.text);
    const valid = validator(value);
    return { path, value: valid ? value : null, invalid: !valid };
  } catch {
    return { path, value: null, invalid: true };
  }
}

async function inspectRegularFile(path, operation) {
  const leaf = await openRegularLeaf(path, operation.stateDirectory);
  if (leaf.missing) return { path, exists: false, invalid: false };
  if (leaf.invalid) return { path, exists: false, invalid: true };
  await leaf.handle.close();
  return { path, exists: true, invalid: false };
}

async function quarantineInvalidState(paths, operation) {
  for (const path of paths) {
    await assertOperationOwnership(operation);
    await rename(path, `${path}.corrupt-${Date.now()}-${randomUUID()}`);
    await assertOperationOwnership(operation);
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

async function supportsSecureStateDirectory(directory) {
  if (typeof fsConstants.O_DIRECTORY !== "number" || typeof fsConstants.O_NOFOLLOW !== "number") return false;
  let handle;
  try {
    const before = await lstat(directory);
    handle = await open(directory, fsConstants.O_RDONLY | fsConstants.O_DIRECTORY | fsConstants.O_NOFOLLOW);
    const handleInfo = await handle.stat();
    return sameFileIdentity(before, handleInfo) && Boolean(await verifiedFdRoot(handle.fd, before));
  } catch {
    return false;
  } finally {
    await handle?.close();
  }
}

async function openStateDirectory(directory) {
  const before = await statIfExists(directory);
  if (!before) throw new StateIdentityChangedError();
  if (before.isSymbolicLink()) throw new Error(".mnemo state directory must not be a symlink");
  if (!before.isDirectory()) throw new Error(".mnemo state path must be a directory");

  let handle;
  try {
    handle = await open(directory, fsConstants.O_RDONLY | fsConstants.O_DIRECTORY | fsConstants.O_NOFOLLOW);
    const handleInfo = await handle.stat();
    if (!sameFileIdentity(before, handleInfo)) throw new StateIdentityChangedError();
    const fdRoot = await verifiedFdRoot(handle.fd, before);
    if (!fdRoot) {
      await handle.close();
      return null;
    }
    const after = await statIfExists(directory);
    if (!after || after.isSymbolicLink() || !after.isDirectory() || !sameFileIdentity(before, after)) {
      throw new StateIdentityChangedError();
    }
    return { directory, fdRoot, handle, dev: before.dev, ino: before.ino };
  } catch (error) {
    await handle?.close();
    if (error?.code === "ELOOP") throw new StateIdentityChangedError();
    throw error;
  }
}

async function verifiedFdRoot(fd, expected) {
  const candidates = process.platform === "linux"
    ? [`/proc/self/fd/${fd}`, `/dev/fd/${fd}`]
    : [`/dev/fd/${fd}`, `/proc/self/fd/${fd}`];
  for (const candidate of candidates) {
    try {
      const info = await stat(candidate);
      // Darwin reports the fd-device's dev here; the open handle already verified dev+ino, and the fd-root must share its inode.
      if (info.isDirectory() && info.ino === expected.ino) {
        await readdir(candidate);
        return candidate;
      }
    } catch {
      // Try the platform's other fd namespace before returning a safe failure.
    }
  }
  return "";
}

// Node has no openat API. Use a verified live fd-root for every state path; unsupported platforms fail closed.
async function assertStateDirectoryIdentity(stateDirectory) {
  const fdInfo = await stat(stateDirectory.fdRoot).catch(() => null);
  const current = await statIfExists(stateDirectory.directory);
  if (!fdInfo || !fdInfo.isDirectory() || fdInfo.ino !== stateDirectory.ino || !current || current.isSymbolicLink()
    || !current.isDirectory() || !sameFileIdentity(stateDirectory, current)) {
    throw new StateIdentityChangedError();
  }
}

function pathsForStateDirectory(paths, stateDirectory) {
  const directory = stateDirectory.fdRoot;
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

async function closeStateDirectory(stateDirectory) {
  await stateDirectory?.handle.close();
}

async function acquireLock(stateDirectory, { onReclaimGuardAcquired } = {}) {
  const lockPath = join(stateDirectory.fdRoot, ".lock");
  const startedAt = Date.now();
  let attempts = 0;
  while (true) {
    if (attempts > 0 && Date.now() >= startedAt + LOCK_TIMEOUT_MS) return busyLock(attempts, startedAt);
    attempts += 1;
    try {
      await assertStateDirectoryIdentity(stateDirectory);
      await mkdir(lockPath, { recursive: false });
      return await createLockOwner(lockPath, stateDirectory, attempts, startedAt);
    } catch (error) {
      if (error instanceof StateIdentityChangedError) return identityChangedLock(attempts, startedAt);
      if (error instanceof LockOwnershipLostError) throw error;
      if (error?.code !== "EEXIST") throw error;
      if (await reclaimStaleLock(lockPath, stateDirectory, onReclaimGuardAcquired)) continue;
      const remainingMs = startedAt + LOCK_TIMEOUT_MS - Date.now();
      if (remainingMs <= 0) return busyLock(attempts, startedAt);
      await delay(Math.min(LOCK_RETRY_MS, remainingMs));
    }
  }
}

async function createLockOwner(lockPath, stateDirectory, lockAttempts, startedAt) {
  await assertStateDirectoryIdentity(stateDirectory);
  const lockInfo = await statIfExists(lockPath);
  if (!lockInfo || lockInfo.isSymbolicLink() || !lockInfo.isDirectory()) throw new LockOwnershipLostError();
  const owner = newOwnerRecord();
  const ownerPath = join(lockPath, "owner.json");
  await writeFile(ownerPath, `${JSON.stringify(owner)}\n`, "utf8");
  const operation = { lockPath, ownerPath, token: owner.token, stateDirectory, lockAttempts, startedAt };
  await assertOperationOwnership(operation);
  return operation;
}

async function reclaimStaleLock(lockPath, stateDirectory, onReclaimGuardAcquired) {
  await assertStateDirectoryIdentity(stateDirectory);
  const observedLock = await statIfExists(lockPath);
  if (!observedLock || observedLock.isSymbolicLink() || !observedLock.isDirectory()
    || Date.now() - observedLock.mtimeMs <= STALE_LOCK_AGE_MS) {
    return false;
  }
  const observedOwner = await readLockOwner(join(lockPath, "owner.json"), stateDirectory);
  const guard = await acquireReclaimGuard(stateDirectory);
  if (!guard) return false;
  try {
    await onReclaimGuardAcquired?.();
    await assertStateDirectoryIdentity(stateDirectory);
    const currentLock = await statIfExists(lockPath);
    const currentOwner = await readLockOwner(join(lockPath, "owner.json"), stateDirectory);
    if (!currentLock || currentLock.isSymbolicLink() || !currentLock.isDirectory()
      || !sameFileIdentity(observedLock, currentLock)
      || lockOwnerFingerprint(observedOwner) !== lockOwnerFingerprint(currentOwner)
      || Date.now() - currentLock.mtimeMs <= STALE_LOCK_AGE_MS
      || (currentOwner && isPidLive(currentOwner.pid))) {
      return false;
    }
    await assertStateDirectoryIdentity(stateDirectory);
    const reclaimedPath = join(stateDirectory.fdRoot, `.lock.reclaimed-${randomUUID()}`);
    try {
      await rename(lockPath, reclaimedPath);
    } catch (error) {
      if (error?.code === "ENOENT" || error?.code === "EEXIST" || error?.code === "ENOTDIR") return false;
      throw error;
    }
    await assertStateDirectoryIdentity(stateDirectory);
    return true;
  } finally {
    await releaseReclaimGuard(guard);
  }
}

async function acquireReclaimGuard(stateDirectory) {
  const reclaimedGuardPath = await findReclaimedGuard(stateDirectory);
  if (reclaimedGuardPath === null) return null;
  if (reclaimedGuardPath) return await claimStaleReclaimGuard(reclaimedGuardPath, stateDirectory);

  const guardPath = join(stateDirectory.fdRoot, RECLAIM_GUARD_PREFIX);
  await assertStateDirectoryIdentity(stateDirectory);
  try {
    await mkdir(guardPath, { recursive: false });
    return await createReclaimGuardOwner(guardPath, stateDirectory);
  } catch (error) {
    if (error?.code === "EEXIST") return await claimStaleReclaimGuard(guardPath, stateDirectory);
    throw error;
  }
}

async function findReclaimedGuard(stateDirectory) {
  await assertStateDirectoryIdentity(stateDirectory);
  const entries = (await readdir(stateDirectory.fdRoot)).filter((name) => name.startsWith(`${RECLAIM_GUARD_PREFIX}.reclaimed-`));
  if (entries.length === 0) return "";
  if (entries.length === 1) return join(stateDirectory.fdRoot, entries[0]);
  return null;
}

async function claimStaleReclaimGuard(guardPath, stateDirectory) {
  await assertStateDirectoryIdentity(stateDirectory);
  const observedGuard = await statIfExists(guardPath);
  if (!isStaleGuardDirectory(observedGuard)) return null;
  const observedOwner = await readLockOwner(join(guardPath, "owner.json"), stateDirectory);
  if (observedOwner && isPidLive(observedOwner.pid)) return null;

  await assertStateDirectoryIdentity(stateDirectory);
  const currentGuard = await statIfExists(guardPath);
  const currentOwner = await readLockOwner(join(guardPath, "owner.json"), stateDirectory);
  if (!currentGuard || !sameFileIdentity(observedGuard, currentGuard)
    || lockOwnerFingerprint(observedOwner) !== lockOwnerFingerprint(currentOwner)
    || !isStaleGuardDirectory(currentGuard)
    || (currentOwner && isPidLive(currentOwner.pid))) {
    return null;
  }

  const reclaimedPath = join(stateDirectory.fdRoot, `${RECLAIM_GUARD_PREFIX}.reclaimed-${randomUUID()}`);
  try {
    await assertStateDirectoryIdentity(stateDirectory);
    await rename(guardPath, reclaimedPath);
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR" || error?.code === "EEXIST") return null;
    throw error;
  }
  try {
    return await createReclaimGuardOwner(reclaimedPath, stateDirectory);
  } catch (error) {
    if (error?.code === "ENOENT" || error instanceof LockOwnershipLostError) return null;
    throw error;
  }
}

function isStaleGuardDirectory(info) {
  return Boolean(info && !info.isSymbolicLink() && info.isDirectory() && Date.now() - info.mtimeMs > STALE_LOCK_AGE_MS);
}

async function createReclaimGuardOwner(guardPath, stateDirectory) {
  await assertStateDirectoryIdentity(stateDirectory);
  const guardInfo = await statIfExists(guardPath);
  if (!guardInfo || guardInfo.isSymbolicLink() || !guardInfo.isDirectory()) throw new LockOwnershipLostError();
  const owner = newOwnerRecord();
  const ownerPath = join(guardPath, "owner.json");
  await writeFile(ownerPath, `${JSON.stringify(owner)}\n`, "utf8");
  const guard = { guardPath, ownerPath, token: owner.token, stateDirectory };
  await assertReclaimGuardOwnership(guard);
  return guard;
}

async function assertReclaimGuardOwnership(guard) {
  await assertStateDirectoryIdentity(guard.stateDirectory);
  const owner = await readLockOwner(guard.ownerPath, guard.stateDirectory);
  if (!owner || owner.token !== guard.token) throw new LockOwnershipLostError();
}

async function releaseReclaimGuard(guard) {
  try {
    await assertReclaimGuardOwnership(guard);
  } catch (error) {
    if (error instanceof StateIdentityChangedError || error instanceof LockOwnershipLostError) return;
    throw error;
  }
  await rm(guard.ownerPath, { force: true });
  await assertStateDirectoryIdentity(guard.stateDirectory);
  try {
    await rmdir(guard.guardPath);
  } catch (error) {
    if (error?.code !== "ENOENT" && error?.code !== "ENOTDIR" && error?.code !== "ENOTEMPTY") throw error;
  }
}

function lockOwnerFingerprint(owner) {
  return owner ? `${owner.token}\n${owner.pid}` : "";
}

function isPidLive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function newOwnerRecord() {
  return {
    token: randomUUID(),
    pid: process.pid,
    startedAt: new Date().toISOString(),
    startedEpochMs: Date.now(),
    startedMonotonicMs: Number(process.hrtime.bigint() / 1_000_000n),
  };
}

async function assertOperationOwnership(operation) {
  await assertStateDirectoryIdentity(operation.stateDirectory);
  const owner = await readLockOwner(operation.ownerPath, operation.stateDirectory);
  if (!owner || owner.token !== operation.token) throw new LockOwnershipLostError();
}

async function releaseOwnedLock(operation) {
  try {
    await assertOperationOwnership(operation);
  } catch (error) {
    if (error instanceof StateIdentityChangedError || error instanceof LockOwnershipLostError) return;
    throw error;
  }
  await rm(operation.ownerPath, { force: true });
  await assertStateDirectoryIdentity(operation.stateDirectory);
  try {
    await rmdir(operation.lockPath);
  } catch (error) {
    if (error?.code !== "ENOENT" && error?.code !== "ENOTEMPTY") throw error;
  }
}

async function readLockOwner(path, stateDirectory) {
  const leaf = await readLeafText(path, stateDirectory);
  if (leaf.missing || leaf.invalid) return null;
  try {
    const value = JSON.parse(leaf.text);
    return isObject(value) && typeof value.token === "string" && Number.isInteger(value.pid) ? value : null;
  } catch {
    return null;
  }
}

async function readLeafText(path, stateDirectory) {
  const leaf = await openRegularLeaf(path, stateDirectory);
  if (leaf.missing || leaf.invalid) return leaf;
  try {
    const text = await leaf.handle.readFile({ encoding: "utf8" });
    await assertStateDirectoryIdentity(stateDirectory);
    return { missing: false, invalid: false, text };
  } finally {
    await leaf.handle.close();
  }
}

async function openRegularLeaf(path, stateDirectory) {
  await assertStateDirectoryIdentity(stateDirectory);
  let handle;
  try {
    handle = await open(path, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  } catch (error) {
    if (error?.code === "ENOENT") return { missing: true, invalid: false };
    if (error?.code === "ELOOP" || error?.code === "ENOTDIR") return { missing: false, invalid: true };
    throw error;
  }
  try {
    const info = await handle.stat();
    await assertStateDirectoryIdentity(stateDirectory);
    if (!info.isFile()) {
      await handle.close();
      return { missing: false, invalid: true };
    }
    return { missing: false, invalid: false, handle };
  } catch (error) {
    await handle.close();
    throw error;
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

async function writeTextAtomic(path, text, operation) {
  const temporaryPath = operation
    ? join(operation.stateDirectory.fdRoot, `.${basename(path)}.${process.pid}.${randomUUID()}.tmp`)
    : `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    if (operation) await assertOperationOwnership(operation);
    await writeFile(temporaryPath, text, "utf8");
    if (operation) await assertOperationOwnership(operation);
    await rename(temporaryPath, path);
    if (operation) await assertOperationOwnership(operation);
  } catch (error) {
    await removeTemporaryFile(temporaryPath, operation);
    throw error;
  }
}

async function removeTemporaryFile(path, operation) {
  if (operation) {
    try {
      await assertOperationOwnership(operation);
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
  return { schema: METRICS_SCHEMA, phaseCounters: { baseline: 0, intervention: 0 } };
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
    && value.pitfalls.every((pitfall) => isObject(pitfall) && typeof pitfall.id === "string" && pitfall.id.length > 0);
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

function sameFileIdentity(first, second) {
  return first.dev === second.dev && first.ino === second.ino;
}

function busyLock(lockAttempts, startedAt) {
  return {
    lockPath: null,
    lockAttempts,
    lockWaitMs: Math.min(LOCK_TIMEOUT_MS, Date.now() - startedAt),
    identityChanged: false,
  };
}

function identityChangedLock(lockAttempts, startedAt) {
  return {
    lockPath: null,
    lockAttempts,
    lockWaitMs: Math.min(LOCK_TIMEOUT_MS, Date.now() - startedAt),
    identityChanged: true,
  };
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

function lockOwnershipLostResult(paths) {
  return readOnlyResult(paths, "LOCK_OWNERSHIP_LOST", emptyState());
}

function safetyUnsupportedResult(paths) {
  return readOnlyResult(paths, "SECURE_STATE_UNSUPPORTED", emptyState());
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
