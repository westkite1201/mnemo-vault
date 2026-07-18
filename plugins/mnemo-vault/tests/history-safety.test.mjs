import test from "node:test";
import assert from "node:assert/strict";
import { access, cp, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

import { resolveCompleteManagedVault } from "../scripts/history-vault-guard.mjs";

const pluginPath = join(process.cwd(), "plugins", "mnemo-vault");
const transcriptPreextractPath = join(pluginPath, "scripts", "transcript-preextract.mjs");
const codexHistoryPath = join(pluginPath, "scripts", "codex-history.mjs");

async function makeManagedVault(status = "complete") {
  const root = await mkdtemp(join(tmpdir(), "mnemo-history-safety-"));
  const vaultPath = join(root, "vault");
  await mkdir(join(vaultPath, ".mnemo-vault"), { recursive: true });
  const vaultRealPath = await realpath(vaultPath);
  await writeFile(
    join(vaultPath, ".mnemo-vault", "setup-state.json"),
    `${JSON.stringify({
      schema: "mnemo-vault/setup-state/v1",
      status,
      vaultPath,
      vaultRealPath,
      createdAt: "2026-07-18T00:00:00.000Z",
      updatedAt: "2026-07-18T00:00:00.000Z",
    })}\n`,
    "utf8"
  );
  return {
    root,
    vaultPath,
    cleanup: async () => rm(root, { recursive: true, force: true }),
  };
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function writeNestedCodexRollout(codexHome, message) {
  const sessionsPath = join(codexHome, "sessions", "2026", "07", "18");
  await mkdir(sessionsPath, { recursive: true });
  const rolloutPath = join(sessionsPath, "rollout-2026-07-18T10-00-00-history-safety.jsonl");
  const lines = [
    { type: "session_meta", payload: { cwd: "/workspace/history-safety" } },
    {
      type: "response_item",
      payload: {
        role: "user",
        content: [{ type: "input_text", text: message }],
      },
    },
    {
      type: "response_item",
      payload: {
        role: "assistant",
        content: [{ type: "output_text", text: "x".repeat(1200) }],
      },
    },
  ];
  await writeFile(rolloutPath, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`, "utf8");
  return rolloutPath;
}

function runCli(scriptPath, args) {
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: process.cwd(),
    env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" },
    encoding: "utf8",
  });
  return {
    result,
    output: result.stdout ? JSON.parse(result.stdout) : null,
  };
}

async function makePluginWithoutRedactionPolicy() {
  const root = await mkdtemp(join(tmpdir(), "mnemo-history-no-policy-"));
  const installedPluginPath = join(root, "installed", "mnemo-vault");
  await cp(pluginPath, installedPluginPath, { recursive: true });
  await rm(join(installedPluginPath, "config", "redaction-rules.json"));
  return {
    root,
    transcriptPreextractPath: join(installedPluginPath, "scripts", "transcript-preextract.mjs"),
    codexHistoryPath: join(installedPluginPath, "scripts", "codex-history.mjs"),
    cleanup: async () => rm(root, { recursive: true, force: true }),
  };
}

test("managed history guard permits only a complete resolver-owned vault", async () => {
  const fixture = await makeManagedVault();
  try {
    const resolved = await resolveCompleteManagedVault({
      requestedVault: fixture.vaultPath,
      cwd: fixture.root,
      env: {},
    });

    assert.equal(resolved.vaultPath, fixture.vaultPath);
    assert.equal(resolved.setupState.status, "complete");
  } finally {
    await fixture.cleanup();
  }
});

test("managed history guard rejects missing and incomplete vaults", async () => {
  const fixture = await makeManagedVault("incomplete");
  try {
    await assert.rejects(
      resolveCompleteManagedVault({
        requestedVault: fixture.vaultPath,
        cwd: fixture.root,
        env: {},
      }),
      /setup-state status complete/
    );
    await assert.rejects(
      resolveCompleteManagedVault({
        requestedVault: join(fixture.root, "missing"),
        cwd: fixture.root,
        env: {},
      }),
      /vault path does not exist/
    );
  } finally {
    await fixture.cleanup();
  }
});

test("history persistence rejects unmanaged, incomplete, and missing vaults before writes", async () => {
  const incomplete = await makeManagedVault("incomplete");
  const unmanagedPath = join(incomplete.root, "unmanaged");
  const codexHome = join(incomplete.root, "codex-home");
  await mkdir(unmanagedPath, { recursive: true });
  await writeNestedCodexRollout(codexHome, "Persist sk-1234567890abcdefghijklmnopqrstuv only after setup.");

  try {
    for (const vaultPath of [unmanagedPath, incomplete.vaultPath]) {
      const preextract = runCli(transcriptPreextractPath, [
        "scan",
        "--vault",
        vaultPath,
        "--source",
        "codex",
        "--codex-home",
        codexHome,
      ]);
      assert.notEqual(preextract.result.status, 0);
      assert.match(preextract.output.issues[0], /managed vault|setup-state status complete/);
      assert.equal(await exists(join(vaultPath, ".mnemo-vault", "session-catalog.json")), false);

      const restore = runCli(codexHistoryPath, [
        "restore",
        "--vault",
        vaultPath,
        "--codex-home",
        codexHome,
      ]);
      assert.notEqual(restore.result.status, 0);
      assert.match(restore.output.issues[0], /managed vault|setup-state status complete/);
      assert.equal(await exists(join(vaultPath, "작업기록", "세션기록")), false);
    }

    const missingPath = join(incomplete.root, "missing");
    const missing = runCli(transcriptPreextractPath, [
      "scan",
      "--vault",
      missingPath,
      "--source",
      "codex",
      "--codex-home",
      codexHome,
    ]);
    assert.notEqual(missing.result.status, 0);
    assert.match(missing.output.issues[0], /vault path does not exist/);
    assert.equal(await exists(join(missingPath, ".mnemo-vault", "session-catalog.json")), false);
  } finally {
    await incomplete.cleanup();
  }
});

test("history catalog and restored notes redact nested Codex transcript secrets", async () => {
  const fixture = await makeManagedVault();
  const codexHome = join(fixture.root, "codex-home");
  const secret = "sk-1234567890abcdefghijklmnopqrstuv";
  await writeNestedCodexRollout(codexHome, `Please persist this secret safely: ${secret}. ${"context ".repeat(140)}`);

  try {
    const preextract = runCli(transcriptPreextractPath, [
      "scan",
      "--vault",
      fixture.vaultPath,
      "--source",
      "codex",
      "--codex-home",
      codexHome,
    ]);
    assert.equal(preextract.result.status, 0, preextract.result.stderr || preextract.result.stdout);
    assert.ok(preextract.output.redaction.redactedCount >= 1);

    const catalogText = await readFile(join(fixture.vaultPath, ".mnemo-vault", "session-catalog.json"), "utf8");
    assert.doesNotMatch(catalogText, new RegExp(secret));
    assert.match(catalogText, /<REDACTED:openai-key>/);

    const restore = runCli(codexHistoryPath, [
      "restore",
      "--vault",
      fixture.vaultPath,
      "--codex-home",
      codexHome,
      "--update-catalog",
    ]);
    assert.equal(restore.result.status, 0, restore.result.stderr || restore.result.stdout);
    assert.equal(restore.output.restored, 1);
    assert.equal(restore.output.redaction.warning, "");

    const noteText = await readFile(join(fixture.vaultPath, restore.output.generatedFiles[0]), "utf8");
    assert.doesNotMatch(noteText, new RegExp(secret));
    assert.match(noteText, /<REDACTED:openai-key>/);
  } finally {
    await fixture.cleanup();
  }
});

test("history persistence writes nothing when an installed plugin lacks its redaction policy", async () => {
  const plugin = await makePluginWithoutRedactionPolicy();
  const fixture = await makeManagedVault();
  const codexHome = join(fixture.root, "codex-home");
  await writeNestedCodexRollout(codexHome, `No policy sk-1234567890abcdefghijklmnopqrstuv. ${"context ".repeat(140)}`);

  try {
    const preextract = runCli(plugin.transcriptPreextractPath, [
      "scan",
      "--vault",
      fixture.vaultPath,
      "--source",
      "codex",
      "--codex-home",
      codexHome,
    ]);
    assert.notEqual(preextract.result.status, 0);
    assert.match(preextract.output.issues[0], /redaction policy/);
    assert.equal(await exists(join(fixture.vaultPath, ".mnemo-vault", "session-catalog.json")), false);

    const restore = runCli(plugin.codexHistoryPath, [
      "restore",
      "--vault",
      fixture.vaultPath,
      "--codex-home",
      codexHome,
    ]);
    assert.notEqual(restore.result.status, 0);
    assert.match(restore.output.issues[0], /redaction policy/);
    assert.equal(await exists(join(fixture.vaultPath, "작업기록", "세션기록")), false);
  } finally {
    await fixture.cleanup();
    await plugin.cleanup();
  }
});
