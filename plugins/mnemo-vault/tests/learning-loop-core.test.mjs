import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  EVENT_SCHEMA,
  METRICS_SCHEMA,
  PILOT_SCHEMA,
  PITFALLS_SCHEMA,
  initializePilot,
  learningPaths,
  loadLearningState,
  normalizeRepoRelativePath,
  phaseForTaskNumber,
} from "../scripts/learning-loop-core.mjs";
import { loadRedactionPolicy, redactForLearningLoop } from "../scripts/learning-loop-redaction.mjs";

async function makeFixture() {
  const root = await mkdtemp(join(tmpdir(), "mnemo-learning-loop-test-"));
  const repo = join(root, "repo");
  await mkdir(join(repo, "nested", "work"), { recursive: true });
  const init = spawnSync("git", ["-C", repo, "-c", "init.defaultBranch=main", "init"], { encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  return {
    root,
    repo,
    nested: join(repo, "nested", "work"),
    cleanup: async () => rm(root, { recursive: true, force: true }),
  };
}

async function gitExclude(repo) {
  const result = spawnSync("git", ["-C", repo, "rev-parse", "--git-path", "info/exclude"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const output = result.stdout.trim();
  return output.startsWith("/") ? output : join(repo, output);
}

test("initializePilot creates safe local state and Git local exclusion", async () => {
  const fixture = await makeFixture();
  try {
    const startedAt = "2026-07-20T00:00:00.000Z";
    const result = await initializePilot({ repoRoot: fixture.nested, now: startedAt });
    const { paths, pilot } = result;

    assert.equal(paths.repoRoot, await realpath(fixture.repo));
    assert.equal(pilot.schema, PILOT_SCHEMA);
    assert.equal(pilot.enabled, true);
    assert.equal(pilot.closedTaskCount, 0);
    assert.equal(pilot.baselineTaskCount, 3);
    assert.equal(pilot.startedAt, startedAt);
    assert.match(pilot.repositoryFingerprint, /^[a-f0-9]{64}$/);
    assert.deepEqual(JSON.parse(await readFile(paths.pitfallsPath, "utf8")), {
      schema: PITFALLS_SCHEMA,
      pitfalls: [],
    });
    assert.deepEqual(JSON.parse(await readFile(paths.metricsPath, "utf8")), {
      schema: METRICS_SCHEMA,
      phaseCounters: { baseline: 0, intervention: 0 },
    });
    assert.equal(await readFile(paths.eventsPath, "utf8"), "");
    assert.match(await readFile(paths.markdownPath, "utf8"), /No recorded pitfalls/);
    assert.equal(JSON.parse(await readFile(paths.pilotPath, "utf8")).schema, PILOT_SCHEMA);
    assert.equal(EVENT_SCHEMA, "mnemo-vault/learning-loop-event/v1");
    const loaded = await loadLearningState(fixture.nested);
    assert.equal(loaded.mode, "read-write");
    assert.deepEqual(loaded.state.pilot, pilot);

    const exclude = await readFile(await gitExclude(fixture.repo), "utf8");
    assert.equal(exclude.split(/\r?\n/).filter((line) => line === ".mnemo/").length, 1);
    await assert.rejects(() => readFile(join(fixture.repo, ".gitignore"), "utf8"), /ENOENT/);
  } finally {
    await fixture.cleanup();
  }
});

test("initializePilot is idempotent and does not duplicate an existing local exclusion", async () => {
  const fixture = await makeFixture();
  try {
    const excludePath = await gitExclude(fixture.repo);
    await writeFile(excludePath, "# repo-local state\n.mnemo/\n", "utf8");
    const first = await initializePilot({ repoRoot: fixture.repo, now: "2026-07-20T00:00:00.000Z" });
    const second = await initializePilot({ repoRoot: fixture.repo, now: "2026-07-21T00:00:00.000Z" });

    assert.deepEqual(second.pilot, first.pilot);
    assert.equal((await readFile(excludePath, "utf8")).split(/\r?\n/).filter((line) => line === ".mnemo/").length, 1);
  } finally {
    await fixture.cleanup();
  }
});

test("initializePilot rejects a symlinked state directory", async () => {
  const fixture = await makeFixture();
  try {
    const outside = join(fixture.root, "outside");
    await mkdir(outside);
    await symlink(outside, join(fixture.repo, ".mnemo"));
    await assert.rejects(() => initializePilot({ repoRoot: fixture.repo }), /symlink/i);
  } finally {
    await fixture.cleanup();
  }
});

test("loadLearningState quarantines malformed canonical state and becomes read-only", async () => {
  const fixture = await makeFixture();
  try {
    const initialized = await initializePilot({ repoRoot: fixture.repo });
    await writeFile(initialized.paths.pitfallsPath, "{ not json", "utf8");

    const state = await loadLearningState(fixture.repo);

    assert.equal(state.mode, "read-only");
    await assert.rejects(() => readFile(initialized.paths.pitfallsPath, "utf8"), /ENOENT/);
    const entries = await readFile(initialized.paths.markdownPath, "utf8");
    assert.match(entries, /No recorded pitfalls/);
    const listing = await import("node:fs/promises").then(({ readdir }) => readdir(initialized.paths.directory));
    assert.ok(listing.some((name) => /^pitfalls\.json\.corrupt-/.test(name)));
  } finally {
    await fixture.cleanup();
  }
});

test("loadLearningState quarantines malformed individual pitfalls and becomes read-only", async () => {
  const fixture = await makeFixture();
  try {
    const initialized = await initializePilot({ repoRoot: fixture.repo });
    await writeFile(initialized.paths.pitfallsPath, JSON.stringify({
      schema: PITFALLS_SCHEMA,
      pitfalls: [{ not: "a pitfall" }],
    }), "utf8");

    const state = await loadLearningState(fixture.repo);

    assert.equal(state.mode, "read-only");
    await assert.rejects(() => readFile(initialized.paths.pitfallsPath, "utf8"), /ENOENT/);
  } finally {
    await fixture.cleanup();
  }
});

test("loadLearningState quarantines a symlinked events file without touching its target", async () => {
  const fixture = await makeFixture();
  try {
    const initialized = await initializePilot({ repoRoot: fixture.repo });
    const outsideEvents = join(fixture.root, "outside-events.jsonl");
    await writeFile(outsideEvents, "outside state remains unchanged\n", "utf8");
    await rm(initialized.paths.eventsPath);
    await symlink(outsideEvents, initialized.paths.eventsPath);

    const state = await loadLearningState(fixture.repo);

    assert.equal(state.mode, "read-only");
    assert.equal(await readFile(outsideEvents, "utf8"), "outside state remains unchanged\n");
    await assert.rejects(() => readFile(initialized.paths.eventsPath, "utf8"), /ENOENT/);
  } finally {
    await fixture.cleanup();
  }
});

test("initializePilot returns a typed busy result when another live lock owns state", async () => {
  const fixture = await makeFixture();
  try {
    const directory = join(fixture.repo, ".mnemo");
    await mkdir(join(directory, ".lock"), { recursive: true });
    const result = await initializePilot({ repoRoot: fixture.repo });

    assert.equal(result.ok, false);
    assert.equal(result.code, "LOCK_BUSY");
    assert.equal(result.mode, "read-only");
    assert.deepEqual(result.paths, learningPaths(fixture.repo));
    assert.ok(result.lockWaitMs <= 250);
    assert.ok(result.lockAttempts <= 11);
    await assert.rejects(() => readFile(join(directory, "pilot.json"), "utf8"), /ENOENT/);
  } finally {
    await fixture.cleanup();
  }
});

test("path and phase helpers reject unsafe paths and classify pilot phases", () => {
  for (const input of ["/absolute", "C:\\absolute", "C:relative", "..", "nested/../escape", "bad\0path", "."]) {
    assert.throws(() => normalizeRepoRelativePath(input));
  }
  assert.equal(normalizeRepoRelativePath("notes/task-1.json"), "notes/task-1.json");
  assert.equal(phaseForTaskNumber(3), "baseline");
  assert.equal(phaseForTaskNumber(4), "intervention");
});

test("redaction policy rejects malformed active rules and redacts persisted text fail-closed", async () => {
  const fixture = await makeFixture();
  try {
    const invalidPolicy = join(fixture.root, "invalid-rules.json");
    await writeFile(invalidPolicy, JSON.stringify({ rules: [{ id: "broken", pattern: "[", auto_apply: true }] }), "utf8");
    await assert.rejects(() => loadRedactionPolicy({ configPath: invalidPolicy }), /redaction policy/i);

    const policyPath = join(fixture.root, "rules.json");
    await writeFile(policyPath, JSON.stringify({
      rules: [
        { id: "secret", pattern: "secret-[a-z]+", mask: "<REDACTED:secret>", auto_apply: true, category: "credential" },
        { id: "review", pattern: "review-[a-z]+", auto_apply: false, category: "review" },
      ],
    }), "utf8");
    const policy = await loadRedactionPolicy({ configPath: policyPath });
    const result = await redactForLearningLoop(`before\u0000 secret-value review-later ${"x".repeat(300)}`, { policy });

    assert.doesNotMatch(result.text, /secret-value|\u0000/);
    assert.match(result.text, /<REDACTED:secret>/);
    assert.equal(result.text.length, 240);
    assert.equal(result.redactedCount, 1);
    assert.deepEqual(result.redactedCategories, ["credential"]);
    assert.equal(result.redactionSkipped, 1);
  } finally {
    await fixture.cleanup();
  }
});

test("redaction policy rejects malformed JSON", async () => {
  const fixture = await makeFixture();
  try {
    const invalidPolicy = join(fixture.root, "invalid-json-rules.json");
    await writeFile(invalidPolicy, "{", "utf8");
    await assert.rejects(() => loadRedactionPolicy({ configPath: invalidPolicy }), /redaction policy/i);
  } finally {
    await fixture.cleanup();
  }
});

test("redaction treats a policy mask as literal text", async () => {
  const fixture = await makeFixture();
  try {
    const policyPath = join(fixture.root, "literal-mask-rules.json");
    await writeFile(policyPath, JSON.stringify({
      rules: [{ id: "secret", pattern: "TOPSECRET", mask: "$&", auto_apply: true, category: "credential" }],
    }), "utf8");
    const policy = await loadRedactionPolicy({ configPath: policyPath });

    const result = await redactForLearningLoop("TOPSECRET", { policy });

    assert.equal(result.text, "$&");
    assert.doesNotMatch(result.text, /TOPSECRET/);
    assert.equal(result.redactedCount, 1);
  } finally {
    await fixture.cleanup();
  }
});
