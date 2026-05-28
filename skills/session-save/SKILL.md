---
name: session-save
description: >
  Save the current session as an evidence-backed memory artifact in the Obsidian vault.
  Captures not just a summary, but the actual git diff, changed files, failed attempts,
  errors encountered, unresolved risks, and concrete next steps. The resulting note can
  be retrieved later by recall and provides enough context to resume work without
  reconstruction.
  Triggers: 기록해, 저장해, save session, 세션 저장, 작업 기록, 이 작업 기록, save this,
  record this, 기록, 저장, 로그, log, document this, 회의록 작성, 정리해줘,
  중요한 결정, 의사결정 저장, decision capture
version: 0.4.1
allowed-tools:
  - Bash
  - Read
  - Glob
  - Grep
---

# Session Save Skill — Evidence-Backed Memory

All vault writes MUST go through `plugins/mnemo-vault/scripts/vault-ops.mjs session-save`.
Do not create Markdown notes directly with Write or shell redirection; the helper is the
single path that enforces collision-safe writes, git evidence capture, redaction metadata,
and safe vault-side commits.

## Why "Evidence-Backed"

Old session-save produced a summary: topic, decisions, files. That's recoverable from `git log` so the value is low.

Evidence-backed save captures **what only the live session knows and `git log` can't**:
- The reasoning thread behind a decision
- Things that were tried and failed
- Errors hit during the session and how they were handled
- Risks the developer is consciously deferring
- Why this approach was chosen over alternatives

These are the parts that go missing when context resets. Capture them now or lose them forever.

## When to Activate

Activate when:
- The user explicitly asks to save/record the session
- A high-signal durable decision is made and should be captured before context is lost
- The Stop hook prompts and the user agrees
- The user types `session-save skip` → exit silently, do nothing

Use proactive decision capture selectively. Save architecture, data model, API,
deployment, security, product, or team workflow decisions. Do not save tiny
implementation details, naming choices, or temporary debugging moves.

## Steps

### Step 1: Environment Check

```bash
[ -z "$OBSIDIAN_VAULT" ] && echo "OBSIDIAN_VAULT not set" && exit 1
[ ! -d "$OBSIDIAN_VAULT" ] && echo "vault directory missing" && exit 1
```

If unset or missing → tell user to run `/mnemo-vault:setup` and stop.

### Step 1.5: Redaction Guard (v0.4 NEW — privacy guard)

The helper loads the bundled redaction rules before writing. If helper JSON reports
`redaction.warning`, surface it in the final response. Do not implement a parallel
manual redaction path in this skill.

### Step 2: Collect Code Evidence Context (deterministic — no LLM)

The helper captures git evidence from `--project-root`. You may run read-only commands
in the project working directory to understand the session before choosing helper flags:

```bash
# 2a. Changed files summary (numstat = added/removed lines per file)
git diff HEAD --numstat 2>/dev/null

# 2b. Full diff (truncated)
git diff HEAD 2>/dev/null | head -300

# 2c. Untracked files (new files not yet committed)
git ls-files --others --exclude-standard 2>/dev/null

# 2d. Recent commits this session (last 1 hour, this user)
git log --since='1 hour ago' --format='%h %s' 2>/dev/null

# 2e. Working tree status
git status --short 2>/dev/null
```

If the project is not a git repo, skip 2a-2e and note `git_unavailable: true` in the metadata.

Do not serialize this evidence yourself. Pass `--project-root "$(pwd)"`; the helper
writes the `Code Evidence` section and `git_unavailable` / `diff_truncated` metadata.

### Step 2.5: Redaction Pass (v0.4 NEW — helper-enforced)

**Critical**: evidence-backed save embeds git diff and tool output. These commonly
contain secrets. The helper applies `config/redaction-rules.json` before writing and
adds `redacted_count`, `redacted_categories`, and `redaction_skipped` frontmatter.
Report those helper fields after the command finishes.

### Step 3: Analyze Session Conversation (LLM judgment)

Review the conversation in your context window and extract these structured items. Be specific, not vague — every item should reference a concrete moment from the session.

**3a. Topic** — one Korean sentence describing what this session was actually about.

**3b. Category & type** — pick one (priority order, first match wins):
1. Errors/debugging dominated → `category: 트러블슈팅`, `type: troubleshooting`
2. Architecture/design choices made → `category: 의사결정`, `type: decision`
3. Multiple participants mentioned (review meeting, etc.) → `category: 회의록`, `type: meeting-notes`
4. Otherwise → `category: 세션기록`, `type: session-log`

**3c. Key decisions** — list each architectural/design choice that was made, with the alternative(s) considered:
```yaml
key_decisions:
  - decision: "Refresh token을 Redis에 저장"
    alternatives_considered: ["DB 영구 저장", "JWT 자체에 인코딩"]
    why_chosen: "Redis는 만료 처리 자동, DB 부하 회피, 토큰 유출 시 즉시 무효화 가능"
```
If no real decision was made, use `key_decisions: []`. Don't invent decisions.

**3d. Failed attempts** — things that were tried but didn't work. This is the most valuable field for future-you:
```yaml
failed_attempts:
  - tried: "Refresh token을 sessionStorage에 저장"
    why_failed: "모바일 사파리에서 페이지 리로드 시 사라짐"
  - tried: "JWT verify 후 DB에서 사용자 재조회"
    why_failed: "p99 latency 200ms → 600ms로 악화"
```
Include even minor failed attempts ("처음에 X를 시도했지만 Y 때문에 안 됐다"). Empty array if none.

**3e. Errors encountered** — actual error messages or stack traces hit during the session:
```yaml
errors_encountered:
  - error: "TypeError: Cannot read property 'sub' of undefined"
    where: "auth/jwt.ts:47"
    resolution: "토큰이 만료되어 verify() 결과가 undefined인 케이스 핸들링 추가"
  - error: "Connection refused on port 6379"
    where: "redis 연결 시"
    resolution: "docker-compose에 redis 서비스 누락. compose 파일에 추가"
```
Empty array if no errors.

**3f. Unresolved risks** — things the developer is consciously leaving for later:
```yaml
unresolved_risks:
  - "Redis 다운 시 폴백 미구현 — 모든 인증 실패 가능"
  - "Rate limiting 적용 안 됨 — refresh token 무한 발급 공격 가능"
  - "Token revocation API 없음"
```
This field is critical. The developer KNOWS these are risks; capturing them prevents future-you from stepping on the same mine. Empty array only if truly nothing was deferred.

**3g. Next steps** — concrete actionable items, not vague aspirations:
```yaml
next_steps:
  - "auth/jwt.ts:47 retry 로직을 exponential backoff로 교체"
  - "Refresh token rotation 구현 (현재는 재발급 시 이전 token 무효화 안 함)"
  - "/auth/refresh 엔드포인트에 rate limit 미들웨어 추가"
```
Each item should reference a file/function/endpoint when possible. Empty array if session is genuinely complete.

**3h. Tools used** — pass through from `code_evidence.recent_commits` plus any explicit tool mentions in conversation (e.g., "Bash", "Edit", "WebFetch").

### Step 4: Discover Related Documents

Before calling the helper, find existing vault docs that should link to it:

```bash
# Build keyword set: tech_stack words + decision keywords + service names
KEYWORDS=$(echo "$TECH_STACK $DECISION_TERMS $SERVICE_NAMES" | tr ' ' '\n' | sort -u | tr '\n' '|' | sed 's/|$//')
grep -ril -E "$KEYWORDS" "$OBSIDIAN_VAULT" --include="*.md" 2>/dev/null | head -10
```

Convert matches to vault-relative paths and pass each as `--related-doc`.

### Step 5: Save Through Helper

Build a compact Korean `--detail` summary that preserves the evidence-backed value:
- decisions and alternatives considered
- failed attempts and why they failed
- errors and resolutions
- unresolved risks
- concrete next steps

Then run the helper:

```bash
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/vault-ops.mjs" session-save \
  --topic "<topic>" \
  --detail "<summary with failed attempts, errors, risks, and outcome>" \
  --category "<세션기록|의사결정|트러블슈팅|회의록>" \
  --type "<session-log|decision|troubleshooting|meeting-notes>" \
  --project-root "$(pwd)" \
  --decision "<decision>" \
  --next-step "<next step>" \
  --file "<path>" \
  --service "<service>" \
  --related-doc "<vault-relative-path>"
```

The helper chooses the final file path, slug, frontmatter, evidence section, related
wikilinks, redaction metadata, and vault-side commit behavior. Never stage or commit
vault files manually from this skill.

### Step 6: Confirm

Print:

```
메모리 저장 완료: {relativePath}

캡처된 evidence:
  - git 사용 가능: {evidence.gitAvailable}
  - diff 잘림: {evidence.diffTruncated}
  - 의사결정: {N}개
  - 다음 단계: {N}개
  - redaction 적용: {redaction.redactedCount}개
  - vault git commit: {git.committed or git.reason}

회상하려면: "{topic} 회상해줘" 또는 "/mnemo-vault:recall {keyword}"
```

If user said "session-save skip" at any point, exit silently with no output.

## Anti-Patterns (avoid)

1. **Vague decisions** — "JWT 사용하기로 결정" 같은 한 줄. 반드시 alternatives_considered와 why_chosen을 채워라. 대안이 없었다면 그것 자체가 정보다 ("다른 옵션을 검토하지 않음").

2. **빈 unresolved_risks** — 거의 모든 실제 작업은 알려진 리스크를 남긴다. 정말 0개라면 한 번 더 의심해라.

3. **next_steps에 "테스트 추가"** — 너무 추상적. 어떤 파일의 어떤 함수에 어떤 시나리오를 테스트할지 적어라.

4. **diff 전체 임베딩** — 300줄 초과면 잘라라. 전체는 git에 있다. 메모리 노트는 디스크 절약이 아니라 사람의 시간을 위한 것.

5. **untracked 파일 누락** — `git diff HEAD`는 untracked 파일을 안 보여준다. Step 2c를 반드시 실행해라.

6. **Redaction skip** (v0.4) — config/redaction-rules.json이 없거나 Step 2.5를 건너뛰면 시크릿이 vault에 박힐 수 있다. Vault는 git push될 수 있으므로 영구 노출. 절대 skip 금지.

7. **helper 우회** (v0.4.1) — 직접 Markdown을 쓰면 redaction/evidence metadata와 collision-safe write가 빠진다. 모든 저장은 helper로만 한다.

8. **redacted_count 누락** (v0.4) — frontmatter에 redaction 메타데이터가 없으면 회상 시 신뢰도 평가 불가. 0이라도 명시.

## Helper Command (required write path)

After conversation analysis, write through:

```bash
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/vault-ops.mjs" session-save \
  --topic "<topic>" \
  --category "의사결정" \
  --type "decision" \
  --project-root "$(pwd)" \
  --decision "<decision>" \
  --next-step "<next step>"
```

This script handles slug generation, frontmatter serialization, redaction metadata, git evidence capture, and safe git commit. Use it for all writes so the privacy guard is not bypassed.
