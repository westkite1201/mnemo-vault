# mnemo-vault 사용 방법

이 문서는 설치 후 실제 프로젝트에서 mnemo-vault를 쓰는 최소 흐름만 정리합니다.

기본 구조는 **Obsidian vault 하나 안에 프로젝트별 폴더를 만드는 방식**입니다.

```text
Mnemo/
  Projects/
    apia-v1/
      작업기록/
      의사결정/
      트러블슈팅/
```

## 1. 한 번만 설치하기

Claude Code에서 일반 사용자처럼 쓰려면 플러그인을 한 번 설치합니다.

```text
/plugin marketplace add https://github.com/westkite1201/mnemo-vault
/plugin install mnemo-vault@mv
```

설치 범위는 보통 `Install for you (user scope)`를 선택하면 됩니다. 이 방식은 내 Claude Code 전체에서 mnemo-vault를 사용할 수 있게 합니다.

로컬 저장소에서 수정 중인 내용을 바로 테스트할 때만 아래처럼 임시 로드합니다.

```bash
claude --plugin-dir /path/to/mnemo-vault
```

일반 사용에서는 매번 `--plugin-dir`를 붙일 필요가 없습니다.

## 2. 프로젝트마다 처음 한 번 setup 하기

플러그인 설치가 끝났다면, 기억을 붙이고 싶은 프로젝트에서 Claude Code를 열고 실행합니다.

```text
/mnemo-vault:setup
```

이 명령은 프로젝트별 초기화입니다. 플러그인 설치와는 다릅니다.

`setup`이 하는 일:

- Obsidian 데스크톱 앱과 Git 사용 가능 여부를 확인합니다.
- 현재 프로젝트를 자동 분석해서 코드 프로젝트, 문서 저장소, 새 프로젝트 중 하나로 분류합니다.
- 연결할 Obsidian vault 루트 경로를 정하거나 새 vault를 만듭니다.
- vault 안의 `Projects/<프로젝트명>/` 아래에 작업 기록용 기본 폴더를 만듭니다.
- 이 프로젝트와 vault를 다시 찾을 수 있게 연결 정보를 저장합니다.
- 이후 세션 저장, 과거 결정 검색, health check가 가능해집니다.

대표적으로 생성되는 vault 폴더:

```text
작업기록/세션기록/
작업기록/의사결정/
작업기록/트러블슈팅/
작업기록/회의록/
```

실제 위치는 기본적으로 다음과 같습니다.

```text
<Obsidian vault>/Projects/<프로젝트명>/작업기록/세션기록/
```

setup이 승인된 전역 포인터(`~/.mnemo-vault/config.json`)를 만든 뒤에는 새
Conductor workspace에서 같은 프로젝트를 다시 열어도 보통 setup을 반복할
필요가 없습니다. mnemo-vault가 현재 Git remote/repo 이름을 보고
`<Obsidian vault>/Projects/<repo-name>/`를 자동으로 찾습니다.
저장 작업(`decision`, `session-save`, `pr-checkpoint`, `codebase-research`)은
승인된 vault root는 있지만 해당 프로젝트의 `setup-state.json`이 없을 때
안전하게 `Projects/<repo-name>/`를 자동 생성하고 그 안에 기록합니다.

Conductor workspace가 많다면 컴퓨터마다 한 번만 user-global
auto-project 훅을 설치할 수 있습니다.

```bash
node plugins/mnemo-vault/scripts/codex-hooks.mjs apply --mode user-global --vault "<Obsidian vault>" --auto-projects
```

이 모드에서는 각 workspace의 Git repo 이름을 기준으로
`<Obsidian vault>/Projects/<repo-name>/`만 자동 주입합니다. 해당 프로젝트
폴더가 아직 없으면 승인된 전역 hook이 최소 프로젝트 폴더, 작업기록 폴더,
setup-state, 얕은 코드베이스 개요를 자동 생성합니다. 생성되는 개요는
`프로젝트 개요.md`와 `.mnemo-vault/codebase-overview.json`입니다. vault
루트의 기존 setup-state가 다른 프로젝트라면 그 내용을 엉뚱한 repo에
주입하지 않습니다.

세션 시작 시에는 이 개요의 핵심 요약, 주요 진입점, 주요 명령만 짧게
주입합니다. 또한 `OBSIDIAN_VAULT`나 Codex 포인터가 현재 Obsidian 앱에서
열린 vault와 다르면 `vault_warning`으로 경고합니다.

## 3. 평소에 쓰는 명령

세션 중 과거 결정을 찾을 때:

```text
/mnemo-vault:recall <검색어>
```

중요한 의사결정이 생겼고 바로 남기고 싶을 때:

```text
/mnemo-vault:decision
```

현재 작업 내용을 vault에 기록할 때:

```text
/mnemo-vault:session-save
```

PR을 만들거나 ship/merge/deploy 하기 직전에 체크포인트를 남길 때:

```text
/mnemo-vault:pr-checkpoint
```

코드베이스 아키텍처와 주요 진입점에 대한 깊은 리서치 문서를 갱신할 때:

```text
/mnemo-vault:codebase-research
```

vault 연결과 기본 상태를 점검할 때:

```text
/mnemo-vault:health
```

오래된 세션 기록을 가져올 때:

```text
/mnemo-vault:restore-history
```

vault 문서를 정리하거나 추가할 때:

```text
/mnemo-vault:vault
```

## 4. Codex에서 쓰기

Codex에서는 marketplace를 추가한 뒤 `/plugins` 화면에서 `mnemo-vault`를 설치합니다.

```bash
codex plugin marketplace add westkite1201/mnemo-vault
```

설치 후 프로젝트에서 자연어로 setup을 요청합니다.

```text
Set up an Obsidian vault for this project.
```

설정 이후에는 자연어 또는 skill 이름으로 사용할 수 있습니다.

```text
What did we decide last time about the vault layout?
Save this architecture decision now.
Save this session to the Obsidian vault.
Save a PR checkpoint before creating the pull request.
Refresh the codebase deep research.
$mnemo-vault-recall vault layout
$mnemo-vault-codebase-research
$mnemo-vault-decision-capture
$mnemo-vault-session-save
$mnemo-vault-pr-checkpoint
```

## 5. 언제 뭘 써야 하나

새 프로젝트에서 처음 쓰는 경우:

```text
/mnemo-vault:setup
```

오늘 작업을 끝내기 전 기록하고 싶은 경우:

```text
/mnemo-vault:session-save
```

PR 생성 전 변경사항, 테스트, 남은 리스크를 남겨야 하는 경우:

```text
/mnemo-vault:pr-checkpoint
```

큰 구조 변경 전후로 코드베이스 지도를 최신화하고 싶은 경우:

```text
/mnemo-vault:codebase-research
```

예전에 왜 그렇게 결정했는지 기억이 안 나는 경우:

```text
/mnemo-vault:recall 인증 토큰 결정
```

중요한 결정을 대화 중 바로 저장하고 싶은 경우:

```text
/mnemo-vault:decision
```

설정이 제대로 연결됐는지 확인하고 싶은 경우:

```text
/mnemo-vault:health
```

## 6. 주의할 점

`session-save`는 `git diff`와 도구 출력 일부를 함께 기록할 수 있습니다. API 키, 비밀번호, 개인정보가 diff에 들어갔다면 vault에 저장되기 전에 반드시 확인해야 합니다.

mnemo-vault에는 redaction 규칙이 포함되어 있지만 100% 보장은 아닙니다. 공개 저장소에 vault를 push하기 전에는 `config/PRIVACY.md`를 먼저 읽고 한 번 감사하세요.

## 7. 설치 상태 확인

Claude Code에서 설치 여부를 확인하려면:

```bash
claude plugin list
```

목록에 `mnemo-vault`가 있으면 설치된 상태입니다.

Codex는 현재 CLI에 설치 목록 조회 명령이 없을 수 있습니다. 이 경우 `/plugins` 화면에서 `mnemo-vault` 설치 여부를 확인하세요.
