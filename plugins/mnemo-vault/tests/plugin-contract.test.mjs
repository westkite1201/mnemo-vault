import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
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
const helperExecutableNames = (await readdir(join(pluginPath, "scripts"))).filter((name) => name.endsWith(".mjs")).sort();
const helperExecutablePattern = new RegExp(`\\b(${helperExecutableNames.map(escapeRegex).join("|")})\\b`);
const scriptPathPattern = /scripts\/([A-Za-z0-9_-]+\.mjs)\b/;
const bareExecutablePattern = /\b([A-Za-z0-9_-]+\.mjs)\b/;
const exactAllowedToolsLine = "allowed-tools: Bash, Read, AskUserQuestion";
const skillRootAssignment = 'MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"';
const claudeHelperPrefix = 'node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/';
const claudePluginRootAssignment =
  'CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"';

function assertInstructionsUseInstalledHelperPath(document, documentPath) {
  const instruction = /\b(?:run|offer|require|use|apply|attach|check|validate|scan|restore)\b/i;
  for (const [index, line] of document.split("\n").entries()) {
    const scriptPathMatch = line.match(scriptPathPattern);
    const helperMatch = scriptPathMatch || line.match(helperExecutablePattern) || line.match(bareExecutablePattern);
    if (!helperMatch) continue;
    const helperName = helperMatch[1];
    assert.ok(helperExecutableNames.includes(helperName), `${documentPath}:${index + 1} references an unbundled helper: ${helperName}`);
    const startsDirectHelper = line.trimStart().startsWith(`./scripts/${helperName}`);
    if (!instruction.test(line) && !/\bnode\b/.test(line) && !startsDirectHelper) continue;
    const expectedPrefix = `node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/${helperName}"`;
    assert.ok(
      line.includes(expectedPrefix),
      `${documentPath}:${index + 1} must use ${expectedPrefix}: ${line.trim()}`
    );
  }
}

function assertClaudeSetupHelperFences(document) {
  const bashFence = /^```(?:bash|sh)\n([\s\S]*?)^```$/gm;
  for (const match of document.matchAll(bashFence)) {
    const assignedVariables = new Set();
    let helperInvocations = 0;
    for (const line of match[1].split("\n")) {
      if (!line.trim() || line.trimStart().startsWith("#")) continue;
      const assignment = line.match(/^([A-Z][A-Z0-9_]*)=(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/);
      if (assignment) {
        assert.ok(!assignedVariables.has(assignment[1]), `commands/setup.md assigns ${assignment[1]} more than once in one shell`);
        assignedVariables.add(assignment[1]);
        if (assignment[1] === "CLAUDE_PLUGIN_ROOT") {
          assert.equal(line, claudePluginRootAssignment, "commands/setup.md must derive CLAUDE_PLUGIN_ROOT locally in every helper shell");
        }
        continue;
      }

      const helper = line.match(
        new RegExp(`^${escapeRegex(claudeHelperPrefix)}([A-Za-z0-9_-]+\\.mjs)"(?:\\s|$)`)
      );
      assert.ok(helper, `commands/setup.md code fence permits only direct Claude-root helper commands: ${line}`);
      assert.ok(helperExecutableNames.includes(helper[1]), `commands/setup.md references an unbundled helper: ${helper[1]}`);
      helperInvocations += 1;
      assert.doesNotMatch(
        line,
        /[;|&`<>]|\$\(/,
        `commands/setup.md code fence must not chain, redirect, or substitute a helper command: ${line}`
      );
      for (const variableMatch of line.matchAll(/\$(?:\{([A-Z][A-Z0-9_]*)\}|([A-Z][A-Z0-9_]*))/g)) {
        const variableName = variableMatch[1] || variableMatch[2];
        assert.ok(
          assignedVariables.has(variableName),
          `commands/setup.md helper command must not reference an earlier shell variable: ${variableName}`
        );
      }
    }
    assert.equal(helperInvocations, 1, "commands/setup.md code fences must contain exactly one helper invocation");
    assert.ok(
      assignedVariables.has("CLAUDE_PLUGIN_ROOT"),
      "commands/setup.md helper commands must derive CLAUDE_PLUGIN_ROOT in the same shell"
    );
  }
}

function assertSkillCommandsAssignInstalledRoot(document, documentPath) {
  const lines = document.split("\n");
  for (const [index, line] of lines.entries()) {
    if (!line.includes('node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/')) continue;
    assert.equal(
      lines[index - 1]?.trim(),
      skillRootAssignment,
      `${documentPath}:${index + 1} must assign MNEMO_VAULT_PLUGIN_ROOT immediately before the helper command`
    );
  }
}

function assertSetupCommandContract(document) {
  const allowedToolsLines = document.match(/^allowed-tools:.*$/gm) || [];
  assert.deepEqual(allowedToolsLines, [exactAllowedToolsLine]);
  assertClaudeSetupHelperFences(document);
  assertOptionalIntegrationApprovalSequence(document, "codex-hooks.mjs", "plan", "Codex hooks");
  assertOptionalIntegrationApprovalSequence(document, "obsidian-git-setup.mjs", "check", "Obsidian Git");

  for (const [index, originalLine] of document.split("\n").entries()) {
    const line = originalLine.trim();
    if (/^(?:[-*]\s*)?(?:do not|never|avoid)\b/i.test(line)) continue;
    const directCommand = /^(?:\$\s*)?(?:mkdir\b|rmdir\b|touch\b|cp\b|mv\b|rm\b|unlink\b|ln\b|chmod\b|chown\b|install\b|truncate\b|tee\b|writeFile\s*\(|sed\s+-i\b|git\s+(?:init|add|commit|remote\s+add|push)\b|\[Environment\]::SetEnvironmentVariable\b)/i;
    const inlineInstruction = /\b(?:run|execute|then)\s+`?(?:mkdir\b|rmdir\b|touch\b|cp\b|mv\b|rm\b|unlink\b|ln\b|chmod\b|chown\b|install\b|truncate\b|tee\b|writeFile\s*\(|sed\s+-i\b|git\s+(?:init|add|commit|remote\s+add|push)\b|\[Environment\]::SetEnvironmentVariable\b)/i;
    const shellProfileMutation = /(?:>>|>)\s*(?:~\/)?\.(?:zshrc|bashrc)\b/i;
    const shellWrappedMutation = /\b(?:sh|bash|zsh|fish)\s+-[A-Za-z]*c\s+['"][^'"]*\b(?:mkdir|rmdir|touch|cp|mv|rm|unlink|ln|chmod|chown|install|truncate|tee|sed)\b/i;
    const nonHelperRedirection = /(?:^|\s)(?:>>|>)\s*(?!&\d|\/dev\/null\b)\S+/.test(line);
    assert.ok(
      !directCommand.test(line) && !inlineInstruction.test(line) && !shellProfileMutation.test(line) && !shellWrappedMutation.test(line) && !nonHelperRedirection,
      `commands/setup.md:${index + 1} contains a direct mutation instruction: ${line}`
    );
  }
}

function assertOptionalIntegrationApprovalSequence(document, helperName, initialAction, integrationName) {
  const helperActionPattern = new RegExp(
    `node "\\$\\{CLAUDE_PLUGIN_ROOT\\}/plugins/mnemo-vault/scripts/${escapeRegex(helperName)}"\\s+(plan|check|apply|validate)\\b`,
    "g"
  );
  const actions = [...document.matchAll(helperActionPattern)];
  if (actions.length === 0) return;
  assert.deepEqual(
    actions.map((match) => match[1]),
    [initialAction, "apply", "validate"],
    `commands/setup.md must run ${helperName} as ${initialAction}, then apply, then validate`
  );
  const approvalSegment = document.slice(actions[0].index, actions[1].index);
  const approvalPattern = new RegExp(
    "AskUserQuestion`?\\s+to obtain (?:a )?separate explicit\\s+approval for " + escapeRegex(integrationName),
    "i"
  );
  assert.ok(
    approvalPattern.test(approvalSegment),
    `commands/setup.md must request explicit AskUserQuestion approval for ${integrationName} between ${helperName} ${initialAction} and apply`
  );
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

test("installed plugin helper works with the documented root assignment", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-vault-plugin-assignment-"));
  try {
    const installedPluginPath = join(root, "installed", "mnemo-vault");
    const unrelatedCwd = join(root, "unrelated-cwd");
    const vaultPath = await createCompleteDirectVault(root);
    await cp(pluginPath, installedPluginPath, { recursive: true });
    await mkdir(unrelatedCwd, { recursive: true });
    const env = { ...process.env, OBSIDIAN_VAULT: vaultPath };
    delete env.MNEMO_VAULT_PLUGIN_ROOT;

    const result = spawnSync(
      "/bin/sh",
      [
        "-c",
        [
          `MNEMO_VAULT_PLUGIN_ROOT="${installedPluginPath}"`,
          'node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" recall --query none',
        ].join("\n"),
      ],
      { cwd: unrelatedCwd, env, encoding: "utf8" }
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
    assert.doesNotMatch(skill, /^\s*node scripts\//m, skillPath);
    assert.match(skill, /MNEMO_VAULT_PLUGIN_ROOT\/scripts\//, skillPath);
    assert.match(skill, new RegExp(`^${escapeRegex(skillRootAssignment)}$`, "m"), skillPath);
    assertInstructionsUseInstalledHelperPath(skill, skillPath);
    assertSkillCommandsAssignInstalledRoot(skill, skillPath);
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
    'node "./scripts/unlisted-helper.mjs" check',
    'node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/unlisted-helper.mjs" check',
    "Run unlisted-helper.mjs check",
    `${valid}\nRun vault-ops.mjs vault health-check.`,
  ]) {
    assert.throws(() => assertInstructionsUseInstalledHelperPath(invalid, "fixture"), /must use node|unbundled helper/);
  }

  assert.doesNotThrow(() => assertInstructionsUseInstalledHelperPath("The vault-ops.mjs helper is bundled.", "fixture"));
});

test("helper instruction contract recognizes every bundled helper", () => {
  assert.throws(
    () => assertInstructionsUseInstalledHelperPath("Run hook-preview.mjs check", "fixture"),
    /must use node/
  );
});

test("Claude setup delegates setup mutations to the common helper", async () => {
  const command = await readFile(join(repositoryRoot, "commands", "setup.md"), "utf8");
  assert.match(command, new RegExp(`^${escapeRegex(claudePluginRootAssignment)}$`, "m"));
  assertSetupCommandContract(command);
  assert.match(command, /setup-vault\.mjs"? dry-run/);
  assert.match(command, /setup-vault\.mjs"? (?:apply|attach)/);
  assert.match(command, /AskUserQuestion/);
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
    "Do not run `touch`, `cp`, `mv`, `rm`, `tee`, or `sed -i` directly.",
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
    `${exactAllowedToolsLine}\ntouch vault.md`,
    `${exactAllowedToolsLine}\ncp source.md vault.md`,
    `${exactAllowedToolsLine}\nmv source.md vault.md`,
    `${exactAllowedToolsLine}\nrm vault.md`,
    `${exactAllowedToolsLine}\ntee vault.md`,
    `${exactAllowedToolsLine}\nsed -i '' -e 's/a/b/' vault.md`,
    `${exactAllowedToolsLine}\necho value > vault.md`,
    [exactAllowedToolsLine, "```bash", "ln -s source.md vault.md", "```"].join("\n"),
    [exactAllowedToolsLine, "```zsh", "ln -s source.md vault.md", "```"].join("\n"),
    `${exactAllowedToolsLine}\nRun \`ln -s source.md vault.md\``,
    `${exactAllowedToolsLine}\nzsh -c 'ln -s source.md vault.md'`,
  ]) {
    assert.throws(() => assertSetupCommandContract(mutation));
  }

  const helperOnly = [
    exactAllowedToolsLine,
    "```bash",
    claudePluginRootAssignment,
    'node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/setup-vault.mjs" dry-run',
    "```",
  ].join("\n");
  assert.doesNotThrow(() => assertSetupCommandContract(helperOnly));
});

test("setup command contract rejects helpers that depend on a prior shell", () => {
  const env = { ...process.env };
  delete env.MNEMO_VAULT_PLUGIN_ROOT;
  const priorShell = spawnSync(
    "/bin/sh",
    ["-c", 'MNEMO_VAULT_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault"'],
    { env, encoding: "utf8" }
  );
  const laterShell = spawnSync(
    "/bin/sh",
    ["-c", 'node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" dry-run'],
    { env, encoding: "utf8" }
  );
  assert.equal(priorShell.status, 0, priorShell.stderr);
  assert.notEqual(laterShell.status, 0, "a prior shell assignment must not make a later helper call work");

  const separateShellRoot = [
    exactAllowedToolsLine,
    "```bash",
    'MNEMO_VAULT_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault"',
    "```",
    "```bash",
    'node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" dry-run',
    "```",
  ].join("\n");
  assert.throws(() => assertSetupCommandContract(separateShellRoot));
});

test("setup command contract isolates helper phases and input values", () => {
  const planAndApplyInOneFence = [
    exactAllowedToolsLine,
    "```bash",
    claudePluginRootAssignment,
    'PROJECT_ROOT="/absolute/path/to/project"',
    'VAULT="/absolute/path/to/vault"',
    `${claudeHelperPrefix}codex-hooks.mjs" plan --mode "repo-local" --repo-root "$PROJECT_ROOT" --vault "$VAULT"`,
    `${claudeHelperPrefix}codex-hooks.mjs" apply --mode "repo-local" --repo-root "$PROJECT_ROOT" --vault "$VAULT"`,
    "```",
  ].join("\n");
  assert.throws(() => assertSetupCommandContract(planAndApplyInOneFence), /exactly one helper invocation/);

  const priorShellInput = [
    exactAllowedToolsLine,
    "```bash",
    claudePluginRootAssignment,
    `${claudeHelperPrefix}setup-vault.mjs" dry-run --vault "$VAULT"`,
    "```",
  ].join("\n");
  assert.throws(() => assertSetupCommandContract(priorShellInput), /must not reference an earlier shell variable/);
});

test("setup command contract requires optional approval before apply", () => {
  const approvalAfterApply = [
    `node "${"${CLAUDE_PLUGIN_ROOT}"}/plugins/mnemo-vault/scripts/codex-hooks.mjs" plan`,
    `node "${"${CLAUDE_PLUGIN_ROOT}"}/plugins/mnemo-vault/scripts/codex-hooks.mjs" apply`,
    "AskUserQuestion",
    `node "${"${CLAUDE_PLUGIN_ROOT}"}/plugins/mnemo-vault/scripts/codex-hooks.mjs" validate`,
  ].join("\n");
  assert.throws(
    () => assertOptionalIntegrationApprovalSequence(approvalAfterApply, "codex-hooks.mjs", "plan", "Codex hooks"),
    /must request explicit AskUserQuestion approval for Codex hooks/
  );

  const unrelatedQuestion = [
    `node "${"${CLAUDE_PLUGIN_ROOT}"}/plugins/mnemo-vault/scripts/codex-hooks.mjs" plan`,
    "AskUserQuestion to obtain a separate explicit approval for unrelated preferences",
    `node "${"${CLAUDE_PLUGIN_ROOT}"}/plugins/mnemo-vault/scripts/codex-hooks.mjs" apply`,
    `node "${"${CLAUDE_PLUGIN_ROOT}"}/plugins/mnemo-vault/scripts/codex-hooks.mjs" validate`,
  ].join("\n");
  assert.throws(
    () => assertOptionalIntegrationApprovalSequence(unrelatedQuestion, "codex-hooks.mjs", "plan", "Codex hooks"),
    /must request explicit AskUserQuestion approval for Codex hooks/
  );
});

test("operator documentation names the installed-helper and runtime safety contracts", async () => {
  const readme = await readFile(join(pluginPath, "README.md"), "utf8");
  const contributing = await readFile(join(repositoryRoot, "CONTRIBUTING.md"), "utf8");

  assert.match(readme, /plugin-local helper/i);
  assert.match(readme, /MNEMO_VAULT_PLUGIN_ROOT/);
  assert.match(readme, /SKILL\.md/);
  assert.match(readme, /CLAUDE_PLUGIN_ROOT/);
  assert.match(readme, /fail-closed/i);
  assert.match(readme, /managed.*complete|complete.*managed/i);
  assert.match(readme, /traversal/i);
  assert.match(readme, /symlink/i);
  assert.match(readme, /regular Markdown/i);

  assert.match(
    contributing,
    /NODE_DISABLE_COMPILE_CACHE=1 node --test --test-reporter=dot plugins\/mnemo-vault\/tests\/\*\.test\.mjs/
  );
  for (const script of [
    "redaction.mjs",
    "history-vault-guard.mjs",
    "vault-ops.mjs",
    "transcript-preextract.mjs",
    "codex-history.mjs",
  ]) {
    assert.match(contributing, new RegExp(`node --check plugins/mnemo-vault/scripts/${escapeRegex(script)}`));
  }
  assert.match(contributing, /git diff --check/);
  assert.match(contributing, /managed-vault, redaction, and\s+path-containment/i);
});
