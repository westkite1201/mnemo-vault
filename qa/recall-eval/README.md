# Recall Quality Evaluation Harness

> v0.3 신규. 회상 시스템의 precision/recall/MRR을 객관 측정.

## 왜 필요한가

mnemo-vault의 핵심 가치는 **회상**이다. 그런데 회상이 정말 잘 되는지는 누구도 측정한 적이 없었다. "써보면 좋을 것 같다" 수준의 vibes-based 평가만 존재.

이 하네스는 그것을 바꾼다. 30개 gold queries로 회상 시스템에 채점을 매긴다. v0.3에서 추가될 `ranked` 모드가 v0.2의 `grep` 모드보다 정말로 더 좋은지 객관 비교 가능.

## 구조

```
qa/recall-eval/
├── README.md              ← 이 파일
├── gold-queries.json      ← 30개 시나리오 (placeholder paths)
├── eval.mjs               ← 평가 실행 스크립트
└── (results-*.json)       ← 실행 결과 (gitignored 권장)
```

## 측정 지표

| 지표 | 의미 | 좋은 값 |
|------|------|--------|
| **precision@5** | top-5 결과 중 정답 비율 | 0.5 이상 |
| **recall@5** | 정답 중 top-5에 포함된 비율 | 0.7 이상 |
| **MRR** | 첫 정답의 역순위 평균 (1순위=1.0, 5순위=0.2) | 0.6 이상 |
| **pass_rate** | `expected_min_rank` 충족 비율 | 0.7 이상 |

## 실행

### 기본 평가

```bash
node qa/recall-eval/eval.mjs --vault "$OBSIDIAN_VAULT" --mode grep
```

### 모드 비교

```bash
for m in grep catalog ranked; do
  node qa/recall-eval/eval.mjs --vault "$OBSIDIAN_VAULT" --mode "$m" \
    --out "results-$m-$(date +%Y%m%d).json"
done
```

### Custom queries

```bash
node qa/recall-eval/eval.mjs --vault "$OBSIDIAN_VAULT" --mode grep \
  --queries-file my-vault-queries.json
```

또는 `/mnemo-vault:eval` 명령으로 인터랙티브 실행.

## Custom Gold Queries 만들기

기본 `gold-queries.json`은 **placeholder paths**를 사용한다 (예: `작업기록/의사결정/2026-04-23_jwt-마이그레이션.md`). 본인 vault에는 그런 파일이 없을 가능성이 높다.

본인 vault용 custom queries 만드는 절차:

1. **기존 노트 5~10개 선정** — 자주 회상하고 싶은 의사결정/트러블슈팅
2. **각 노트에 대해 자연어 쿼리 1~3개 작성** — 미래의 본인이 던질 만한 질문
3. **JSON 빌드**:

```json
{
  "schema": "mnemo-vault/recall-eval/gold-queries/v1",
  "queries": [
    {
      "id": "my-001",
      "category": "exact-match-decision",
      "query": "OAuth 인증 어떻게 결정했지",
      "expected_notes": ["작업기록/의사결정/2025-11-03_oauth-도입.md"],
      "expected_min_rank": 1,
      "why": "정확 매칭. 1순위 필수."
    }
  ]
}
```

4. **저장**: `qa/recall-eval/gold-queries.custom.json`
5. **실행**: `--queries-file gold-queries.custom.json`

## 카테고리 가이드

평가 결과는 카테고리별로 분해된다. 이는 어떤 종류의 회상에서 약한지 진단하기 위함이다.

| 카테고리 | 의미 | 약하면 의미 |
|---------|------|----------|
| exact-match-decision | 정확한 키워드로 의사결정 회상 | 노트 본문에 검색 키워드가 누락 |
| fuzzy-keyword | 비슷한 의미의 다른 단어로 회상 | grep으로는 한계, ranked recall 필요 |
| troubleshooting-recall | 과거 트러블슈팅 회상 | session-save의 errors_encountered 빈약 |
| service-domain | 도메인 필터링 (예: "결제 관련") | services frontmatter 필드 비일관 |
| time-bounded | "지난주", "어제" 등 시간 필터 | date 필드 활용 미흡 |
| implicit-recall | 사용자가 회상 의도 안 밝힌 케이스 | recall이 사용자 의도 추론 못 함 |
| failed-attempts-recall | 실패한 시도 회상 | failed_attempts 필드 누락 |
| negative-case | 정답이 없어야 하는 쿼리 | 환각 — 없는 회상을 만들어냄 |
| english-query | 영어 쿼리 → 한국어 노트 | 다국어 매핑 약함 |
| vague-question | 너무 모호한 쿼리 | 시스템이 되묻지 않고 추측 |
| unresolved-risks | 미해결 리스크 회상 | unresolved_risks 필드 누락 |
| cross-reference | 여러 관련 노트 동시 회상 | related_docs/wikilink 활용 미흡 |
| specific-file | 파일 경로 기반 회상 | changed_files 필드 누락 |
| decision-with-alternatives | 대안 검토 회상 | alternatives_considered 필드 빈약 |
| recent-activity | 최근 활동 요약 | catalog freshness 부족 |
| service-troubleshooting | 도메인 + type 교차 필터 | type 필드 일관성 부족 |
| long-query | 긴 쿼리 (구체적) | 토큰 절단 또는 키워드 과도 매칭 |
| domain-vocabulary | 도메인 약어 (RLS, JWT 등) | tags 또는 본문 키워드 부족 |
| person-mention | 참여자 기반 회상 | participants 필드 비일관 |
| regression-warning | 과거 풀었던 문제 재출현 | 회상이 동작 안 하면 같은 함정에 빠짐 |
| tool-usage | 도구 기반 회상 (예: Prisma) | tools_used 또는 tech_stack 누락 |
| abstract-question | 추상 → 구체 매핑 | LLM 추론 미흡 |
| negation | 부정 쿼리 ("안 한 것") | 일반 회상으로는 어려움 |
| incremental-detail | 부분 키워드로 회상 | grep 정확도 한계 |
| duplicate-suspicion | 동일 주제 다중 결정 | 변천사 추적 |
| next-steps-recall | 미뤄둔 작업 회상 | next_steps 필드 + status 필터 |
| wide-search | 광범위 주제 | recall@5 측정 |
| exact-error-message | 에러 메시지 정확 매칭 | errors_encountered 활용 |
| tech-history | 기술 변천사 | date + tech_stack 정렬 |
| current-state | "지금" 상태 | 가장 최근 status:done 결정 |

## 베이스라인 가이드

빈 vault에서 실행하면 약 13.3% pass rate (negative case 4개만 통과). 이게 floor.

목표 (실제 vault, 본인 custom queries 기준):
- v0.2 grep: 30~40% pass rate
- v0.3 ranked: 60~80% pass rate
- v0.4 (가설) embedding: 75~90% pass rate

만약 v0.3 ranked가 v0.2 grep 대비 1.5x 개선이 안 나오면, v0.4에서 임베딩 도입을 진지하게 검토한다.

## v3 후보

- 임베딩 옵션 (Voyage AI / OpenAI / Ollama)
- Custom query 자동 생성 (vault 노트 → query 추출 LLM 보조)
- 시계열 트렌드 차트 (results-*.json 누적 분석)
