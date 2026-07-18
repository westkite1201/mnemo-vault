import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readSafeCatalogMarkdown } from "../scripts/safe-catalog-read.mjs";

test("safe catalog read rejects a parent directory swapped for an external symlink before open", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-safe-catalog-read-"));
  const vaultPath = join(root, "vault");
  const externalPath = join(root, "external");
  const parentPath = join(vaultPath, "notes");
  const backupParentPath = join(vaultPath, "notes-before-swap");
  try {
    await mkdir(parentPath, { recursive: true });
    await mkdir(externalPath, { recursive: true });
    await writeFile(join(parentPath, "entry.md"), "inside vault", "utf8");
    await writeFile(join(externalPath, "entry.md"), "EXTERNAL_PARENT_SWAP_SECRET", "utf8");

    await assert.rejects(
      readSafeCatalogMarkdown(vaultPath, "notes/entry.md", {
        beforeOpen: async () => {
          await rename(parentPath, backupParentPath);
          await symlink(externalPath, parentPath);
        },
      }),
      /escaped vault while opening/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
