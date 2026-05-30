---
description: "메모리 시스템 헬스체크 — 한 명령으로 vault/hooks/catalog/recall 진단"
argument-hint: "[--fix]"
allowed-tools: Bash, Read, AskUserQuestion
---

## Context
- OBSIDIAN_VAULT: !`echo "${OBSIDIAN_VAULT:-not set}"`
- Plugin root: `${CLAUDE_PLUGIN_ROOT}`
- Current dir: !`pwd`

## Your Task

You are the memory health diagnostic. Run a series of checks and produce a single Korean status report. If `--fix` argument is passed, also offer auto-fix for fixable issues.

The goal: in **30 seconds**, the user knows whether their memory system is healthy or what needs attention.

---

## Checks (run in order, each independent)

### Check 1: OBSIDIAN_VAULT 환경변수

```bash
if [ -z "$OBSIDIAN_VAULT" ]; then
  echo "FAIL: OBSIDIAN_VAULT 미설정"
else
  echo "PASS: $OBSIDIAN_VAULT"
fi
```

**Fix**: 사용자에게 vault 경로 물어보고, `~/.zshrc` 또는 `~/.bashrc`에 export 추가 제안.

### Check 2: 볼트 디렉토리 존재 + 구조

```bash
if [ ! -d "$OBSIDIAN_VAULT" ]; then
  echo "FAIL: 디렉토리 없음"
elif [ ! -d "$OBSIDIAN_VAULT/작업기록" ]; then
  echo "WARN: 작업기록/ 폴더 없음 — setup이 미완료일 수 있음"
else
  echo "PASS: 작업기록/ 존재"
fi

# 필수 서브폴더
for sub in 세션기록 의사결정 트러블슈팅; do
  [ -d "$OBSIDIAN_VAULT/작업기록/$sub" ] || echo "WARN: 작업기록/$sub 없음"
done

# 인프라 폴더
for infra in _templates _bases scripts/team-setup; do
  [ -d "$OBSIDIAN_VAULT/$infra" ] || echo "INFO: $infra 없음 (선택사항)"
done
```

**Fix**: `mkdir -p`로 누락된 표준 폴더 생성 제안.

### Check 3: Claude/Codex Hook 등록 상태

Claude Code 플러그인 hook 파일이 포함되어 있는지 확인:

```bash
HOOKS="${CLAUDE_PLUGIN_ROOT}/hooks/hooks.json"
if [ ! -f "$HOOKS" ]; then
  echo "WARN: Claude Code plugin hooks.json 없음"
elif ! grep -q "SessionStart" "$HOOKS" || ! grep -q "Stop" "$HOOKS"; then
  echo "WARN: Claude Code SessionStart/Stop 훅 누락"
else
  echo "PASS: Claude Code 훅 포함됨"
fi
```

Codex에서는 `.codex/hooks.json`의 `SessionStart`/`Stop`도 별도로 확인한다.

**Fix**: Claude는 플러그인 재설치, Codex는 승인 후
`plugins/mnemo-vault/scripts/codex-hooks.mjs apply` 실행 제안.

### Check 4: Catalog Freshness

```bash
CATALOG="$OBSIDIAN_VAULT/.mnemo-vault/session-catalog.json"
if [ ! -f "$CATALOG" ]; then
  echo "INFO: 카탈로그 미생성 — 첫 restore-history 또는 session-save 후 생성됨"
else
  # macOS와 Linux 호환
  AGE_DAYS=$(( ( $(date +%s) - $(stat -f %m "$CATALOG" 2>/dev/null || stat -c %Y "$CATALOG" 2>/dev/null) ) / 86400 ))
  if [ "$AGE_DAYS" -gt 7 ]; then
    echo "WARN: 카탈로그 ${AGE_DAYS}일 전 업데이트 — 회상 결과가 누락될 수 있음"
  else
    echo "PASS: 카탈로그 ${AGE_DAYS}일 전 업데이트 (fresh)"
  fi
fi
```

**Fix**: `node ${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/transcript-preextract.mjs scan --vault "$OBSIDIAN_VAULT" --source both` 실행 제안.

### Check 5: 마지막 Session-Save 시점

```bash
LAST_SAVE=$(find "$OBSIDIAN_VAULT/작업기록" -name "*.md" -type f -exec stat -f "%m %N" {} \; 2>/dev/null \
  | sort -rn | head -1 | awk '{print $1}')

if [ -z "$LAST_SAVE" ]; then
  echo "INFO: 저장된 세션 0개 — '기록해줘'를 한 번 시도해보세요"
else
  AGE_DAYS=$(( ( $(date +%s) - LAST_SAVE ) / 86400 ))
  if [ "$AGE_DAYS" -gt 14 ]; then
    echo "WARN: 마지막 저장 ${AGE_DAYS}일 전 — 메모리 누적이 정체된 듯"
  else
    echo "PASS: 마지막 저장 ${AGE_DAYS}일 전"
  fi
fi
```

### Check 6: Vault Git 상태 (선택)

```bash
if [ -d "$OBSIDIAN_VAULT/.git" ]; then
  cd "$OBSIDIAN_VAULT"
  UNCOMMITTED=$(git status --porcelain 2>/dev/null | wc -l | tr -d ' ')
  if [ "$UNCOMMITTED" -gt 10 ]; then
    echo "WARN: $UNCOMMITTED개 미커밋 파일 — 백업 위험"
  elif [ "$UNCOMMITTED" -gt 0 ]; then
    echo "INFO: $UNCOMMITTED개 미커밋 파일"
  else
    echo "PASS: vault git 깨끗"
  fi
else
  echo "INFO: vault가 git 저장소 아님 — 백업 권장"
fi
```

**Fix**: 미커밋 파일이 많으면 `cd $OBSIDIAN_VAULT && git add . && git commit -m "memory: bulk save"` 제안.

### Check 7: Recall Smoke Test

```bash
# 가장 최근 노트 1개를 찾고, 그 노트의 topic 첫 단어로 회상 테스트
RECENT=$(find "$OBSIDIAN_VAULT/작업기록" -name "*.md" -type f -exec stat -f "%m %N" {} \; 2>/dev/null \
  | sort -rn | head -1 | awk '{print $2}')

if [ -n "$RECENT" ]; then
  TOPIC=$(grep -m1 "^topic:" "$RECENT" 2>/dev/null | sed 's/topic: *//' | tr -d '"' | awk '{print $1}')
  if [ -n "$TOPIC" ]; then
    HITS=$(grep -ril "$TOPIC" "$OBSIDIAN_VAULT" --include="*.md" 2>/dev/null | wc -l | tr -d ' ')
    if [ "$HITS" -ge 1 ]; then
      echo "PASS: 회상 smoke test ('$TOPIC' → ${HITS}개 매칭)"
    else
      echo "FAIL: 회상 smoke test 실패 — grep이 동작 안 함"
    fi
  fi
fi
```

### Check 8: Frontmatter Schema 일관성

Sample 5 random notes and check whether they have the v0.2+ `schema_version: "evidence-v1"` field. If most don't, the user may not be using evidence-backed save.

```bash
SAMPLE=$(find "$OBSIDIAN_VAULT/작업기록" -name "*.md" -type f 2>/dev/null | head -5)
EVIDENCE_COUNT=0
TOTAL=0
for f in $SAMPLE; do
  TOTAL=$((TOTAL+1))
  if grep -q 'schema_version:.*evidence-v1' "$f" 2>/dev/null; then
    EVIDENCE_COUNT=$((EVIDENCE_COUNT+1))
  fi
done

if [ "$TOTAL" -gt 0 ]; then
  if [ "$EVIDENCE_COUNT" -eq "$TOTAL" ]; then
    echo "PASS: 모든 샘플이 evidence-v1 스키마"
  elif [ "$EVIDENCE_COUNT" -gt 0 ]; then
    echo "INFO: $EVIDENCE_COUNT/$TOTAL이 evidence-v1 (혼합)"
  else
    echo "INFO: 샘플 모두 v0.2 이전 스키마 — 새 저장은 evidence-v1로 됨"
  fi
fi
```

### Check 9: Plugin Files 무결성

핵심 파일이 존재하는지:

```bash
PLUGIN_FILES=(
  "${CLAUDE_PLUGIN_ROOT}/commands/setup.md"
  "${CLAUDE_PLUGIN_ROOT}/commands/recall.md"
  "${CLAUDE_PLUGIN_ROOT}/commands/session-save.md"
  "${CLAUDE_PLUGIN_ROOT}/skills/recall/SKILL.md"
  "${CLAUDE_PLUGIN_ROOT}/skills/session-save/SKILL.md"
  "${CLAUDE_PLUGIN_ROOT}/agents/vault-architect.md"
)
MISSING=0
for f in "${PLUGIN_FILES[@]}"; do
  [ ! -f "$f" ] && MISSING=$((MISSING+1)) && echo "MISSING: $f"
done

if [ "$MISSING" -eq 0 ]; then
  echo "PASS: 핵심 파일 모두 존재"
else
  echo "FAIL: $MISSING개 핵심 파일 누락 — 플러그인 재설치 필요"
fi
```

---

## Report

Aggregate the check results into a single Korean report:

```
🩺 mnemo-vault 헬스체크

✅ Pass: {count}개
⚠️  Warn: {count}개
ℹ️  Info: {count}개
❌ Fail: {count}개

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

[1] OBSIDIAN_VAULT 환경변수
    {result}

[2] 볼트 디렉토리 + 구조
    {result}

[3] Claude/Codex Hook 등록
    {result}

[4] Catalog Freshness
    {result}

[5] 마지막 Session-Save
    {result}

[6] Vault Git 상태
    {result}

[7] Recall Smoke Test
    {result}

[8] Frontmatter Schema
    {result}

[9] Plugin Files 무결성
    {result}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

종합 진단:
{1-2 sentences summarizing overall health}

권장 조치:
{ordered list of actions, most impactful first — 3개 이내}
```

### Severity Logic

- **❌ Fail이 있으면**: "메모리 시스템이 동작 안 합니다. 권장 조치를 따르세요."
- **⚠️ Warn 2+ 있으면**: "주의 — 일부 기능이 제한적입니다."
- **⚠️ Warn 1개 있으면**: "대체로 정상이나 한 가지 보완 권장."
- **모두 Pass/Info**: "✅ 메모리 시스템이 건강합니다."

---

## Phase: Auto-fix (only if --fix passed)

If the user invoked `/mnemo-vault:health --fix`, after the report, offer auto-fixes for the fixable issues. Use AskUserQuestion for each:

```json
{
  "questions": [{
    "question": "{issue description} - 자동으로 수정할까요?",
    "header": "자동 수정",
    "multiSelect": false,
    "options": [
      {"label": "네, 수정", "description": "{fix command in plain Korean}"},
      {"label": "건너뛰기", "description": "수동으로 처리"}
    ]
  }]
}
```

Only auto-fix issues where the action is reversible/safe:
- 누락 폴더 mkdir
- catalog regenerate
- vault git commit (uncommitted ≤ 50 files)

DO NOT auto-fix:
- shell profile 수정 (사용자 환경변수)
- Codex `.codex/` hook 설치
- 플러그인 재설치

이런 건 사용자가 수동으로.

---

## Notes

- 이 명령은 read-only가 기본 (--fix 옵션 없으면 진단만).
- 대부분의 체크는 < 1초. 전체 보고는 ~10초.
- `info`는 의도적 정보, `warn`은 보완 권장, `fail`은 동작 안 함.
