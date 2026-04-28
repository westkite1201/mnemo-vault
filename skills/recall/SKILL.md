---
name: recall
description: >
  Retrieve relevant past context from the Obsidian vault using a 3-stage hybrid pipeline:
  grep candidates → LLM ranking with reasons → ranked top-K with evidence excerpts.
  Replaces v0.2 grep-only recall. The LLM stage uses the existing Claude session (no
  separate embedding model required) and produces ranked results with explicit "why
  matched" justifications. Triggers: 회상, 기억나, 이전에, 어떻게 했지, recall, remember,
  how did we, what did we decide, past decision, 이슈 해결, 작업 기록, 이전 작업, 과거,
  히스토리, 히스토리 확인, 찾아줘, 검색, find, search vault, what was the decision on,
  how was X implemented
version: 0.3.0
allowed-tools:
  - Bash
  - Read
  - Glob
  - Grep
---

# Recall Skill v0.3 — Ranked Recall with Reasons

## What changed from v0.2

v0.2 returned grep matches sorted by file mtime. No ranking, no "why matched" explanation. The user got a list of file paths and had to read each to figure out which was actually relevant.

v0.3 ranks the candidates with the same Claude session that's holding the conversation, producing:

- **Ranked top-K** (default K=5) with confidence scores
- **Why matched** — one sentence per result explaining what made it relevant
- **Evidence excerpts** — the specific frontmatter field or body section that triggered the match

No separate embedding model. No new infrastructure. Just smarter use of the LLM already in the loop.

## When to Activate

Trigger when the user asks anything implying historical context:
- Past decisions ("어떻게 결정했지?", "what did we decide?")
- Previous implementations ("어떻게 구현했지?", "how was X done?")
- Resolved issues ("어떻게 풀었지?", "how did we fix?")
- Domain knowledge ("API 명세 어디에?", "where's the spec for?")

Also activate when the orchestrator command (`/mnemo-vault:recall`) runs.

## Pipeline

```
User query
    ↓
[Stage 1] Environment check + keyword extraction
    ↓
[Stage 2] Candidate retrieval (grep + catalog)  ← deterministic, fast
    ↓ (up to 20 candidates)
[Stage 3] LLM ranking with reasons              ← Claude judgment
    ↓ (top-5)
[Stage 4] Evidence excerpt extraction           ← Read top-5 files
    ↓
[Stage 5] Format output                         ← ranked list with reasons
```

---

### Stage 1: Environment & Keywords

```bash
[ -z "$OBSIDIAN_VAULT" ] && echo "vault not configured" && exit 1
[ ! -d "$OBSIDIAN_VAULT" ] && echo "vault directory missing" && exit 1
```

Extract keywords from the user's query:
- Strip Korean particles (`은/는/이/가/을/를/도/에서/의/로`)
- Strip English stopwords (`the/a/is/was/we/did/how/what`)
- Strip common question words (`어떻게/뭐/왜/언제/했지/했더라`)
- Keep noun-like tokens with length ≥ 2

If keyword count is 0 → query is too vague. Print "쿼리가 너무 모호합니다. 좀 더 구체적인 키워드를 사용하세요." and stop.

### Stage 2: Candidate Retrieval (deterministic)

Run two parallel searches and merge results:

**2a. Grep search (body content):**
```bash
KEYWORDS_PATTERN=$(echo "$KEYWORDS" | tr '\n' '|' | sed 's/|$//')
grep -ril -E "$KEYWORDS_PATTERN" "$OBSIDIAN_VAULT" --include="*.md" 2>/dev/null \
  | head -30
```

**2b. Catalog search (metadata):**
```bash
CATALOG="$OBSIDIAN_VAULT/.mnemo-vault/session-catalog.json"
if [ -f "$CATALOG" ]; then
  node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/vault-ops.mjs" \
    recall --query "$QUERY" 2>/dev/null
fi
```

**2c. Type-aware filter** (when query implies a type):
- "이전 결정" / "past decision" / "의사결정" → grep `type: decision`
- "트러블슈팅" / "troubleshooting" / "버그" / "에러" → grep `type: troubleshooting`
- "회의" / "meeting" → grep `type: meeting-notes`
- "세션 기록" / "session log" → grep `type: session-log`

Apply type filter as additional constraint, not replacement.

**Merge & dedupe** the results into a candidate list, capped at **20 entries**.

If 0 candidates → no need to call LLM. Output: "관련 회상 결과가 없습니다." and stop.

### Stage 3: LLM Ranking with Reasons

This is the new stage in v0.3. For each candidate, you (Claude) read its **frontmatter only** (not the full body) and produce a structured ranking.

**Why frontmatter only**: Saves tokens. Frontmatter has type/topic/services/related_docs/key_decisions/failed_attempts — enough for ranking. Full bodies are read only for top-5 in Stage 4.

#### Cost notice (v0.4.1 — first ranked recall in a session)

If this is the first `mode: ranked` invocation in the current Claude Code session, briefly notify the user one time:

```
ℹ️ ranked recall은 Anthropic API 호출이 필요합니다 (본인 API 키 사용).
   호출당 약 $0.012–0.020 (Sonnet 기준). grep 모드는 무료입니다.
   비용을 피하려면 다음번엔 mode: grep을 명시하세요.
```

After the first notice, do NOT repeat it within the same session. If `mode` is unspecified, default to `grep` (the offline path) — promote `ranked` only when the user explicitly asks for higher recall quality OR when grep returns 0 candidates.

This is a soft cost-disclosure, not a confirmation gate. Users running automated flows (e.g. `/mnemo-vault:eval`) should not be blocked by the notice.

**Procedure**:

1. For each candidate file path, run `head -40 <file>` (or up to the closing `---` of frontmatter) to extract frontmatter.

2. Build a candidates summary array:
```json
[
  {
    "path": "작업기록/의사결정/2026-04-23_jwt-마이그레이션.md",
    "type": "decision",
    "topic": "JWT 인증 마이그레이션",
    "date": "2026-04-23T14:30",
    "services": ["auth", "api"],
    "key_decisions": ["Redis로 refresh token 저장"],
    "unresolved_risks": ["Redis 다운 시 폴백 미구현"]
  },
  ...
]
```

3. **You internally rank these candidates** based on:
   - **Lexical match strength** — how directly the candidate's topic/services/decisions reference the query terms
   - **Semantic relevance** — does this answer what the user is actually asking, even if exact terms differ
   - **Recency** — newer is slightly preferred for "current state" queries
   - **Type match** — if query implies a type, matching type ranks higher
   - **Negative case** — if no candidate truly matches, return empty with "관련 결과 없음"

4. Output internal ranking JSON:

```json
{
  "ranked": [
    {
      "rank": 1,
      "path": "작업기록/의사결정/2026-04-23_jwt-마이그레이션.md",
      "score": 0.94,
      "why_matched": "주제가 'JWT 인증 마이그레이션'으로 쿼리의 'JWT'와 정확 매칭. type:decision이라 의사결정 의도와 일치. unresolved_risks에 'Redis 폴백 미구현' 명시됨."
    },
    {
      "rank": 2,
      "path": "작업기록/세션기록/2026-04-22_oauth-setup.md",
      "score": 0.71,
      "why_matched": "JWT 마이그레이션의 직전 단계인 OAuth 설정 세션. 컨텍스트 보강용."
    }
  ]
}
```

**Score guidance** (informal — for self-calibration, not displayed):
- 0.9+: 정확한 의도 매칭, 정답이 거의 확실
- 0.7-0.9: 강한 매칭, 직접 관련
- 0.5-0.7: 부분 매칭, 보조 정보
- 0.3-0.5: 약한 매칭, 의심스러움
- < 0.3: 제외 (출력하지 않음)

**Cap output at 5 items**. If fewer than 5 are above 0.3, return only those.

**Negative case detection**: If the query is clearly off-topic for the vault (e.g., "GraphQL 셋업" but vault has zero GraphQL content), the ranked array MUST be empty. Print: "관련 회상 결과가 없습니다. ({why no match in 1 sentence})" and stop. Do NOT invent or stretch matches.

### Stage 4: Evidence Excerpt Extraction

For each item in the ranked top-5, read the file body (Read tool) and extract:

- The 1-2 paragraphs most relevant to the query (limit ~200 chars per result)
- For decisions: the specific decision + alternatives_considered
- For troubleshooting: the error + resolution
- For session-log: the summary section

Build the final result objects:

```json
{
  "rank": 1,
  "path": "...",
  "topic": "...",
  "date": "...",
  "type": "decision",
  "score": 0.94,
  "why_matched": "...",
  "excerpt": "Redis로 refresh token을 저장하기로 결정. 대안: DB 영구 저장(부하 부담), JWT 자체 인코딩(무효화 불가). Redis는 만료 자동, 즉시 무효화 가능."
}
```

### Stage 5: Format Output

Present in this Korean format:

```
📋 회상 결과 (3개)

[1순위 · 0.94] 2026-04-23 · 의사결정
   📄 작업기록/의사결정/2026-04-23_jwt-마이그레이션.md
   🎯 매칭 이유: 주제가 'JWT 인증 마이그레이션'으로 정확 매칭. type:decision.
   📝 발췌: Redis로 refresh token을 저장하기로 결정. 대안: DB 영구 저장(부하 부담), JWT 자체 인코딩(무효화 불가).
   ⚠️ 미해결: Redis 다운 시 폴백 미구현

[2순위 · 0.71] 2026-04-22 · 세션기록
   📄 작업기록/세션기록/2026-04-22_oauth-setup.md
   🎯 매칭 이유: JWT 마이그레이션 직전 단계 (OAuth 설정).
   📝 발췌: ...

[3순위 · 0.52] ...
```

**Negative case output**:
```
관련 회상 결과가 없습니다.
({short reason — e.g., "GraphQL 관련 노트가 vault에 없습니다. 다른 키워드로 시도해보세요."})
```

**Vague query output**:
```
쿼리가 너무 모호합니다. 다음 중 하나처럼 구체화해보세요:
- "JWT 인증 어떻게 결정했지?"
- "지난주 트러블슈팅 정리"
- "결제 시스템 의사결정"
```

### Stage 6: Integration with Current Question

After presenting recalled context, **proactively connect it to the current task**. This is what makes recall actually useful (not just a search engine).

Templates:

- "이전에 X라고 결정하셨네요. 지금도 동일하게 적용할까요?"
- "Y에서 비슷한 트러블슈팅이 있었습니다. 같은 해결책 시도해볼까요?"
- "⚠️ 6개월 전에 동일한 문제를 풀었습니다. 같은 함정에 다시 빠지지 않도록 그 해결책을 따르세요."
- "현재 미해결 리스크 N개가 이 영역에 있습니다. 작업 전에 검토하세요."

Use the appropriate template based on the recalled type and the user's current intent.

---

## Anti-Patterns (avoid)

1. **Score inflation** — 모든 결과에 0.8+ 점수를 매기지 마라. 정직한 등급이 사용자 신뢰의 근거다.

2. **환각 매칭** — 0개 매칭이 정답이면 정직하게 "없음"을 반환하라. 억지로 만들어내지 마라.

3. **Body 전체 임베딩** — Stage 3에서 body까지 읽지 마라. frontmatter만으로 랭킹. body는 top-5만.

4. **why_matched 한 단어 응답** — "관련성 높음" 같은 응답은 가치 없다. 어떤 필드의 어떤 값이 매칭됐는지 명시하라.

5. **카테고리 무시** — 사용자가 "트러블슈팅"이라 했으면 type:decision을 1순위로 올리지 마라. 의도된 type 우선.

---

## Helper Command (optional)

For complex queries or when you want to delegate ranking to a separate agent context:

```bash
node scripts/recall-rank.mjs \
  --vault "$OBSIDIAN_VAULT" \
  --query "<query>" \
  --candidates-file "<candidates.json>" \
  --top-k 5
```

This script (to be added in v0.3 or v0.4) will perform ranking via a sub-agent call. For now, the inline procedure above is faster.

---

## Performance Notes

- Stage 1 + 2: < 200ms (deterministic shell)
- Stage 3: ~1-3s (LLM ranking on 20 candidates' frontmatter, ~3KB)
- Stage 4: ~500ms (read 5 files)
- Total: ~2-4s per recall

Token cost per recall: ~3-5K input + ~500 output = ~$0.012-0.020 (Claude Sonnet).

This is well under the cost of the user manually re-deriving the answer (which would burn 20-30K tokens reading code).
