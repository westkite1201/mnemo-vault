import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  CODEX_CONFIG_CREATED_BY,
  CODEX_CONFIG_SCHEMA,
  CODEX_HOOKS_POINTER_CREATED_BY,
  CODEX_HOOKS_POINTER_SCHEMA,
  SETUP_STATE_SCHEMA,
  codexConfigPath,
  normalizeVaultRelativePath,
  resolveSafeVaultTarget,
  validatePlannedVaultTarget,
  resolveVault,
  writeJsonAtomic,
} from "../scripts/vault-core.mjs";

async function makeFixture() {
  const root = await mkdtemp(join(tmpdir(), "omob-core-test-"));
  const home = join(root, "home");
  await mkdir(home, { recursive: true });
  return {
    root,
    home,
    cleanup: async () => rm(root, { recursive: true, force: true }),
  };
}

test("normalizeVaultRelativePath rejects traversal and absolute paths", () => {
  assert.throws(() => normalizeVaultRelativePath("../escape"), /traversal/);
  assert.throws(() => normalizeVaultRelativePath("/absolute"), /absolute/);
  assert.throws(() => normalizeVaultRelativePath("bad\0path"), /NUL/);
  assert.equal(normalizeVaultRelativePath("작업기록/세션기록"), "작업기록/세션기록");
});

test("resolveSafeVaultTarget rejects symlink parent escape", async () => {
  const fixture = await makeFixture();
  try {
    const vaultRoot = join(fixture.root, "vault");
    const outside = join(fixture.root, "outside");
    await mkdir(vaultRoot, { recursive: true });
    await mkdir(outside, { recursive: true });
    await symlink(outside, join(vaultRoot, "linked"));
    await assert.rejects(
      () => resolveSafeVaultTarget(vaultRoot, "linked/escape.md"),
      /escapes vault/
    );
  } finally {
    await fixture.cleanup();
  }
});

test("validatePlannedVaultTarget rejects missing-path symlink escape before writes", async () => {
  const fixture = await makeFixture();
  try {
    const vaultRoot = join(fixture.root, "vault");
    const outside = join(fixture.root, "outside");
    await mkdir(vaultRoot, { recursive: true });
    await mkdir(outside, { recursive: true });
    await symlink(outside, join(vaultRoot, "linked"));
    await assert.rejects(
      () => validatePlannedVaultTarget(vaultRoot, "linked/new-folder/file.md"),
      /escapes vault/
    );
  } finally {
    await fixture.cleanup();
  }
});

test("resolveVault uses approved config pointer and rejects realpath mismatch", async () => {
  const fixture = await makeFixture();
  try {
    const vaultRoot = join(fixture.root, "vault");
    const stateDir = join(vaultRoot, ".mnemo-vault");
    await mkdir(stateDir, { recursive: true });
    const vaultRealPath = await realpath(vaultRoot);
    await writeJsonAtomic(join(stateDir, "setup-state.json"), {
      schema: SETUP_STATE_SCHEMA,
      status: "complete",
      vaultPath: vaultRoot,
      vaultRealPath,
    });
    await writeJsonAtomic(codexConfigPath(fixture.home), {
      schema: CODEX_CONFIG_SCHEMA,
      createdBy: CODEX_CONFIG_CREATED_BY,
      vaultPath: vaultRoot,
      approvedAt: new Date().toISOString(),
    });

    const resolved = await resolveVault({ env: {}, home: fixture.home, cwd: fixture.root });
    assert.equal(resolved.ok, true);
    assert.equal(resolved.source, "codexConfigPointer");

    await writeJsonAtomic(join(stateDir, "setup-state.json"), {
      schema: SETUP_STATE_SCHEMA,
      status: "complete",
      vaultPath: vaultRoot,
      vaultRealPath: join(fixture.root, "different"),
    });
    const mismatch = await resolveVault({ env: {}, home: fixture.home, cwd: fixture.root });
    assert.equal(mismatch.ok, false);
    assert.match(mismatch.issues.join("\n"), /vaultRealPath/);
  } finally {
    await fixture.cleanup();
  }
});

test("resolveVault prefers explicit env over project-local Codex pointer", async () => {
  const fixture = await makeFixture();
  try {
    const repoRoot = join(fixture.root, "repo");
    const repoSubdir = join(repoRoot, "src");
    const projectVault = join(fixture.root, "project-vault");
    const envVault = join(fixture.root, "env-vault");
    await mkdir(repoSubdir, { recursive: true });
    await mkdir(join(repoRoot, ".codex"), { recursive: true });
    await mkdir(join(projectVault, ".mnemo-vault"), { recursive: true });
    await mkdir(join(envVault, ".mnemo-vault"), { recursive: true });
    const projectVaultRealPath = await realpath(projectVault);
    const envVaultRealPath = await realpath(envVault);
    await writeJsonAtomic(join(projectVault, ".mnemo-vault", "setup-state.json"), {
      schema: SETUP_STATE_SCHEMA,
      status: "complete",
      vaultPath: projectVault,
      vaultRealPath: projectVaultRealPath,
    });
    await writeJsonAtomic(join(envVault, ".mnemo-vault", "setup-state.json"), {
      schema: SETUP_STATE_SCHEMA,
      status: "complete",
      vaultPath: envVault,
      vaultRealPath: envVaultRealPath,
    });
    await writeJsonAtomic(join(repoRoot, ".codex", "mnemo-vault.local.json"), {
      schema: CODEX_HOOKS_POINTER_SCHEMA,
      createdBy: CODEX_HOOKS_POINTER_CREATED_BY,
      scope: "repo-local",
      vaultPath: projectVault,
      vaultRealPath: projectVaultRealPath,
      approvedAt: new Date().toISOString(),
    });

    const resolved = await resolveVault({
      env: { OBSIDIAN_VAULT: envVault },
      home: fixture.home,
      cwd: repoSubdir,
    });
    assert.equal(resolved.ok, true);
    assert.equal(resolved.source, "env");
    assert.equal(resolved.vaultRealPath, envVaultRealPath);
  } finally {
    await fixture.cleanup();
  }
});

test("resolveVault auto-attaches current git repo from global default vault", async () => {
  const fixture = await makeFixture();
  try {
    const sharedVault = join(fixture.root, "SecondBrain");
    const projectPath = join(sharedVault, "Projects", "mnemo-vault");
    const repoRoot = join(fixture.root, "conductor", "workspaces", "mnemo-vault", "apia-v1");
    await mkdir(join(projectPath, ".mnemo-vault"), { recursive: true });
    await mkdir(repoRoot, { recursive: true });
    spawnSync("git", ["-C", repoRoot, "-c", "init.defaultBranch=master", "init"], { encoding: "utf8" });
    spawnSync("git", ["-C", repoRoot, "remote", "add", "origin", "https://github.com/westkite1201/mnemo-vault.git"], { encoding: "utf8" });

    const sharedVaultRealPath = await realpath(sharedVault);
    const projectRealPath = await realpath(projectPath);
    await writeJsonAtomic(join(projectPath, ".mnemo-vault", "setup-state.json"), {
      schema: SETUP_STATE_SCHEMA,
      status: "complete",
      projectName: "mnemo-vault",
      vaultPath: projectPath,
      vaultRealPath: projectRealPath,
      vaultRootPath: sharedVault,
      vaultRootRealPath: sharedVaultRealPath,
      projectRelativePath: "Projects/mnemo-vault",
    });
    await writeJsonAtomic(codexConfigPath(fixture.home), {
      schema: CODEX_CONFIG_SCHEMA,
      createdBy: CODEX_CONFIG_CREATED_BY,
      defaultVaultPath: sharedVault,
      defaultVaultRealPath: sharedVaultRealPath,
      vaultPath: sharedVault,
      vaultRealPath: sharedVaultRealPath,
      projectPath,
      projectRealPath,
      projectRelativePath: "Projects/mnemo-vault",
      setupStatePath: join(projectPath, ".mnemo-vault", "setup-state.json"),
      approvedAt: new Date().toISOString(),
    });

    const resolved = await resolveVault({ env: {}, home: fixture.home, cwd: repoRoot });
    assert.equal(resolved.ok, true);
    assert.equal(resolved.source, "codexConfigAutoProject");
    assert.equal(resolved.vaultRootRealPath, sharedVaultRealPath);
    assert.equal(resolved.vaultRealPath, projectRealPath);
    assert.equal(resolved.projectRelativePath, "Projects/mnemo-vault");
  } finally {
    await fixture.cleanup();
  }
});

test("resolveVault can auto-create inferred project when the default vault has multiple projects", async () => {
  const fixture = await makeFixture();
  try {
    const sharedVault = join(fixture.root, "SecondBrain");
    const repoRoot = join(fixture.root, "workspaces", "TrendRank");
    await mkdir(repoRoot, { recursive: true });
    await mkdir(join(sharedVault, "Projects"), { recursive: true });
    spawnSync("git", ["-C", repoRoot, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });

    const sharedVaultRealPath = await realpath(sharedVault);
    for (const projectName of ["ExistingOne", "ExistingTwo"]) {
      const projectPath = join(sharedVault, "Projects", projectName);
      await mkdir(join(projectPath, ".mnemo-vault"), { recursive: true });
      const projectRealPath = await realpath(projectPath);
      await writeJsonAtomic(join(projectPath, ".mnemo-vault", "setup-state.json"), {
        schema: SETUP_STATE_SCHEMA,
        status: "complete",
        projectName,
        vaultPath: projectPath,
        vaultRealPath: projectRealPath,
        vaultRootPath: sharedVault,
        vaultRootRealPath: sharedVaultRealPath,
        projectRelativePath: `Projects/${projectName}`,
      });
    }
    await writeJsonAtomic(codexConfigPath(fixture.home), {
      schema: CODEX_CONFIG_SCHEMA,
      createdBy: CODEX_CONFIG_CREATED_BY,
      defaultVaultPath: sharedVault,
      defaultVaultRealPath: sharedVaultRealPath,
      vaultPath: sharedVault,
      vaultRealPath: sharedVaultRealPath,
      approvedAt: new Date().toISOString(),
    });

    const unresolved = await resolveVault({ env: {}, home: fixture.home, cwd: repoRoot });
    assert.equal(unresolved.ok, false);
    assert.match(unresolved.issues.join("\n"), /multiple mnemo-vault projects found/);

    const resolved = await resolveVault({ env: {}, home: fixture.home, cwd: repoRoot, autoCreateProject: true });
    assert.equal(resolved.ok, true);
    assert.equal(resolved.source, "codexConfigAutoProject");
    assert.equal(resolved.projectRelativePath, "Projects/TrendRank");
    assert.equal(resolved.setupState.status, "complete");
    assert.equal(resolved.setupState.autoProject.createdBy, "mnemo-vault-resolver");

    const state = JSON.parse(await readFile(join(sharedVault, "Projects", "TrendRank", ".mnemo-vault", "setup-state.json"), "utf8"));
    assert.equal(state.projectName, "TrendRank");
    assert.equal(state.vaultRootRealPath, sharedVaultRealPath);
    assert.match(await readFile(join(sharedVault, "Projects", "TrendRank", "프로젝트 개요.md"), "utf8"), /TrendRank/);
  } finally {
    await fixture.cleanup();
  }
});
