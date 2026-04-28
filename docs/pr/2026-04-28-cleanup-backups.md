# PR 기록: 백업 파일 정리 + vault-manager skill rename

- 날짜: 2026-04-28
- 브랜치: `westkite1201/cleanup-backups`
- 변경 파일 수: ~15

## 요약
- 로컬 dry-run에서 발견된 사소한 이슈 2개 정리:
  1. `commands/setup.original.md` 백업본이 `/mnemo-vault:setup.original` 슬래시 명령으로 노출 → `_archive/`로 이동
  2. `skills/obsidian-vault-manager/`가 `/mnemo-vault:obsidian-vault-manager`로 노출 (브랜드 mix) → `skills/vault-manager/`로 rename
- 모든 `.original.md` 백업(commands 1개 + skills 2개)을 `_archive/` 폴더로 통합
- 7곳 doc 참조 (`HANDOFF.md`, `SPEC.md`, `MOD-NOTES.md`, `docs/handoff/*`, `docs/obsidian-app-installation-plan.md`)에서 `obsidian-vault-manager` → `vault-manager` 갱신

## 검토한 결정 사항
- **rename vs 유지**: skill이 `/<plugin>:<skill>` 형식으로 surface되는 건 Claude Code의 의도된 동작. 단, `obsidian-vault-manager` 이름이 `/mnemo-vault:` prefix와 합쳐져 브랜드 mix → `vault-manager`로 단순화.
- **백업 보존 vs 삭제**: `.original.md` 파일은 v0.2~v0.4 다운그레이드 경로로 MOD-NOTES.md에 명시됨. 삭제 안 하고 `_archive/` 폴더로 격리 (Claude Code가 안 읽음).
- **MOD-NOTES.md 업데이트**: 다운그레이드 경로 표기를 `setup.original.md, SKILL.original.md` → `_archive/ 폴더의 .original.md 백업본`으로 정정.

## 검증
- `claude --plugin-dir . --print "list slash commands"` 결과:
  - Before: 12개 (setup.original + obsidian-vault-manager 포함)
  - After: 11개 (둘 다 사라지고 vault-manager만 깔끔하게 노출)

## research.md 업데이트
- 상태: NO
- 근거: 파일 이동 + 이름 변경. 코드/스키마/아키텍처 무변경.
