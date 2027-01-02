# 터치라인 2026–27 및 과거 시즌 운영

2025–26까지의 공개를 완료했다. 기존 16시즌 뒤에 2026–27, 2009–10부터 2000–01까지 덧붙인다. 수집 비트 위치가 바뀌므로 공개 순서와 기존 ID를 바꾸지 않는다. 27시즌 총 52,520장이다. GitHub에 올린 후보 자료는 실제 추첨 대상과 구분한다.

## PC에서 자료 준비

- PC Codex와 네트워크가 필요하다. 2027년 2월 3일은 첫 검토 예정일이다. 5대 리그 중 마지막 겨울 선수 등록 마감, 소속과 실제 경기 자료를 매번 확인한다. 연기되면 다음 날 재확인한다. 기존 12월 20일 후보는 검증 완료로 처리하지 않는다.
- [OpenFootballBase](https://github.com/florentfougeres/OpenFootballBase-Data/releases)의 최신 원자료를 별도 경로에 받아 데이터 사전·버전·라이선스와 리그별 최신 경기일을 대조한다. 기존 원본은 보존한다. Python duckdb, requests, hangulize를 사용한다. data를 복사한 작업 폴더를 출력 대상으로 지정한다.
- 겨울 최초 명단은 `python -X utf8 tools/import-card-expansion.py <원자료> :memory: <출력폴더> --archive --only 2026-27 --offline-names`으로 생성한다. --only를 생략하면 과거 시즌도 생성하므로 공개 후 재생성본을 그대로 덮어쓰지 않는다. 한국 선수 표에서 미선발 후보 키를 제거하고 기존 16시즌·과거 10시즌 항목과 SS 기록을 보존한다. 최종 확정 전에는 2026–27 SS가 없어야 한다.
- 출처, 공개 시점, 시즌별 구단과 선발·후보, 이름·실제 소속·포지션·한국 선수·수상 근거를 확인하고 data/live-status.json의 asOf를 기준일로 바꾼 뒤 verified를 true로 변경한다. 검증되지 않은 자료로 임의 변경하지 않는다.
- 4월에는 3월 말 기준, 6월 이후에는 전 리그 종료와 수상 발표 확인 후 검토한다. 각 단계 시작 전 `node tools/live-review.mjs --snapshot-live`로 이전 배포본을 보관한다. 이미 있으면 이전 단계 검증을 확인하고 별도 날짜 파일로 보존한다. 새 후보를 별도 생성해 sourceQid와 원래 ID로 대조하고 기존 명단·포지션·ID를 고정한다. 기존 보유 정보는 수정하지 않는다. 출전 시간·포지션별 기록과 표본 수를 검토하고 변경할 기본치만 반영한다. 중간에는 등급을 유지하고 기본 종합 변동은 ±2로 제한한다. 최종 평가 때만 data/awards.json에 검증한 수상과 출처를 추가하고 기존 승급 로직을 사용한다. 영플레이어상은 제외한다.
- phase를 spring 또는 final로 설정하고 `node tools/live-review.mjs --compare-live`를 실행한다. 비교 실패 시 변경 원인을 고친다. 자료 변경은 먼저 시험 환경에서 검증한다. 기존 경매·계약·경기 중인 구단에 미치는 영향을 확인한다. `npm.cmd run verify:cloud` 후 GitHub main에 필요한 파일만 배포하고 Pages 성공과 공개 해시를 확인한다. 평가 자료 공개와 Firebase 반영 사이에는 새로고침 버전에 따라 일시적으로 표시가 다를 수 있다.

## 매일 한국 시각 16시 30분

- 16시 30분부터 16시 54분까지만 저장한다. 최신 main과 로컬 작업 상태를 확인한다. `npm.cmd run build` 성공 후 프로젝트 루트에서 별도 PowerShell 프로세스로 실행한다. Firebase CLI 로그인은 해당 PC에만 유지한다.
- 일반 출시는 `powershell.exe -NoProfile -File tools/pc-series.ps1`이다. 첫 공개 후 매일 한 시즌만 처리한다. 스크립트가 자체 검증과 지급을 수행한다. 별도 지급을 하지 않는다. 한도 초과 시 당일 재시도하지 않는다. finished로 최종 지급 검증을 마친 후 일반 출시 예약만 삭제한다.
- 중간·최종 단계가 준비됐고 해당 완료 파일이 없으면 일반 출시를 건너뛴다. 재평가 예약에서만 `powershell.exe -NoProfile -File tools/pc-series.ps1 -ReviewLive`를 실행한다. LIVE revision verified가 나오면 .research/pc/live-spring.done 또는 .research/pc/live-final.done에 실행 날짜와 커밋을 남긴다. 평가 공지에는 추가 팩을 지급하지 않는다. 최종 검증 후 재평가 예약을 삭제한다.
- 운영 복구 시 공개 ID와 선물 지급 기록을 보존한다. 데이터 버전 및 규칙은 직전 정상본과 대조한다. 기존 선물을 덮어쓰거나 이미 공개된 시즌을 목록에서 제거하지 않는다.

## 원자료 표시

- 최초 후보는 OpenFootballBase의 2026년 12월 22일 생성 자료를 사용했다. 구단별 경기·등록·경력·선발·리그 통계, 위키백과 기여자 자료(CC BY-SA, 원문 개정 정보가 있으면 카드에 보존), 위키데이터(CC0)를 가공했다. 개별 수상 출처는 data/awards.json에 있다. 2000–02 세리에 A 누락 구단은 해당 리그 경기 기록에서 복원했다. 기록이 부족한 경우 포지션과 능력치, 한글 표기는 게임용 추정값을 포함한다.
- 일부 과거 시즌의 예비 선수는 tools/archive-reserves.json에 명시한 [FootballSquads](https://www.footballsquads.co.uk/tou.htm) 자료를 참조한다. 비상업용 테스트 범위에서 사용하며 상업 이용 전에는 허가 또는 대체 자료가 필요하다.
- Source of Material is http://www.footballsquads.com . Material: © FootballSquads.com, 1999 - , All Rights Reserved
