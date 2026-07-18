import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  RedactionPolicyError,
  loadRedactorFromFile,
  redactJsonValue,
} from "../scripts/redaction.mjs";

const pluginPath = join(dirname(fileURLToPath(import.meta.url)), "..");

async function withRules(contents, run) {
  const root = await mkdtemp(join(tmpdir(), "mnemo-redaction-test-"));
  const rulesPath = join(root, "rules.json");
  try {
    await writeFile(rulesPath, contents, "utf8");
    await run(rulesPath);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function validPolicy(overrides = {}) {
  return JSON.stringify({
    schema: "mnemo-vault/redaction-rules/v1",
    rules: [
      {
        id: "test-secret",
        pattern: "secret-[a-z]+",
        mask: "<REDACTED:test>",
        confidence: 0.99,
        auto_apply: true,
        category: "credential",
      },
    ],
    ...overrides,
  });
}

test("loads a valid policy and preserves redaction summary compatibility", async () => {
  await withRules(validPolicy(), async (rulesPath) => {
    const redactor = await loadRedactorFromFile(rulesPath);

    assert.equal(redactor.apply("keep secret-token"), "keep <REDACTED:test>");
    assert.deepEqual(redactor.summary(), {
      rulesPath,
      warning: "",
      redactedCount: 1,
      redactedCategories: ["credential"],
      redactionSkipped: 0,
      appliedRules: [{ ruleId: "test-secret", count: 1 }],
    });
  });
});

test("loads the installed plugin's bundled policy from an unrelated cwd", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-redaction-installed-"));
  const previousCwd = process.cwd();
  try {
    const installedPluginPath = join(root, "installed", "mnemo-vault");
    const unrelatedCwd = join(root, "unrelated-cwd");
    await cp(pluginPath, installedPluginPath, { recursive: true });
    await mkdir(unrelatedCwd, { recursive: true });
    process.chdir(unrelatedCwd);

    const installedModuleUrl = pathToFileURL(join(installedPluginPath, "scripts", "redaction.mjs")).href;
    const { loadBundledRedactor: loadInstalledBundledRedactor } = await import(`${installedModuleUrl}?installed-test=${Date.now()}`);
    const redactor = await loadInstalledBundledRedactor();

    assert.match(redactor.summary().rulesPath, /installed\/mnemo-vault\/config\/redaction-rules\.json$/);
    assert.match(redactor.apply("token sk-abcdefghijklmnopqrstuvwxyz123456"), /<REDACTED:openai-key>/);
  } finally {
    process.chdir(previousCwd);
    await rm(root, { recursive: true, force: true });
  }
});

test("redacts string leaves in nested arrays and plain objects", async () => {
  await withRules(validPolicy(), async (rulesPath) => {
    const redactor = await loadRedactorFromFile(rulesPath);
    const input = {
      message: "secret-one",
      metadata: ["safe", { nested: "secret-two" }, 42, true, null],
    };

    assert.deepEqual(redactJsonValue(redactor, input), {
      message: "<REDACTED:test>",
      metadata: ["safe", { nested: "<REDACTED:test>" }, 42, true, null],
    });
  });
});

test("fails closed when the policy file is missing", async () => {
  await assert.rejects(
    loadRedactorFromFile(join(tmpdir(), "mnemo-redaction-missing-policy.json")),
    RedactionPolicyError
  );
});

test("fails closed when policy JSON is malformed", async () => {
  await withRules("{not-json", async (rulesPath) => {
    await assert.rejects(loadRedactorFromFile(rulesPath), RedactionPolicyError);
  });
});

test("fails closed when policy schema or rules are invalid", async () => {
  await withRules(validPolicy({ schema: "other/schema" }), async (rulesPath) => {
    await assert.rejects(loadRedactorFromFile(rulesPath), RedactionPolicyError);
  });
  await withRules(validPolicy({ rules: [{ id: "missing-pattern" }] }), async (rulesPath) => {
    await assert.rejects(loadRedactorFromFile(rulesPath), RedactionPolicyError);
  });
});

test("fails closed when any policy rule has an invalid regular expression", async () => {
  await withRules(validPolicy({ rules: [{
    id: "broken-regex",
    pattern: "[",
    mask: "<REDACTED>",
    confidence: 1,
    auto_apply: true,
    category: "credential",
  }] }), async (rulesPath) => {
    await assert.rejects(loadRedactorFromFile(rulesPath), RedactionPolicyError);
  });
});
