---
name: session-save
description: >
  Save the current session as an evidence-backed memory artifact in the Obsidian vault.
  Captures not just a summary, but the actual git diff, changed files, failed attempts,
  errors encountered, unresolved risks, and concrete next steps. The resulting note can
  be retrieved later by recall and provides enough context to resume work without
  reconstruction.
  Triggers: 기록해, 저장해, save session, 세션 저장, 작업 기록, 이 작업 기록, save this,
  record this, 기록, 저장, 로그, log, document this, 회의록 작성, 정리해줘
version: 0.2.0
allowed-tools:
  - Bash
  - Read
  - Write
  - Glob
  - Grep
---

# Session Save Skill — Evidence-Backed Memory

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
- The Stop hook prompts and the user agrees
- The user types `session-save skip` → exit silently, do nothing

## Steps

### Step 1: Environment Check

```bash
[ -z "$OBSIDIAN_VAULT" ] && echo "OBSIDIAN_VAULT not set" && exit 1
[ ! -d "$OBSIDIAN_VAULT" ] && echo "vault directory missing" && exit 1
```

If unset or missing → tell user to run `/mnemo-vault:setup` and stop.

### Step 1.5: Redaction Rules Load (v0.4 NEW — privacy guard)

Before capturing any evidence, load the redaction ruleset:

```bash
RULES_FILE="${CLAUDE_PLUGIN_ROOT}/config/redaction-rules.json"
```

If the file doesn't exist, proceed without redaction but emit a warning:
> "⚠️ Redaction rules 미발견. 시크릿 노출 위험. config/redaction-rules.json을 확인하세요."

The rules are applied in **Step 2.5** below, after raw evidence collection but before frontmatter assembly.

### Step 2: Collect Code Evidence (deterministic — no LLM)

Run these in the project working directory (NOT the vault):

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

Build the `code_evidence` block:

```yaml
code_evidence:
  changed_files:
    - path: "src/auth/jwt.ts"
      lines_added: 87
      lines_removed: 12
    - path: "src/auth/refresh.ts"
      lines_added: 45
      lines_removed: 0
  untracked_files:
    - "src/auth/refresh.ts"
  recent_commits:
    - "abc1234 feat(auth): add refresh token endpoint"
  diff_excerpt: |
    <first 300 lines of git diff HEAD, fenced as ```diff>
  diff_truncated: true | false
```

If `diff` exceeds 300 lines, set `diff_truncated: true` and only embed the head. The full diff is in git anyway.

### Step 2.5: Redaction Pass (v0.4 NEW — apply privacy rules)

**Critical**: evidence-backed save embeds git diff and tool output. These commonly contain secrets. Apply the redaction rules before any data leaves the conversation context.

#### 2.5a: Auto-apply rules (confidence ≥ 0.9, auto_apply: true)

For each rule with `auto_apply: true`, run the regex against:
- `diff_excerpt`
- All `errors_encountered[*].error` strings
- All `failed_attempts[*].why_failed` strings
- All `key_decisions[*].why_chosen` strings
- All `next_steps[*]` strings

Replace each match with the rule's `mask` token. Track total redactions:
```json
{
  "redactions_applied": [
    {"rule_id": "openai-api-key", "count": 2, "mask": "<REDACTED:openai-key>"},
    {"rule_id": "stripe-key", "count": 1, "mask": "<REDACTED:stripe-key>"}
  ]
}
```

#### 2.5b: User-approval rules (confidence 0.7-0.9, auto_apply: false)

For each match of a rule with `auto_apply: false`:

1. Show the match in context (5 chars before, 5 chars after, masked):
   ```
   ⚠️ 의심 패턴 발견 (rule: phone-international, confidence 0.7):
       "...연락처 +82 10-1234-5678 입니다..."
       위치: failed_attempts[1].why_failed

       이 정보를 마스킹할까요?
   ```

2. AskUserQuestion:
   - "마스킹" → 적용
   - "유지" → 그대로 (의도된 정보)
   - "전체 패턴 한번에 처리" → 같은 rule_id의 모든 매치를 같은 결정 적용

3. **batch shortcut**: 의심 패턴이 5개 이상이면 먼저 통합 질문:
   ```
   12개의 사용자 확인 필요 패턴 발견. 어떻게 처리할까요?
   A) 모두 마스킹 (안전)
   B) 모두 유지 (의도적 노출)
   C) 각각 개별 확인 (12번 질문)
   ```

#### 2.5c: Information-only rules (confidence < 0.7)

Display the matches as info but do not modify:
```
ℹ️ 검출된 패턴 (마스킹 안 함):
  - aws-secret-candidate: 1건 (confidence 0.5 — false positive 가능성 높아 보존)
  - ssh-key-candidate: 1건
```

#### 2.5d: Update frontmatter

Add to the document's frontmatter:
```yaml
redacted_count: 3            # 자동 + 수동 적용 합산
redacted_categories:         # 어떤 카테고리가 마스킹됐나
  - api-key
  - credential
redaction_skipped: 1         # 사용자가 "유지" 선택한 횟수
```

이 필드는 **회상 시 신뢰 신호**로 활용 가능 — "이 노트는 redaction 안 거침" vs "거쳤음".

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

Before writing the new note, find existing vault docs that should link to it:

```bash
# Build keyword set: tech_stack words + decision keywords + service names
KEYWORDS=$(echo "$TECH_STACK $DECISION_TERMS $SERVICE_NAMES" | tr ' ' '\n' | sort -u | tr '\n' '|' | sed 's/|$//')
grep -ril -E "$KEYWORDS" "$OBSIDIAN_VAULT" --include="*.md" 2>/dev/null | head -10
```

Convert matches to vault-relative paths for the `related_docs` frontmatter field. The body section `## 관련 문서` will render these as `[[wikilinks]]`.

### Step 5: Generate Document

**File path**: `$OBSIDIAN_VAULT/작업기록/{category}/YYYY-MM-DD_{slug}.md`

**Slug rules**:
- Korean characters allowed
- Spaces → hyphens
- Strip only `\ / : * ? " < > |`
- Max 60 chars
- If empty after stripping, use first 8 chars of session id or "세션-기록"

**Document template**:

```markdown
---
type: {session-log | decision | troubleshooting | meeting-notes}
date: {ISO-8601 with HH:mm}
topic: "{topic from 3a}"
category: {세션기록 | 의사결정 | 트러블슈팅 | 회의록}
status: {done | in-progress | decided | resolved}
participants: [Claude, User]
services: {tech_stack and service names from analysis}
tags: {auto-generated keywords}
related_docs: {array of vault-relative paths from Step 4}
# Evidence-backed extensions:
schema_version: "evidence-v1"
git_repo: "{absolute path of project, or 'n/a'}"
git_branch: "{current branch, or 'n/a'}"
git_unavailable: {true | false}
diff_truncated: {true | false}
# Privacy extensions (v0.4):
redacted_count: {N}
redacted_categories: [api-key, credential, pii]
redaction_skipped: {N}
changed_files:
  - path: "src/auth/jwt.ts"
    lines_added: 87
    lines_removed: 12
key_decisions:
  - decision: "..."
    alternatives_considered: ["..."]
    why_chosen: "..."
failed_attempts:
  - tried: "..."
    why_failed: "..."
errors_encountered:
  - error: "..."
    where: "..."
    resolution: "..."
unresolved_risks:
  - "..."
next_steps:
  - "..."
---

# {topic}

## 요약
{1-2 sentence summary in Korean — what was accomplished and what state things are in now}

## 주요 결정
{For each entry in key_decisions:}
- **{decision}** — 선택 이유: {why_chosen}. 검토한 대안: {alternatives_considered.join(", ")}.
{If empty: write "이 세션에서 특별한 아키텍처 결정은 없었습니다."}

## 시도했지만 실패한 접근
{For each entry in failed_attempts:}
- {tried} → {why_failed}
{If empty: omit this section entirely.}

## 발생한 에러
{For each entry in errors_encountered:}
- `{error}` ({where})
  → 해결: {resolution}
{If empty: omit this section.}

## 변경된 파일
{For each entry in changed_files:}
- `{path}` (+{lines_added} / -{lines_removed})

{If untracked_files exist:}
**신규 파일:**
- `{path}` (untracked)

## Diff 요약
```diff
{diff_excerpt — first 300 lines of git diff}
```
{If diff_truncated: "_(전체 diff는 git에 보관됨. `git diff HEAD~1` 으로 확인 가능)_"}

## 미해결 리스크
{For each entry in unresolved_risks:}
- ⚠️ {risk}
{If empty: write "현재 알려진 미해결 리스크 없음."}

## 다음 단계
{For each entry in next_steps:}
- [ ] {step}
{If empty: omit this section.}

## 관련 문서
{For each entry in related_docs:}
- [[{vault-relative path without .md}]]
{If empty: omit this section.}
```

### Step 6: Git Commit (vault-side)

If the vault is a git repository:

```bash
cd "$OBSIDIAN_VAULT"
git add "작업기록/{category}/{YYYY-MM-DD}_{slug}.md"
git commit -m "memory: {category} — {topic}"
```

If the vault is not a git repo, skip the commit and note "_(Git 미사용 — 수동 백업 권장)_" in the success message.

### Step 7: Confirm

Print:

```
✅ 메모리 저장 완료: 작업기록/{category}/{YYYY-MM-DD}_{slug}.md

캡처된 evidence:
  - 변경 파일: {N}개 (+{added}/-{removed})
  - 의사결정: {N}개
  - 실패한 시도: {N}개
  - 발생한 에러: {N}개
  - 미해결 리스크: {N}개
  - 다음 단계: {N}개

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

7. **모든 패턴 자동 마스킹** (v0.4) — confidence < 0.9 규칙은 사용자 확인. UUID, 내부 IP 등은 메모리 가치가 있을 수 있음. 보수적이되 무차별적이지 않게.

8. **redacted_count 누락** (v0.4) — frontmatter에 redaction 메타데이터가 없으면 회상 시 신뢰도 평가 불가. 0이라도 명시.

## Helper Command (optional — for complex sessions)

If the conversation analysis is complex, you can offload mechanical extraction to:

```bash
node scripts/vault-ops.mjs session-save \
  --topic "<topic>" \
  --category "의사결정" \
  --type "decision" \
  --schema-version "evidence-v1" \
  --evidence-json "<path to JSON file with key_decisions, failed_attempts, etc.>"
```

This script handles slug generation, frontmatter serialization, and git commit. Use it when manual writing of the YAML frontmatter is error-prone (e.g., decisions with complex nested data).

For simple sessions, direct Write tool is faster.
