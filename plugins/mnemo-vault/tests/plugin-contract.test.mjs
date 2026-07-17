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
const helperExecutablePattern = new RegExp(`\\b(${helperExecutableNames.map(escapeRegex).join("|")})\\b`);
const exactAllowedToolsLine = "allowed-tools: Bash, Read, AskUserQuestion";

function assertInstructionsUseInstalledHelperPath(document, documentPath) {
  const instruction = /\b(?:run|offer|require|use|apply|attach|check|validate|scan|restore)\b/i;
  for (const [index, line] of document.split("\n").entries()) {
    const helperMatch = line.match(helperExecutablePattern);
    const startsCwdRelativeHelper = helperMatch && line.trimStart().startsWith(`./scripts/${helperMatch[1]}`);
    if (!helperMatch || (!instruction.test(line) && !/\bnode\b/.test(line) && !startsCwdRelativeHelper)) continue;
    const expectedPrefix = `node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/${helperMatch[1]}"`;
    assert.ok(
      line.includes(expectedPrefix),
      `${documentPath}:${index + 1} must use ${expectedPrefix}: ${line.trim()}`
    );
  }
}

function assertSetupCommandContract(document) {
  const allowedToolsLines = document.match(/^allowed-tools:.*$/gm) || [];
  assert.deepEqual(allowedToolsLines, [exactAllowedToolsLine]);

  for (const [index, originalLine] of document.split("\n").entries()) {
    const line = originalLine.trim();
    if (/^(?:[-*]\s*)?(?:do not|never|avoid)\b/i.test(line)) continue;
    const directCommand = /^(?:\$\s*)?(?:mkdir\b|writeFile\s*\(|git\s+(?:init|add|commit|remote\s+add|push)\b|\[Environment\]::SetEnvironmentVariable\b)/i;
    const inlineInstruction = /\b(?:run|execute|then)\s+`?(?:mkdir\b|writeFile\s*\(|git\s+(?:init|add|commit|remote\s+add|push)\b|\[Environment\]::SetEnvironmentVariable\b)/i;
    const shellProfileMutation = /(?:>>|>)\s*(?:~\/)?\.(?:zshrc|bashrc)\b/i;
    assert.ok(
      !directCommand.test(line) && !inlineInstruction.test(line) && !shellProfileMutation.test(line),
      `commands/setup.md:${index + 1} contains a direct mutation instruction: ${line}`
    );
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

test("helper instruction contract rejects non-installed helper invocation forms", () => {
  const valid = 'Run node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" vault health-check.';
  assert.doesNotThrow(() => assertInstructionsUseInstalledHelperPath(valid, "fixture"));

  for (const invalid of [
    'Run node "./scripts/vault-ops.mjs" vault health-check.',
    'Run node "/tmp/mnemo-vault/scripts/vault-ops.mjs" vault health-check.',
    "Run vault-ops.mjs vault health-check.",
    "./scripts/vault-ops.mjs vault list",
    `${valid}\nRun vault-ops.mjs vault health-check.`,
  ]) {
    assert.throws(() => assertInstructionsUseInstalledHelperPath(invalid, "fixture"), /must use node/);
  }

  assert.doesNotThrow(() => assertInstructionsUseInstalledHelperPath("The vault-ops.mjs helper is bundled.", "fixture"));
});

test("Claude setup delegates setup mutations to the common helper", async () => {
  const command = await readFile(join(repositoryRoot, "commands", "setup.md"), "utf8");
  assertInstructionsUseInstalledHelperPath(command, "commands/setup.md");
  assertSetupCommandContract(command);
  assert.match(command, /setup-vault\.mjs"? dry-run/);
  assert.match(command, /setup-vault\.mjs"? (?:apply|attach)/);
  assert.doesNotMatch(command, /mkdir -p "\$VAULT"/);
  assert.doesNotMatch(command, /git init -b main/);
  assert.doesNotMatch(command, /\[Environment\]::SetEnvironmentVariable/);
});

test("helper instruction contract rejects cwd-relative setup commands", () => {
  assert.throws(
    () => assertInstructionsUseInstalledHelperPath("node ./scripts/setup-vault.mjs dry-run", "fixture"),
    /must use node/
  );
});

test("setup command contract rejects direct mutations without rejecting safety descriptions", () => {
  const safeDescription = [
    "---",
    exactAllowedToolsLine,
    "---",
    "Do not run `git init`; use the packaged helper.",
    "Never write `.zshrc` or `.bashrc` directly.",
    "Avoid direct `mkdir` and `writeFile` mutations.",
  ].join("\n");
  assert.doesNotThrow(() => assertSetupCommandContract(safeDescription));

  for (const mutation of [
    "allowed-tools: Bash, Read, Write, Edit, AskUserQuestion, Agent",
    `${exactAllowedToolsLine}\nmkdir -p \"$VAULT\"`,
    `${exactAllowedToolsLine}\nwriteFile(\"vault.json\", \"{}\")`,
    `${exactAllowedToolsLine}\ngit init -b main`,
    `${exactAllowedToolsLine}\ngit add .`,
    `${exactAllowedToolsLine}\ngit commit -m \"init\"`,
    `${exactAllowedToolsLine}\ngit remote add origin example`,
    `${exactAllowedToolsLine}\ngit push -u origin main`,
    `${exactAllowedToolsLine}\n[Environment]::SetEnvironmentVariable(\"OBSIDIAN_VAULT\", \"path\", \"User\")`,
    `${exactAllowedToolsLine}\nexport OBSIDIAN_VAULT=\"$VAULT\" >> ~/.zshrc`,
    `${exactAllowedToolsLine}\nexport OBSIDIAN_VAULT=\"$VAULT\" >> ~/.bashrc`,
  ]) {
    assert.throws(() => assertSetupCommandContract(mutation));
  }
});
