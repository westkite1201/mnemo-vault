import { constants as fsConstants } from "node:fs";
import { lstat, open, realpath, stat } from "node:fs/promises";

import { isInsidePath, resolveSafeVaultTarget } from "./vault-core.mjs";

export async function readSafeCatalogMarkdown(vaultPath, documentPath, options = {}) {
  const target = await resolveSafeVaultTarget(vaultPath, documentPath);
  if (!target.normalized.endsWith(".md")) {
    throw new Error(`catalog document must be markdown: ${documentPath}`);
  }

  const initialStat = await lstat(target.targetPath);
  if (!initialStat.isFile() || initialStat.isSymbolicLink()) {
    throw new Error(`catalog document must be a regular file: ${documentPath}`);
  }

  await options.beforeOpen?.(target);

  const handle = await open(target.targetPath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    const openedStat = await handle.stat();
    if (!openedStat.isFile()) {
      throw new Error(`catalog document must remain a regular file: ${documentPath}`);
    }

    const resolvedAfterOpen = await realpath(target.targetPath);
    if (!isInsidePath(target.vaultRealPath, resolvedAfterOpen)) {
      throw new Error(`catalog document escaped vault while opening: ${documentPath}`);
    }

    const pathStat = await stat(target.targetPath);
    if (openedStat.dev !== pathStat.dev || openedStat.ino !== pathStat.ino) {
      throw new Error(`catalog document changed while opening: ${documentPath}`);
    }

    return {
      normalized: target.normalized,
      content: await handle.readFile({ encoding: "utf8" }),
      fileStat: openedStat,
    };
  } finally {
    await handle.close();
  }
}
