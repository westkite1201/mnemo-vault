# PR 기록: Mnemo-vault 리브랜드 + v0.4 마개조 초도 커밋

- 날짜: 2026-04-28
- 브랜치: `westkite1201/codebase-analysis`
- 변경 파일 수: ~80개 (top-level 28개 untracked 트리)
- 요약(3~6줄):
  - 원본 `hongdangmoo49/oh-my-obsidian` 포크를 베이스로 v0.2~v0.4 마개조한 결과물을 **mnemo-vault** 브랜드로 정리해 `westkite1201/mnemo-vault` 첫 push.
  - 슬래시 명령 prefix `/oh-my-obsidian:*` → `/mnemo-vault:*`, 폴더 `plugins/oh-my-obsidian/` → `plugins/mnemo-vault/`, 환경변수 `OH_MY_OBSIDIAN_*` → `MNEMO_VAULT_*`, Codex skill 폴더 5개 rename.
  - 메타데이터(plugin.json / marketplace.json / .codex-plugin/plugin.json)를 본인 정보(`SeoyeonKim`, `westkitedev@gmail.com`, `westkite1201/mnemo-vault`)로 채움.
  - README(영문/한글) + MOD-NOTES + USAGE_SCENARIOS를 v0.4 기능 반영해 재작성: 자동 분석 셋업, evidence-backed session-save, 3-stage ranked recall, eval/health/hygiene, 24-rule redaction, PRIVACY 가이드.
  - upstream credit(원본 hongdangmoo49 출처 표기)은 README/MOD-NOTES 4곳에 보존 (fork 매너).

## 진행상황 (Done)
- [x] `oh-my-obsidian` 문자열 237곳 → `mnemo-vault` 일괄 치환 (perl negative-lookbehind로 upstream URL 보존)
- [x] `Oh My Obsidian` / `Oh-My-Obsidian` / `OH_MY_OBSIDIAN_` 변형도 함께 치환
- [x] `plugins/oh-my-obsidian/` 폴더 + skills 5개 폴더 rename
- [x] Docker 이미지/컨테이너명 `oh-my-obsidian-claude` → `mnemo-vault-claude`
- [x] 메타데이터 5개 파일 (plugin.json / marketplace.json 양쪽 / .codex-plugin/plugin.json) author/repository/version(0.4.0) 갱신
- [x] README.md / README.ko.md 전면 재작성 (v0.2~v0.4 기능 반영 + Mnemo-vault 브랜드)
- [x] MOD-NOTES.md 톤 정리 ("이 문서는?" 도입부 추가 + auto-rebrand 부작용 8건 수정)
- [x] USAGE_SCENARIOS 설치 명령 URL/alias 정정 (`westkite1201/mnemo-vault`, `@mv`)
- [x] 검증: `westkitedev/mnemo-vault` 잔재 0건, `westkite1201/mnemo-vault` 정상 20곳 등장, `oh-my-obsidian` 잔재는 upstream credit 4곳뿐

## 할 일 (Next)
- [ ] LICENSE 파일 정리 — MIT 유지하면서 본인 저자 추가, 원본 `hongdangmoo49` credit 보존(fork 매너)
- [ ] Anthropic 공식 마켓플레이스 제출 검토 (`/plugin install mnemo-vault` 한 줄 설치 가능해짐)
- [ ] `mnemo-vault-vault-manager` skill 이름 redundant `vault-vault` 짧게 정리할지 결정 (`mnemo-vault-manager`)
- [ ] 로컬 설치 dry-run: `claude --plugin-dir /path/to/repo` → `/mnemo-vault:setup` 정상 동작 확인
- [ ] v0.5+ 후보 (MOD-NOTES.md 끝부분) 중 우선순위 골라서 다음 마개조 시작

## 우리가 검토한 것 / 결정 사항
- **풀 rebrand vs 부분 rebrand**: 전체 일괄(슬래시 명령 + 폴더 + 환경변수까지)로 결정. 부분만 바꾸면 README와 코드가 분리돼 혼란 야기.
- **upstream URL 보존 여부**: `hongdangmoo49/oh-my-obsidian` 4곳(README 헤더 + MOD-NOTES 도입부)은 fork credit 매너로 보존. 설치 명령은 모두 fork URL로 변경.
- **GitHub user vs email 분리**: 메타데이터는 `name: SeoyeonKim` + `email: westkitedev@gmail.com` + `repo: westkite1201/mnemo-vault` (3개가 다른 표기지만 모두 본인 신원).
- **마켓플레이스 short alias**: `omob` → `mv` 변경. 짧고 입력 편함. 단 사용자가 `/plugin marketplace add` 시 노출되는 식별자라 향후 변경하면 호환성 깨짐 — 이번에 한 번에 정리.
- **research.md 업데이트**: NO. 마개조 자체의 아키텍처 결정은 이미 MOD-NOTES.md에 정리되어 있고, 이번 PR은 mechanical rename + 문서 정리.

## 참고 아티클 / 레퍼런스
- 제목: hongdangmoo49/oh-my-obsidian (원본)
  - 링크: https://github.com/hongdangmoo49/oh-my-obsidian
  - 한줄 요약: Mnemo-vault의 upstream baseline. Claude Code/Codex용 Obsidian 메모리 플러그인.
- 제목: MOD-NOTES.md (본 레포)
  - 링크: [MOD-NOTES.md](../../MOD-NOTES.md)
  - 한줄 요약: v0.2~v0.4 마개조 변경 이력. evidence-backed save, ranked recall, eval harness, redaction 결정 배경 정리.

## research.md 업데이트
- 상태: **NO**
- 근거:
  - 변경의 거의 전부가 mechanical 문자열 치환 (oh-my-obsidian → mnemo-vault) + 폴더 rename + 메타데이터/README 재작성
  - DB/ORM/마이그레이션 무변경
  - async/queue/event 흐름 무변경
  - 레이어 경계 리팩토링 아님 (단순 rename)
  - 의존성 무변경 (package.json 손대지 않음 — 외부 패키지 0)
  - 아키텍처 결정은 v0.2~v0.4 마개조 시점에 이미 내려졌고 [`MOD-NOTES.md`](../../MOD-NOTES.md)에 정리됨
- 액션:
  - [x] (NO) 생략

## 변경 파일 (참고)
초도 커밋이라 거의 전부 신규. top-level 28개 트리:

```
.agents/                    # Codex 마켓플레이스 정의
.claude-plugin/             # Claude 플러그인 manifest + marketplace
.gitattributes, .gitignore, .mcp.json
HANDOFF.md, HANDOFF.ko.md
MOD-NOTES.md                # ⭐ v0.2~v0.4 변경 이력
README.md, README.ko.md     # ⭐ 전면 재작성
SPEC.md
USAGE_SCENARIOS.md, USAGE_SCENARIOS.ko.md
WORKFLOW.md
agents/                     # 5개 sub-agent
bin/
commands/                   # 10개 슬래시 명령 (eval/health/hygiene 신규)
config/                     # 🆕 v0.4: redaction-rules.json + PRIVACY.md
docker-compose.yml, docker/ # Rocky 9.3 + Node 24
docs/                       # 구현 계획 + 본 PR 기록 (이 파일)
hooks/
plugins/mnemo-vault/        # Codex 플러그인 surface (rename됨)
project-context.md, .ko.md
qa/recall-eval/             # 🆕 v0.3: 30 gold queries + eval engine
scripts/
skills/                     # 4개 auto-active skill (recall/session-save 재작성)
```
