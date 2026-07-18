# P0 Runtime and Persistence Safety Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make installed mnemo-vault helpers independent of the caller's working directory and prevent setup/history operations from persisting unredacted or unmanaged-vault data.

**Architecture:** Codex skills resolve helpers from their installed plugin root. A new `redaction.mjs` owns bundled policy loading and deep value redaction; `vault-ops`, transcript cataloging, and history restore use it instead of separate fail-open implementations. A small restore guard resolves only a complete managed vault before any history-related write. Claude setup becomes an approval UI over `setup-vault.mjs`, the sole setup mutator.

**Tech Stack:** Node.js ESM, `node:test`, Node filesystem APIs, Markdown command/skill documents.

---

### Task 1: Lock down installed-plugin invocation and setup-command contracts

**Files:**
- Create: `plugins/mnemo-vault/tests/plugin-contract.test.mjs`
- Modify: `plugins/mnemo-vault/skills/mnemo-vault-setup/SKILL.md`
- Modify: `plugins/mnemo-vault/skills/mnemo-vault-recall/SKILL.md`
- Modify: `plugins/mnemo-vault/skills/mnemo-vault-session-save/SKILL.md`
- Modify: `plugins/mnemo-vault/skills/mnemo-vault-decision-capture/SKILL.md`
- Modify: `plugins/mnemo-vault/skills/mnemo-vault-pr-checkpoint/SKILL.md`
- Modify: `plugins/mnemo-vault/skills/mnemo-vault-codebase-research/SKILL.md`
- Modify: `plugins/mnemo-vault/skills/mnemo-vault-restore-history/SKILL.md`
- Modify: `plugins/mnemo-vault/skills/mnemo-vault-vault-manager/SKILL.md`
- Modify: `commands/setup.md`

- [ ] **Step 1: Write failing tests for the plugin-root and Claude setup contracts**

Create `plugin-contract.test.mjs` with a temporary copy of the plugin and a
static contract check for all eight skills and the Claude command.

```js
import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const repoRoot = process.cwd();
const sourcePlugin = join(repoRoot, "plugins", "mnemo-vault");
const skillDir = join(sourcePlugin, "skills");
const skillFiles = [
  "mnemo-vault-setup/SKILL.md", "mnemo-vault-recall/SKILL.md",
  "mnemo-vault-session-save/SKILL.md", "mnemo-vault-decision-capture/SKILL.md",
  "mnemo-vault-pr-checkpoint/SKILL.md", "mnemo-vault-codebase-research/SKILL.md",
  "mnemo-vault-restore-history/SKILL.md", "mnemo-vault-vault-manager/SKILL.md",
];

test("installed plugin helper works from an unrelated cwd", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-plugin-contract-"));
  try {
    const installed = join(root, "installed", "mnemo-vault");
    const cwd = join(root, "unrelated-cwd");
    const vault = join(root, "vault");
    await cp(sourcePlugin, installed, { recursive: true });
    await mkdir(join(vault, ".mnemo-vault"), { recursive: true });
    const vaultRealPath = await realpath(vault);
    await writeFile(join(vault, ".mnemo-vault", "setup-state.json"), JSON.stringify({
      schema: "mnemo-vault/setup-state/v1", status: "complete", vaultPath: vault, vaultRealPath,
    }));
    await mkdir(cwd, { recursive: true });
    const run = spawnSync(process.execPath, [join(installed, "scripts", "vault-ops.mjs"), "recall", "--query", "none"], {
      cwd, env: { ...process.env, OBSIDIAN_VAULT: vault }, encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("skills use an explicit installed plugin root instead of cwd-relative scripts", async () => {
  for (const relativeSkill of skillFiles) {
    const text = await readFile(join(skillDir, relativeSkill), "utf8");
    assert.doesNotMatch(text, /node\s+scripts\//);
    assert.match(text, /MNEMO_VAULT_PLUGIN_ROOT\/scripts\//);
  }
});

test("Claude setup delegates mutation to setup-vault", async () => {
  const text = await readFile(join(repoRoot, "commands", "setup.md"), "utf8");
  assert.match(text, /setup-vault\.mjs dry-run/);
  assert.match(text, /setup-vault\.mjs (apply|attach)/);
  assert.doesNotMatch(text, /mkdir -p "\$VAULT"/);
  assert.doesNotMatch(text, /git init -b main/);
  assert.doesNotMatch(text, /\[Environment\]::SetEnvironmentVariable/);
});
```

- [ ] **Step 2: Run the contract test and confirm the expected red failure**

Run: `node --test plugins/mnemo-vault/tests/plugin-contract.test.mjs`

Expected: FAIL because the skills still contain `node scripts/...` and
`commands/setup.md` still contains direct construction commands.

- [ ] **Step 3: Make installed plugin location explicit in every Codex skill**

At the start of each affected helper section, add this exact contract and
rewrite every helper invocation to use it:

~~~markdown
Set `MNEMO_VAULT_PLUGIN_ROOT` to the absolute directory whose `skills/`
child contains this `SKILL.md`. Resolve it from this installed skill resource,
not from the current working directory. Then call only bundled helpers:

```bash
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" recall --query "<query>"
```
~~~

Use the appropriate existing helper filename after
`$MNEMO_VAULT_PLUGIN_ROOT/scripts/` for setup, preflight, hooks, history
catalog, history restore, or vault operations. Do not leave any
`node scripts/` invocation in the eight files.

- [ ] **Step 4: Replace Claude setup's direct construction phases with a helper-only adapter**

Change the `allowed-tools` frontmatter in `commands/setup.md` to
`Bash, Read, AskUserQuestion`; remove direct filesystem/Git/shell-profile
instructions from Phase 0.5 and Phases 3–5. Keep the app preflight, privacy
disclosure, project-analysis, and confirmation UX, but replace all mutation
instructions with this single execution flow:

```markdown
Set `MNEMO_VAULT_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault"`.

1. Run `node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/obsidian-app-preflight.mjs" check`.
2. Gather vault root, project name, domains, description, and optional flags.
3. Run `node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" dry-run --preflight-json "$PREFLIGHT_JSON" --vault "$VAULT_ROOT" --project-name "$PROJECT_NAME" --domains "$DOMAINS"`.
4. Show the JSON plan and ask for explicit approval.
5. On approval, run exactly one of `node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" apply --preflight-json "$PREFLIGHT_JSON" --vault "$VAULT_ROOT" --project-name "$PROJECT_NAME" --domains "$DOMAINS"` or
   `node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" attach --preflight-json "$PREFLIGHT_JSON" --vault "$VAULT_ROOT" --project-name "$PROJECT_NAME" --domains "$DOMAINS"`.
6. Run `setup-vault.mjs validate --vault "<vault-root>"` and report its
   status. Offer Codex hooks and Obsidian Git only through their packaged
   helpers after separate approval.
```

The command may retain explanatory text and questions, but it must never
instruct the model to issue `mkdir`, `writeFile`, `git init`, `git add`,
`git commit`, or direct shell-profile mutations.

- [ ] **Step 5: Run the contract test and then the full existing suite**

Run:

```bash
node --test plugins/mnemo-vault/tests/plugin-contract.test.mjs
node --test --test-reporter=dot plugins/mnemo-vault/tests/*.test.mjs
```

Expected: the new contract test and the existing suite pass.

- [ ] **Step 6: Commit the independently valid documentation/runtime contract**

```bash
git add commands/setup.md plugins/mnemo-vault/skills plugins/mnemo-vault/tests/plugin-contract.test.mjs
git commit -m "fix: resolve bundled helpers from installed plugin"
```

### Task 2: Add one fail-closed bundled redaction policy module

**Files:**
- Create: `plugins/mnemo-vault/scripts/redaction.mjs`
- Create: `plugins/mnemo-vault/tests/redaction.test.mjs`
- Modify: `plugins/mnemo-vault/scripts/vault-ops.mjs`

- [ ] **Step 1: Write failing redaction-policy tests**

Create a test that imports `loadRedactorFromFile`, `loadBundledRedactor`, and
`redactJsonValue` from the new module. It must exercise a valid rule, an
invalid JSON file, an invalid regex rule, and nested arrays/objects:

```js
test("redactor rejects unreadable or malformed policies and redacts nested values", async () => {
  const root = await mkdtemp(join(tmpdir(), "mnemo-redaction-"));
  try {
    const valid = join(root, "valid.json");
    const invalidJson = join(root, "invalid.json");
    const invalidRegex = join(root, "invalid-regex.json");
    await writeFile(valid, JSON.stringify({ rules: [{
      name: "token", pattern: "secret-[A-Za-z0-9]+", replacement: "<REDACTED:token>", auto_apply: true,
    }] }));
    await writeFile(invalidJson, "{");
    await writeFile(invalidRegex, JSON.stringify({ rules: [{
      name: "broken", pattern: "(", replacement: "x", auto_apply: true,
    }] }));
    const redactor = await loadRedactorFromFile(valid);
    assert.deepEqual(redactJsonValue(redactor, { nested: ["secret-abc"] }), {
      nested: ["<REDACTED:token>"],
    });
    await assert.rejects(() => loadRedactorFromFile(invalidJson), /redaction policy/);
    await assert.rejects(() => loadRedactorFromFile(invalidRegex), /invalid regular expression/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
```

- [ ] **Step 2: Run the test and confirm the module-not-found failure**

Run: `node --test plugins/mnemo-vault/tests/redaction.test.mjs`

Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `scripts/redaction.mjs`.

- [ ] **Step 3: Implement `redaction.mjs` as the only bundled-policy loader**

Implement these exports:

```js
export class RedactionPolicyError extends Error {}
export async function loadRedactorFromFile(rulesPath) {}
export async function loadBundledRedactor(moduleUrl = import.meta.url) {}
export function redactJsonValue(redactor, value) {}
```

`loadBundledRedactor` must resolve exactly
`../config/redaction-rules.json` relative to the module file URL. It must not
look in `cwd`, repository root, or `CLAUDE_PLUGIN_ROOT`. `loadRedactorFromFile`
must require a JSON object with a `rules` array; compile each rule before
returning a redactor, and throw `RedactionPolicyError` for read, parse, schema,
or regex errors. The returned redactor keeps the existing response shape:

```js
{
  apply(value) {
    let text = String(value ?? "");
    for (const rule of rules) {
      if (rule.auto_apply) text = text.replace(rule.regex, rule.replacement);
    }
    return text;
  },
  summary() {
    return { rulesPath, warning: "", redactedCount, redactedCategories, redactionSkipped: 0, appliedRules };
  },
}
```

`redactJsonValue` recursively preserves object keys, numbers, booleans, and
`null`, while applying `redactor.apply` to every string in arrays and plain
objects.

- [ ] **Step 4: Move vault operations to the new policy module**

In `vault-ops.mjs`, import `loadBundledRedactor` and `redactJsonValue`.
Replace every `await loadRedactor()` call with
`await loadBundledRedactor()`, delete the local `loadRedactor` and
`createRedactor` functions, and keep the current `redactSessionInput` call
sites. A missing or malformed bundled policy must now reach the top-level
error handler before a note, catalog, or Git operation is attempted.

- [ ] **Step 5: Run focused and regression tests**

Run:

```bash
node --test plugins/mnemo-vault/tests/redaction.test.mjs
node --test plugins/mnemo-vault/tests/vault-ops.test.mjs
```

Expected: all tests pass; the existing secret-redaction assertion retains
`<REDACTED:openai-key>`.

- [ ] **Step 6: Commit the shared policy boundary**

```bash
git add plugins/mnemo-vault/scripts/redaction.mjs plugins/mnemo-vault/scripts/vault-ops.mjs plugins/mnemo-vault/tests/redaction.test.mjs
git commit -m "fix: fail closed when redaction policy is unavailable"
```

### Task 3: Require a complete managed vault before catalog or restore writes

**Files:**
- Create: `plugins/mnemo-vault/scripts/history-vault-guard.mjs`
- Create: `plugins/mnemo-vault/tests/history-safety.test.mjs`
- Modify: `plugins/mnemo-vault/scripts/transcript-preextract.mjs`
- Modify: `plugins/mnemo-vault/scripts/codex-history.mjs`

- [ ] **Step 1: Write failing subprocess tests for no-fallback writes**

Create `history-safety.test.mjs`. Its `makeManagedVault` fixture must write a
valid complete `mnemo-vault/setup-state/v1` state with `vaultPath` and
`vaultRealPath`. Its `runJson` helper must invoke a script with `process.execPath`
and parse stdout JSON.

Add these tests:

```js
test("catalog scan and restore reject an unmanaged requested vault without creating files", async () => {
  const unmanaged = join(root, "unmanaged");
  await mkdir(unmanaged, { recursive: true });
  for (const [script, args] of [
    [preextractScript, ["scan", "--vault", unmanaged, "--source", "codex", "--codex-home", codexHome]],
    [historyScript, ["restore", "--vault", unmanaged, "--codex-home", codexHome]],
  ]) {
    const run = runJson(script, args);
    assert.equal(run.status, 1);
    assert.equal(run.output.status, "failed");
  }
  await assert.rejects(readFile(join(unmanaged, ".mnemo-vault", "session-catalog.json")));
  await assert.rejects(readdir(join(unmanaged, "작업기록", "세션기록")));
});

test("catalog and restored notes redact transcript secrets before persistence", async () => {
  const vault = await makeManagedVault(root);
  await writeRollout(codexHome, "rollout-2026-07-12T10-00-00-test.jsonl", "secret sk-1234567890abcdefghijklmnopqrstuv");
  assert.equal(runJson(preextractScript, ["scan", "--vault", vault, "--source", "codex", "--codex-home", codexHome]).status, 0);
  assert.equal(runJson(historyScript, ["restore", "--vault", vault, "--codex-home", codexHome, "--update-catalog"]).status, 0);
  assert.doesNotMatch(await readFile(join(vault, ".mnemo-vault", "session-catalog.json"), "utf8"), /sk-1234567890abcdefghijklmnopqrstuv/);
  assert.doesNotMatch(await readGeneratedSession(vault), /sk-1234567890abcdefghijklmnopqrstuv/);
});
```

`writeRollout` must emit a payload-nested user message understood by the
current parser and pad a separate benign field so the file exceeds the existing
1 KiB threshold:

```js
const lines = [
  { type: "session_meta", payload: { cwd: "/work/demo" } },
  { type: "response_item", payload: { role: "user", content: [{ type: "input_text", text: message }] } },
  { type: "event_msg", payload: { type: "execution_result", output: "x".repeat(1100) } },
];
```

- [ ] **Step 2: Run the test and confirm the current fallback behavior fails it**

Run: `node --test plugins/mnemo-vault/tests/history-safety.test.mjs`

Expected: FAIL because both scripts accept an unmanaged existing directory and
the stored catalog/note still contains the raw secret.

- [ ] **Step 3: Add a reusable complete-managed-vault guard**

Implement `history-vault-guard.mjs` with this public function:

```js
export async function resolveCompleteManagedVault({ requestedVault, cwd, env = process.env }) {
  const requestedPath = resolve(requestedVault || "");
  if (!requestedVault || !(await pathExists(requestedPath))) {
    throw new Error("--vault 또는 OBSIDIAN_VAULT 환경변수가 필요합니다.");
  }
  const resolved = await resolveVault({ env: { ...env, OBSIDIAN_VAULT: requestedPath }, cwd });
  if (!resolved.ok) throw new Error(`managed vault resolution failed: ${resolved.issues.join("; ")}`);
  if (resolved.setupState.status !== "complete") throw new Error(`setup-state status is ${resolved.setupState.status}`);
  return resolved;
}
```

Use `resolved.vaultPath` exclusively for subsequent catalog or Markdown
writes. Do not return the requested path as a fallback.

- [ ] **Step 4: Apply the guard and redactor before any history persistence**

In `transcript-preextract.mjs`, replace `resolveManagedVaultPath` with the new
guard in `scanAndBuildCatalog` and `catalogStatus`. Load the bundled redactor
after the guard succeeds and transform `filtered` with
`filtered.map((entry) => redactJsonValue(redactor, entry))` before merging and
writing the catalog. Include `redaction: redactor.summary()` in scan output.

In `codex-history.mjs`, resolve the guard before calling `scanSessions` or
loading a catalog. Load the redactor once, redact catalog fast-path values and
the `{ topic, userMessages, toolsUsed, filesModified, sessionCwd, fileName }`
render input before `renderCodexSessionNote`, and store only the redacted topic
in `sessionFileMap`. Include the redaction summary in the restore result.

- [ ] **Step 5: Add a missing-policy installation regression**

Extend `history-safety.test.mjs` to copy `plugins/mnemo-vault` to an installed
temporary path, remove its `config/redaction-rules.json`, and run its
`transcript-preextract.mjs scan` against a complete vault. Assert nonzero
status and that `.mnemo-vault/session-catalog.json` was not created. This
proves that policy failure happens before writes and that policy resolution is
package-local.

- [ ] **Step 6: Run the history safety suite and all tests**

Run:

```bash
node --test plugins/mnemo-vault/tests/history-safety.test.mjs
node --test --test-reporter=dot plugins/mnemo-vault/tests/*.test.mjs
```

Expected: the new test proves no unmanaged writes, redacted persistence, and
missing-policy failure; all prior tests remain green.

- [ ] **Step 7: Commit the restore safety boundary**

```bash
git add plugins/mnemo-vault/scripts/history-vault-guard.mjs plugins/mnemo-vault/scripts/transcript-preextract.mjs plugins/mnemo-vault/scripts/codex-history.mjs plugins/mnemo-vault/tests/history-safety.test.mjs
git commit -m "fix: require managed vault for history persistence"
```

### Task 4: Stop catalog recall from reading arbitrary or symlinked files

**Files:**
- Modify: `plugins/mnemo-vault/scripts/vault-ops.mjs`
- Modify: `plugins/mnemo-vault/tests/vault-ops.test.mjs`

- [ ] **Step 1: Write a failing poisoned-catalog test**

Add this test using the existing `makeFixture` and `runVaultOps` helpers:

```js
test("catalog recall never reads an external or symlinked generated document", async () => {
  const fixture = await makeFixture();
  try {
    const outside = join(fixture.root, "outside.md");
    await writeFile(outside, "TOP SECRET external recall payload", "utf8");
    await symlink(outside, join(fixture.vaultPath, "작업기록", "세션기록", "linked.md"));
    await writeFile(join(fixture.vaultPath, ".mnemo-vault", "session-catalog.json"), JSON.stringify({
      schema: "mnemo-vault/session-catalog/v1",
      sessions: [
        { id: "escape", sourceFile: "escape.jsonl", firstUserMessage: "safe catalog summary", documentGenerated: true, documentPath: "../../outside.md" },
        { id: "link", sourceFile: "link.jsonl", firstUserMessage: "safe linked summary", documentGenerated: true, documentPath: "작업기록/세션기록/linked.md" },
      ],
    }));
    const run = runVaultOps(fixture.vaultPath, ["recall", "--query", "safe"]);
    assert.equal(run.result.status, 0);
    assert.doesNotMatch(JSON.stringify(run.output), /TOP SECRET external recall payload/);
    assert.ok(run.output.results.every((entry) => entry.source === "catalog-only"));
  } finally { await fixture.cleanup(); }
});
```

Add `symlink` to the test file's `node:fs/promises` imports.

- [ ] **Step 2: Run the focused test and confirm it fails by reading the external file**

Run: `node --test --test-name-pattern="catalog recall never reads" plugins/mnemo-vault/tests/vault-ops.test.mjs`

Expected: FAIL because `expandCatalogMatches` joins `documentPath` directly and
returns the outside file's contents.

- [ ] **Step 3: Validate the catalog document target before reading it**

Import `lstat` from `node:fs/promises` and `resolveSafeVaultTarget` from
`vault-core.mjs`. Replace the direct `join(vaultPath, match.documentPath)` in
`expandCatalogMatches` with this validation sequence:

```js
const safe = await resolveSafeVaultTarget(vaultPath, match.documentPath);
if (!safe.normalized.endsWith(".md")) throw new Error("catalog document must be Markdown");
const info = await lstat(safe.targetPath);
if (!info.isFile() || info.isSymbolicLink()) throw new Error("catalog document must be a regular file");
const content = await readFile(safe.targetPath, "utf8");
```

Keep the existing `catch` behavior, which returns `buildCatalogOnlyResult`, so
corrupt catalog entries do not abort unrelated recall results. Use
`safe.normalized` for the returned result path when a document is valid.

- [ ] **Step 4: Run focused and regression tests**

Run:

```bash
node --test --test-name-pattern="catalog recall never reads" plugins/mnemo-vault/tests/vault-ops.test.mjs
node --test plugins/mnemo-vault/tests/vault-ops.test.mjs
```

Expected: the poisoned entries are catalog-only and no outside text appears;
all vault-ops tests pass.

- [ ] **Step 5: Commit catalog path containment**

```bash
git add plugins/mnemo-vault/scripts/vault-ops.mjs plugins/mnemo-vault/tests/vault-ops.test.mjs
git commit -m "fix: contain catalog document reads to vault"
```

### Task 5: Verify the P0 boundary and document the shipped contracts

**Files:**
- Modify: `plugins/mnemo-vault/README.md`
- Modify: `CONTRIBUTING.md`

- [ ] **Step 1: Write a failing documentation assertion**

Extend `plugin-contract.test.mjs` so it requires the plugin README to mention
that installed skills use their plugin-local helpers and requires
`CONTRIBUTING.md` to list the complete Node test command:

```js
test("operator documentation names the installed-helper and full-test contracts", async () => {
  const readme = await readFile(join(sourcePlugin, "README.md"), "utf8");
  const contributing = await readFile(join(repoRoot, "CONTRIBUTING.md"), "utf8");
  assert.match(readme, /plugin-local helper/i);
  assert.match(contributing, /node --test --test-reporter=dot plugins\/mnemo-vault\/tests\/\*\.test\.mjs/);
});
```

- [ ] **Step 2: Run the test and confirm it fails on missing operator guidance**

Run: `node --test plugins/mnemo-vault/tests/plugin-contract.test.mjs`

Expected: FAIL on the new README or CONTRIBUTING assertion.

- [ ] **Step 3: Add concise operator and contributor guidance**

In `plugins/mnemo-vault/README.md`, add a short “Installed helper contract”
paragraph explaining that a skill resolves
`$MNEMO_VAULT_PLUGIN_ROOT` from its own installed resource and must invoke
`$MNEMO_VAULT_PLUGIN_ROOT/scripts/*.mjs`, never `cwd/scripts`.

In `CONTRIBUTING.md` Testing, add these exact commands and expected coverage:

```bash
node --test --test-reporter=dot plugins/mnemo-vault/tests/*.test.mjs
node --check plugins/mnemo-vault/scripts/redaction.mjs
node --check plugins/mnemo-vault/scripts/history-vault-guard.mjs
```

State that a history-changing contribution must cover the managed-vault,
redaction, and path-containment contracts.

- [ ] **Step 4: Run full verification from a clean test process**

Run:

```bash
node --check plugins/mnemo-vault/scripts/redaction.mjs
node --check plugins/mnemo-vault/scripts/history-vault-guard.mjs
node --check plugins/mnemo-vault/scripts/vault-ops.mjs
node --check plugins/mnemo-vault/scripts/transcript-preextract.mjs
node --check plugins/mnemo-vault/scripts/codex-history.mjs
node --test --test-reporter=dot plugins/mnemo-vault/tests/*.test.mjs
git diff --check HEAD~5..HEAD
git status --short
```

Expected: every check exits 0, the Node suite is entirely green, no whitespace
errors appear, and only the intended documentation changes remain before the
final commit.

- [ ] **Step 5: Commit documentation and final verification evidence**

```bash
git add plugins/mnemo-vault/README.md CONTRIBUTING.md plugins/mnemo-vault/tests/plugin-contract.test.mjs
git commit -m "docs: describe safe runtime persistence contracts"
```
