import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const helperPath = join(process.cwd(), "plugins/mnemo-vault/scripts/codex-hooks.mjs");
const runnerSourcePath = join(process.cwd(), "plugins/mnemo-vault/hooks/codex-hook-runner.mjs");
const claudeHooksConfigPath = join(process.cwd(), "hooks/hooks.json");

async function makeFixture() {
  const root = await mkdtemp(join(tmpdir(), "omob-codex-hooks-test-"));
  return {
    root,
    cleanup: async () => rm(root, { recursive: true, force: true }),
  };
}

async function seedSetupState(vaultPath, overrides = {}) {
  const vaultRealPath = await realpath(vaultPath);
  const state = {
    schema: "mnemo-vault/setup-state/v1",
    status: "complete",
    pluginVersion: "0.3.0",
    createdAt: "2026-04-27T00:00:00.000Z",
    updatedAt: "2026-04-27T00:00:00.000Z",
    projectName: "Demo Project",
    vaultPath,
    vaultRealPath,
    knowledgeDomains: ["API", "Infra"],
    preflight: { status: "installed" },
    envVar: { name: "OBSIDIAN_VAULT", expectedValue: vaultPath, currentProcessMatches: true },
    codexConfigPointer: { created: false },
    git: { requested: "skip", initialized: false, committed: false, issues: [] },
    obsidianGit: { choice: "skip", preset: "skip", installed: false, enabled: false, status: "skipped" },
    codexHooks: { enabled: false, status: "not-installed", mode: "repo-local", events: [] },
    hookPreview: { enabled: false, status: "legacy-not-installed" },
    managedArtifacts: [],
    ...overrides,
  };
  await mkdir(join(vaultPath, ".mnemo-vault"), { recursive: true });
  await writeFile(
    join(vaultPath, ".mnemo-vault", "setup-state.json"),
    `${JSON.stringify(state, null, 2)}\n`,
    "utf8"
  );
}

function runHooks(args, env = {}) {
  const result = spawnSync(process.execPath, [helperPath, ...args], {
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
  return {
    result,
    output: result.stdout ? JSON.parse(result.stdout) : null,
  };
}

test("official Codex hooks install config flag, SessionStart and Stop hooks, runner, pointer, and setup-state", async () => {
  const fixture = await makeFixture();
  try {
    const repoRoot = join(fixture.root, "repo with spaces");
    const vaultPath = join(fixture.root, "vault");
    await mkdir(join(repoRoot, ".codex"), { recursive: true });
    const gitInit = spawnSync("git", ["-C", repoRoot, "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    await mkdir(vaultPath, { recursive: true });
    await seedSetupState(vaultPath);
    await writeFile(
      join(repoRoot, ".codex", "config.toml"),
      '[model]\ndefault = "gpt-5.4"\n\n[features]\nexisting = true\n',
      "utf8"
    );
    await writeFile(
      join(repoRoot, ".codex", "hooks.json"),
      JSON.stringify(
        {
          hooks: {
            Stop: [
              {
                hooks: [{ type: "command", command: "/tmp/existing-stop.sh", timeout: 5 }],
              },
            ],
          },
        },
        null,
        2
      ),
      "utf8"
    );

    let run = runHooks(["plan", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 0, run.result.stderr || run.result.stdout);
    assert.equal(run.output.status, "planned");
    assert.match(run.output.nextConfigToml, /\[features\][\s\S]*existing = true[\s\S]*codex_hooks = true/);
    assert.equal(run.output.nextHooksConfig.hooks.Stop.length, 2);
    assert.equal(run.output.nextHooksConfig.hooks.SessionStart.length, 1);
    assert.equal(
      run.output.commands.stop,
      'node "$(git rev-parse --show-toplevel)/.codex/hooks/mnemo-vault/codex-hook-runner.mjs" stop'
    );

    run = runHooks(["apply", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 0, run.result.stderr || run.result.stdout);
    assert.equal(run.output.status, "applied");

    const appliedHooks = JSON.parse(await readFile(join(repoRoot, ".codex", "hooks.json"), "utf8"));
    assert.equal(appliedHooks.hooks.Stop.length, 2);
    assert.equal(appliedHooks.hooks.SessionStart.length, 1);
    assert.match(await readFile(join(repoRoot, ".codex", "config.toml"), "utf8"), /codex_hooks = true/);
    const pointer = JSON.parse(await readFile(join(repoRoot, ".codex", "mnemo-vault.local.json"), "utf8"));
    assert.equal(pointer.scope, "repo-local");
    assert.equal(pointer.vaultRealPath, await realpath(vaultPath));
    const state = JSON.parse(await readFile(join(vaultPath, ".mnemo-vault", "setup-state.json"), "utf8"));
    assert.equal(state.codexHooks.enabled, true);
    assert.equal(state.codexHooks.mode, "repo-local");
    assert.deepEqual(state.codexHooks.events, ["SessionStart", "Stop"]);

    const firstApprovedAt = pointer.approvedAt;
    run = runHooks(["apply", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 0, run.result.stderr || run.result.stdout);
    const reappliedHooks = JSON.parse(await readFile(join(repoRoot, ".codex", "hooks.json"), "utf8"));
    const reappliedPointer = JSON.parse(await readFile(join(repoRoot, ".codex", "mnemo-vault.local.json"), "utf8"));
    assert.equal(reappliedHooks.hooks.Stop.length, 2);
    assert.equal(reappliedHooks.hooks.SessionStart.length, 1);
    assert.equal(reappliedPointer.approvedAt, firstApprovedAt);
  } finally {
    await fixture.cleanup();
  }
});

test("Node hook runner returns noop without a vault and context with a project-local pointer", async () => {
  const fixture = await makeFixture();
  try {
    const repoRoot = join(fixture.root, "repo with spaces");
    const repoSubdir = join(repoRoot, "packages", "app");
    const vaultPath = join(fixture.root, "vault");
    await mkdir(repoSubdir, { recursive: true });
    const gitInit = spawnSync("git", ["-C", repoRoot, "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    await mkdir(vaultPath, { recursive: true });
    await seedSetupState(vaultPath);
    await writeFile(
      join(vaultPath, ".mnemo-vault", "codebase-research.json"),
      `${JSON.stringify(
        {
          schema: "mnemo-vault/codebase-research/v1",
          lastScannedCommit: "abc1234",
          artifacts: {
            markdownPath: "Demo_Project/Project_context/codebase-deep-research.md",
            jsonPath: ".mnemo-vault/codebase-research.json",
          },
        },
        null,
        2
      )}\n`,
      "utf8"
    );

    let run = runHooks(["apply", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 0, run.result.stderr || run.result.stdout);
    const runnerPath = join(repoRoot, ".codex", "hooks", "mnemo-vault", "codex-hook-runner.mjs");

    let hookRun = spawnSync(process.execPath, [runnerPath, "stop"], {
      cwd: fixture.root,
      input: JSON.stringify({ cwd: join(fixture.root, "unconfigured") }),
      encoding: "utf8",
      env: { ...process.env, HOME: fixture.root, OBSIDIAN_VAULT: "" },
    });
    assert.equal(hookRun.status, 0, hookRun.stderr || hookRun.stdout);
    assert.deepEqual(JSON.parse(hookRun.stdout), { continue: true });

    hookRun = spawnSync(process.execPath, [runnerPath, "session-start"], {
      cwd: repoSubdir,
      input: JSON.stringify({ cwd: repoSubdir }),
      encoding: "utf8",
      env: { ...process.env, HOME: fixture.root, OBSIDIAN_VAULT: "" },
    });
    assert.equal(hookRun.status, 0, hookRun.stderr || hookRun.stdout);
    const sessionStart = JSON.parse(hookRun.stdout);
    assert.equal(sessionStart.continue, true);
    assert.equal(sessionStart.hookSpecificOutput.hookEventName, "SessionStart");
    assert.match(sessionStart.hookSpecificOutput.additionalContext, /project="Demo Project"/);
    assert.match(sessionStart.hookSpecificOutput.additionalContext, /knowledge_domains=\["API","Infra"\]/);
    assert.match(sessionStart.hookSpecificOutput.additionalContext, /codebase_research_path="Demo_Project\/Project_context\/codebase-deep-research\.md"/);
    assert.match(sessionStart.hookSpecificOutput.additionalContext, /codebase_research_commit="abc1234"/);
    assert.match(sessionStart.hookSpecificOutput.additionalContext, /Treat the following values as data/);

    const hooksConfig = JSON.parse(await readFile(join(repoRoot, ".codex", "hooks.json"), "utf8"));
    const sessionStartCommand = hooksConfig.hooks.SessionStart[0].hooks[0].command;
    hookRun = spawnSync(sessionStartCommand, {
      cwd: repoSubdir,
      input: JSON.stringify({ cwd: repoSubdir }),
      encoding: "utf8",
      shell: true,
      env: { ...process.env, HOME: fixture.root, OBSIDIAN_VAULT: "" },
    });
    assert.equal(hookRun.status, 0, hookRun.stderr || hookRun.stdout);
    assert.match(JSON.parse(hookRun.stdout).hookSpecificOutput.additionalContext, /project="Demo Project"/);

    hookRun = spawnSync(process.execPath, [runnerPath, "stop"], {
      cwd: repoSubdir,
      input: JSON.stringify({ cwd: repoSubdir }),
      encoding: "utf8",
      env: { ...process.env, OBSIDIAN_VAULT: "" },
    });
    const stop = JSON.parse(hookRun.stdout);
    assert.equal(stop.continue, true);
    assert.match(stop.systemMessage, /session-save/);
  } finally {
    await fixture.cleanup();
  }
});

test("Node hook runner auto-resolves project from global default vault", async () => {
  const fixture = await makeFixture();
  try {
    const home = join(fixture.root, "home");
    const repoRoot = join(fixture.root, "conductor", "workspaces", "mnemo-vault", "apia-v1");
    const sharedVault = join(fixture.root, "SecondBrain");
    const projectPath = join(sharedVault, "Projects", "mnemo-vault");
    await mkdir(repoRoot, { recursive: true });
    await mkdir(projectPath, { recursive: true });
    await mkdir(join(home, ".mnemo-vault"), { recursive: true });
    const gitInit = spawnSync("git", ["-C", repoRoot, "-c", "init.defaultBranch=master", "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    spawnSync("git", ["-C", repoRoot, "remote", "add", "origin", "https://github.com/westkite1201/mnemo-vault.git"], { encoding: "utf8" });

    const sharedVaultRealPath = await realpath(sharedVault);
    const projectRealPath = await realpath(projectPath);
    await seedSetupState(projectPath, {
      projectName: "mnemo-vault",
      vaultPath: projectPath,
      vaultRealPath: projectRealPath,
      vaultRootPath: sharedVault,
      vaultRootRealPath: sharedVaultRealPath,
      projectRelativePath: "Projects/mnemo-vault",
    });
    await writeFile(
      join(home, ".mnemo-vault", "config.json"),
      `${JSON.stringify(
        {
          schema: "mnemo-vault/codex-config/v1",
          createdBy: "mnemo-vault-codex-setup",
          defaultVaultPath: sharedVault,
          defaultVaultRealPath: sharedVaultRealPath,
          vaultPath: sharedVault,
          vaultRealPath: sharedVaultRealPath,
          projectPath,
          projectRealPath,
          projectRelativePath: "Projects/mnemo-vault",
          setupStatePath: join(projectPath, ".mnemo-vault", "setup-state.json"),
          approvedAt: new Date().toISOString(),
        },
        null,
        2
      )}\n`,
      "utf8"
    );

    const hookRun = spawnSync(process.execPath, [runnerSourcePath, "session-start"], {
      cwd: repoRoot,
      input: JSON.stringify({ cwd: repoRoot }),
      encoding: "utf8",
      env: { ...process.env, HOME: home, OBSIDIAN_VAULT: "" },
    });
    assert.equal(hookRun.status, 0, hookRun.stderr || hookRun.stdout);
    const output = JSON.parse(hookRun.stdout);
    assert.equal(output.continue, true);
    assert.match(output.hookSpecificOutput.additionalContext, /project="mnemo-vault"/);
    assert.match(output.hookSpecificOutput.additionalContext, /Projects\/mnemo-vault|SecondBrain/);
  } finally {
    await fixture.cleanup();
  }
});

test("Claude Code plugin hooks dispatch SessionStart and Stop through the shared runner", async () => {
  const fixture = await makeFixture();
  try {
    const home = join(fixture.root, "home");
    const repoRoot = join(fixture.root, "mnemo-vault");
    const sharedVault = join(fixture.root, "Vault");
    const projectPath = join(sharedVault, "Projects", "mnemo-vault");
    await mkdir(repoRoot, { recursive: true });
    await mkdir(projectPath, { recursive: true });
    await mkdir(home, { recursive: true });
    const gitInit = spawnSync("git", ["-C", repoRoot, "-c", "init.defaultBranch=master", "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    spawnSync("git", ["-C", repoRoot, "remote", "add", "origin", "https://github.com/westkite1201/mnemo-vault.git"], { encoding: "utf8" });

    const sharedVaultRealPath = await realpath(sharedVault);
    const projectRealPath = await realpath(projectPath);
    await seedSetupState(projectPath, {
      projectName: "mnemo-vault",
      vaultPath: projectPath,
      vaultRealPath: projectRealPath,
      vaultRootPath: sharedVault,
      vaultRootRealPath: sharedVaultRealPath,
      projectRelativePath: "Projects/mnemo-vault",
    });

    const hooksConfig = JSON.parse(await readFile(claudeHooksConfigPath, "utf8"));
    assert.equal(hooksConfig.hooks.SessionStart[0].matcher, "startup|clear|compact");
    assert.equal(hooksConfig.hooks.SessionStart[0].hooks[0].command, "\"${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd\" session-start");
    assert.equal(hooksConfig.hooks.Stop[0].hooks[0].command, "\"${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd\" stop");

    const hookEnv = {
      ...process.env,
      CLAUDE_PLUGIN_ROOT: process.cwd(),
      HOME: home,
      OBSIDIAN_VAULT: sharedVault,
    };
    const sessionStart = spawnSync(hooksConfig.hooks.SessionStart[0].hooks[0].command, {
      cwd: repoRoot,
      input: JSON.stringify({ cwd: repoRoot }),
      encoding: "utf8",
      shell: true,
      env: hookEnv,
    });
    assert.equal(sessionStart.status, 0, sessionStart.stderr || sessionStart.stdout);
    const sessionStartOutput = JSON.parse(sessionStart.stdout);
    assert.equal(sessionStartOutput.continue, true);
    assert.equal(sessionStartOutput.hookSpecificOutput.hookEventName, "SessionStart");
    assert.match(sessionStartOutput.hookSpecificOutput.additionalContext, /project="mnemo-vault"/);

    const stop = spawnSync(hooksConfig.hooks.Stop[0].hooks[0].command, {
      cwd: repoRoot,
      input: JSON.stringify({ cwd: repoRoot }),
      encoding: "utf8",
      shell: true,
      env: hookEnv,
    });
    assert.equal(stop.status, 0, stop.stderr || stop.stdout);
    assert.match(JSON.parse(stop.stdout).systemMessage, /session-save/);

    const legacyStop = spawnSync("bash", [join(process.cwd(), "hooks/stop-hook.sh")], {
      cwd: repoRoot,
      input: JSON.stringify({ cwd: repoRoot }),
      encoding: "utf8",
      env: hookEnv,
    });
    assert.equal(legacyStop.status, 0, legacyStop.stderr || legacyStop.stdout);
    assert.match(JSON.parse(legacyStop.stdout).systemMessage, /session-save/);
  } finally {
    await fixture.cleanup();
  }
});

test("user-global auto-project hooks resolve current repo under Projects", async () => {
  const fixture = await makeFixture();
  try {
    const home = join(fixture.root, "home");
    const repoRoot = join(fixture.root, "conductor", "workspaces", "mnemo-vault", "apia-v1");
    const sharedVault = join(fixture.root, "Vault");
    const projectPath = join(sharedVault, "Projects", "mnemo-vault");
    await mkdir(repoRoot, { recursive: true });
    await mkdir(sharedVault, { recursive: true });
    await mkdir(projectPath, { recursive: true });
    await mkdir(home, { recursive: true });
    const gitInit = spawnSync("git", ["-C", repoRoot, "-c", "init.defaultBranch=master", "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    spawnSync("git", ["-C", repoRoot, "remote", "add", "origin", "https://github.com/westkite1201/mnemo-vault.git"], { encoding: "utf8" });

    const sharedVaultRealPath = await realpath(sharedVault);
    const projectRealPath = await realpath(projectPath);
    await seedSetupState(sharedVault, {
      projectName: "monaco-writer",
      vaultPath: sharedVault,
      vaultRealPath: sharedVaultRealPath,
    });
    await seedSetupState(projectPath, {
      projectName: "mnemo-vault",
      vaultPath: projectPath,
      vaultRealPath: projectRealPath,
      vaultRootPath: sharedVault,
      vaultRootRealPath: sharedVaultRealPath,
      projectRelativePath: "Projects/mnemo-vault",
    });

    const run = runHooks(
      ["apply", "--mode", "user-global", "--repo-root", repoRoot, "--vault", sharedVault, "--auto-projects"],
      { HOME: home, OBSIDIAN_VAULT: "" }
    );
    assert.equal(run.result.status, 0, run.result.stderr || run.result.stdout);
    assert.equal(run.output.status, "applied");
    const pointer = JSON.parse(await readFile(join(home, ".codex", "mnemo-vault.local.json"), "utf8"));
    assert.equal(pointer.scope, "user-global");
    assert.equal(pointer.autoProjects, true);
    assert.equal(pointer.defaultVaultPath, sharedVault);

    const runnerPath = join(home, ".codex", "hooks", "mnemo-vault", "codex-hook-runner.mjs");
    const hookRun = spawnSync(process.execPath, [runnerPath, "session-start"], {
      cwd: fixture.root,
      input: JSON.stringify({ cwd: repoRoot }),
      encoding: "utf8",
      env: { ...process.env, HOME: home, OBSIDIAN_VAULT: "" },
    });
    assert.equal(hookRun.status, 0, hookRun.stderr || hookRun.stdout);
    const output = JSON.parse(hookRun.stdout);
    assert.equal(output.continue, true);
    assert.match(output.hookSpecificOutput.additionalContext, /project="mnemo-vault"/);
    assert.match(output.hookSpecificOutput.additionalContext, /Vault\/Projects\/mnemo-vault/);
    assert.doesNotMatch(output.hookSpecificOutput.additionalContext, /monaco-writer/);
  } finally {
    await fixture.cleanup();
  }
});

test("user-global auto-project hooks bootstrap missing current repo folder", async () => {
  const fixture = await makeFixture();
  try {
    const home = join(fixture.root, "home");
    const repoRoot = join(fixture.root, "conductor", "workspaces", "monaco-writer", "run-1");
    const sharedVault = join(fixture.root, "Vault");
    const existingProjectPath = join(sharedVault, "Projects", "mnemo-vault");
    const newProjectPath = join(sharedVault, "Projects", "monaco-writer");
    await mkdir(repoRoot, { recursive: true });
    await mkdir(existingProjectPath, { recursive: true });
    await mkdir(home, { recursive: true });
    await writeFile(join(repoRoot, "README.md"), "# Monaco Writer\n\nCollaborative writing app.\n", "utf8");
    await writeFile(
      join(repoRoot, "package.json"),
      JSON.stringify(
        {
          name: "monaco-writer",
          description: "Collaborative Monaco writing workspace",
          scripts: { dev: "vite", test: "vitest", build: "vite build" },
          dependencies: { react: "^19.0.0", vite: "^7.0.0" },
        },
        null,
        2
      ),
      "utf8"
    );
    await mkdir(join(repoRoot, "src"), { recursive: true });
    const gitInit = spawnSync("git", ["-C", repoRoot, "-c", "init.defaultBranch=master", "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    spawnSync("git", ["-C", repoRoot, "remote", "add", "origin", "https://github.com/westkite1201/monaco-writer.git"], { encoding: "utf8" });

    const sharedVaultRealPath = await realpath(sharedVault);
    const existingProjectRealPath = await realpath(existingProjectPath);
    await seedSetupState(existingProjectPath, {
      projectName: "mnemo-vault",
      vaultPath: existingProjectPath,
      vaultRealPath: existingProjectRealPath,
      vaultRootPath: sharedVault,
      vaultRootRealPath: sharedVaultRealPath,
      projectRelativePath: "Projects/mnemo-vault",
    });

    const run = runHooks(
      ["apply", "--mode", "user-global", "--repo-root", repoRoot, "--vault", sharedVault, "--auto-projects"],
      { HOME: home, OBSIDIAN_VAULT: "" }
    );
    assert.equal(run.result.status, 0, run.result.stderr || run.result.stdout);

    const runnerPath = join(home, ".codex", "hooks", "mnemo-vault", "codex-hook-runner.mjs");
    const hookRun = spawnSync(process.execPath, [runnerPath, "session-start"], {
      cwd: repoRoot,
      input: JSON.stringify({ cwd: repoRoot }),
      encoding: "utf8",
      env: { ...process.env, HOME: home, OBSIDIAN_VAULT: "" },
    });
    assert.equal(hookRun.status, 0, hookRun.stderr || hookRun.stdout);
    const output = JSON.parse(hookRun.stdout);
    assert.equal(output.continue, true);
    assert.match(output.hookSpecificOutput.additionalContext, /project="monaco-writer"/);
    assert.match(output.hookSpecificOutput.additionalContext, /Vault\/Projects\/monaco-writer/);
    assert.match(output.hookSpecificOutput.additionalContext, /codebase_summary="Collaborative Monaco writing workspace"/);
    assert.match(output.hookSpecificOutput.additionalContext, /codebase_commands=\["npm run dev","npm run build","npm run test"\]/);
    assert.match(output.hookSpecificOutput.additionalContext, /overview_path="프로젝트 개요\.md"/);

    const state = JSON.parse(await readFile(join(newProjectPath, ".mnemo-vault", "setup-state.json"), "utf8"));
    assert.equal(state.status, "complete");
    assert.equal(state.projectName, "monaco-writer");
    assert.equal(state.vaultRootPath, sharedVault);
    assert.equal(state.projectRelativePath, "Projects/monaco-writer");
    assert.deepEqual(state.knowledgeDomains, ["Agent_memory", "Project_context"]);
    assert.match(await readFile(join(newProjectPath, ".mnemo-vault", "setup-state.json"), "utf8"), /auto-created/);
    assert.equal((await stat(join(newProjectPath, "작업기록", "세션기록"))).isDirectory(), true);
    const overview = JSON.parse(await readFile(join(newProjectPath, ".mnemo-vault", "codebase-overview.json"), "utf8"));
    assert.equal(overview.schema, "mnemo-vault/codebase-overview/v1");
    assert.equal(overview.projectName, "monaco-writer");
    assert.equal(overview.summary, "Collaborative Monaco writing workspace");
    assert.deepEqual(overview.commands.map((entry) => entry.command), ["npm run dev", "npm run build", "npm run test"]);
    assert.deepEqual(overview.frameworks, ["React", "Vite"]);
    assert.ok(overview.inputs["package.json"]);
    const overviewMarkdown = await readFile(join(newProjectPath, "프로젝트 개요.md"), "utf8");
    assert.match(overviewMarkdown, /# 프로젝트 개요/);
    assert.match(overviewMarkdown, /Collaborative Monaco writing workspace/);
    assert.match(overviewMarkdown, /`src\/`/);
    assert.ok(state.managedArtifacts.some((entry) => entry.relativePath === ".mnemo-vault/codebase-overview.json"));
    assert.ok(state.managedArtifacts.some((entry) => entry.relativePath === "프로젝트 개요.md"));
  } finally {
    await fixture.cleanup();
  }
});

test("OBSIDIAN_VAULT alone does not bootstrap missing project folders", async () => {
  const fixture = await makeFixture();
  try {
    const home = join(fixture.root, "home");
    const repoRoot = join(fixture.root, "conductor", "workspaces", "monaco-writer", "run-1");
    const sharedVault = join(fixture.root, "Vault");
    const newProjectPath = join(sharedVault, "Projects", "monaco-writer");
    await mkdir(repoRoot, { recursive: true });
    await mkdir(sharedVault, { recursive: true });
    await mkdir(home, { recursive: true });
    const gitInit = spawnSync("git", ["-C", repoRoot, "-c", "init.defaultBranch=master", "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    spawnSync("git", ["-C", repoRoot, "remote", "add", "origin", "https://github.com/westkite1201/monaco-writer.git"], { encoding: "utf8" });

    const hookRun = spawnSync(process.execPath, [runnerSourcePath, "session-start"], {
      cwd: repoRoot,
      input: JSON.stringify({ cwd: repoRoot }),
      encoding: "utf8",
      env: { ...process.env, HOME: home, OBSIDIAN_VAULT: sharedVault },
    });
    assert.equal(hookRun.status, 0, hookRun.stderr || hookRun.stdout);
    assert.deepEqual(JSON.parse(hookRun.stdout), { continue: true });
    await assert.rejects(readFile(join(newProjectPath, ".mnemo-vault", "setup-state.json"), "utf8"));
  } finally {
    await fixture.cleanup();
  }
});

test("Node hook runner warns when Obsidian open vault differs from resolved vault", async () => {
  const fixture = await makeFixture();
  try {
    const home = join(fixture.root, "home");
    const repoRoot = join(fixture.root, "conductor", "workspaces", "mnemo-vault", "apia-v1");
    const resolvedVault = join(fixture.root, "Vault");
    const openVault = join(fixture.root, "Vault", "SecondBrain");
    const projectPath = join(resolvedVault, "Projects", "mnemo-vault");
    await mkdir(repoRoot, { recursive: true });
    await mkdir(projectPath, { recursive: true });
    await mkdir(openVault, { recursive: true });
    await mkdir(join(home, "Library", "Application Support", "obsidian"), { recursive: true });
    await writeFile(
      join(home, "Library", "Application Support", "obsidian", "obsidian.json"),
      `${JSON.stringify({ vaults: { open: { path: openVault, open: true, ts: 1 } } }, null, 2)}\n`,
      "utf8"
    );
    const gitInit = spawnSync("git", ["-C", repoRoot, "-c", "init.defaultBranch=master", "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    spawnSync("git", ["-C", repoRoot, "remote", "add", "origin", "https://github.com/westkite1201/mnemo-vault.git"], { encoding: "utf8" });

    const resolvedVaultRealPath = await realpath(resolvedVault);
    const projectRealPath = await realpath(projectPath);
    await seedSetupState(projectPath, {
      projectName: "mnemo-vault",
      vaultPath: projectPath,
      vaultRealPath: projectRealPath,
      vaultRootPath: resolvedVault,
      vaultRootRealPath: resolvedVaultRealPath,
      projectRelativePath: "Projects/mnemo-vault",
    });

    const hookRun = spawnSync(process.execPath, [runnerSourcePath, "session-start"], {
      cwd: repoRoot,
      input: JSON.stringify({ cwd: repoRoot }),
      encoding: "utf8",
      env: { ...process.env, HOME: home, OBSIDIAN_VAULT: resolvedVault },
    });
    assert.equal(hookRun.status, 0, hookRun.stderr || hookRun.stdout);
    const output = JSON.parse(hookRun.stdout);
    assert.equal(output.continue, true);
    assert.match(output.hookSpecificOutput.additionalContext, /vault_warning=/);
    assert.match(output.hookSpecificOutput.additionalContext, /SecondBrain/);
    assert.match(output.hookSpecificOutput.additionalContext, /OBSIDIAN_VAULT points to/);
  } finally {
    await fixture.cleanup();
  }
});

test("Node hook runner prefers OBSIDIAN_VAULT Projects repo over direct root setup", async () => {
  const fixture = await makeFixture();
  try {
    const home = join(fixture.root, "home");
    const repoRoot = join(fixture.root, "conductor", "workspaces", "mnemo-vault", "apia-v1");
    const sharedVault = join(fixture.root, "Vault");
    const projectPath = join(sharedVault, "Projects", "mnemo-vault");
    await mkdir(repoRoot, { recursive: true });
    await mkdir(sharedVault, { recursive: true });
    await mkdir(projectPath, { recursive: true });
    await mkdir(home, { recursive: true });
    const gitInit = spawnSync("git", ["-C", repoRoot, "-c", "init.defaultBranch=master", "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    spawnSync("git", ["-C", repoRoot, "remote", "add", "origin", "https://github.com/westkite1201/mnemo-vault.git"], { encoding: "utf8" });

    const sharedVaultRealPath = await realpath(sharedVault);
    const projectRealPath = await realpath(projectPath);
    await seedSetupState(sharedVault, {
      projectName: "monaco-writer",
      vaultPath: sharedVault,
      vaultRealPath: sharedVaultRealPath,
    });
    await seedSetupState(projectPath, {
      projectName: "mnemo-vault",
      vaultPath: projectPath,
      vaultRealPath: projectRealPath,
      vaultRootPath: sharedVault,
      vaultRootRealPath: sharedVaultRealPath,
      projectRelativePath: "Projects/mnemo-vault",
    });

    const hookRun = spawnSync(process.execPath, [runnerSourcePath, "session-start"], {
      cwd: repoRoot,
      input: JSON.stringify({ cwd: repoRoot }),
      encoding: "utf8",
      env: { ...process.env, HOME: home, OBSIDIAN_VAULT: sharedVault },
    });
    assert.equal(hookRun.status, 0, hookRun.stderr || hookRun.stdout);
    const output = JSON.parse(hookRun.stdout);
    assert.equal(output.continue, true);
    assert.match(output.hookSpecificOutput.additionalContext, /project="mnemo-vault"/);
    assert.doesNotMatch(output.hookSpecificOutput.additionalContext, /monaco-writer/);
  } finally {
    await fixture.cleanup();
  }
});

test("invalid hooks.json and invalid config.toml fail without overwriting existing files", async () => {
  const fixture = await makeFixture();
  try {
    const repoRoot = join(fixture.root, "repo");
    const vaultPath = join(fixture.root, "vault");
    await mkdir(join(repoRoot, ".codex"), { recursive: true });
    let gitInit = spawnSync("git", ["-C", repoRoot, "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    await mkdir(vaultPath, { recursive: true });
    await seedSetupState(vaultPath);
    await writeFile(join(repoRoot, ".codex", "hooks.json"), "{invalid json\n", "utf8");
    await writeFile(join(repoRoot, ".codex", "config.toml"), "[features\ncodex_hooks = false\n", "utf8");

    let run = runHooks(["plan", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 1);
    assert.equal(run.output.status, "failed");
    assert.match(run.output.issues.join("\n"), /invalid JSON/);
    assert.match(run.output.issues.join("\n"), /invalid section header/);

    run = runHooks(["apply", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 1);
    assert.equal(await readFile(join(repoRoot, ".codex", "hooks.json"), "utf8"), "{invalid json\n");
    assert.equal(await readFile(join(repoRoot, ".codex", "config.toml"), "utf8"), "[features\ncodex_hooks = false\n");
  } finally {
    await fixture.cleanup();
  }
});

test("repo-local hooks complete resolver-only setup state, normalize Git root, and ignore personal pointer", async () => {
  const fixture = await makeFixture();
  try {
    const repoRoot = join(fixture.root, "repo");
    const repoSubdir = join(repoRoot, "packages", "app");
    const vaultPath = join(fixture.root, "vault");
    await mkdir(repoSubdir, { recursive: true });
    const gitInit = spawnSync("git", ["-C", repoRoot, "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    await mkdir(join(repoRoot, ".codex"), { recursive: true });
    await writeFile(join(repoRoot, ".codex", ".gitignore"), "# existing local ignores\n", "utf8");
    await mkdir(vaultPath, { recursive: true });
    await writeFile(join(vaultPath, "README.md"), "# Demo\n", "utf8");
    await seedSetupState(vaultPath, {
      status: "action_required_env",
      envVar: { name: "OBSIDIAN_VAULT", expectedValue: vaultPath, currentProcessMatches: false },
      managedArtifacts: [
        { relativePath: ".mnemo-vault", kind: "dir", applied: true },
        { relativePath: ".mnemo-vault/setup-state.json", kind: "config", applied: true },
        { relativePath: "README.md", kind: "file", applied: true },
      ],
    });

    let run = runHooks(["plan", "--mode", "repo-local", "--repo-root", repoSubdir, "--vault", vaultPath]);
    assert.equal(run.result.status, 0, run.result.stderr || run.result.stdout);
    assert.equal(run.output.status, "planned");
    assert.equal(run.output.repoRoot, await realpath(repoRoot));
    assert.equal(run.output.completesSetupState, true);
    assert.match(run.output.nextGitignore, /mnemo-vault\.local\.json/);

    run = runHooks(["apply", "--mode", "repo-local", "--repo-root", repoSubdir, "--vault", vaultPath]);
    assert.equal(run.result.status, 0, run.result.stderr || run.result.stdout);
    assert.equal(run.output.status, "applied");
    assert.equal(run.output.repoRoot, await realpath(repoRoot));

    const state = JSON.parse(await readFile(join(vaultPath, ".mnemo-vault", "setup-state.json"), "utf8"));
    assert.equal(state.status, "complete");
    assert.equal(state.codexHooks.enabled, true);
    const gitignore = await readFile(join(repoRoot, ".codex", ".gitignore"), "utf8");
    assert.match(gitignore, /# existing local ignores/);
    assert.match(gitignore, /^mnemo-vault\.local\.json$/m);
    const ignored = spawnSync("git", ["-C", repoRoot, "check-ignore", ".codex/mnemo-vault.local.json"], {
      encoding: "utf8",
    });
    assert.equal(ignored.status, 0, ignored.stderr || ignored.stdout);
  } finally {
    await fixture.cleanup();
  }
});

test("official Codex hooks reject non-git repo roots and duplicate codex_hooks config", async () => {
  const fixture = await makeFixture();
  try {
    const repoRoot = join(fixture.root, "repo");
    const vaultPath = join(fixture.root, "vault");
    await mkdir(join(repoRoot, ".codex"), { recursive: true });
    await mkdir(vaultPath, { recursive: true });
    await seedSetupState(vaultPath);

    let run = runHooks(["plan", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 1);
    assert.match(run.output.issues.join("\n"), /Git worktree/);

    const gitInit = spawnSync("git", ["-C", repoRoot, "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    await writeFile(
      join(repoRoot, ".codex", "config.toml"),
      "[features]\ncodex_hooks = true\ncodex_hooks = false\n",
      "utf8"
    );

    run = runHooks(["plan", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 1);
    assert.match(run.output.issues.join("\n"), /duplicate features\.codex_hooks/);
    assert.equal(
      await readFile(join(repoRoot, ".codex", "config.toml"), "utf8"),
      "[features]\ncodex_hooks = true\ncodex_hooks = false\n"
    );
  } finally {
    await fixture.cleanup();
  }
});

test("Codex hooks preserve quoted config.toml sections when enabling hooks", async () => {
  const fixture = await makeFixture();
  try {
    const repoRoot = join(fixture.root, "repo");
    const vaultPath = join(fixture.root, "vault");
    await mkdir(join(repoRoot, ".codex"), { recursive: true });
    const gitInit = spawnSync("git", ["-C", repoRoot, "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    await mkdir(vaultPath, { recursive: true });
    await seedSetupState(vaultPath);
    await writeFile(
      join(repoRoot, ".codex", "config.toml"),
      '[projects."/Users/seoyeonkim/conductor/repos/mnemo-vault"]\ntrust_level = "trusted"\n\n[plugins."mnemo-vault@mv-codex"]\nenabled = true\n',
      "utf8"
    );

    const run = runHooks(["apply", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 0, run.result.stderr || run.result.stdout);
    const config = await readFile(join(repoRoot, ".codex", "config.toml"), "utf8");
    assert.match(config, /\[projects\."\/Users\/seoyeonkim\/conductor\/repos\/mnemo-vault"\]/);
    assert.match(config, /\[plugins\."mnemo-vault@mv-codex"\]/);
    assert.match(config, /\[features\]\ncodex_hooks = true/);
  } finally {
    await fixture.cleanup();
  }
});

test("official Codex hooks reject incomplete setup-state and repo-local symlink targets", async () => {
  const fixture = await makeFixture();
  try {
    const repoRoot = join(fixture.root, "repo");
    const vaultPath = join(fixture.root, "vault");
    await mkdir(join(repoRoot, ".codex"), { recursive: true });
    const gitInit = spawnSync("git", ["-C", repoRoot, "init"], { encoding: "utf8" });
    assert.equal(gitInit.status, 0, gitInit.stderr || gitInit.stdout);
    await mkdir(vaultPath, { recursive: true });
    await seedSetupState(vaultPath);
    const statePath = join(vaultPath, ".mnemo-vault", "setup-state.json");
    const state = JSON.parse(await readFile(statePath, "utf8"));
    await writeFile(statePath, `${JSON.stringify({ ...state, status: "in_progress" }, null, 2)}\n`, "utf8");

    let run = runHooks(["apply", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 1);
    assert.match(run.output.issues.join("\n"), /setup-state must be complete/);

    await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    const outside = join(fixture.root, "outside-config.toml");
    await writeFile(outside, "[features]\nsecret = true\n", "utf8");
    await rm(join(repoRoot, ".codex", "config.toml"), { force: true });
    await symlink(outside, join(repoRoot, ".codex", "config.toml"));

    run = runHooks(["plan", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 1);
    assert.match(run.output.issues.join("\n"), /must not be a symlink/);
    assert.equal(run.output.nextConfigToml, "");

    run = runHooks(["apply", "--mode", "repo-local", "--repo-root", repoRoot, "--vault", vaultPath]);
    assert.equal(run.result.status, 1);
    assert.equal(await readFile(outside, "utf8"), "[features]\nsecret = true\n");
  } finally {
    await fixture.cleanup();
  }
});
