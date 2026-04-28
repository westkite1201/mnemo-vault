<!--
Mnemo-vault PR — please fill in:
1. 한국어 / English 둘 다 OK. 중요한 것은 명확함.
2. CONTRIBUTING.md 읽었는지 확인.
3. 시크릿 검사 (`grep -rIn 'sk-\|AKIA\|password=' .`) 돌려본 다음 PR.
-->

## 요약 (Summary)

<!-- 1-3줄. 무엇을 / 왜. -->

## 변경 내용 (Changes)

- 
- 
- 

## 테스트 방법 (Test plan)

- [ ] `node --check` syntax 검증 (해당 시)
- [ ] `claude --plugin-dir .` 로드 후 슬래시 명령 노출 확인
- [ ] 관련 redaction rule sample 추가 + 검증 (해당 시)
- [ ] 직접 실행 로그:
  ```
  <!-- 명령 실행 결과 붙여넣기 (시크릿 마스킹 후) -->
  ```

## 영향 범위 체크리스트

- [ ] 사용자 노출 surface (commands/skills) 이름 변경 → 마이그레이션 노트 작성?
- [ ] frontmatter schema 변경 → `schema_version` bump + downgrade 경로 보존?
- [ ] hooks/* 변경 → 기존 사용자 hook과 충돌 없음 검증?
- [ ] config/redaction-rules.json 변경 → 기존 노트의 false-negative 위험 점검?
- [ ] README / MOD-NOTES.md 갱신 필요?

## research.md 상태

- [ ] **NO** — 아키텍처 결정 없음 / mechanical 변경
- [ ] **YES / MAYBE** — `/research <대상>` 후속 커밋 예정

## 참고

- 관련 이슈: #
- PR 기록 (있으면): `docs/pr/...`
- 원본 hongdangmoo49 upstream PR (cherry-pick 시):

---

🤖 _PR이 작성한 사람의 의도와 일치하는지 마지막으로 검토 부탁_
