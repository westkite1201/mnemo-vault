# Mnemo-vault — 변경 이력 (v0.2 → v0.4.2)

> **이 문서는?** Mnemo-vault는 [`hongdangmoo49/oh-my-obsidian`](https://github.com/hongdangmoo49/oh-my-obsidian)을
> 포크하여 마개조한 결과물입니다. 본 문서는 **upstream 대비 mnemo-vault가 추가/변경한 모든 것**의 변경 이력입니다.
>
> 작업 기간: 2026-04-28 ~ 2026-05-30 (v0.2 + v0.3 + v0.4 1세션 압축, v0.4.1 hardening 패치, v0.4.2 plugin cache refresh 포함)
> 작업자: westkitedev (with Claude Opus 4.7 + Codex 독립 평가)
> Upstream Baseline: `hongdangmoo49/oh-my-obsidian` (2026-04-23 기준 main)
> v0.2 목표: 셋업 마찰 제거 + session-save evidence-backed 격상
> v0.3 목표: 측정 가능한 회상 — 평가 하네스 + ranked recall + health 진단
> v0.4 목표: vault 위생 + 시크릿 차단 — hygiene 명령 + redaction rules + **mnemo-vault 리브랜드**
> v0.4.1 목표: 공식 마켓 제출 직전 ship-readiness — 사용자 동의 / offline ranked 동작 명시 / 기여 가이드
> v0.4.2 목표: Claude Code plugin cache refresh — lifecycle hook 수정본을 설치/업데이트 경로로 전달

---

## 무엇을 바꿨나 (한 줄 요약)

### v0.2
1. **셋업 인터뷰 6라운드 → 자동 분석 + 1번 확인**
2. **session-save가 단순 요약 → evidence-backed 메모리** (git diff + 실패 시도 + 미해결 리스크 캡처)

### v0.3
3. **회상 품질 평가 하네스 추가** (30개 gold queries + precision/recall/MRR 측정)
4. **recall이 grep만 → 3-stage 하이브리드 ranked recall** (local weighted ranking + why_matched, 임베딩 없이)
5. **`/mnemo-vault:health` 진단 명령** (9개 체크 + 자동 fix 옵션)

### v0.4
6. **`/mnemo-vault:hygiene` 명령** (중복 노트 / 깨진 위키링크 / 오래된 노트 정리)
7. **시크릿 redaction 규칙** (24개 패턴 + auto-apply / audit metadata 정책)
8. **session-save Step 2.5에 redaction pass 통합** (vault에 시크릿 박힘 차단)
9. **PRIVACY.md 가이드** (redaction helper + `_private/` 수동 패턴 + 사고 회복 절차)

### v0.4.1 (ship-readiness 패치)
10. **README 최상단 ⚠️ 경고 배너** (privacy / offline ranked 동작 / 플랫폼 지원 명시)
11. **setup.md Phase 0.5 — Privacy Disclosure 사용자 동의 단계** (`~/.mnemo-vault/privacy-acknowledged.json` 1회 기록)
12. **recall SKILL Stage 3 — local ranked scoring 명시** (API 키/외부 비용 없음)
13. **CONTRIBUTING.md** (best-effort 정책 + PR 워크플로우 + 시크릿 hygiene 가이드)
14. **GitHub Issue/PR 템플릿** (`.github/ISSUE_TEMPLATE/{bug,feature,security}.md` + `PULL_REQUEST_TEMPLATE.md`)

### v0.4.2 (plugin cache refresh)
15. **Claude/Codex lifecycle hook 수정본 배포용 version bump**
    - `mnemo-vault@mv`가 같은 `0.4.1` cache를 계속 쓰지 않도록 Claude plugin manifest와 marketplace version을 `0.4.2`로 올림.
    - Codex plugin manifest와 helper `pluginVersion`도 `0.4.2`로 맞춰 설치 상태와 setup-state 기록을 일관화.
    - 실제 lifecycle hook 동작 변경은 PR #18에서 들어갔고, v0.4.2는 그 변경을 plugin update 경로로 전달하기 위한 배포 패치.

---

## 변경된 파일

### v0.2 변경

| 파일 | Before | After | 변화 | 백업 |
|------|--------|-------|------|------|
| `commands/setup.md` | 673 lines | 767 lines | +161 / −71 | `setup.original.md` |
| `agents/vault-architect.md` | 38 lines | 230 lines | 거의 재작성 | (git history) |
| `skills/session-save/SKILL.md` | 108 lines | 334 lines | 거의 재작성 | `SKILL.original.md` |
| `agents/socratic-interviewer.md` | 88 lines | 100 lines | deprecation notice 추가 | (git history) |

### v0.3 변경/신규

| 파일 | Before | After | 변화 | 비고 |
|------|--------|-------|------|------|
| `skills/recall/SKILL.md` | 72 lines | 287 lines | 3-stage 하이브리드 재작성 | 백업: `SKILL.original.md` |
| `commands/eval.md` | — | 189 lines | 신규 — `/mnemo-vault:eval` 명령 | — |
| `commands/health.md` | — | 300 lines | 신규 — `/mnemo-vault:health` 명령 | — |
| `qa/recall-eval/gold-queries.json` | — | 298 lines | 신규 — 30개 gold queries | — |
| `qa/recall-eval/eval.mjs` | — | 294 lines | 신규 — 평가 엔진 | — |
| `qa/recall-eval/README.md` | — | 137 lines | 신규 — 사용 가이드 | — |

### v0.4 변경/신규

| 파일 | Before | After | 변화 | 비고 |
|------|--------|-------|------|------|
| `commands/hygiene.md` | — | 246 lines | 신규 — `/mnemo-vault:hygiene` 명령 | duplicates/links/stale 3 서브액션 |
| `config/redaction-rules.json` | — | 219 lines | 신규 — 24개 시크릿 패턴 | confidence 점수 + 카테고리 분류 |
| `config/PRIVACY.md` | — | 162 lines | 신규 — privacy 가이드 | redaction helper + `_private/` 수동 패턴 |
| `skills/session-save/SKILL.md` | 334 lines | ~395 lines | Step 1.5 + 2.5 (redaction) 추가 | anti-pattern 5→8개 |

추가된 파일 (v0.2-v0.4 누적): 백업본 3개 + MOD-NOTES + 평가 하네스 + hygiene 명령 + privacy config 폴더.

---

## 변경 1: 자동 분석 셋업

### Before (원본 oh-my-obsidian)

upstream `/oh-my-obsidian:setup` 실행 시:

```
Phase 0: Obsidian preflight
Phase 1: 6라운드 소크라테스 인터뷰
  Q1. 볼트 경로?
  Q2. 프로젝트 정체성?
  Q3. 기술 스택?
  Q4. 팀 구조?
  Q5. 핵심 지식 영역?
  Q6. Git 저장소?
Phase 2: vault-architect → 트리 제안
Phase 3+: 빌드 / 히스토리 복원 / Obsidian Git
```

문제: 1인 개발자에게 6라운드 인터뷰는 **짜침**. 본인 코드베이스가 답을 다 갖고 있는데 묻는 게 무의미.

### After (마개조 v0.2)

```
Phase 0: Obsidian preflight (그대로)
Phase 1: AUTO-ANALYSIS
  Step 1.1: PROJECT_TYPE 감지 (code / content / new)
  Step 1.2: 시그널 자동 수집
    - package.json/pyproject.toml/go.mod/Cargo.toml 등 파싱
    - README.md 읽기 (앞 80줄)
    - top-level dirs (build/cache 폴더 필터링)
    - git log 50개 + git shortlog (봇 필터링)
  Step 1.3: analysis_result JSON 합성
  Step 1.4: 1번 확인 (AskUserQuestion)
  Step 1.5: 새 프로젝트라면 → 1개 질문 fallback (4가지 카테고리)
Phase 2: vault-architect (그대로, 입력만 변경)
Phase 3+: (그대로)
```

### 3-way 분류 — 핵심 디자인 결정

원본은 `existing` vs `new` 2-way였지만, v0.2는 3-way:

| project_type | 트리거 | 처리 |
|--------------|--------|------|
| `code` | package.json/pyproject.toml 등 검출 | 풀 분석 (tech stack + domains + activity) |
| `content` | README + 1+ subdir + git history (코드 시그널 없음) | 디렉토리를 그대로 도메인으로 매핑 |
| `new` | 셋 다 없음 | 1개 질문 fallback |

**Why**: da-nang-v3 같은 학습/노트 레포는 코드 시그널이 없지만 새 프로젝트도 아니다. 2-way 분류로는 잘못 라우팅된다.

### vault-architect 매뉴얼 강화

원본: 38줄짜리 추상적 design principles (입력/출력 스키마 없음).
After: 230줄 — Input Schema, Output Schema, 5단계 Design Algorithm, 도메인 한국어 변환표, project_type별 처리 가이드, content/code 2개의 Worked Example.

### 봇 contributor 필터

```bash
git shortlog -sn --all 2>/dev/null \
  | grep -viE '(checkpointer|conductor|claude|cursor|copilot|dependabot|renovate|github-actions|bot$|\[bot\])'
```

**Why**: Conductor 워크스페이스에서 검증 시 `Checkpointer`가 288개 커밋으로 1위, 실제 사용자(`SeoYeonKim`)는 13개. 자동 체크포인트 봇이 팀 규모 추정을 망가뜨림.

### zsh 안전성

원본 `ls *.csproj 2>/dev/null` → zsh nomatch 옵션이 켜져있으면 `(eval): no matches found` 에러.
After: `find . -maxdepth 1 -name "*.csproj" -print -quit` — 글로빙 없이 안전.

---

## 변경 2: Evidence-Backed Session-Save

### Before (원본)

session-save가 캡처하는 것:
- 주제, 카테고리(자동 분류)
- 요약(1-2문장)
- 변경 파일 목록(이름만)
- 다음 단계(추상적)
- 관련 문서(grep으로 발견)

문제: **`git log`로 전부 복원 가능**. 즉 메모리의 고유 가치가 낮음.

### After (마개조 v0.2 — schema_version: evidence-v1)

추가 캡처:

| 필드 | 의미 | 가치 |
|------|------|------|
| `git_branch`, `git_repo` | 작업 브랜치/저장소 | 어느 코드 상태에서 발생했는지 |
| `changed_files` (path/lines_added/lines_removed) | 변경 통계 | git diff --numstat 자동 캡처 |
| `diff_excerpt` (300줄 truncated) | 실제 diff | 코드 컨텍스트 보존 |
| `key_decisions` (decision/alternatives_considered/why_chosen) | 의사결정 + 대안 | **가장 중요** — 왜 이 길을 갔는지 |
| `failed_attempts` (tried/why_failed) | 실패한 시도 | **가장 가치 있음** — 미래의 본인이 같은 함정 회피 |
| `errors_encountered` (error/where/resolution) | 에러 + 해결 | 트러블슈팅 archive |
| `unresolved_risks` | 의식적으로 미룬 것 | 회상 시 경고 가능 |
| `next_steps` (concrete) | 구체적 액션 | "테스트 추가" 같은 추상 금지 |

### Anti-Patterns (SKILL.md에 명시)

1. Vague decisions ("JWT 사용") — alternatives_considered와 why_chosen 누락
2. 빈 unresolved_risks — 거의 모든 작업은 미해결 리스크가 있다
3. 추상적 next_steps ("테스트 추가") — 파일/함수/시나리오 명시 필요
4. diff 전체 임베딩 — 300줄 cap, 나머지는 git에 있음
5. untracked 파일 누락 — `git diff HEAD`는 untracked 미포함, 별도 `git ls-files --others`로 보강

---

## 검증 결과

### Phase 1 자동 분석 (da-nang-v3 시뮬레이션)

```
HAS_CODE=false  (코드 시그널 없음)
HAS_CONTENT=true (README + 디렉토리 + git history 있음)
PROJECT_TYPE=content ✅

→ analysis_result:
{
  "project_name": "da-nang-v3",
  "project_description": "AI 코딩 에이전트 학습 노트 레포",
  "tech_stack": [],
  "detected_domains": ["articles", "docs", "reference", "skills"],
  "team_size_estimate": "1인",
  "recent_themes": ["레퍼런스 분석", "아티클 작성"],
  "is_new_project": false,
  "project_type": "content"
}
```

이 입력을 받은 vault-architect는 매뉴얼의 worked example과 동일한 트리 출력 → ✅ 정합성 확인.

### 한계 케이스

| 케이스 | 결과 |
|--------|------|
| 빈 디렉토리 | `PROJECT_TYPE=new` ✅ |
| package.json만 존재 | `PROJECT_TYPE=code` ✅ |
| 코드 + content 혼합 | `code` 우선 (의도된 동작) ✅ |
| zsh nomatch 회피 | find로 우회 ✅ |
| 봇 contributor 필터 | Checkpointer/Conductor 제거 ✅ |

### Session-save 시뮬레이션 한계 (알려진 v1 이슈)

이번 마개조 작업 자체에 대해 session-save를 가상 실행한 결과:
- 개발 당시 `reference/oh-my-obsidian/`이 untracked 폴더라 `git diff HEAD`에 안 잡힘
- evidence-backed save는 **본인 git tracked 폴더 안에서 일할 때 최대 가치**
- 학습 레포에서 prototype을 untracked 폴더로 만드는 케이스는 limitation

→ 실제 본인 fork에서는 정상 동작. 이번 시뮬레이션은 환경 특성으로 인한 거짓 negative.

---

## 호환성

- **Frontmatter `schema_version: "evidence-v1"`** 추가 — 기존 노트(schema_version 없음)는 v0 시그니처로 인식
- recall은 v0와 v1 노트 모두 읽을 수 있음 (v0는 `key_decisions` 등 새 필드가 없을 뿐)
- **다운그레이드 가능**: _archive/ 폴더의 .original.md 백업본으로 롤백 가능

---

## v0.3 변경 상세

### 1. 평가 하네스 (Codex가 가장 강조한 본질)

문제: v0.2까지 회상 품질이 객관 측정 안 됨. "써보면 좋다" vibes-based 평가만 가능. 미래 결정(임베딩 도입 여부 등)을 데이터로 못 함.

해결:
- `qa/recall-eval/gold-queries.json` — 30개 시나리오, 30개 카테고리 균형 분포
- `qa/recall-eval/eval.mjs` — precision@5 / recall@5 / MRR / pass_rate 측정
- `commands/eval.md` — `/mnemo-vault:eval` 인터랙티브 명령 (모드 선택, custom queries 지원, 카테고리별 분석)

3가지 모드:
- `grep` (v0.2 baseline) — 키워드 매칭만
- `catalog` — session-catalog.json 기반 메타 매칭
- `ranked` (v0.3 핵심) — local weighted ranking + why_matched

핵심 카테고리: exact-match-decision, troubleshooting-recall, service-domain, time-bounded, implicit-recall, failed-attempts-recall, negative-case, english-query, vague-question, unresolved-risks, cross-reference, regression-warning 외 18개. 각 카테고리는 **어느 종류의 회상에서 약한지** 진단용.

빈 vault baseline: pass_rate 13.3% (negative case 4개만 통과). 실제 vault 목표: grep 30~40%, ranked 60~80%.

### 2. Local Ranked Recall (skills/recall/SKILL.md v0.3)

문제: v0.2 recall은 grep만. 키워드 안 맞으면 회상 실패. 결과는 mtime 정렬 (의미와 무관).

해결: 3-stage 하이브리드 파이프라인:

```
Stage 1: 환경 + 키워드 추출 (한국어 particles, 영어 stopwords 제거)
Stage 2: Candidate retrieval (grep + catalog 병렬, 최대 20개) — 결정적, 빠름
Stage 3: local weighted ranking with why_matched (path/frontmatter/excerpt 기반)
Stage 4: Evidence excerpt (top-5 body 읽어 발췌)
Stage 5: 한국어 포맷 출력 (랭킹 + 점수 + 매칭이유)
Stage 6: 현재 질문에 통합 ("이전에 X 결정하셨는데...")
```

**임베딩 없는 시맨틱 회상**: Claude는 이미 세션에 있다. frontmatter 보고 ranking + 매칭 이유 생성. 별도 임베딩 모델/벡터 DB 불필요.

**Negative case 보호**: 매칭 없으면 정직하게 "관련 회상 결과 없음" 반환. 환각 금지가 매뉴얼에 명시.

**Anti-pattern 5가지**: Score inflation, 환각 매칭, body 전체 임베딩, 모호한 why_matched, 카테고리 무시.

비용: 호출당 ~3-5K 입력 + ~500 출력 = $0.012-0.020 (Sonnet 기준). 토큰 절약: frontmatter만 ranking용, body는 top-5만.

### 3. /mnemo-vault:health 진단 명령

문제: v0.2까지 "내 메모리 시스템이 잘 동작하는지" 한 번에 알 방법 없음. OBSIDIAN_VAULT는 설정됐나? 훅은 등록됐나? 카탈로그는 최신인가?

해결: 9개 체크를 한 명령으로:

| # | 체크 | 검출 가능한 증상 |
|---|------|------------------|
| 1 | OBSIDIAN_VAULT 환경변수 | 미설정 |
| 2 | 볼트 디렉토리 + 표준 폴더 구조 | 누락된 작업기록/_templates/_bases |
| 3 | Stop Hook 등록 | 자동 저장 안 됨 |
| 4 | Catalog Freshness | 7일+ 미갱신 |
| 5 | 마지막 Session-Save 시점 | 14일+ 정체 |
| 6 | Vault Git 상태 | 미커밋 누적 |
| 7 | Recall Smoke Test | grep 동작 검증 |
| 8 | Frontmatter Schema 일관성 | evidence-v1 사용 비율 |
| 9 | Plugin Files 무결성 | 핵심 파일 누락 |

`--fix` 옵션 시 **safe한 수정만 자동 제안** (mkdir, catalog 재생성, vault git commit). shell profile/hook 등록/플러그인 재설치 같은 위험 작업은 사용자 수동.

---

## v0.4 변경 상세

### 1. `/mnemo-vault:hygiene` — 메모리 위생 명령

문제: vault가 시간 지나면 노이즈가 누적된다. 같은 결정을 두 번 기록, 깨진 위키링크 (rename된 파일), 6개월 전 status:done인데 그대로 남은 노트 등. recall 품질을 떨어뜨림.

해결: 단일 명령으로 3가지 위생 작업:

#### duplicates 모드 — 중복 노트 탐지
- type/topic/services/date 기반 cluster 형성
- 30%+ 키워드 겹침 + 같은 type → 의심
- LLM이 cluster를 **중복 / 진화 / 파편** 3분류
- 진화는 related_docs 자동 연결, 중복은 `_archive/duplicates/`로 이동
- 절대 삭제 X — archive로만 격리

#### links 모드 — 깨진 위키링크 수리
- vault 전체 `[[name]]` 추출
- 각각 타겟 파일 존재 확인
- 깨진 링크에 **Levenshtein 유사도 80%+** 후보 제안
- 14개+ 발견 시 batch 처리 옵션 (개별 / 90%+ 자동 / 모두 자동 / 보고서만)

#### stale 모드 — 오래된 노트 정리
- status:done + 90일+ 후보
- ref_count 계산 (다른 노트가 wikilink로 참조하는 횟수)
- **ref_count > 0 → 무조건 보존** (참조되는 노트는 절대 archive 안 함)
- 180일+ ref 0 → archive 후보, 90~180일 → 검토 권장

### 2. config/redaction-rules.json — 시크릿 차단 룰셋

문제: evidence-backed save가 `git diff` + tool output을 캡처. 여기에 자주 시크릿이 끼어든다 (API 키, DB connection string, JWT, 개인정보). vault는 git push될 가능성이 매우 높아 **한 번 박히면 영구 노출**.

해결: 24개 정규식 룰 + auto-apply / audit metadata 정책:

| 카테고리 | 규칙 수 | 기본 동작 |
|---------|--------|----------|
| api-key | 8 (OpenAI/Anthropic/GitHub/AWS/Stripe/Slack/Google) | redact (auto) |
| credential | 3 (password assignment, env var, DB URL) | redact (auto) |
| private-key | 2 (PEM, SSH) | PEM은 auto, SSH는 audit |
| token | 2 (JWT, Bearer) | redact (auto) |
| pii | 5 (이메일, 전화, 주민번호, 카드, 국제전화) | 신뢰도별 mixed |
| infra | 2 (내부 IP, 호스트명) | audit |
| identifier | 1 (UUID) | preserve |

핵심 디자인:
- `auto_apply: true` → helper가 노트 작성 전 자동 마스킹
- `auto_apply: false` → helper가 `redaction_skipped`에 카운트하고 감사 대상으로 남김
- 대화형 승인 / batch 처리 옵션은 v0.5 후보

### 3. session-save Step 1.5 + 2.5 통합

Step 1.5에서 redaction guard를 명시하고, helper Step 2.5에서 적용:
- auto_apply 규칙 자동 마스킹
- auto_apply=false 규칙은 `redaction_skipped`로 감사 대상화
- frontmatter에 `redacted_count`, `redacted_categories`, `redaction_skipped` 메타데이터 자동 추가

회상 시 이 메타데이터로 **신뢰 신호** 활용 가능: "redaction 거친 노트" vs "안 거친 노트".

Anti-patterns 3개 추가 (v0.2의 5개 → v0.4에서 8개):
6. Redaction skip — 절대 금지
7. helper 우회 금지 — 직접 Markdown 작성 시 redaction/evidence metadata 누락
8. redacted_count 누락 — 0이라도 명시

### 4. PRIVACY.md 가이드

redaction helper + 회복 절차 문서:

1. **자동 마스킹** (config/redaction-rules.json)
2. **session-save helper redaction metadata** (Step 2.5)
3. **`_private/` 폴더 수동 격리 패턴** (gitignore + Obsidian 검색 제외)

회복 절차 (이미 박힌 시크릿):
1. 즉시 노출 차단 (해당 노트 식별)
2. 시크릿 무효화 (rotation)
3. git history 정리 (filter-repo / BFG)
4. redaction rule 추가 (재발 방지)

False positive 처리 가이드:
- 코드 인용은 코드 블록으로 (rule이 코드 블록 spare)
- 회사 이메일은 도메인 화이트리스트
- 의도된 토큰 표시는 Step 2.5에서 "유지" 선택

---

## v0.3 + v0.4 검증 결과

### v0.3
| 검증 항목 | 결과 |
|----------|------|
| eval.mjs syntax | ✅ |
| eval.mjs 빈 vault dry-run | ✅ 30개 쿼리 모두 실행, baseline 13.3% |
| gold-queries.json 카테고리 분포 | ✅ 30개 카테고리 1개씩 균형 |
| recall SKILL.md anti-patterns | ✅ 5개 명시 |
| health.md 핵심 체크 시뮬레이션 | ✅ Check 1/2/4/8 정상 동작 |

### v0.4
| 검증 항목 | 결과 |
|----------|------|
| redaction-rules.json — 패턴 매칭 | ✅ 9/9 sample 정확 매칭 (수정 후) |
| OpenAI 새 키 형식 (sk-proj-) | ✅ 패턴 보강 (`sk-[a-zA-Z0-9_-]{20,}`) |
| False positive — UUID | ✅ confidence 0.3, preserve 처리 |
| False positive — 내부 IP | ✅ confidence 0.6, auto_apply: false (ask) |
| session-save SKILL.md anti-patterns | ✅ 8개 (v0.2 5개 + v0.4 3개) |
| hygiene 명령 안전 원칙 | ✅ 5개 명시 (삭제 금지, archive only, ref count 보호 등) |
| MOD-NOTES.md v0.4 갱신 | ✅ |

---

## 파이프라인 정합성 (v0.4 종합)

```
[/mnemo-vault:setup]
  → Phase 1 자동 분석 (project_type 3-way)
  → Phase 2 vault-architect (analysis_result 입력)
  → Phase 3 mkdir directories_to_create

[/mnemo-vault:session-save] (v0.4 강화)
  → Step 1.5 redaction rules 로드
  → Step 2 git evidence 수집
  → helper auto-apply redaction
  → helper redaction_skipped audit metadata
  → frontmatter redacted_* 메타데이터 추가
  → Step 3 LLM 분석 (decisions/failed/risks)
  → Step 5 evidence-v1 + redaction 메타 문서 생성

[/mnemo-vault:recall] (v0.3)
  → Stage 1-2 grep + catalog candidates
  → Stage 3 local weighted ranking + why_matched
  → Stage 4-5 top-5 발췌 + 포맷 출력

[/mnemo-vault:eval] (v0.3)
  → grep/catalog/ranked 모드 평가
  → precision@5 / recall@5 / MRR 측정

[/mnemo-vault:health] (v0.3)
  → 9개 체크 → 종합 진단

[/mnemo-vault:hygiene] (v0.4 신규)
  → duplicates: cluster 분석 → 진화/중복/파편 분류 → archive 이동
  → links: 깨진 wikilink → 유사도 매칭 → 일괄/개별 수정
  → stale: ref_count 0 + 180일+ → archive 후보 → propose-only
```

전체 명령 6개로 메모리 라이프사이클 커버: setup → save → recall → eval → health → hygiene.

---

## v0.5+ 후보 (다음 마개조에서)

### 측정/관찰성
1. **선택형 LLM reranker** — Anthropic/OpenAI/Ollama rerank를 옵션으로 추가. 기본 helper는 offline 유지.
2. **임베딩 옵션** — Voyage AI / OpenAI / Ollama. **단** v0.3 ranked recall 평가 결과가 충분히 좋으면 (precision@5 0.7+) 임베딩 추가는 over-engineering. 측정 후 결정.
3. **시계열 트렌드 차트** — eval results-*.json 누적 분석으로 회상 품질 추이 시각화.

### 프라이버시 (v0.4 확장)
4. **`_private/` 자동 라우팅** — frontmatter `privacy: private` 필드 인식 → 자동 격리.
5. **회사 도메인 화이트리스트** — `redaction-rules.config.json`에 `allowed_email_domains` 추가.
6. **rule 자동 학습** — 사용자가 "유지" 선택한 패턴은 confidence 점진적 하향.
7. **vault git pre-commit hook** — BFG 자동 실행으로 시크릿 누출 마지막 방어선.
8. **`/mnemo-vault:privacy-audit`** — vault 전체 시크릿 스캔 명령.

### 위생 (v0.4 확장)
9. **rename된 파일 추적** — git rename detection으로 wikilink 자동 갱신.
10. **fuzzy 중복 탐지 강화** — 단순 키워드 매칭 → 임베딩 기반 유사도 (임베딩 도입 시).

### 확장
11. **Untracked 폴더 처리** — `find` 기반 변경 추적 (학습 레포 limitation 해결).
12. **Multi-project 글로벌 볼트** — 프로젝트 횡단 결정/패턴 누적. ⚠️ underspecified — 평가 하네스 데이터 보고 필요성 검증 후.
13. **`/mnemo-vault:health` 자동 fix 확장** — 현재는 mkdir/catalog만 자동. shell profile 수정도 사용자 명시 승인 시 자동.

### 브랜딩/배포
14. **본인 GitHub 리포 push** (`westkite1201/mnemo-vault`) — README 메타데이터 본인 정보로 채워졌음. 푸시만 하면 친구가 설치 가능.
15. **Anthropic 공식 마켓플레이스 제출** — 심사 통과 시 `/plugin install mnemo-vault` 한 줄 설치.
16. **LICENSE 정리** — MIT 유지하면서 본인 저자 추가, 원본 hongdangmoo49 credit 보존 (fork 매너).

---

## v0.2 이후 socratic-interviewer.md의 운명

원본 인터뷰 매뉴얼은 **deprecated이지만 보존**됩니다 (v0.2 흐름에서 호출 안 됨). 보존 이유:
- 자동 분석이 정말 안 맞는 엣지 케이스 fallback
- 사용자 명시 인터뷰 모드 요청
- vault-architect가 `clarifications_needed` 리턴 시 후속 질문

---

## 운영자 메모

- 본 마개조는 `westkite1201/oh-my-obsidian-ref` 브랜치의 학습 레포(`learn-kapathy/da-nang-v3`)에서 진행되었습니다.
- 본인 fork로 분리 시: 개발 당시 `reference/oh-my-obsidian/` 폴더 전체를 새 레포(`westkite1201/mnemo-vault`)로 이동, baseline 커밋 → v0.2 변경사항을 별도 PR로 분리하는 것을 권장.
- 변경 추적은 `setup.original.md`, `SKILL.original.md` 백업과의 `diff`로 가능.
- v0.4에서 **mnemo-vault로 리브랜드 완료**: 슬래시 명령 prefix `/oh-my-obsidian:*` → `/mnemo-vault:*`, 폴더 `plugins/oh-my-obsidian/` → `plugins/mnemo-vault/`, 환경변수 `OH_MY_OBSIDIAN_*` → `MNEMO_VAULT_*`.
