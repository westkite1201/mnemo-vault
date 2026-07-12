# P0 런타임·영속성 안전성 설계

## 목표

설치된 `mnemo-vault` 플러그인이 사용자의 현재 작업 폴더와 무관하게
동작하게 하고, setup·세션 복원이 관리되는 볼트와 검증된 redaction 경계를
반드시 통과하도록 만든다.

## 범위

이번 변경은 다음 네 가지 계약을 구현한다.

1. Codex 스킬은 `SKILL.md`가 들어 있는 플러그인 디렉터리의 helper만
   실행한다. `cwd/scripts/...` 같은 상대 경로에 의존하지 않는다.
2. Claude `/mnemo-vault:setup`은 직접 `mkdir`, 파일 작성, Git 초기화,
   셸 프로필 변경을 수행하지 않는다. 공통 `setup-vault.mjs`의
   `dry-run` 결과를 보여 주고 승인 뒤 `apply` 또는 `attach`만 호출한다.
3. transcript catalog 생성과 Codex 세션 복원은 `setup-state.status`가
   `complete`인 해석된 관리 볼트에만 쓴다. 해석에 실패하거나 상태가
   불완전하면 실패 결과와 setup 안내만 반환하며, 요청 경로에 폴더나
   파일을 만들지 않는다.
4. 볼트에 저장되는 세션 본문, catalog 메타데이터, 복원 문서는 번들된
   redaction 규칙으로 먼저 처리한다. 규칙 파일이 없거나 JSON·정규식이
   유효하지 않으면 쓰기 작업은 중단한다. catalog가 가리키는 문서는
   볼트 내부의 일반 `.md` 파일일 때만 읽는다.

## 제외 범위

다음은 후속 구현 단위로 분리한다.

- 공유된 setup-state의 이식 가능한 v2 형식과 이동/복제 마이그레이션
- helper와 hook runner의 resolver 우선순위 통합
- auto-projects 다중 프로젝트 설치, hook validate의 사후조건 검증
- transcript 형식 어댑터 확대, restore idempotency, catalog 부분 스캔
  보존 정책
- recall 랭킹·평가 일원화, CI, Node 지원 범위, Windows E2E

## 선택지와 결정

문서의 명령만 절대 경로로 고치는 방법은 setup과 복원의 별도 안전 계약을
남긴다. 전역 npm CLI 배포는 설치·릴리스 체계를 새로 도입해야 한다.

따라서 플러그인 내부 helper를 명시적으로 해석하고, 쓰기 전 공통 안전
검사를 적용하는 방식을 선택한다. Claude와 Codex의 lifecycle hook 분리는
기존 결정대로 유지한다. save 계열의 inferred project 자동 생성도 이번
변경으로 제거하지 않는다.

## 구성

### 1. 설치된 플러그인 실행 경계

스킬 문서는 자신이 설치된 플러그인 루트를 먼저 식별하고 그 루트 아래의
`scripts/*.mjs`를 호출한다. helper는 자신의 `import.meta.url`을 기준으로
번들 설정 파일을 찾으므로 호출자의 작업 폴더나 저장소 최상위 `scripts/`를
탐색하지 않는다.

테스트는 플러그인 디렉터리를 임시 설치 위치로 복사한 뒤, 별도의 임의
`cwd`에서 절대 플러그인 helper를 실행한다. 이 테스트는 스킬 문서가 다시
`node scripts/...` 형태의 호출을 도입하지 않도록 함께 검증한다.

### 2. 하나의 setup 실행 경로

`commands/setup.md`는 질문·승인 UI와 helper 결과를 설명하는 어댑터가
된다. 실제 생성은 `setup-vault.mjs`만 담당한다.

흐름은 다음과 같다.

```text
사용자 입력 → preflight → setup-vault dry-run → 사용자 승인
           → setup-vault apply 또는 attach → validate 결과 보고
```

dry-run과 apply에는 동일한 vault root, project name, project directory,
도메인과 선택 옵션을 전달한다. Git, Codex pointer, Obsidian Git처럼 추가
권한이 필요한 옵션은 기존처럼 별도의 명시 승인이 있을 때만 전달한다.

### 3. 복원 쓰기 안전 경계

`transcript-preextract.mjs`와 `codex-history.mjs`는 요청된 `--vault`을
fallback 쓰기 위치로 사용하지 않는다. 공통 관리 볼트 해석을 실행하고,
그 결과의 setup-state가 `complete`인지 확인한 뒤에만 catalog나 Markdown을
만든다.

복원 입력은 공통 redactor를 통해 문자열과 JSON 값 모두 정제한 뒤에만
catalog 또는 노트로 직렬화한다. redaction 정책을 불러오지 못하면 해당
명령은 쓰기 전에 실패한다. 경고만 남기고 원문을 저장하는 fail-open
동작은 허용하지 않는다.

catalog에서 Markdown을 확장할 때는 vault-core의 안전한 상대 경로 해석을
사용한다. 절대 경로, 상위 디렉터리 탈출, 비 Markdown 경로, symlink는
문서 읽기 대상에서 제외하고 catalog 메타데이터만 반환한다.

### 4. 검증

각 계약은 코드보다 먼저 실패 테스트로 고정한다.

- 설치된 helper가 임의의 `cwd`에서도 실행된다.
- Claude setup 명령은 공통 helper 흐름만 안내하며 직접 쓰기 명령을 담지
  않는다.
- 미관리·불완전 볼트에 대해 scan과 restore는 실패하고 경로를 만들지
  않는다.
- 누락·손상된 redaction 정책에서는 scan과 restore가 쓰기 전에 실패한다.
- transcript의 비밀값은 catalog와 복원 노트 어디에도 원문으로 남지
  않는다.
- 악의적 catalog 경로와 symlink는 볼트 밖 파일을 읽을 수 없다.

기존 전체 Node 테스트와 syntax 검사도 마지막에 실행한다.

## 성공 기준

- 설치된 Codex 스킬의 모든 helper 호출은 플러그인 로컬 경로를 사용한다.
- Claude와 Codex setup 결과는 같은 complete setup-state 계약으로 후속
  helper를 사용할 수 있다.
- 설정되지 않았거나 유효하지 않은 vault에는 복원 관련 파일이 생성되지
  않는다.
- redaction을 보장할 수 없는 경우 새 영속 데이터는 생성되지 않는다.
- catalog가 외부 파일을 read하거나 결과에 노출하지 않는다.
