---
description: "Recall 품질 평가 — gold queries로 회상 시스템의 precision/recall 측정"
argument-hint: "[grep | catalog | ranked | compare]"
allowed-tools: Bash, Read, Write, AskUserQuestion
---

## Context
- OBSIDIAN_VAULT: !`echo "${OBSIDIAN_VAULT:-not set}"`
- Plugin root: `${CLAUDE_PLUGIN_ROOT}`
- Gold queries: `${CLAUDE_PLUGIN_ROOT}/qa/recall-eval/gold-queries.json`

## Your Task

You are the recall quality evaluator. Run the eval harness against the user's vault and report metrics.

---

## Phase 0: Preflight

If `$OBSIDIAN_VAULT` is "not set" or directory doesn't exist:
- Print: "OBSIDIAN_VAULT가 설정되지 않았습니다. `/mnemo-vault:setup`을 먼저 실행하세요."
- STOP.

If `gold-queries.json` doesn't exist or is empty:
- Print: "gold queries 파일이 없습니다. `${CLAUDE_PLUGIN_ROOT}/qa/recall-eval/gold-queries.json`을 확인하세요."
- STOP.

---

## Phase 1: Mode Selection

If the user passed an argument (`grep` / `catalog` / `ranked` / `compare`), use it directly.

Otherwise ask via AskUserQuestion:

```json
{
  "questions": [{
    "question": "어떤 회상 모드를 평가할까요?",
    "header": "평가 모드",
    "multiSelect": false,
    "options": [
      {"label": "grep", "description": "기본 키워드 매칭 (v0.2 baseline)"},
      {"label": "catalog", "description": "session-catalog.json 기반 매칭"},
      {"label": "ranked", "description": "로컬 weighted ranked recall (v0.3)"},
      {"label": "compare", "description": "3가지 모드 모두 실행하여 비교"}
    ]
  }]
}
```

---

## Phase 2: Customize Gold Queries (optional warning)

The default `gold-queries.json` contains 30 generic queries with placeholder `expected_notes` paths. Before reporting metrics, warn the user:

```
⚠️ 기본 gold queries는 일반 케이스용 placeholder입니다.
   본인 vault에 맞춰 expected_notes 경로를 채우면 정확도가 훨씬 올라갑니다.

   본인 vault 기준 gold queries를 만드는 가장 빠른 방법:
   1. 기존 작업기록/ 노트 5~10개 선정
   2. 각 노트에 대해 "이 노트를 회상할 만한 자연어 쿼리" 1~3개 작성
   3. qa/recall-eval/gold-queries.custom.json으로 저장
   4. /mnemo-vault:eval --queries-file qa/recall-eval/gold-queries.custom.json
```

Ask via AskUserQuestion:

```json
{
  "questions": [{
    "question": "기본 gold queries로 진행할까요, 본인 custom 파일을 사용할까요?",
    "header": "Queries 선택",
    "multiSelect": false,
    "options": [
      {"label": "기본 (gold-queries.json)", "description": "30개 generic 시나리오"},
      {"label": "Custom 파일 지정", "description": "경로를 직접 입력"}
    ]
  }]
}
```

If "Custom" → ask for path via AskUserQuestion (Other field for free-text).

---

## Phase 3: Execute

Compose the command:

```bash
QUERIES_ARG=""
[ -n "$CUSTOM_QUERIES_PATH" ] && QUERIES_ARG="--queries-file \"$CUSTOM_QUERIES_PATH\""

OUT_PATH="$OBSIDIAN_VAULT/.mnemo-vault/eval-results-$(date +%Y%m%dT%H%M%S).json"

node "${CLAUDE_PLUGIN_ROOT}/qa/recall-eval/eval.mjs" \
  --vault "$OBSIDIAN_VAULT" \
  --mode "$MODE" \
  $QUERIES_ARG \
  --out "$OUT_PATH"
```

For `compare` mode, run all three modes sequentially and merge results:

```bash
for m in grep catalog ranked; do
  node "${CLAUDE_PLUGIN_ROOT}/qa/recall-eval/eval.mjs" \
    --vault "$OBSIDIAN_VAULT" --mode "$m" \
    --out "$OBSIDIAN_VAULT/.mnemo-vault/eval-$m-$(date +%Y%m%dT%H%M%S).json"
done
```

---

## Phase 4: Report

Parse the JSON output. Present a clean Korean summary:

### Single mode result template:

```
📊 회상 품질 평가 결과 ({mode} 모드)

전체 쿼리: {n}개
통과 (expected_min_rank 충족): {passed}/{n} ({pass_rate}%)

평균 지표:
  • precision@5: {precision_at_5_mean}    (top-5 중 정답 비율)
  • recall@5:    {recall_at_5_mean}       (정답 중 top-5에 포함된 비율)
  • MRR:         {mrr_mean}               (첫 정답의 역순위 평균)

카테고리별 통과율:
  exact-match-decision     {pass_rate}% (n={count})
  troubleshooting-recall   {pass_rate}% (n={count})
  service-domain           {pass_rate}% (n={count})
  ...

가장 약한 카테고리 3개:
  1. {cat}: {pass_rate}% — {추천 개선 방향}
  2. ...

상세 결과: {OUT_PATH}
```

### Compare mode result template:

```
📊 회상 모드 비교

| 지표              | grep   | catalog | ranked  |
|------------------|--------|---------|---------|
| precision@5      | 0.42   | 0.51    | 0.78    |
| recall@5         | 0.38   | 0.49    | 0.74    |
| MRR              | 0.31   | 0.45    | 0.69    |
| pass rate        | 33%    | 50%     | 80%     |

승자: ranked (precision @5 +0.36 vs grep)
약점: ranked가 negative-case 카테고리에서 grep보다 낮음

상세 결과: 3개 파일 저장됨
```

---

## Phase 5: Action Suggestions

Based on the lowest-scoring categories, suggest specific actions:

| 약한 카테고리 | 추천 |
|------------|------|
| `exact-match-decision` | grep으로 충분해야 함. 만약 낮으면 노트 작성 시 query에 사용될 키워드를 본문에 명시 |
| `troubleshooting-recall` | session-save에서 errors_encountered 필드를 더 자세히 캡처 |
| `service-domain` | frontmatter `services` 필드를 일관되게 채우기 |
| `unresolved-risks` | session-save에서 unresolved_risks 빠뜨리지 않기 (anti-pattern 참고) |
| `negative-case` | 회상 과잉 매칭 방지 — recall 매뉴얼에 "정답 없으면 빈 결과 반환" 명시 |
| `english-query` | 노트에 영어 키워드도 포함하거나, 영어 쿼리를 한국어로 변환하는 단계 추가 |

Print 1-3 actionable suggestions based on the actual weak categories in the results.

---

## Notes

- 평가 결과는 `$OBSIDIAN_VAULT/.mnemo-vault/eval-results-*.json`에 자동 저장됨.
- 동일 모드를 시간 차로 여러 번 실행하면 회상 품질의 시계열 추이를 볼 수 있음.
- `compare` 모드는 모드별 시간 차이가 있음. ranked는 로컬 scoring이라 API 비용 없이 실행됨.
