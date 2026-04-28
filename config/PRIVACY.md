# Privacy & Trust Boundaries

> v0.4 신규. evidence-backed save가 시크릿/PII를 vault에 박는 위험을 시스템 차원에서 차단하는 가이드.

## 위협 모델

`session-save`가 캡처하는 것:
- `git diff HEAD` 본문
- `tool_results` (curl 응답, 명령 출력)
- `errors_encountered` (스택트레이스, 에러 메시지)
- `failed_attempts` (왜 실패했는지 — 종종 코드 인용 포함)

이 데이터에 자주 끼어드는 시크릿:
- API keys, tokens (OpenAI, Stripe, AWS, GitHub, Anthropic, ...)
- DB connection strings (`postgres://user:pass@host/db`)
- Private keys (PEM, SSH)
- 환경변수 할당 (`SECRET_KEY=...`)
- 개인정보 (이메일, 전화번호, 주민번호, 카드번호)
- 내부 IP / hostname

vault는 **git push될 가능성이 매우 높음** (팀 공유, 백업). 한번 박힌 시크릿은 git history에서 영원히 살아남음 (rebase 안 하면).

## 현재 shipped 방어선

```
[1] config/redaction-rules.json — 자동 마스킹 (정규식)
       ↓
[2] session-save Step 2.5 — helper가 redaction metadata 강제 기록
       ↓
[3] _private/ 폴더 — 수동 격리 패턴. 자동 라우팅은 v0.5 후보
```

## 1단계: 자동 마스킹 (config/redaction-rules.json)

24개 규칙. 각 규칙은:
- `pattern` — 정규식
- `mask` — 치환할 토큰 (예: `<REDACTED:openai-key>`)
- `confidence` — 0.0~1.0 (false positive 가능성 역수)
- `auto_apply` — true이면 사용자 확인 없이 적용
- `category` — api-key / credential / private-key / token / pii / infra / identifier

### 카테고리별 기본 정책

| 카테고리 | severity | 기본 동작 |
|---------|----------|----------|
| api-key | critical | redact |
| private-key | critical | redact |
| credential | critical | redact |
| token | high | redact |
| pii | high | redact |
| infra | medium | audit (`auto_apply: false`) |
| identifier | low | preserve (`auto_apply: false`) |

### 새 규칙 추가하기

본인 환경에 특화된 시크릿 패턴이 있으면 `config/redaction-rules.json`에 추가:

```json
{
  "id": "my-internal-token",
  "pattern": "TKN-[A-Z0-9]{32}",
  "mask": "<REDACTED:internal-token>",
  "confidence": 0.95,
  "auto_apply": true,
  "category": "api-key"
}
```

### 규칙 검증

추가 후 `/mnemo-vault:privacy-test "<sample text>"` 명령으로 검증 (v0.5에서 자동화 예정).

## 2단계: session-save helper redaction (Step 2.5)

현재 v0.4.1 helper는 대화형 확인을 하지 않습니다.

- `auto_apply: true` 규칙은 노트 작성 전에 마스킹합니다.
- `auto_apply: false` 규칙은 자동 치환하지 않고 `redaction_skipped`에 카운트합니다.
- 모든 결과 노트에는 `redacted_count`, `redacted_categories`, `redaction_skipped` metadata가 들어갑니다.

대화형 승인 플로우는 v0.5 후보입니다. 공개 vault로 push하기 전에는
`redaction_skipped > 0` 노트를 감사하세요.

## 3단계: `_private/` 폴더 패턴

가장 강한 격리: 명시적으로 프라이빗 노트를 별도 폴더에 저장.

### 셋업

```bash
# vault 안에 _private/ 폴더 생성
mkdir -p "$OBSIDIAN_VAULT/_private"

# .gitignore에 추가 (vault 안에서 git 사용 시)
echo "_private/" >> "$OBSIDIAN_VAULT/.gitignore"

# Obsidian이 검색에서 제외하도록 설정
# Settings → Files & Links → Excluded files → 추가: _private
```

### session-save가 `_private/` 인식

본 프로젝트 v0.5 후보. 현재는 사용자가 수동으로 노트를 옮겨야 함.

```bash
# 셋업 직후 노트가 일반 폴더에 저장됐다면:
mv "$OBSIDIAN_VAULT/작업기록/의사결정/2026-04-23_jwt.md" \
   "$OBSIDIAN_VAULT/_private/"
```

### 사용 가이드

`_private/`에 넣을 만한 노트:
- 인증 시스템 구조 상세 (위협 모델 노출)
- API 키 관리 방식 (실제 키 없어도 운영 패턴 노출)
- 개인 식별자 포함된 디버깅 (실제 사용자 데이터)
- 인프라 토폴로지 (내부 IP, 서버명)
- 사업 의사결정 (가격 정책, 매출 데이터)

`_private/`에 안 넣어도 되는 노트:
- 기술 의사결정 일반 (Postgres vs MySQL 선택 사유)
- 라이브러리 사용 패턴
- 일반 트러블슈팅

## 회복

만약 시크릿이 이미 vault에 박혔다면:

### 1. 즉시 노출 차단
```bash
# 해당 노트 식별
grep -rl "노출된_키_접두사" "$OBSIDIAN_VAULT"
```

### 2. 시크릿 자체 무효화
- API 키: 발급 사이트에서 즉시 revoke
- DB 비밀번호: rotation
- SSH 키: revoke + 새 키 발급

### 3. git history 정리 (vault가 git이라면)
```bash
cd "$OBSIDIAN_VAULT"
# BFG Repo-Cleaner 또는 git filter-repo 사용
git filter-repo --replace-text <(echo 'sk-leaked-key==><REDACTED>')
git push origin --force --all
```

⚠️ `--force`는 이미 fork/pull한 사람의 history와 충돌. 팀과 조율 필요.

### 4. session-save에 새 redaction rule 추가
같은 종류의 누출 재발 방지를 위해 `config/redaction-rules.json`에 패턴 추가.

## False Positive 처리

마스킹이 너무 공격적이어서 메모리 가치가 훼손되는 경우:

### 사례 1: 코드 패턴 자체를 노트에 남기고 싶은데 시크릿으로 오인

**문제**: 노트에 `password = req.body.pwd` 같은 코드 인용이 있는데, redaction이 `password=` 패턴을 잡아 마스킹.

**해결**: rule의 `confidence`를 낮추거나, 노트 작성 시 코드 블록 안에 두면 redaction이 conservative하게 동작 (일부 rule은 코드 블록 내부는 spare).

### 사례 2: 회사 이메일이 회의 노트에 필요

**문제**: `email-personal` rule이 회사 이메일을 잡음.

**해결**: rule이 회사 도메인은 매칭 안 하도록 작성됨 (gmail, naver 등 개인 도메인만). 회사 도메인이 일반 이메일 도메인이면 rule을 본인 환경에 맞게 수정.

### 사례 3: 의도적 토큰 표시

**문제**: 노트에 "이 형식의 토큰을 받음" 같은 의도된 예시 토큰을 남기고 싶음.

**해결**: 실제 토큰처럼 보이는 문자열 대신 `<EXAMPLE:TOKEN-FORMAT>` 같은 플레이스홀더를 사용.
`auto_apply: false` 규칙에 걸린 값은 `redaction_skipped` 카운트에 남으므로 push 전 감사.

## v0.5 후보

- 대화형 redaction 승인 플로우
- `_private/` 폴더 자동 라우팅 (frontmatter `privacy: private` 필드 인식)
- 회사 도메인 화이트리스트 설정
- redaction rule 자동 학습 (사용자가 "유지" 선택한 패턴은 추후 confidence 낮춤)
- vault git pre-commit hook으로 BFG 자동 실행
- `/mnemo-vault:privacy-audit` 명령 (vault 전체 시크릿 스캔)
