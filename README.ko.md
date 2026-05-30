<p align="center">
  <br/>
  ◯ ─────────── ◯
  <br/><br/>
  <img src="https://upload.wikimedia.org/wikipedia/commons/1/10/2023_Obsidian_logo.svg" width="120" alt="Obsidian">
  <br/><br/>
  <strong>M N E M O - V A U L T</strong>
  <br/><br/>
  ◯ ─────────── ◯
  <br/>
</p>

<p align="center">
  <strong>잊지 마세요. 기억을 시작하세요. (Stop forgetting. Start remembering.)</strong>
  <br/>
  <sub>AI 코딩 에이전트에게 진화하는 두 번째 뇌를 — <em>측정 가능한 회상</em>과 <em>프라이버시 우선</em> 설계로.</sub>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="License"></a>
  <img src="https://img.shields.io/badge/Claude_Code-Plugin-purple" alt="Claude Code">
  <img src="https://img.shields.io/badge/Codex-Plugin-blue" alt="Codex">
  <img src="https://img.shields.io/badge/version-v0.4-orange" alt="v0.4">
</p>

<p align="center">
  <a href="#-빠른-시작-quick-start">빠른 시작</a> ·
  <a href="USAGE.md">사용법</a> ·
  <a href="#-도입-이유">도입 이유</a> ·
  <a href="#%EF%B8%8F-작동-원리">작동 원리</a> ·
  <a href="#-명령어">명령어</a> ·
  <a href="#%EF%B8%8F-프라이버시--시크릿-차단-v04">프라이버시</a> ·
  <a href="#-회상-품질-평가-v03">평가</a>
</p>

> **🧠 Mnemo-vault — v0.4.2**
> 원본 [`hongdangmoo49/oh-my-obsidian`](https://github.com/hongdangmoo49/oh-my-obsidian)에서 포크하여
> **Mnemo-vault**로 리브랜드한 버전입니다. 셋업 마찰 제거(v0.2),
> ranked recall + 평가 하네스(v0.3), redaction + hygiene(v0.4)을 추가했습니다.
> 변경 내역 전체는 [`MOD-NOTES.md`](MOD-NOTES.md) 참고.

> ## ⚠️ 설치 전 꼭 읽으세요
>
> **시크릿 누출 위험**
> `session-save`는 `git diff`와 도구 출력을 자동 캡처합니다. 여기엔 API 키 / DB 비밀번호 / 개인정보가 자주 섞입니다. Mnemo-vault는 24개 bundled redaction 규칙과 redaction metadata를 제공하지만, **첫 사용 전 반드시 [`config/PRIVACY.md`](config/PRIVACY.md)를 읽으세요**. vault를 공개 저장소에 push하기 전엔 한 번 감사할 것.
>
> **기본 오프라인 동작**
> `grep`, `catalog`, `ranked` recall/eval 모드는 Node.js와 Git만으로 로컬 실행됩니다. 현재 helper 경로에서는 Anthropic API 키가 필요 없습니다.
>
> **플랫폼 지원**
> 주로 **macOS** (Apple Silicon + Intel)에서 검증됨. Windows / Linux 경로도 존재하지만 **실험적** — 깨지면 이슈 등록 부탁.

**Mnemo-vault는 Claude Code / Codex를 무한한 기억력을 가진 에이전트로 탈바꿈시킵니다.**

AI 코딩 에이전트들은 영리하지만 기억력이 짧습니다. Mnemo-vault는 하나의 Obsidian 볼트 안에 프로젝트별 메모리 폴더를 만들어 이 간극을 메웁니다.
**자동 분석 셋업 → `Projects/<project>/` 생성 → 증거 기반(evidence-backed) 세션 기록 → ranked 회상**의 풀 라이프사이클을 제공하며,
시크릿이 vault에 박히지 않도록 자동 redaction까지 갖췄습니다.

> **이름의 유래**: *Mnemo*(그리스어 Μνήμη — 기억의 여신) + *Vault*(보관소).
> "기억의 보관소"라는 뜻으로, AI 에이전트의 영구 메모리를 상징합니다.

---

## 🧐 도입 이유

대부분의 AI 코딩 에이전트는 매번 백지 상태에서 출발합니다.

| 문제 | 발생 상황 | v0.4의 해결책 |
| :--- | :--- | :--- |
| **기억 상실** | 지난주 의사결정의 **이유**를 잊어버림 | `session-save`가 git diff + **검토했던 대안 + 실패한 시도 + 미해결 리스크**까지 캡처 |
| **컨텍스트 유실** | 매번 같은 맥락을 복사/붙여넣기 | `recall`이 grep + catalog + 로컬 weighted ranking 3-stage로 의미 회상 (임베딩 불필요) |
| **회상 품질 미측정** | "써보면 좋다"는 vibes-based 평가만 가능 | `eval` 명령으로 **precision@5 / recall@5 / MRR** 정량 측정 (30 gold queries) |
| **시크릿 누출 위험** | git diff 자동 저장 = API 키도 그대로 vault에 박힘 | **24개 bundled 정규식**으로 고신뢰 시크릿 자동 마스킹 + redaction metadata 기록 |
| **메모리 노이즈 누적** | 시간 지나면 중복 / 깨진 링크 / stale 노트 누적 | `hygiene` 명령으로 duplicates / broken links / stale 정리 (archive only) |
| **셋업 마찰** | 처음부터 깔끔한 폴더 구조 만들기 어려움 | **자동 분석** (project_type 3-way) + 1번 확인으로 끝 |

---

## ⚡ 빠른 시작 (Quick Start)

설치 후 실제 프로젝트에서 쓰는 흐름은 [`USAGE.md`](USAGE.md)에 짧게 정리되어 있습니다.

### Claude Code

```bash
# 1. 마켓플레이스 추가
/plugin marketplace add https://github.com/westkite1201/mnemo-vault

# 2. 플러그인 설치
/plugin install mnemo-vault@mv
```

또는 로컬 저장소에서 직접 구동:

```bash
claude --plugin-dir /path/to/mnemo-vault
```

**초기화** — 자동 분석 셋업 마법사 실행:

```
> /mnemo-vault:setup
```

### Codex

```bash
codex plugin marketplace add westkite1201/mnemo-vault
```

Codex 안에서 `/plugins`로 이동해 `mnemo-vault`를 설치한 뒤:

```text
Set up an Obsidian vault for this project.
```

설정 이후 자연어 또는 skill 직접 호출로 사용:

```text
이전에 인증 어떻게 했지?              # → recall
지금 세션 기록해줘.                   # → session-save
$mnemo-vault-recall vault layout 결정
```

<details>
<summary><strong>초기 설정에서 일어나는 일 (v0.2 자동 분석 셋업)</strong></summary>

1. Obsidian 데스크톱 앱 감지 / 설치 안내 (preflight)
2. **Phase 1 — 자동 분석** (`project_type` 3-way 분류)
   - `package.json` / `pyproject.toml` / `go.mod` 등 검출 → `code` (풀 분석)
   - README + 디렉토리 + git history만 있으면 → `content` (학습/노트 레포)
   - 셋 다 없으면 → `new` (1개 fallback 질문)
3. **Phase 2** — `vault-architect` 에이전트가 분석 결과 기반으로 폴더 트리 제안
4. **사용자 1회 확인** → 선택한 볼트 안에 `Projects/<project>/` 생성
5. (선택) Obsidian Git 옵션 (`safe` / `manual` / `team-sync`) — 별도 승인
6. (선택) `/mnemo-vault:restore-history`로 과거 Claude/Codex 세션 일괄 복원

원본 v0.1의 6라운드 인터뷰는 deprecated이지만 fallback으로 보존됩니다.

</details>

---

## ⚙️ 작동 원리

```text
    [ Claude Code / Codex ] <---> [ mnemo-vault ] <---> [ Obsidian Vault ]
              |                        |                       |
              |                        ↓                       |
              |           [ Skills · Agents · Hooks ]          |
              +-----------( Git Sync )-------------------------+
```

| 단계 | 동작 | 핵심 명령 |
| :--- | :--- | :--- |
| **초기화** | 자동 분석으로 프로젝트 정체성 파악 → 한 볼트 안 프로젝트 폴더 생성 | `setup` (auto-analysis + vault-architect) |
| **리서치** | 코드베이스 아키텍처/탐색 가이드를 깊게 스캔해 지속 문서화 | `codebase-research` |
| **작업** | 코딩 중 과거 의사결정/실패/리스크를 ranked 로컬 검색으로 회상 | `recall` (3-stage hybrid) |
| **결정** | 중요한 결정은 근거가 생생할 때 즉시 캡처 | `decision` / decision-capture skill |
| **기록** | 세션 종료 시 git diff + 의사결정 + 실패 + 리스크 자동 캡처 | `session-save` (evidence-backed + auto-redaction) |
| **체크포인트** | PR/ship/merge/deploy 직전 브랜치 메타데이터 + 테스트 + 리스크 캡처 | `pr-checkpoint` |
| **검증** | 회상 품질, 메모리 시스템 건강도 정량 측정 | `eval`, `health` |
| **위생** | 중복 / 깨진 링크 / stale 노트 자동 정리 | `hygiene` |
| **진화** | 프로젝트 성장에 맞춰 폴더 구조 재편성 | `refactor` |

---

## 💻 명령어

전체 명령 13개로 메모리 라이프사이클을 커버합니다.

| 명령어 | 역할 | 설명 |
| :--- | :--- | :--- |
| `/mnemo-vault:setup` | **초기화** | 자동 분석 + vault-architect로 `Projects/<project>/` 생성 |
| `/mnemo-vault:codebase-research` | **리서치** | `codebase-deep-research.md`와 machine-readable index를 생성/갱신 |
| `/mnemo-vault:decision` | **결정** | 중요한 아키텍처/제품/API/보안 결정을 즉시 저장 |
| `/mnemo-vault:session-save` | **기록** | git diff + 의사결정 + 실패 + 리스크 + auto-redaction까지 캡처 |
| `/mnemo-vault:pr-checkpoint` | **체크포인트** | PR/ship 경계에서 브랜치 메타데이터, 체크 결과, 리스크를 필수 기록 |
| `/mnemo-vault:recall <검색어>` | **회상** | 3-stage 하이브리드 (grep + catalog + local ranking) |
| `/mnemo-vault:eval` | **평가 (v0.3)** | 30개 gold queries로 precision/recall/MRR 측정 |
| `/mnemo-vault:health` | **진단 (v0.3)** | 9개 항목 자동 점검 + safe auto-fix |
| `/mnemo-vault:hygiene` | **위생 (v0.4)** | duplicates / broken links / stale 정리 (삭제 X, archive only) |
| `/mnemo-vault:refactor` | **재편성** | 볼트 감사 + 안전한 폴더 마이그레이션 |
| `/mnemo-vault:restore-history` | **임포트** | `~/.claude/history.jsonl` / `~/.codex/sessions/`에서 과거 세션 복원 |
| `/mnemo-vault:enable-auto-save` | **훅 확인** | Claude Code 플러그인 훅을 확인하고 Codex의 `.codex/` 훅 설정을 안내 |
| `/mnemo-vault:vault` | **관리** | 볼트 list / add / organize |

Codex에서는 자연어 또는 `$mnemo-vault-<skill>` 형식으로 호출합니다.

---

## 🤖 에이전트

| 에이전트 | 역할 | 핵심 질문 |
| :--- | :--- | :--- |
| **Vault Architect** | 폴더 구조 설계 (구조화된 JSON I/O, 230줄 매뉴얼) | *"이 분석 결과로 최적의 볼트 트리는?"* |
| **Vault Auditor** | 볼트 진단 | *"어디가 병목이고 어디가 엉켜있는가?"* |
| **Migration Verifier** | 안전한 폴더 이동 검증 | *"이 이동이 데이터 손실/중첩을 일으키는가?"* |
| **Transcript Summarizer** | 세션 트랜스크립트 → 구조화 요약 (restore-history 전용) | *"이 대화에서 보존할 가치 있는 결정은?"* |
| ~~Socratic Interviewer~~ | (v0.2 이후 deprecated, edge-case fallback으로 보존) | — |

---

## 🛡️ 프라이버시 & 시크릿 차단 (v0.4)

`session-save`는 git diff와 도구 출력을 자동 캡처합니다. 여기엔 **API 키, DB 비밀번호, 개인정보가 자주 섞입니다.**
한 번 vault에 박히면 git push로 영구 노출 위험.

**현재 shipped 방어선**:

```
[1] config/redaction-rules.json — 24개 정규식 자동 마스킹
    └─ auto_apply: true   → 노트 작성 전 치환
    └─ auto_apply: false  → redaction_skipped로 카운트하고 감사 대상으로 남김

[2] session-save Step 2.5 — helper가 redacted_count / redacted_categories / redaction_skipped metadata 강제 기록

[3] _private/ 폴더 격리 — 문서화된 수동 패턴. 자동 라우팅은 v0.5 후보
```

[`config/PRIVACY.md`](config/PRIVACY.md)에 회복 절차 (이미 박힌 시크릿 처리), false-positive 가이드,
회사 도메인 화이트리스트 패턴이 정리되어 있습니다.

---

## 📊 회상 품질 평가 (v0.3)

"써보면 좋다"는 vibes에서 벗어나, **정량 측정 가능한** 회상 시스템:

```bash
node qa/recall-eval/eval.mjs --vault "$OBSIDIAN_VAULT" --mode ranked
```

- **30개 gold queries** ([`qa/recall-eval/gold-queries.json`](qa/recall-eval/gold-queries.json))
  — exact-match-decision / troubleshooting-recall / time-bounded / vague-question 등 30개 카테고리 균형 분포
- **3가지 모드 비교**: `grep` (baseline) / `catalog` (메타) / `ranked` (로컬 weighted ranking)
- **메트릭**: precision@5, recall@5, MRR, pass_rate, 카테고리별 분해
- 빈 vault baseline: 13.3% (negative case 4개만 통과). 실 vault 목표: ranked 60~80%

이 결과로 **임베딩 도입 같은 미래 결정을 데이터 기반으로** 합니다.

---

## 🔧 사전 요구사항

- **Node.js 18 이상** (외부 패키지 0 — Node 내장 모듈만 사용)
- **Git** (Codex repo-local hooks + 선택적 vault sync)
- **Obsidian Desktop App** (preflight에서 감지/설치 안내)
- 공용 **Obsidian Vault 루트 경로**와 그 안의 `Projects/<project>/` 메모리 폴더

---

## 📂 플러그인 구조

```
mnemo-vault/
├── .claude-plugin/plugin.json       # Claude 플러그인 manifest
├── .agents/plugins/marketplace.json # Codex 마켓플레이스
├── commands/                         # 13개 슬래시 명령
├── agents/                           # 5개 sub-agent
├── skills/                           # 4개 auto-active skill
├── hooks/                            # Claude Code SessionStart/Stop hook
├── config/                           # 🆕 v0.4
│   ├── redaction-rules.json          # 24개 시크릿 패턴
│   └── PRIVACY.md                    # redaction + 사고 회복 가이드
├── qa/                               # 🆕 v0.3
│   └── recall-eval/                  # 30 gold queries + eval engine
├── plugins/mnemo-vault/              # Codex 플러그인 surface
│   └── scripts/                      # Node.js 백엔드 (5.6K 줄)
├── scripts/                          # 설치 스크립트 (Mac/Linux/Windows)
├── docker-compose.yml                # 개발 환경 (Rocky 9.3 + Node 24)
├── docs/                             # 구현 계획 문서
├── MOD-NOTES.md                      # ⭐ 마개조 v0.2~0.4 변경 이력
├── WORKFLOW.md                       # 4가지 워크플로우 시나리오
└── USAGE_SCENARIOS.md                # 사용 시나리오
```

---

## 👥 팀 온보딩

```bash
git clone <vault-repo>
cd <vault>/scripts/team-setup
./install.sh        # Mac/Linux
.\install.ps1       # Windows
```

setup 시 자동 생성되는 크로스플랫폼 스크립트로 팀원이 몇 초 만에 합류 가능.

---

## 🔐 권한 경계

다음은 **모두 별도 명시 승인**이 필요합니다 (Claude Code + Codex 공통):

- 패키지 매니저 설치, shell profile 수정
- 서드파티 Obsidian Git 다운로드 / community plugin 활성화
- auto-sync / team-sync, git remote 변경, push
- vault 파일 overwrite / move / delete / reconcile

Codex 전용:
- Codex config pointer 생성, official hooks 설치, `.codex/*` 편집

---

## 🗺️ 마개조 로드맵

| 버전 | 핵심 변경 | 상태 |
|------|----------|------|
| v0.1 (upstream oh-my-obsidian) | 기본 setup / recall / session-save / refactor / vault | baseline |
| **v0.2** | 자동 분석 셋업 + evidence-backed session-save | ✅ |
| **v0.3** | ranked recall + eval 하네스 + health 진단 | ✅ |
| **v0.4** | hygiene + redaction + PRIVACY 가이드 + **mnemo-vault 리브랜드** | ✅ (현재) |
| v0.5+ | 임베딩 옵션, 시계열 추이, 프로젝트 간 검색 UX 강화 | 검토 중 |

상세는 [`MOD-NOTES.md`](MOD-NOTES.md) 참고.

---

## 📜 PR 기록

| 날짜 | PR | 요약 |
|------|-----|------|
| 2026-05-30 | [v0.4.2 plugin cache refresh](docs/pr/2026-05-30-v0.4.2-plugin-cache-refresh.md) | Claude Code가 lifecycle hook 수정본을 새 cache로 받도록 plugin/marketplace 버전 bump |
| 2026-04-28 | [v0.4.1 ship-readiness 패치](docs/pr/2026-04-28-v0.4.1-hardening.md) | README 경고 배너, setup Privacy 동의 단계, offline ranked recall 안내, CONTRIBUTING + Issue 템플릿 |
| 2026-04-28 | [백업 파일 정리 + vault-manager skill rename](docs/pr/2026-04-28-cleanup-backups.md) | `.original.md` 백업본 `_archive/`로 이동, `obsidian-vault-manager` → `vault-manager` rename |
| 2026-04-28 | [LICENSE 파일 추가 (MIT + dual copyright)](docs/pr/2026-04-28-license-setup.md) | MIT 본문 + 현재 저자(SeoyeonKim) + 원본 저자(hongdangmoo49) dual copyright |
| 2026-04-28 | [Mnemo-vault 리브랜드 + v0.4 마개조 초도 커밋](docs/pr/2026-04-28-mnemo-vault-rebrand.md) | `oh-my-obsidian` → `mnemo-vault` 전면 리브랜드 + v0.2~v0.4 마개조 결과물 첫 push |

---

<p align="center">
  <em>"AI 에이전트를 위한, 측정 가능하고 안전한 두 번째 뇌."</em>
  <br/><br/>
  <strong>Mnemo-vault</strong> · v0.4
  <br/><br/>
  <code>MIT License</code>
</p>
