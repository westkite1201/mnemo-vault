import { realpath } from "node:fs/promises";
import { resolve } from "node:path";

import { isInsidePath, pathExists, resolveVault } from "./vault-core.mjs";

/**
 * Resolve a vault that is safe for history persistence.
 *
 * History import must never bootstrap a project or fall back to an arbitrary
 * requested directory. The resolved project must be the requested vault (or a
 * managed project below a requested vault root) and setup must be complete.
 */
export async function resolveCompleteManagedVault({ requestedVault, cwd, env = process.env } = {}) {
  if (typeof requestedVault !== "string" || requestedVault.trim().length === 0) {
    throw new Error("history persistence requires a non-empty --vault path");
  }

  const requestedPath = resolve(requestedVault);
  if (!(await pathExists(requestedPath))) {
    throw new Error(`history persistence vault path does not exist: ${requestedPath}`);
  }

  const requestedRealPath = await realpath(requestedPath);
  const managedVault = await resolveVault({
    env: { ...env, OBSIDIAN_VAULT: requestedPath },
    cwd: cwd || process.cwd(),
    autoCreateProject: false,
  });

  if (!managedVault.ok) {
    throw new Error(`history persistence requires a managed vault with completed setup: ${managedVault.issues.join("; ") || requestedPath}`);
  }
  if (!isInsidePath(requestedRealPath, managedVault.vaultRealPath)) {
    throw new Error(`history persistence resolved outside the requested vault: ${managedVault.vaultPath}`);
  }
  if (managedVault.setupState?.status !== "complete") {
    throw new Error(`history persistence requires setup-state status complete: ${managedVault.setupStatePath}`);
  }

  return managedVault;
}
