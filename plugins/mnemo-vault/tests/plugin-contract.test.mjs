import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const testDir = dirname(fileURLToPath(import.meta.url));
const pluginPath = join(testDir, "..");
const repositoryRoot = join(pluginPath, "..", "..");
const skillNames = [
  "setup",
  "recall",
  "session-save",
  "decision-capture",
  "pr-checkpoint",
  "codebase-research",
  "restore-history",
  "vault-manager",
];
const helperExecutableNames = [
  "codex-history.mjs",
  "codex-hooks.mjs",
  "obsidian-app-preflight.mjs",
  "obsidian-git-setup.mjs",
  "setup-vault.mjs",
  "transcript-preextract.mjs",
  "vault-ops.mjs",
];

function assertInstructionsUseInstalledHelperPath(document, documentPath) {
  const bareHelper = new RegExp(`(?<!scripts/)\\b(?:${helperExecutableNames.map(escapeRegex).join("|")})\\b`);
  const instruction = /\b(?:run|offer|require|use|apply|attach|check|validate|scan|restore)\b/i;
  for (const [index, line] of document.split("\n").entries()) {
    if (bareHelper.test(line) && instruction.test(line)) {
      assert.fail(`${documentPath}:${index + 1} must use a complete installed helper invocation: ${line.trim()}`);
    }
  }
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function createCompleteDirectVault(root) {
  const vaultPath = join(root, "vault");
  await mkdir(join(vaultPath, ".mnemo-vault"), { recursive: true });
  const vaultRealPath = await realpath(vaultPath);
  await writeFile(
    join(vaultPath, ".mnemo-vault", "setup-state.json"),
    `${JSON.stringify(
      {
        schema: "mnemo-vault/setup-state/v1",
        status: "complete",
        pluginVersion: "0.4.3",
        createdAt: "2026-07-12T00:00:00.000Z",
        updatedAt: "2026-07-12T00:00:00.000Z",
        projectName: "Contract Test",
        vaultPath,
        vaultRealPath,
        knowledgeDomains: ["Contracts", "Runtime"],
        managedArtifacts: [],
      },
      null,
      2
    )}\n`,
    "utf8"
  );
  return vaultPath;
}

test("installed plugin helpers work independently of the caller cwd", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-vault-plugin-contract-"));
  try {
    const installedPluginPath = join(root, "installed", "mnemo-vault");
    const unrelatedCwd = join(root, "unrelated-cwd");
    const vaultPath = await createCompleteDirectVault(root);
    await cp(pluginPath, installedPluginPath, { recursive: true });
    await mkdir(unrelatedCwd, { recursive: true });

    const result = spawnSync(
      process.execPath,
      [join(installedPluginPath, "scripts", "vault-ops.mjs"), "recall", "--query", "none"],
      {
        cwd: unrelatedCwd,
        env: { ...process.env, OBSIDIAN_VAULT: vaultPath },
        encoding: "utf8",
      }
    );

    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Codex skills resolve bundled helpers from the installed plugin root", async () => {
  for (const skillName of skillNames) {
    const skillPath = join(pluginPath, "skills", `mnemo-vault-${skillName}`, "SKILL.md");
    const skill = await readFile(skillPath, "utf8");
    assert.doesNotMatch(skill, /node scripts\//, skillPath);
    assert.match(skill, /MNEMO_VAULT_PLUGIN_ROOT\/scripts\//, skillPath);
    assertInstructionsUseInstalledHelperPath(skill, skillPath);
  }
});

test("Claude setup delegates setup mutations to the common helper", async () => {
  const command = await readFile(join(repositoryRoot, "commands", "setup.md"), "utf8");
  assert.match(command, /setup-vault\.mjs dry-run/);
  assert.match(command, /setup-vault\.mjs (?:apply|attach)/);
  assert.doesNotMatch(command, /mkdir -p "\$VAULT"/);
  assert.doesNotMatch(command, /git init -b main/);
  assert.doesNotMatch(command, /\[Environment\]::SetEnvironmentVariable/);
});
