---
description: "메모리 hygiene — 중복 노트 / 깨진 위키링크 / 오래된 노트 진단 및 정리"
argument-hint: "[duplicates | links | stale | all] [--fix]"
allowed-tools: Bash, Read, Write, Edit, Glob, AskUserQuestion
---

## Context
- OBSIDIAN_VAULT: !`echo "${OBSIDIAN_VAULT:-not set}"`
- Plugin root: `${CLAUDE_PLUGIN_ROOT}`

## Your Task

You are the memory hygiene tool. Run sub-actions to detect issues and (optionally) clean them up. Always **propose, then ask, then execute** — never auto-modify without confirmation.

The goal: vault accumulates noise over time. This command catches it before it suffocates the signal.

---

## Phase 0: Preflight

If `$OBSIDIAN_VAULT` is "not set" or doesn't exist → "OBSIDIAN_VAULT 미설정. /mnemo-vault:setup 먼저." → STOP.

---

## Phase 1: Sub-action Selection

Parse argument:
- `duplicates` → Sub-action A
- `links` → Sub-action B
- `stale` → Sub-action C
- `all` → run A → B → C in sequence
- (no argument) → ask via AskUserQuestion

```json
{
  "questions": [{
    "question": "어떤 hygiene 작업을 실행할까요?",
    "header": "Hygiene 모드",
    "multiSelect": false,
    "options": [
      {"label": "duplicates", "description": "중복/유사 주제 노트 탐지"},
      {"label": "links", "description": "깨진 [[wikilinks]] 탐지 및 수리"},
      {"label": "stale", "description": "오래된 status:done 노트 정리 후보 표시"},
      {"label": "all", "description": "세 가지 모두 순차 실행"}
    ]
  }]
}
```

---

## Sub-action A: 중복 노트 탐지

### A.1 후보 수집

```bash
# 모든 작업기록/ 노트의 frontmatter topic + type 추출
find "$OBSIDIAN_VAULT/작업기록" -name "*.md" -type f 2>/dev/null \
  | while read f; do
      TOPIC=$(grep -m1 "^topic:" "$f" 2>/dev/null | sed 's/topic: *//' | tr -d '"')
      TYPE=$(grep -m1 "^type:" "$f" 2>/dev/null | sed 's/type: *//' | tr -d '"')
      DATE=$(grep -m1 "^date:" "$f" 2>/dev/null | sed 's/date: *//' | tr -d '"')
      echo "$f|$TYPE|$DATE|$TOPIC"
    done
```

### A.2 유사도 분석 (LLM 판단)

각 (type, topic) 쌍을 분석하고 **유사 군집**을 만든다. 예:

```
[Cluster 1: DB 선택 관련 의사결정]
  - 2026-01-20_db-선택.md (Postgres vs MySQL 검토)
  - 2026-03-05_db-재검토.md (다시 Postgres 결정)
  - 2026-04-10_db-migration.md (Postgres → Supabase 전환)

[Cluster 2: JWT 인증]
  - 2026-04-23_jwt-마이그레이션.md
  - 2026-04-24_jwt-refresh-token.md
```

**유사 판정 규칙**:
- 같은 type
- topic 키워드가 30% 이상 겹침
- 같은 services 필드 공유
- date가 1주일 이내일 때 더 의심

**중복 vs 진화 vs 파편 구분**:
- **중복** (delete 후보): 같은 결정을 두 번 기록 → 후자만 남기기
- **진화** (관계 표시): 결정이 바뀌어 새 노트 → 둘 다 보존, related_docs로 연결
- **파편** (merge 후보): 같은 주제를 짧게 여러 노트로 → 하나로 합치기

### A.3 사용자에게 표시 + 확인

각 cluster마다 AskUserQuestion:

```
Cluster 1: DB 선택 관련 의사결정 (3개 노트)

  📄 2026-01-20_db-선택.md       (Postgres 도입)
  📄 2026-03-05_db-재검토.md     (재확인)
  📄 2026-04-10_db-migration.md  (Supabase 전환)

판정: 진화 (시간 순 의사결정 변천)

어떻게 처리할까요?
```

옵션:
- `진화로 인정 (related_docs로 연결)` — 모든 노트의 frontmatter `related_docs`에 서로의 경로 추가
- `오래된 것 → archived/ 이동` — 가장 오래된 1개 이동, 나머지는 그대로
- `중복으로 판정 (1개만 남기기)` — 가장 최근 + 가장 풍부한 evidence-v1 노트만 보존, 나머지 archived/
- `건너뛰기 (변경 없음)`

### A.4 실행

선택에 따라:

```bash
# 진화 처리 — related_docs 갱신
for f in "${CLUSTER_FILES[@]}"; do
  # 다른 cluster 멤버를 frontmatter related_docs에 추가
  # (Edit tool로 정밀 수정. frontmatter YAML 파싱 필요.)
done

# archived 이동
mkdir -p "$OBSIDIAN_VAULT/_archive/duplicates"
mv "$OLD_NOTE" "$OBSIDIAN_VAULT/_archive/duplicates/"
```

**절대 git 커밋은 자동으로 하지 않음**. 사용자가 변경사항 확인한 후 수동 커밋.

---

## Sub-action B: 깨진 위키링크 수리

### B.1 모든 위키링크 추출

```bash
# vault 전체에서 [[wikilink]] 패턴 추출
grep -rh -oE '\[\[[^]]+\]\]' "$OBSIDIAN_VAULT" --include="*.md" 2>/dev/null \
  | sort -u
```

### B.2 각 링크의 타겟 파일 존재 확인

각 `[[name]]`에 대해:
- 정확 매칭: `$OBSIDIAN_VAULT/**/name.md` 존재?
- 별칭 매칭 (Obsidian 표준): `[[name|alias]]` → name으로 검색
- 경로 포함 매칭: `[[작업기록/의사결정/name]]`

```bash
# 각 [[name]]에 대해
NAME=$(echo "$LINK" | sed 's/\[\[//;s/\]\]//;s/|.*//')
FOUND=$(find "$OBSIDIAN_VAULT" -type f -name "${NAME}.md" 2>/dev/null | head -1)
if [ -z "$FOUND" ]; then
  echo "BROKEN: $LINK (in $SOURCE_FILE)"
fi
```

### B.3 깨진 링크 분류 + 수리 제안

각 깨진 링크에 대해 **이름이 비슷한 후보**를 찾는다:

```bash
# Levenshtein 또는 substring 매칭
find "$OBSIDIAN_VAULT" -type f -name "*.md" 2>/dev/null \
  | while read f; do
      BASE=$(basename "$f" .md)
      # 이름 유사도 계산 — 키워드 80% 일치
      if [[ "$BASE" == *"$NAME_FRAGMENT"* ]]; then
        echo "$BASE"
      fi
    done | head -3
```

표시 + 확인:

```
[1] 깨진 링크: [[2026-04-23_jwt-old]] (in 작업기록/세션기록/2026-04-25_session.md)
    후보:
    A) 2026-04-23_jwt-마이그레이션.md (90% 매칭 — rename된 듯)
    B) 2026-04-22_jwt-token-design.md (60% 매칭)
    C) 그대로 두기 (의도된 broken link)
    D) 링크 자체 삭제
```

### B.4 일괄 수정 옵션

깨진 링크가 N개 이상이면 한 번에 처리:

```
14개 깨진 링크 발견. 일괄 처리할까요?
A) 각 링크마다 개별 확인 (14번 질문)
B) 90%+ 자동 매칭만 일괄 수정 (안전)
C) 모든 깨진 링크 자동 삭제 (위험)
D) 보고서만 만들고 종료
```

### B.5 실행

선택된 링크에 대해 sed 또는 Edit tool로 일괄 치환:

```bash
# A 선택 시 — 정밀 수정
# Edit tool로 source_file에서 [[old]] → [[new]] 치환
```

---

## Sub-action C: 오래된 노트 정리

### C.1 후보 수집

```bash
# status:done이고 90일 이상 된 노트
find "$OBSIDIAN_VAULT/작업기록" -name "*.md" -type f 2>/dev/null \
  | while read f; do
      STATUS=$(grep -m1 "^status:" "$f" 2>/dev/null | sed 's/status: *//' | tr -d '"')
      DATE=$(grep -m1 "^date:" "$f" 2>/dev/null | sed 's/date: *//' | tr -d '"' | cut -d'T' -f1)
      if [ "$STATUS" = "done" ] && [ -n "$DATE" ]; then
        AGE=$(( ( $(date +%s) - $(date -j -f "%Y-%m-%d" "$DATE" "+%s" 2>/dev/null || date -d "$DATE" "+%s" 2>/dev/null || echo 0) ) / 86400 ))
        if [ "$AGE" -gt 90 ]; then
          echo "$f|$AGE|$STATUS"
        fi
      fi
    done
```

### C.2 참조 횟수 카운트

각 후보 노트에 대해 다른 노트에서 위키링크로 참조하는 횟수 계산:

```bash
NAME=$(basename "$f" .md)
REF_COUNT=$(grep -rl "\[\[${NAME}\]\]" "$OBSIDIAN_VAULT" --include="*.md" 2>/dev/null | wc -l | tr -d ' ')
```

**판정 규칙**:
- ref_count == 0 AND age > 180일 → **archive 후보** (정말 안 쓰는 노트)
- ref_count > 0 → **보존** (다른 노트가 참조 중. 절대 archive 금지)
- 90일 < age < 180일 → **검토 권장** (아직 archive 보류)

### C.3 표시 + 확인

```
오래된 노트 분석:

🟢 archive 후보 (8개) — ref 0, 180일+:
   - 작업기록/세션기록/2025-09-12_old-debug.md (210일, ref 0)
   - 작업기록/트러블슈팅/2025-08-30_legacy-bug.md (252일, ref 0)
   ...

🟡 검토 권장 (5개) — 90~180일:
   - 작업기록/의사결정/2026-01-15_xxx.md (98일, ref 2)
   ...

🔵 보존 (3개) — 다른 노트가 참조:
   - 작업기록/의사결정/2025-11-03_oauth-도입.md (177일, ref 5)
   ...

archive 후보를 어떻게 처리할까요?
```

옵션:
- `_archive/stale/로 이동` (8개 모두) — 안전. 삭제 아님.
- `각각 확인` — 각 노트마다 개별 결정
- `archive 권장만 보고서로 저장` — 변경 없이 `_archive/stale-report-{date}.md` 작성
- `건너뛰기`

### C.4 실행

```bash
mkdir -p "$OBSIDIAN_VAULT/_archive/stale"
for f in "${ARCHIVE_CANDIDATES[@]}"; do
  TARGET="$OBSIDIAN_VAULT/_archive/stale/$(basename $f)"
  mv "$f" "$TARGET"
done
```

**삭제 절대 안 함**. archive 폴더로 이동. Obsidian Bases 검색에서는 빠지지만 git에는 남음.

---

## Phase Z: 통합 보고

작업 완료 후 한 줄 요약:

```
🧹 Hygiene 완료

중복: {N}개 cluster 발견 → {action} 처리
링크: {M}개 깨진 링크 발견 → {fixed}개 수정, {kept}개 그대로
오래된: {K}개 archive 후보 → {moved}개 _archive/stale/ 이동

Vault 통계 변화:
  활성 노트: {before} → {after}
  관계 링크: {before_links} → {after_links}

다음 권장:
  - cd "$OBSIDIAN_VAULT" && git diff   (변경 검토)
  - git add . && git commit -m "memory: hygiene cleanup"
  - 평가 하네스 재실행: /mnemo-vault:eval (회상 품질 변화 확인)
```

---

## 안전 원칙

1. **삭제 절대 금지**. 모든 정리는 `_archive/` 이동으로.
2. **자동 git 커밋 금지**. 변경 후 사용자가 git diff 확인 후 수동 커밋.
3. **참조되는 노트는 절대 건드리지 않음**. ref_count > 0이면 무조건 보존.
4. **사용자 승인 없이는 실제 변경 0건**. 모든 phase는 propose → ask → execute.
5. **dry-run 기본**. 실제 변경은 명시적 확인 후만.

---

## Anti-Patterns (avoid)

1. **공격적 자동 정리** — "비슷해 보여" → 자동 merge 금지. 사용자 결정.
2. **archive를 delete로 오해** — archive는 다른 폴더로 이동, 파일 보존.
3. **위키링크 일괄 삭제** — 깨진 링크가 많아도 의도된 placeholder일 수 있음. 90%+ 매칭만 자동 수정.
4. **오래된 노트 = 무가치** 가정 — 6개월 전 의사결정이 여전히 유효할 수 있음. ref_count로 판단.
5. **git 커밋 자동화** — 사용자가 변경 확인할 기회를 뺏음. 항상 수동.
