import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { spawnSync } from "node:child_process";

const pluginPath = join(process.cwd(), "plugins/mnemo-vault");
const scriptPath = join(pluginPath, "scripts/vault-ops.mjs");

async function makeFixture() {
  const root = await mkdtemp(join(tmpdir(), "omob-vault-ops-test-"));
  const vaultPath = join(root, "vault");
  await mkdir(vaultPath, { recursive: true });
  await mkdir(join(vaultPath, "Demo_Project", "API"), { recursive: true });
  await mkdir(join(vaultPath, "Demo_Project", "Infra"), { recursive: true });
  await mkdir(join(vaultPath, "작업기록", "세션기록"), { recursive: true });
  await mkdir(join(vaultPath, "작업기록", "의사결정"), { recursive: true });
  await mkdir(join(vaultPath, "작업기록", "트러블슈팅"), { recursive: true });
  await mkdir(join(vaultPath, "작업기록", "회의록"), { recursive: true });
  await mkdir(join(vaultPath, ".mnemo-vault"), { recursive: true });
  const vaultRealPath = await realpath(vaultPath);
  await writeFile(
    join(vaultPath, ".mnemo-vault", "setup-state.json"),
    `${JSON.stringify(
      {
        schema: "mnemo-vault/setup-state/v1",
        status: "complete",
        pluginVersion: "0.1.0",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        projectName: "Demo Project",
        vaultPath,
        vaultRealPath,
        knowledgeDomains: ["API", "Infra"],
        preflight: { status: "installed" },
        envVar: { name: "OBSIDIAN_VAULT", expectedValue: vaultPath, currentProcessMatches: true },
        codexConfigPointer: { created: false },
        git: { requested: "skip", initialized: false, committed: false, issues: [] },
        obsidianGit: { choice: "skip", preset: "skip", installed: false, enabled: false, status: "skipped" },
        hookPreview: { enabled: false, status: "not-installed" },
        managedArtifacts: [
          { relativePath: "Demo_Project", kind: "dir", planned: true, applied: true },
          { relativePath: "작업기록", kind: "dir", planned: true, applied: true },
        ],
      },
      null,
      2
    )}\n`,
    "utf8"
  );
  return {
    root,
    vaultPath,
    cleanup: async () => rm(root, { recursive: true, force: true }),
  };
}

function runVaultOps(vaultPath, args, extraEnv = {}, executablePath = scriptPath) {
  const result = spawnSync(process.execPath, [executablePath, ...args], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      OBSIDIAN_VAULT: vaultPath,
      ...extraEnv,
    },
    encoding: "utf8",
  });
  return {
    result,
    output: result.stdout ? JSON.parse(result.stdout) : null,
  };
}

async function writeCatalogEntry(vaultPath, documentPath) {
  await writeFile(
    join(vaultPath, ".mnemo-vault", "session-catalog.json"),
    `${JSON.stringify({
      sessions: [
        {
          id: "catalog-session",
          source: "codex",
          sourceFile: "sessions/catalog-session.jsonl",
          date: "2026-07-18",
          startTime: "10:00:00",
          firstUserMessage: "Catalog safety query",
          toolsUsed: [],
          filesModified: [],
          errorSignalCount: 0,
          documentGenerated: true,
          documentPath,
          topic: "Catalog safety query",
          category: "세션기록",
        },
      ],
    })}\n`,
    "utf8"
  );
}

async function makePluginWithoutRedactionPolicy() {
  const root = await mkdtemp(join(tmpdir(), "omob-vault-ops-no-policy-"));
  const installedPluginPath = join(root, "installed", "mnemo-vault");
  await cp(pluginPath, installedPluginPath, { recursive: true });
  await rm(join(installedPluginPath, "config", "redaction-rules.json"));
  return {
    root,
    scriptPath: join(installedPluginPath, "scripts", "vault-ops.mjs"),
    cleanup: async () => rm(root, { recursive: true, force: true }),
  };
}

async function makeProjectRepo() {
  const root = await mkdtemp(join(tmpdir(), "omob-pr-project-test-"));
  const run = (args) => spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  spawnSync("git", ["-C", root, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });
  run(["config", "user.email", "test@example.com"]);
  run(["config", "user.name", "Test User"]);
  await writeFile(join(root, "README.md"), "# Demo\n", "utf8");
  run(["add", "README.md"]);
  run(["commit", "-m", "init"]);
  run(["checkout", "-b", "feature/pr-checkpoint"]);
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, "src", "index.js"), "export const value = 1;\n", "utf8");
  run(["add", "src/index.js"]);
  run(["commit", "-m", "add feature"]);
  return {
    root,
    cleanup: async () => rm(root, { recursive: true, force: true }),
  };
}

async function makeResearchProjectRepo() {
  const root = await mkdtemp(join(tmpdir(), "omob-codebase-research-test-"));
  const run = (args) => spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  spawnSync("git", ["-C", root, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });
  run(["config", "user.email", "test@example.com"]);
  run(["config", "user.name", "Test User"]);
  await mkdir(join(root, "src"), { recursive: true });
  await mkdir(join(root, "tests"), { recursive: true });
  await writeFile(join(root, "README.md"), "# Demo Research\n\nPersistent memory plugin for tests.\n", "utf8");
  await writeFile(
    join(root, "package.json"),
    `${JSON.stringify(
      {
        name: "demo-research",
        scripts: {
          test: "node --test tests/*.test.mjs",
          lint: "node --check src/index.mjs",
        },
      },
      null,
      2
    )}\n`,
    "utf8"
  );
  await writeFile(join(root, "src", "index.mjs"), "export const value = 1;\n", "utf8");
  await writeFile(join(root, "tests", "index.test.mjs"), "import test from 'node:test';\n", "utf8");
  run(["add", "."]);
  run(["commit", "-m", "init"]);
  return {
    root,
    cleanup: async () => rm(root, { recursive: true, force: true }),
  };
}

async function seedSharedVaultProject(vaultRoot, projectName) {
  const projectPath = join(vaultRoot, "Projects", projectName);
  await mkdir(join(projectPath, ".mnemo-vault"), { recursive: true });
  const vaultRootRealPath = await realpath(vaultRoot);
  const projectRealPath = await realpath(projectPath);
  await writeFile(
    join(projectPath, ".mnemo-vault", "setup-state.json"),
    `${JSON.stringify(
      {
        schema: "mnemo-vault/setup-state/v1",
        status: "complete",
        pluginVersion: "0.1.0",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        projectName,
        vaultPath: projectPath,
        vaultRealPath: projectRealPath,
        vaultRootPath: vaultRoot,
        vaultRootRealPath,
        projectRelativePath: `Projects/${projectName}`,
        knowledgeDomains: ["Agent_memory", "Project_context"],
        managedArtifacts: [],
      },
      null,
      2
    )}\n`,
    "utf8"
  );
}

test("recall returns relevant excerpts from managed markdown files", async () => {
  const fixture = await makeFixture();
  try {
    await writeFile(join(fixture.vaultPath, "Demo_Project", "API", "auth.md"), "# Auth\nOAuth token flow details\n", "utf8");
    const run = runVaultOps(fixture.vaultPath, ["recall", "--query", "OAuth token"]);
    assert.equal(run.result.status, 0);
    assert.equal(run.output.results[0].path, "Demo_Project/API/auth.md");
    assert.match(run.output.results[0].excerpt, /OAuth token flow/);
  } finally {
    await fixture.cleanup();
  }
});

test("recall does not expand a catalog document path that traverses outside the vault", async () => {
  const fixture = await makeFixture();
  const outsidePath = join(fixture.root, "..", `${basename(fixture.root)}-outside.md`);
  try {
    await writeFile(outsidePath, "OUTSIDE_CATALOG_SECRET", "utf8");
    await writeCatalogEntry(fixture.vaultPath, `../../${basename(outsidePath)}`);

    const run = runVaultOps(fixture.vaultPath, ["recall", "--query", "Catalog safety"]);

    assert.equal(run.result.status, 0);
    assert.equal(run.output.results[0].source, "catalog-only");
    assert.doesNotMatch(JSON.stringify(run.output), /OUTSIDE_CATALOG_SECRET/);
  } finally {
    await rm(outsidePath, { force: true });
    await fixture.cleanup();
  }
});

test("recall does not expand a catalog document symlink that points outside the vault", async () => {
  const fixture = await makeFixture();
  try {
    const outsidePath = join(fixture.root, "outside.md");
    const linkPath = join(fixture.vaultPath, "Demo_Project", "API", "outside-link.md");
    await writeFile(outsidePath, "SYMLINK_CATALOG_SECRET", "utf8");
    await symlink(outsidePath, linkPath);
    await writeCatalogEntry(fixture.vaultPath, "Demo_Project/API/outside-link.md");

    const run = runVaultOps(fixture.vaultPath, ["recall", "--query", "Catalog safety"]);

    assert.equal(run.result.status, 0);
    assert.equal(run.output.results[0].source, "catalog-only");
    assert.doesNotMatch(JSON.stringify(run.output), /SYMLINK_CATALOG_SECRET/);
  } finally {
    await fixture.cleanup();
  }
});

test("catalog expansion uses a no-follow file descriptor after its symlink check", async () => {
  const source = await readFile(scriptPath, "utf8");
  assert.match(source, /open\(target\.targetPath, fsConstants\.O_RDONLY \| fsConstants\.O_NOFOLLOW\)/);
  assert.match(source, /await handle\.stat\(\)/);
  assert.match(source, /await handle\.readFile\(\{ encoding: "utf8" \}\)/);
});

test("recall expands an in-vault markdown catalog document", async () => {
  const fixture = await makeFixture();
  try {
    const documentPath = "Demo_Project/API/detail.md";
    await writeFile(join(fixture.vaultPath, documentPath), "# Detail\nNormal expanded body\n", "utf8");
    await writeCatalogEntry(fixture.vaultPath, documentPath);

    const run = runVaultOps(fixture.vaultPath, ["recall", "--query", "Catalog safety"]);

    assert.equal(run.result.status, 0);
    assert.equal(run.output.results[0].source, "catalog+document");
    assert.equal(run.output.results[0].path, documentPath);
    assert.match(run.output.results[0].excerpt, /Normal expanded body/);
  } finally {
    await fixture.cleanup();
  }
});

test("session-save creates a collision-suffixed note and skips commit when unrelated git changes exist", async () => {
  const fixture = await makeFixture();
  try {
    spawnSync("git", ["-C", fixture.vaultPath, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.email", "test@example.com"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.name", "Test User"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "add", "."], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "commit", "-m", "init"], { encoding: "utf8" });
    await writeFile(join(fixture.vaultPath, "unrelated.txt"), "user work\n", "utf8");
    spawnSync("git", ["-C", fixture.vaultPath, "add", "unrelated.txt"], { encoding: "utf8" });
    const existing = join(fixture.vaultPath, "작업기록", "세션기록", `${new Date().toISOString().slice(0, 10)}_release-plan.md`);
    await writeFile(existing, "# Existing\n", "utf8");

    const run = runVaultOps(fixture.vaultPath, [
      "session-save",
      "--topic",
      "Release Plan",
      "--detail",
      "Captured release plan details.",
    ]);
    assert.equal(run.result.status, 0);
    assert.match(run.output.relativePath, /release-plan_2\.md$/);
    assert.equal(run.output.git.committed, false);
    assert.match(run.output.git.reason, /pre-existing git changes make session-save ambiguous/);
  } finally {
    await fixture.cleanup();
  }
});

test("session-save auto-bootstraps the inferred project when a vault root has multiple projects", async () => {
  const root = await mkdtemp(join(tmpdir(), "omob-vault-ops-autoproject-"));
  try {
    const sharedVault = join(root, "SecondBrain");
    const repoRoot = join(root, "workspaces", "TrendRank");
    await mkdir(repoRoot, { recursive: true });
    await mkdir(join(sharedVault, "Projects"), { recursive: true });
    spawnSync("git", ["-C", repoRoot, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });
    await seedSharedVaultProject(sharedVault, "ExistingOne");
    await seedSharedVaultProject(sharedVault, "ExistingTwo");

    const run = runVaultOps(sharedVault, [
      "session-save",
      "--topic",
      "Purchase Justification Decision",
      "--detail",
      "Capture why TrendRank should use a purchase justification workflow.",
      "--category",
      "의사결정",
      "--type",
      "decision",
      "--decision",
      "Use the purchase justification workflow.",
      "--project-root",
      repoRoot,
      "--no-evidence",
    ]);
    assert.equal(run.result.status, 0, run.result.stderr || run.result.stdout);
    assert.equal(run.output.type, "decision");
    assert.match(run.output.relativePath, /^작업기록\/의사결정\//);

    const projectPath = join(sharedVault, "Projects", "TrendRank");
    const state = JSON.parse(await readFile(join(projectPath, ".mnemo-vault", "setup-state.json"), "utf8"));
    assert.equal(state.status, "complete");
    assert.equal(state.projectName, "TrendRank");
    assert.equal(state.autoProject.createdBy, "mnemo-vault-resolver");
    const note = await readFile(join(projectPath, run.output.relativePath), "utf8");
    assert.match(note, /Purchase Justification Decision/);
    assert.match(note, /Use the purchase justification workflow/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("persistence actions do not bootstrap a vault when the redaction policy is unavailable", async () => {
  const plugin = await makePluginWithoutRedactionPolicy();
  const cases = [
    ["session-save", ["--topic", "No Policy", "--detail", "Do not write.", "--no-evidence"]],
    ["pr-checkpoint", ["--title", "No Policy"]],
    ["codebase-research", []],
  ];
  try {
    for (const [action, actionArgs] of cases) {
      const vaultPath = join(plugin.root, "vaults", action);
      const projectRoot = join(plugin.root, "projects", action);
      await mkdir(vaultPath, { recursive: true });
      await mkdir(projectRoot, { recursive: true });

      const run = runVaultOps(
        vaultPath,
        [action, ...actionArgs, "--project-root", projectRoot],
        {},
        plugin.scriptPath
      );

      assert.notEqual(run.result.status, 0, `${action} must fail when the bundled policy is missing`);
      assert.deepEqual(await readdir(vaultPath), [], `${action} must not bootstrap or write into the vault`);
    }
  } finally {
    await plugin.cleanup();
  }
});

test("pr-checkpoint writes a PR boundary note with branch metadata", async () => {
  const fixture = await makeFixture();
  const project = await makeProjectRepo();
  try {
    const run = runVaultOps(fixture.vaultPath, [
      "pr-checkpoint",
      "--title",
      "Add release checkpoint",
      "--project-root",
      project.root,
      "--check",
      "node --test passed",
      "--detail",
      "Ready to open a pull request after saving memory.",
    ]);
    assert.equal(run.result.status, 0);
    assert.equal(run.output.action, "pr-checkpoint");
    assert.equal(run.output.type, "pr-checkpoint");
    assert.equal(run.output.checkpoint.baseBranch, "main");
    assert.equal(run.output.checkpoint.headBranch, "feature/pr-checkpoint");
    assert.equal(run.output.checkpoint.changedFileCount, 1);
    const note = await readFile(join(fixture.vaultPath, run.output.relativePath), "utf8");
    assert.match(note, /^type: pr-checkpoint$/m);
    assert.match(note, /^tags: \[pr, checkpoint\]$/m);
    assert.match(note, /head: feature\/pr-checkpoint/);
    assert.match(note, /base: main/);
    assert.match(note, /node --test passed/);
    assert.match(note, /`src\/index\.js`/);
  } finally {
    await project.cleanup();
    await fixture.cleanup();
  }
});

test("pr-checkpoint includes uncommitted files in changed file metadata", async () => {
  const fixture = await makeFixture();
  const project = await makeProjectRepo();
  try {
    await writeFile(join(project.root, "src", "uncommitted.js"), "export const pending = true;\n", "utf8");
    await mkdir(join(project.root, ".codex"), { recursive: true });
    await writeFile(join(project.root, ".codex", "mnemo-vault.local.json"), "{\"local\":true}\n", "utf8");
    const run = runVaultOps(fixture.vaultPath, [
      "pr-checkpoint",
      "--title",
      "Add pending checkpoint",
      "--project-root",
      project.root,
      "--no-evidence",
    ]);
    assert.equal(run.result.status, 0);
    assert.equal(run.output.checkpoint.changedFileCount, 2);
    const note = await readFile(join(fixture.vaultPath, run.output.relativePath), "utf8");
    assert.match(note, /`src\/index\.js`/);
    assert.match(note, /`src\/uncommitted\.js`/);
    assert.doesNotMatch(note, /\.codex/);
  } finally {
    await project.cleanup();
    await fixture.cleanup();
  }
});

test("pr-checkpoint exits nonzero when no managed vault is resolved", async () => {
  const home = await mkdtemp(join(tmpdir(), "omob-pr-no-vault-home-"));
  try {
    const result = spawnSync(process.execPath, [scriptPath, "pr-checkpoint", "--title", "Missing vault"], {
      cwd: home,
      env: { ...process.env, HOME: home, PWD: home, OBSIDIAN_VAULT: "" },
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    const output = JSON.parse(result.stdout);
    assert.notEqual(output.status, "ok");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("codebase-research writes a refreshable markdown guide and JSON index", async () => {
  const fixture = await makeFixture();
  const project = await makeResearchProjectRepo();
  try {
    const run = runVaultOps(fixture.vaultPath, [
      "codebase-research",
      "--project-root",
      project.root,
      "--detail",
      "Manual architecture note: source lives in src and tests live in tests.",
    ]);
    assert.equal(run.result.status, 0);
    assert.equal(run.output.action, "codebase-research");
    assert.equal(run.output.schema, "mnemo-vault/codebase-research/v1");
    assert.equal(run.output.markdownPath, "Demo_Project/Project_context/codebase-deep-research.md");
    assert.equal(run.output.jsonPath, ".mnemo-vault/codebase-research.json");

    const research = JSON.parse(await readFile(join(fixture.vaultPath, ".mnemo-vault", "codebase-research.json"), "utf8"));
    assert.equal(research.summary.name, "demo-research");
    assert.equal(research.artifacts.markdownPath, "Demo_Project/Project_context/codebase-deep-research.md");
    assert.equal(research.artifacts.jsonPath, ".mnemo-vault/codebase-research.json");
    assert.equal(research.lastScannedCommit.length, 40);
    assert.ok(research.commands.some((entry) => entry.command === "npm run test"));
    assert.ok(research.tests.files.includes("tests/index.test.mjs"));
    assert.match(research.agentResearchNotes, /Manual architecture note/);

    const markdown = await readFile(join(fixture.vaultPath, "Demo_Project", "Project_context", "codebase-deep-research.md"), "utf8");
    assert.match(markdown, /type: codebase-research/);
    assert.match(markdown, /Managed by mnemo-vault codebase-research/);
    assert.match(markdown, /npm run test/);
    assert.match(markdown, /Manual architecture note/);

    const setupState = JSON.parse(await readFile(join(fixture.vaultPath, ".mnemo-vault", "setup-state.json"), "utf8"));
    assert.ok(setupState.managedArtifacts.some((entry) => entry.relativePath === ".mnemo-vault/codebase-research.json"));
    assert.ok(setupState.managedArtifacts.some((entry) => entry.relativePath === "Demo_Project/Project_context/codebase-deep-research.md"));
  } finally {
    await project.cleanup();
    await fixture.cleanup();
  }
});

test("session-save skips commit when the target path has pre-existing git state", async () => {
  const fixture = await makeFixture();
  try {
    spawnSync("git", ["-C", fixture.vaultPath, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.email", "test@example.com"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.name", "Test User"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "add", "."], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "commit", "-m", "init"], { encoding: "utf8" });
    const target = join(fixture.vaultPath, "작업기록", "세션기록", `${new Date().toISOString().slice(0, 10)}_release-plan.md`);
    await writeFile(target, "# Old note\n", "utf8");
    spawnSync("git", ["-C", fixture.vaultPath, "add", relative(fixture.vaultPath, target)], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "commit", "-m", "add old note"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "rm", relative(fixture.vaultPath, target)], { encoding: "utf8" });

    const run = runVaultOps(fixture.vaultPath, [
      "session-save",
      "--topic",
      "Release Plan",
      "--detail",
      "Updated release plan.",
    ]);
    assert.equal(run.result.status, 0);
    assert.match(run.output.relativePath, /release-plan_2\.md$/);
    assert.equal(run.output.git.committed, false);
    assert.match(run.output.git.reason, /pre-existing git changes make session-save ambiguous/);
  } finally {
    await fixture.cleanup();
  }
});

test("vault add also collision-suffixes when git has a staged delete on the target path", async () => {
  const fixture = await makeFixture();
  try {
    spawnSync("git", ["-C", fixture.vaultPath, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.email", "test@example.com"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.name", "Test User"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "add", "."], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "commit", "-m", "init"], { encoding: "utf8" });
    const target = join(fixture.vaultPath, "작업기록", "세션기록", `${new Date().toISOString().slice(0, 10)}_api-note.md`);
    await writeFile(target, "# API note\n", "utf8");
    spawnSync("git", ["-C", fixture.vaultPath, "add", relative(fixture.vaultPath, target)], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "commit", "-m", "add api note"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "rm", relative(fixture.vaultPath, target)], { encoding: "utf8" });

    const run = runVaultOps(fixture.vaultPath, [
      "vault",
      "add",
      "--title",
      "API Note",
      "--body",
      "New content",
      "--category",
      "세션기록",
    ]);
    assert.equal(run.result.status, 0);
    assert.match(run.output.relativePath, /api-note_2\.md$/);
    assert.equal(run.output.git.committed, false);
  } finally {
    await fixture.cleanup();
  }
});

test("session-save collision-suffixes when git has a staged rename away from the target path", async () => {
  const fixture = await makeFixture();
  try {
    spawnSync("git", ["-C", fixture.vaultPath, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.email", "test@example.com"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.name", "Test User"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "add", "."], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "commit", "-m", "init"], { encoding: "utf8" });
    const original = join(fixture.vaultPath, "작업기록", "세션기록", `${new Date().toISOString().slice(0, 10)}_release-plan.md`);
    await writeFile(original, "# Old note\n", "utf8");
    spawnSync("git", ["-C", fixture.vaultPath, "add", relative(fixture.vaultPath, original)], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "commit", "-m", "add old note"], { encoding: "utf8" });
    spawnSync(
      "git",
      ["-C", fixture.vaultPath, "mv", relative(fixture.vaultPath, original), `작업기록/세션기록/${new Date().toISOString().slice(0, 10)}_release-plan-archived.md`],
      { encoding: "utf8" }
    );

    const run = runVaultOps(fixture.vaultPath, [
      "session-save",
      "--topic",
      "Release Plan",
      "--detail",
      "New release plan.",
    ]);
    assert.equal(run.result.status, 0);
    assert.match(run.output.relativePath, /release-plan_2\.md$/);
    assert.equal(run.output.git.committed, false);
  } finally {
    await fixture.cleanup();
  }
});

test("vault add collision-suffixes when git has a staged rename away from the target path", async () => {
  const fixture = await makeFixture();
  try {
    spawnSync("git", ["-C", fixture.vaultPath, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.email", "test@example.com"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.name", "Test User"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "add", "."], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "commit", "-m", "init"], { encoding: "utf8" });
    const original = join(fixture.vaultPath, "작업기록", "세션기록", `${new Date().toISOString().slice(0, 10)}_api-note.md`);
    await writeFile(original, "# API note\n", "utf8");
    spawnSync("git", ["-C", fixture.vaultPath, "add", relative(fixture.vaultPath, original)], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "commit", "-m", "add api note"], { encoding: "utf8" });
    spawnSync(
      "git",
      ["-C", fixture.vaultPath, "mv", relative(fixture.vaultPath, original), `작업기록/세션기록/${new Date().toISOString().slice(0, 10)}_api-note-archived.md`],
      { encoding: "utf8" }
    );

    const run = runVaultOps(fixture.vaultPath, [
      "vault",
      "add",
      "--title",
      "API Note",
      "--body",
      "New content",
      "--category",
      "세션기록",
    ]);
    assert.equal(run.result.status, 0);
    assert.match(run.output.relativePath, /api-note_2\.md$/);
    assert.equal(run.output.git.committed, false);
  } finally {
    await fixture.cleanup();
  }
});

test("vault add rejects traversal outside the vault", async () => {
  const fixture = await makeFixture();
  try {
    const run = runVaultOps(fixture.vaultPath, [
      "vault",
      "add",
      "--title",
      "Bad Path",
      "--body",
      "Should fail",
      "--relative-dir",
      "../escape",
    ]);
    assert.equal(run.result.status, 1);
    assert.match(run.output.issues.join("\n"), /traversal|absolute/);
  } finally {
    await fixture.cleanup();
  }
});

test("vault add rejects reserved metadata paths", async () => {
  const fixture = await makeFixture();
  try {
    const run = runVaultOps(fixture.vaultPath, [
      "vault",
      "add",
      "--title",
      "Metadata Note",
      "--body",
      "Should fail",
      "--relative-dir",
      ".mnemo-vault",
    ]);
    assert.equal(run.result.status, 1);
    assert.match(run.output.issues.join("\n"), /reserved metadata paths/);
  } finally {
    await fixture.cleanup();
  }
});

test("vault organize plan suggests root markdown moves and apply moves them", async () => {
  const fixture = await makeFixture();
  try {
    await writeFile(join(fixture.vaultPath, "loose-note.md"), "# Loose\n", "utf8");
    let run = runVaultOps(fixture.vaultPath, ["vault", "organize-plan"]);
    assert.equal(run.result.status, 0);
    assert.equal(run.output.suggestions[0].to, "작업기록/세션기록/loose-note.md");

    run = runVaultOps(fixture.vaultPath, [
      "vault",
      "organize-apply",
      "--plan-token",
      run.output.planToken,
      "--move",
      "loose-note.md:작업기록/세션기록/loose-note.md",
    ]);
    assert.equal(run.result.status, 0);
    const moved = await readFile(join(fixture.vaultPath, "작업기록", "세션기록", "loose-note.md"), "utf8");
    assert.match(moved, /Loose/);
  } finally {
    await fixture.cleanup();
  }
});

test("vault organize apply rejects moves outside the current plan", async () => {
  const fixture = await makeFixture();
  try {
    const run = runVaultOps(fixture.vaultPath, [
      "vault",
      "organize-apply",
      "--plan-token",
      "bogus",
      "--move",
      ".mnemo-vault/setup-state.json:작업기록/세션기록/setup-state.json",
    ]);
    assert.equal(run.result.status, 1);
    assert.match(run.output.issues.join("\n"), /matching --plan-token|not part of the current organize plan/);
  } finally {
    await fixture.cleanup();
  }
});

test("vault organize apply requires a plan token from organize-plan", async () => {
  const fixture = await makeFixture();
  try {
    await writeFile(join(fixture.vaultPath, "loose-note.md"), "# Loose\n", "utf8");
    const run = runVaultOps(fixture.vaultPath, [
      "vault",
      "organize-apply",
      "--move",
      "loose-note.md:작업기록/세션기록/loose-note.md",
    ]);
    assert.equal(run.result.status, 1);
    assert.match(run.output.issues.join("\n"), /requires a matching --plan-token/);
  } finally {
    await fixture.cleanup();
  }
});

test("vault organize apply skips commit when pre-existing git changes exist", async () => {
  const fixture = await makeFixture();
  try {
    await writeFile(join(fixture.vaultPath, "loose-note.md"), "# Loose\n", "utf8");
    spawnSync("git", ["-C", fixture.vaultPath, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.email", "test@example.com"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.name", "Test User"], { encoding: "utf8" });
    await writeFile(join(fixture.vaultPath, "loose-note.md"), "# Loose changed\n", "utf8");
    const plan = runVaultOps(fixture.vaultPath, ["vault", "organize-plan"]);
    const run = runVaultOps(fixture.vaultPath, [
      "vault",
      "organize-apply",
      "--plan-token",
      plan.output.planToken,
      "--move",
      "loose-note.md:작업기록/세션기록/loose-note.md",
    ]);
    assert.equal(run.result.status, 0);
    assert.equal(run.output.git.committed, false);
    assert.match(run.output.git.reason, /pre-existing git changes/);
  } finally {
    await fixture.cleanup();
  }
});

test("vault organize apply commits cleanly for filenames with spaces", async () => {
  const fixture = await makeFixture();
  try {
    await writeFile(join(fixture.vaultPath, "loose note.md"), "# Loose note\n", "utf8");
    spawnSync("git", ["-C", fixture.vaultPath, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.email", "test@example.com"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "config", "user.name", "Test User"], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "add", "."], { encoding: "utf8" });
    spawnSync("git", ["-C", fixture.vaultPath, "commit", "-m", "init"], { encoding: "utf8" });

    const plan = runVaultOps(fixture.vaultPath, ["vault", "organize-plan"]);
    const run = runVaultOps(fixture.vaultPath, [
      "vault",
      "organize-apply",
      "--plan-token",
      plan.output.planToken,
      "--move",
      "loose note.md:작업기록/세션기록/loose note.md",
    ]);
    assert.equal(run.result.status, 0);
    assert.equal(run.output.git.committed, true);
  } finally {
    await fixture.cleanup();
  }
});

test("vault health-check reports missing managed artifacts", async () => {
  const fixture = await makeFixture();
  try {
    const statePath = join(fixture.vaultPath, ".mnemo-vault", "setup-state.json");
    const state = JSON.parse(await readFile(statePath, "utf8"));
    state.managedArtifacts.push({
      relativePath: "scripts/team-setup/README.md",
      kind: "file",
      planned: true,
      applied: true,
    });
    await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");

    const run = runVaultOps(fixture.vaultPath, ["vault", "health-check"]);
    assert.equal(run.result.status, 0);
    assert.deepEqual(run.output.missingManagedArtifacts, ["scripts/team-setup/README.md"]);
  } finally {
    await fixture.cleanup();
  }
});

test("vault health-check surfaces failed setup status", async () => {
  const fixture = await makeFixture();
  try {
    const statePath = join(fixture.vaultPath, ".mnemo-vault", "setup-state.json");
    const state = JSON.parse(await readFile(statePath, "utf8"));
    state.status = "failed";
    await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");

    const run = runVaultOps(fixture.vaultPath, ["vault", "health-check"]);
    assert.equal(run.result.status, 0);
    assert.equal(run.output.status, "needs-attention");
    assert.equal(run.output.setupStatus, "failed");
  } finally {
    await fixture.cleanup();
  }
});

test("session-save includes type field in frontmatter", async () => {
  const fixture = await makeFixture();
  try {
    const run = runVaultOps(fixture.vaultPath, [
      "session-save",
      "--topic",
      "Type Test",
      "--detail",
      "Testing type field.",
    ]);
    assert.equal(run.result.status, 0);
    assert.equal(run.output.type, "session-log");
    const notePath = join(fixture.vaultPath, run.output.relativePath);
    const note = await readFile(notePath, "utf8");
    assert.match(note, /^type: session-log$/m);
  } finally {
    await fixture.cleanup();
  }
});

test("session-save can immediately capture a durable decision", async () => {
  const fixture = await makeFixture();
  try {
    const run = runVaultOps(fixture.vaultPath, [
      "session-save",
      "--topic",
      "Decision Capture",
      "--detail",
      "Decided to save important decisions immediately instead of waiting for session end.",
      "--category",
      "의사결정",
      "--type",
      "decision",
      "--decision",
      "Capture durable decisions as they happen.",
      "--no-evidence",
    ]);
    assert.equal(run.result.status, 0);
    assert.equal(run.output.type, "decision");
    assert.match(run.output.relativePath, /^작업기록\/의사결정\/.*decision-capture.*\.md$/);
    const note = await readFile(join(fixture.vaultPath, run.output.relativePath), "utf8");
    assert.match(note, /^type: decision$/m);
    assert.match(note, /^category: 의사결정$/m);
    assert.match(note, /Capture durable decisions as they happen/);
  } finally {
    await fixture.cleanup();
  }
});

test("session-save redacts secrets before writing note", async () => {
  const fixture = await makeFixture();
  try {
    const run = runVaultOps(fixture.vaultPath, [
      "session-save",
      "--topic",
      "Secret Test",
      "--detail",
      "OpenAI key sk-1234567890abcdefghijklmnopqrstuv should not persist.",
      "--no-evidence",
    ]);
    assert.equal(run.result.status, 0);
    assert.equal(run.output.redaction.redactedCount, 1);
    const notePath = join(fixture.vaultPath, run.output.relativePath);
    const note = await readFile(notePath, "utf8");
    assert.match(note, /<REDACTED:openai-key>/);
    assert.doesNotMatch(note, /sk-1234567890abcdefghijklmnopqrstuv/);
    assert.match(note, /^redacted_count: 1$/m);
  } finally {
    await fixture.cleanup();
  }
});

test("session-save includes services and related_docs when provided", async () => {
  const fixture = await makeFixture();
  try {
    const run = runVaultOps(fixture.vaultPath, [
      "session-save",
      "--topic",
      "Service Test",
      "--detail",
      "Testing services.",
      "--service",
      "editor",
      "--service",
      "api",
      "--related-doc",
      "작업기록/의사결정/2026-04-24_arch-decision.md",
    ]);
    assert.equal(run.result.status, 0);
    const notePath = join(fixture.vaultPath, run.output.relativePath);
    const note = await readFile(notePath, "utf8");
    assert.match(note, /^services: \[editor, api\]$/m);
    assert.match(note, /^related_docs: \[작업기록\/의사결정\/2026-04-24_arch-decision\.md\]$/m);
  } finally {
    await fixture.cleanup();
  }
});

test("session-save generates wikilinks in 관련 문서 section", async () => {
  const fixture = await makeFixture();
  try {
    const run = runVaultOps(fixture.vaultPath, [
      "session-save",
      "--topic",
      "Wiki Test",
      "--detail",
      "Testing wikilinks.",
      "--related-doc",
      "작업기록/의사결정/2026-04-24_arch-decision.md",
    ]);
    assert.equal(run.result.status, 0);
    const notePath = join(fixture.vaultPath, run.output.relativePath);
    const note = await readFile(notePath, "utf8");
    assert.match(note, /\[\[2026-04-24_arch-decision\]\]/);
    assert.match(note, /## 관련 문서/);
  } finally {
    await fixture.cleanup();
  }
});

test("session-save auto-discovers related documents", async () => {
  const fixture = await makeFixture();
  try {
    await writeFile(
      join(fixture.vaultPath, "작업기록", "세션기록", "2026-04-20_oauth-setup.md"),
      "# OAuth Setup\nDetails about OAuth token flow implementation\n",
      "utf8"
    );
    const run = runVaultOps(fixture.vaultPath, [
      "session-save",
      "--topic",
      "OAuth token refresh",
      "--detail",
      "Adding token refresh logic.",
    ]);
    assert.equal(run.result.status, 0);
    const notePath = join(fixture.vaultPath, run.output.relativePath);
    const note = await readFile(notePath, "utf8");
    assert.match(note, /\[\[2026-04-20_oauth-setup\]\]/);
  } finally {
    await fixture.cleanup();
  }
});

test("recall returns type field when present in frontmatter", async () => {
  const fixture = await makeFixture();
  try {
    await writeFile(
      join(fixture.vaultPath, "작업기록", "의사결정", "2026-04-20_use-react.md"),
      "---\ntype: decision\ndate: 2026-04-20\n---\n# Use React\nDecision to use React\n",
      "utf8"
    );
    const run = runVaultOps(fixture.vaultPath, ["recall", "--query", "React"]);
    assert.equal(run.result.status, 0);
    const found = run.output.results.find((r) => r.path.includes("use-react"));
    assert.ok(found, "should find the decision note");
    assert.equal(found.type, "decision");
  } finally {
    await fixture.cleanup();
  }
});

test("recall works with old notes that lack type field", async () => {
  const fixture = await makeFixture();
  try {
    await writeFile(
      join(fixture.vaultPath, "작업기록", "세션기록", "2026-04-19_old-note.md"),
      "---\ndate: 2026-04-19\n---\n# Old Note\nLegacy note without type field\n",
      "utf8"
    );
    const run = runVaultOps(fixture.vaultPath, ["recall", "--query", "Legacy"]);
    assert.equal(run.result.status, 0);
    const found = run.output.results.find((r) => r.path.includes("old-note"));
    assert.ok(found, "should find old-format note");
    assert.equal(found.type, null);
  } finally {
    await fixture.cleanup();
  }
});
