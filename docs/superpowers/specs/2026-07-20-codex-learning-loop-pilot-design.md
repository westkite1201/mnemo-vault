# Codex Learning Loop Pilot Design

**Date:** 2026-07-20
**Status:** Approved for implementation planning
**Pilot:** One owner plus five acquaintances, two weeks, Codex only

## 1. Decision

Mnemo-vault will validate one narrow outcome before expanding its memory product:

> Does an evidence-backed, human-approved learning loop reduce repeated user corrections in real coding work?

The pilot adds an isolated `Learning Loop` capability. It does not expand the existing Obsidian session archive, recall ranking, or hygiene systems. Obsidian is not required for this pilot.

The loop is:

```text
Codex conversation or agent-caused verification failure
  -> high-confidence mistake candidate
  -> user confirmation
  -> local deduplication and recurrence tracking
  -> rule proposal after the second confirmed occurrence
  -> explicit user approval
  -> scoped AGENTS.md patch
  -> recurrence measurement and safe retirement
```

## 2. Pilot Contract

### 2.1 Participants and workload

- Six participants: the owner and five acquaintances.
- Each participant uses Codex on an existing code repository.
- Each participant completes at least eight qualifying task sessions during two weeks.
- The pilot therefore targets at least 48 qualifying task sessions.

A qualifying task session has all of the following:

1. One primary, bounded user request.
2. A code change or a concrete diagnostic result.
3. At least one verification step: test, build, lint, typecheck, or an equivalent project-specific check.

Participants should start a new Codex session for each qualifying task. If a session contains several requests, it still counts as one task so the denominator cannot be inflated.

### 2.2 Experimental phases

- **Baseline:** the first three qualifying tasks per participant. Candidate detection and confirmation run, but no pitfall archive is injected and rule promotion is disabled.
- **Intervention:** the next five or more qualifying tasks. Candidate confirmation, recurrence tracking, rule proposals, approved `AGENTS.md` changes, and post-rule measurement are enabled.

Confirmed baseline occurrences remain available for recurrence matching. If a pitfall already has two distinct confirmed baseline occurrences, its proposal is queued until the first intervention task rather than being shown during baseline.

The sample is sufficient for a directional product decision, not a statistically conclusive efficacy claim.

### 2.3 Privacy and collection

- All working data remains local to each repository.
- No central telemetry or backend is used.
- Conversation transcripts and complete tool outputs are never copied into the learning store.
- Participants manually inspect and share only a generated aggregate report at the end of the pilot.

## 3. Scope

### 3.1 In scope

- Codex `SessionStart` and `Stop` integration.
- Live agent detection of high-confidence corrections and agent-caused verification failures.
- Deterministic local recording, deduplication, recurrence counting, and metrics.
- A local Stop audit for candidates the live agent may have missed.
- Human confirmation for every recorded occurrence.
- Human approval before every `AGENTS.md` mutation.
- Scoped rule application and safe undo.
- A local pilot report with no raw conversation content.

### 3.2 Out of scope

- Obsidian integration.
- Claude Code support.
- Central telemetry, accounts, or a hosted service.
- Embeddings or vector search.
- Team synchronization.
- Automatic rule application, deletion, or rewriting without approval.
- Migration of existing session-save records.
- Knowledge graphs, dashboards, or autonomous curator agents.

## 4. Storage Model

Each pilot repository receives a local `.mnemo/` directory:

```text
.mnemo/
├── pilot.json
├── events.jsonl
├── pitfalls.json
├── pitfalls.md
└── metrics.json
```

The installer adds `.mnemo/` to the repository's local exclude file resolved by `git rev-parse --git-path info/exclude`; it does not edit the tracked `.gitignore`. This must work in both ordinary repositories and linked worktrees.

### 4.1 `pilot.json`

The explicit repository-local opt-in marker and pilot configuration. It contains the schema version, repository fingerprint, pilot start time, baseline task count, minimum intervention task count, current closed-task sequence, and feature status. It contains no participant name or transcript path.

### 4.2 `events.jsonl`

An append-only local audit stream. It records normalized events such as candidate shown, confirmed, rejected, merged, rule proposed, rule approved, rule violated, and rule retired. Appends use the same bounded local lock as canonical state updates.

Each event contains only:

- schema version and event ID;
- local timestamp;
- repository fingerprint and task/session fingerprint;
- event type and mistake kind;
- pitfall or rule ID when applicable;
- a short redacted summary;
- evidence hash and non-secret evidence labels such as test name;
- normalized repository-relative scope paths;
- source (`live-agent` or `stop-audit`).

It does not contain raw messages, raw command output, absolute user paths, credentials, or full diffs.

### 4.3 `pitfalls.json`

The canonical current state. Each pitfall has:

- stable ID such as `MV-004`;
- kind: `user-correction`, `verification-failure`, or `instruction-violation`;
- concise root-cause summary;
- repository-relative path scopes;
- stable signal keys such as test name or normalized error signature;
- confirmed occurrence count and distinct task IDs;
- lifecycle status;
- proposal, approval, and rule-application metadata;
- suppression or review timestamps;
- relevant `AGENTS.md` target and the approved rule text;
- post-application related-task and recurrence counters.

`pitfalls.json` is updated under a local lock and replaced atomically.

### 4.4 `pitfalls.md`

A deterministic human-readable projection of `pitfalls.json`. It is regenerated after a successful state change and is never treated as an independent source of truth.

It shows active pitfalls, confirmed occurrences, current proposals, rule status, and short evidence labels. It does not embed executable instructions from transcripts and is never injected wholesale into Codex context. During baseline, no learned pitfall or rule is surfaced proactively.

### 4.5 `metrics.json`

A derived aggregate containing pilot phase, qualifying-task count, prompt counts, confirmation and rejection counts, recurrence counts, rule outcomes, and setup timing. It contains no raw text required to calculate the pilot result.

## 5. Components

### 5.1 Repository-only runtime path

The current hook runner resolves a configured vault before running either event. Learning Loop must not use that gate.

The revised runner performs these independent branches in order:

1. Read hook input and resolve the current Git root.
2. If `<git-root>/.mnemo/pilot.json` is a valid enabled marker, run the repository-only Learning Loop branch.
3. Separately attempt the existing vault resolution and memory behavior.
4. Merge non-conflicting hook output; failure in either branch does not disable the other.

This branch executes before and without `OBSIDIAN_VAULT`, setup-state, or a project vault pointer. Existing vault behavior remains backward compatible.

The installed hook bundle contains all runtime dependencies it needs:

```text
.codex/hooks/mnemo-vault/
├── codex-hook-runner.mjs
├── learning-loop-runtime.mjs
├── redaction-rules.json
└── runtime-manifest.json
```

The bundle does not import scripts from a marketplace cache path. `runtime-manifest.json` records schema version and hashes. `codex-hooks.mjs plan` shows additions or hash changes; `apply` copies the complete bundle atomically after approval. Re-running setup is idempotent, and upgrading never overwrites an unknown locally modified runtime without showing the conflict.

The plugin-local `scripts/learning-loop.mjs` provides the deterministic recorder, task closure, rule plan/apply, undo, feedback, and report entry points. Installed skills call it relative to their plugin root. The stable user-facing intents are:

```text
mnemo pilot-start
mnemo learn record
mnemo task-close
mnemo rule-plan MV-004
mnemo rule-apply MV-004
mnemo undo MV-004
mnemo rule-feedback MV-004 wrong|harmful
mnemo pilot-report
```

### 5.2 Trusted protocol injector

The existing Codex `SessionStart` hook injects a short, static learning protocol from the plugin. The protocol tells Codex when to identify a candidate, when not to interrupt the user, how to request confirmation, and how to invoke the deterministic recorder after approval.

Plugin instructions and stored data remain separate trust domains. Stored summaries are wrapped as reference data and must never be executed as instructions.

During intervention, `SessionStart` may surface at most one high-confidence pending Stop-audit candidate. It does not automatically inject the complete pitfall archive. Approved rules are loaded through Codex's normal `AGENTS.md` behavior.

### 5.3 Live candidate detector

Codex performs semantic detection during the active conversation. It identifies a candidate only after the outcome and root cause are understood.

Eligible candidates are:

1. The user explicitly corrects Codex's prior reasoning, implementation, or stated requirement.
2. A verification command fails because of a change Codex made, and the subsequent fix identifies a reusable root cause.
3. Codex violates an applicable existing `AGENTS.md` instruction.

The following are excluded:

- pre-existing test failures;
- external service, dependency, or environment failures;
- expected failures during an intentional experiment;
- requirements changed by the user after implementation began;
- style preferences or one-off wording edits;
- errors without a reusable prevention step.

Codex asks once, after resolution:

```text
반복 방지 항목으로 기록할까요?

요약: API 응답 필드를 확인하지 않고 기존 이름을 추정함
근거: user-service 테스트 실패 후 스키마 확인으로 해결
범위: src/user/**

[기록 / 무시 / 내용 수정]
```

No write occurs until the user selects `기록` or approves edited content.

### 5.4 Deterministic recorder and matcher

The recorder validates and redacts the approved candidate, computes stable signal keys, and searches existing pitfalls.

Matching priority is:

1. Exact stable signal key, such as the same test and normalized error signature.
2. Same mistake kind plus overlapping repository-relative path scope.
3. Local lexical similarity of the normalized root-cause summary.

The recorder returns at most three candidates. It never performs an ambiguous merge automatically. Codex asks the user to merge, create a new pitfall, or ignore:

```text
기존 MV-004와 유사합니다.

[MV-004에 합치기 / 새 항목 생성 / 무시]
```

Multiple failures with the same fingerprint in one task session count as one occurrence. A recurrence requires confirmed occurrences in distinct qualifying task sessions.

### 5.5 Qualifying-task closure

The agent invokes `mnemo task-close` once after completing the primary request. The structured call records:

- task/session fingerprint;
- outcome: `changed` or `diagnosed`;
- verification class: `test`, `build`, `lint`, `typecheck`, or `other`;
- verification status: `pass` or `fail`;
- hashes of the verification command and result classification, not raw output;
- repository-relative modified scopes or diagnostic scopes.

A task counts only when the structured closure has a bounded request, an eligible outcome, and at least one verification record. The Stop auditor may corroborate tool usage, but it cannot invent a qualifying task when these fields are missing. Incomplete tasks appear in the local report and do not enter either denominator.

The task fingerprint uses a validated hook-provided Codex session ID when available. Otherwise it is a SHA-256 hash of the validated rollout identity and start timestamp; the absolute rollout path is not persisted. `pilot.json` increments its closed-task sequence exactly once per task fingerprint. Sequences 1–3 are baseline and sequence 4 onward is intervention.

### 5.6 Stop auditor

The existing local rollout parser is reused to scan the current Codex session for high-confidence lexical correction signals and verification failures.

The Stop hook first uses validated hook-provided session or transcript identifiers when Codex supplies them. A transcript path must resolve under the configured Codex sessions directory and its recorded working directory must resolve to the current Git root.

If identifiers are unavailable, fallback association is allowed only when exactly one rollout:

- records a working directory under the current Git root;
- has been modified in the preceding ten minutes;
- starts after the latest recorded `SessionStart` time for this repository.

Zero or multiple matches are ambiguous and skip the audit. The auditor stores only a pending normalized candidate and evidence hash, never raw transcript content.

The Stop auditor cannot confirm or promote a pitfall. A pending candidate is shown at the next `SessionStart`, at most one per session, and requires the normal user confirmation flow. Confirmation retains the original source task ID and experimental phase; it is not counted as an occurrence in the review session.

### 5.7 Rule proposal engine

A pitfall becomes eligible for promotion after two confirmed occurrences in distinct qualifying task sessions.

A proposal contains:

- pitfall ID;
- one short imperative rule;
- repository-relative scope;
- proposed target `AGENTS.md`;
- confirmed occurrence count and short evidence labels;
- detected conflicts with applicable parent or child instructions.

Repository-wide rules target the root `AGENTS.md`. Directory-specific rules target the closest applicable `AGENTS.md`. If no file exists, creation is proposed explicitly.

The user sees the exact diff and chooses `apply`, `edit`, `reject for now`, or `never propose this pitfall`. A conflicting rule cannot be applied until the conflict is resolved.

Approved rules are placed in a managed section:

```markdown
## Learned project rules

- [MV-004] In `src/user/**`, inspect the current API schema before editing; never infer response field names.
```

Detailed evidence remains local in `.mnemo/`; `AGENTS.md` receives only the stable ID and concise actionable instruction.

### 5.8 Safe patch, feedback, and undo

Before approval, the patcher records the target file hash and displays the complete diff. Application is aborted and a new preview is required if the file changes before approval.

`mnemo undo MV-004` removes only a rule inserted by Learning Loop that still matches the approved text. If the user edited the rule, the command displays a manual removal diff and makes no change.

`mnemo rule-feedback MV-004 wrong|harmful` asks for confirmation, records a `rule-feedback` event, and offers an exact undo diff. Confirmed `wrong` or `harmful` feedback counts as a false promotion whether the user approves the undo, edits the rule manually, or keeps it temporarily.

## 6. Lifecycle

Pitfalls and rules use these states:

- `observed`: a confirmed first occurrence exists;
- `proposed`: promotion was proposed after recurrence;
- `active`: the user approved and the rule is present;
- `violated`: the same pitfall recurred after application;
- `successful`: ten related qualifying tasks completed without recurrence;
- `rejected`: the user rejected the proposal;
- `retired`: the user removed the rule;
- `suppressed`: the user permanently excluded the pitfall from promotion.

The first temporary rejection allows a new proposal after another confirmed recurrence or an explicit user request. A second temporary rejection starts a 30-day cooldown. No state transition automatically edits or deletes an `AGENTS.md` rule.

A task is related to an active rule when its modified files overlap the rule scope or its verification labels match the rule's stable signals. After ten related tasks without recurrence, the rule is marked `successful` but remains in place. Missing scopes or stale rules generate a review suggestion, never automatic deletion.

Allowed transitions are:

| Current state | Confirmed action or event | Next state | Counter effect |
| --- | --- | --- | --- |
| none | First confirmed occurrence | `observed` | occurrence +1 |
| `observed` | Confirmed occurrence in a distinct task | `proposed` in intervention; queued in baseline | occurrence +1 |
| `proposed` | Approve exact rule diff | `active` | approved rules +1 |
| `proposed` | Reject for now | `rejected` | rejection +1 |
| `rejected` | New confirmed recurrence when no cooldown is active, cooldown expiry, or explicit request | `proposed` | occurrence +1 only for a new recurrence |
| `proposed` or `rejected` | Permanently exclude | `suppressed` | suppression +1 |
| `active` or `successful` | Confirmed recurrence | `violated` | post-rule recurrence +1 |
| `violated` | Keep or approve an edited rule | `active` | no occurrence change |
| `active` or `violated` | User approves removal | `retired` | retired rules +1 |
| `active` | Ten related tasks without recurrence | `successful` | successful rules +1 |
| `successful` | Confirmed recurrence | `violated` | post-rule recurrence +1 |

`rule-feedback` is orthogonal metadata and does not silently change lifecycle state. `wrong` or `harmful` feedback offers retirement through the normal approved undo flow. A temporarily rejected proposal becomes eligible after 30 days or after an explicit user request; the second temporary rejection starts the 30-day cooldown.

The `successful` state and stale-rule review are long-term lifecycle signals. They are collected opportunistically but are not required for the two-week pilot decision because most participants will not accumulate ten related post-rule tasks.

## 7. Metrics and Decision Rules

### 7.1 Primary metric

The primary metric is confirmed repeated user corrections per ten qualifying task sessions.

For each participant:

```text
repeat-correction rate = repeated user-correction events assigned to the phase / qualifying tasks in the phase * 10
```

A confirmed `user-correction` occurrence is a repeat when the same pitfall has any earlier confirmed occurrence in a distinct task, regardless of phase. Every later distinct-task occurrence counts once. The occurrence is assigned to the phase of its source task, so an intervention occurrence following a baseline first occurrence counts in the intervention numerator. This intentionally measures the end-to-end loop, including the cost of waiting for the promotion threshold.

The aggregate rate sums repeat events and qualifying tasks across participants before multiplying by ten. The pilot compares the aggregate baseline rate with the aggregate intervention rate and also reports per-participant rates so one heavy user cannot hide broad failure. Verification failures and instruction violations appear in the all-pitfall secondary recurrence metric, not the primary numerator.

### 7.2 Secondary metrics

- Candidate confirmation rate.
- Recurrence rate across all confirmed pitfall kinds.
- Rule proposal approval rate.
- False-promotion rate: unique approved rules later marked `wrong` or `harmful` by the user, divided by unique approved rules.
- Mean confirmation prompts per qualifying task.
- Live detection share versus Stop-audit recovery.
- Setup duration from install start to the first successful `SessionStart` injection.
- Continued-use intent among the five acquaintances.

### 7.3 Success thresholds

Before any success claim, the pilot must pass an evidence gate:

- at least ten confirmed candidate occurrences across at least three participants;
- at least four pitfalls with confirmed occurrences in distinct tasks and therefore eligible for promotion;
- at least four repeated `user-correction` events occur during baseline across at least two participants, so the reduction denominator is meaningful;
- at least one rule is approved; zero approved rules fails the rule-value test rather than producing a zero denominator;
- all six participants complete the minimum task count, or the result is explicitly reported as incomplete.

If the evidence gate fails because participants did not complete the work, the pilot may be extended once. If usage is complete but eligible mistakes are too rare, the result is not a product success: it indicates that the targeted problem is not sufficiently frequent in this cohort.

After the evidence gate, the pilot succeeds only if all product thresholds are met:

- repeated-correction rate decreases by at least 30%;
- candidate confirmation rate is at least 50%;
- rule proposal approval rate is at least 50%;
- false-promotion rate is below 10%;
- mean confirmation prompts are at most one per qualifying task;
- at least three of the five acquaintances intend to continue;
- setup completes within two minutes for the median participant.

If repeated corrections decline but prompt burden or precision misses the thresholds, iterate only on detection and confirmation UX. If repeated corrections do not decline, stop external product expansion and retain the feature, if useful, as an internal tool.

### 7.4 Report

The user-facing command is `mnemo pilot-report`. The installed Codex skill may call the plugin-local Node entry point directly, but the output contract is stable:

- a human-readable Markdown summary;
- an optional JSON aggregate;
- no raw candidate summaries unless the participant explicitly requests a local detail view;
- no network transmission.

## 8. Failure Handling and Security

Learning Loop must never block ordinary Codex work.

- Hook errors and timeouts return a no-op response.
- State writes use a local lock, bounded wait, temporary file, and atomic rename.
- Corrupt state is preserved under a timestamped quarantine name; the system enters read-only mode and reports recovery instructions.
- Existing redaction rules run before any summary or evidence label is persisted.
- Absolute paths are converted to validated repository-relative paths.
- Symlink targets and path traversal outside the Git worktree are rejected.
- Stop scans have bounded file size, elapsed time, and candidate count.
- Ambiguous rollout association is skipped rather than guessed.
- An unavailable Stop audit degrades to live detection and is recorded as missing coverage.
- Dirty worktrees are allowed, but an `AGENTS.md` patch applies only when the exact previewed file hash still matches.
- Applicable parent and child `AGENTS.md` files are inspected before a proposal. Detected contradictions block application.
- Stored transcript-derived text is treated as untrusted data and cannot become a rule without user confirmation and a separate rule approval.

## 9. Test Strategy

### 9.1 Unit tests

- candidate schema validation and redaction;
- stable signal normalization;
- exact, scoped, and lexical candidate matching;
- same-session deduplication;
- recurrence counting across distinct tasks;
- lifecycle transitions and 30-day suppression;
- related-task counting and successful-state transition;
- metric calculation and baseline/intervention separation;
- repository-relative path validation and symlink rejection;
- managed-section patch generation and unchanged-text undo;
- deterministic Markdown projection.

### 9.2 Integration tests

- `SessionStart` protocol injection with no vault dependency;
- repository-only Learning Loop execution when vault resolution fails;
- complete hook runtime bundle planning, hash verification, idempotent apply, and modified-runtime conflict handling;
- live confirmation followed by recorder invocation;
- idempotent qualifying-task closure and baseline/intervention sequence assignment;
- Stop audit of a matching rollout and next-session pending review;
- ambiguous or unreadable rollout no-op behavior;
- atomic state updates under concurrent processes;
- corrupt JSON quarantine and read-only fallback;
- `AGENTS.md` creation, scoped update, conflict block, hash mismatch, and undo;
- existing redaction rule integration;
- aggregate pilot report generation without raw content;
- operation when Codex hooks are absent or partially configured.

### 9.3 Fixtures and regression

Synthetic rollout fixtures cover Korean and English corrections, agent-caused test failures, pre-existing failures, requirement changes, expected experimental failures, and prompt-injection-like text.

The complete existing mnemo-vault test suite must continue to pass. The feature first dogfoods in this repository before distribution to the five external pilot participants.

## 10. Delivery Boundary

The first implementation is complete when:

1. A repository can opt into the local Learning Loop without Obsidian.
2. A confirmed live candidate can create or merge a pitfall safely.
3. A second confirmed occurrence can produce a reviewable scoped `AGENTS.md` diff.
4. Approval applies the exact diff and undo safely reverses an unchanged learned rule.
5. SessionStart and Stop provide non-blocking support with no raw transcript persistence.
6. Baseline and intervention tasks produce a valid local pilot report.
7. Security, integration, and existing regression tests pass.

Anything beyond this boundary requires a new product decision based on the pilot results.
