# PR 기록: LICENSE 파일 추가 (MIT + dual copyright)

- 날짜: 2026-04-28
- 브랜치: `westkite1201/license-setup`
- 변경 파일 수: 1 (LICENSE 신규) + README PR 기록 1줄

## 요약
- `plugin.json` / `marketplace.json`에서 `"license": "MIT"` 선언만 있고 LICENSE 본문 파일이 없던 상태 정정.
- MIT 표준 본문 + **dual copyright**: 현재 메인 저자 `SeoyeonKim` (Mnemo-vault) + 원본 저자 `hongdangmoo49` (oh-my-obsidian) 양쪽 명시.
- fork credit 매너 유지 + GitHub UI에서 라이선스 자동 인식 (license badge / repo metadata).

## 우리가 검토한 것 / 결정 사항
- **재라이선스 vs 상속**: oh-my-obsidian 원본이 MIT라 동일 라이선스로 상속 가능. 라이선스 변경 안 함.
- **dual copyright 형식**: 두 줄 Copyright 노티스로 처리. 첫 줄에 현재 저자, 둘째 줄에 원본 저자 + 연도 범위.
- **본문 추가 단락**: MIT 표준 본문 위에 "Mnemo-vault is a fork and derivative work of..." 한 단락 삽입. 출처 + 변경 범위(MOD-NOTES.md 참고) 명시.

## research.md 업데이트
- 상태: NO
- 근거: LICENSE 파일 추가만 함. 코드/스키마/아키텍처 무변경.
