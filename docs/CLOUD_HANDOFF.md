# 터치라인 클라우드 인수인계 · 2026-12-31

2027년 1월 2일 갱신. PC 개발을 재개했고 2025–26 공개를 마쳤다. 이후 27시즌 빌드와 PC 예약은 [LIVE 및 과거 시즌 운영](LIVE_ARCHIVE.md)을 우선한다. 아래 이전 출시 일정은 과거 기록이다.

## 시작

Codex Cloud에서 mathtjungsw/touchline-football을 선택한다. Linux, Node 24, npm, git이 필요하다. 저장소 루트에서 다음을 실행한다.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run verify:cloud
npm run dev -- --strictPort
```

연습 URL은 http://127.0.0.1:4201/?practice=1 이다. 온라인 첫 화면은 실제 Firebase를 사용하므로 테스트할 때 쿼리를 빼지 않는다. 설치 단계에서 npm 레지스트리가 필요하다. 일반 빌드와 게임 테스트에는 Google 로그인, 운영 DB, 별도 서비스 키가 필요 없다. npm run verify:cloud는 기본 테스트, 웹·관리자·연습 빌드, 규칙 변환, 시즌과 정적 진입점 검사를 수행한다.

## 구성과 우선순위

- index.html, src/app.js, src/style.css, src/phone 관련 모듈이 웹 화면과 모바일 조작을 담당한다. admin은 별도 운영 화면이다. src/online.js는 로그인 후 구단·지갑·일정·시청 데이터를 묶는다.
- src/game.js, src/league.js, src/circuit.js와 src/device-settlement.js에서 경기 계산, 일정·대회·중복 정산 방지를 확인한다. 08~22시 정시, 상대마다 홈 1회·원정 1회. 시즌 15부터 정규 상위 최대 5팀만 플레이오프를 치른다. 4·5위 승자가 1위와, 2위가 3위와 준결승을 치른다. 정규 전체 순위는 보존한다. 컵은 별도 대진이다.
- src/economy.js, src/fa.js, src/squad-contracts.js, src/year-gifts.js가 재화·경매·계약·연말권 기준이다. FA는 08시 개시, 14시 30분 비공개 전환, 15시 종료. 일반팩 3장, 신규 추첨 SS/S/A/B/C 확률은 0.05/2/12/36/49.95%. 이전에 봉인된 결과는 바꾸지 않는다. 계약은 30경기로 시작하고 유료 10경기 단위 연장 비용은 누적 횟수별 1.2배로 반올림한다. 연말 무료권은 30경기를 더하며 유료 횟수를 올리지 않는다.
- src/all-packs.js와 gift-packs.js에서 선택팩 제외, 확정 커서, 재시도, 자동판매를 함께 검증한다. src/catalog.js와 card-data.js의 전체 데이터 범위와 운영 공개 범위는 다르다. 문서가 충돌하면 최신 사용자 결정, 현재 코드·테스트, 운영 설정을 대조한다. 예전 기획은 이력이다.
- 12월 30일 5dc53c0은 SS 카드와 전체 열기, ab54274는 선물팩 연속 처리, 12월 31일 ae7a59e는 컵 그림과 상위 5팀, b353d46과 9b9cbc2는 연말 선물과 차등 복권이다. 이전 내역은 git log, DEVELOPMENT_PLAN.md, IMPROVEMENTS.md, BALANCE_2026-12-15.md를 사용한다. 민감한 최신 메모는 별도 권한이 필요하다.

## 데이터

data/players-*.json 16개 시즌(2010–11~2025–26), 총 31,240장이 빌드 기준이다. 시즌별 5개 리그, 팀당 20장, 2023–24부터 리그앙 18팀이다. data/awards.json, positions-v2.json, scouting.json, korea-ratings.json과 tools의 보정·팀 명단 파일을 같이 보존한다. 새 시즌을 추가하면 catalog, 빌드, 시즌 검증, 이 문서의 수량을 함께 변경한다. 초상화는 출처별 URL과 브라우저 캐시를 사용한다. 외부 사이트 장애 시 사진이 없어도 기본 이미지로 플레이할 수 있어야 한다.

Python 3.12 환경에서 먼저 python -m pip install six==1.17.0 setuptools==80.9.0 wheel 을 실행한 뒤 python -m pip install --no-build-isolation -r requirements.txt 로 설치한다. hangulize가 빌드 시 six를 임포트하기 때문이다. data/PLAYER_CARDS_*.md 및 POSITIONS_V2.md에 자료별 출처가 있다. tools/import-history.py, import-following-season.py, import-card-expansion.py --series, build-positions.py 순으로 필요한 범위만 작업한다. 과거 원천 DB인 European Soccer Database database.sqlite와 Transfermarkt CSV 4종은 원배포처 이용 조건에 따라 별도로 준비한다. 원본을 수정하지 말고 별도 복제본으로 작업한다. 배포에 쓰는 JSON은 외부 원본이 없어도 빌드된다. OpenFootballBase 1.60.1과 수상 기록 재생성 보조 자료는 비공개 인수인계본에 보관한다. 미확인·자동 음역은 실제 기록과 구별한다.

## 테스트와 배포

```sh
npm run rules:build
npx --yes firebase-tools@15.37.0 emulators:exec --project demo-touchline --only firestore "npm run test:live-rules"
npx --yes firebase-tools@15.37.0 emulators:exec --project demo-touchline --only firestore "npm run test:rules"
python -m playwright install --with-deps chromium
# 위 연습 서버를 켜 둔 상태
python tests/mobile-packs.py
```

JDK 21 이상, Firestore 포트 8280을 사용한다. test:live-rules는 선물팩·시즌 15·연말권에 대한 운영 변환 규칙의 집중 검사다. test:rules는 과거 모드까지 포함한 별도 테스트다. tests/series-emulator.mjs는 에뮬레이터에서 따로 실행한다. 브라우저 테스트는 기본 Playwright Chromium을 쓰며 기존 설치 Chrome을 선택하려면 TL_BROWSER_CHANNEL=chrome으로 지정한다. GitHub Actions에서 Touchline cloud verification을 수동 실행하면 임시 Ubuntu 환경에서 운영 인증 없이 검증한다.

main 푸시 후 Pages 워크플로 성공과 https://mathtjungsw.github.io/touchline-football/ 의 해시 파일 및 관리자 경로를 확인한다. 프런트 복구는 이전 정상 변경을 git revert하고 다시 배포한다. 규칙은 원본과 운영 생성물이 다르다. 승인된 경우에만 npm run rules:build 후 npx firebase-tools@15.37.0 deploy --only firestore:rules --config firebase.live.json --project gen-lang-client-0634266978 을 사용한다. 배포 전 현재 활성 규칙 버전과 원본을 따로 확보한다. 실패하면 직전 검증 버전으로 복구한다. 인덱스는 별도 변경이다. 데이터 롤백은 앱 배포와 별개다.

## 별도 연결

1. GitHub 앱에서 이 저장소의 읽기와 작업 브랜치 쓰기, 필요 시 PR·Actions 권한을 준다. 운영 배포는 Pages의 기존 GitHub 토큰 및 환경을 사용한다. 인증을 개인 토큰으로 코드에 넣지 않는다.
2. 운영 명령에만 대상 프로젝트용 Google Application Default Credentials(ADC)가 필요하다. 가능하면 단기 Workload Identity Federation을 사용한다. 별도 보안 저장소에서 마운트한 파일 경로만 GOOGLE_APPLICATION_CREDENTIALS에 설정한다. 설정 단계 전용 비밀이 실행 단계까지 유지된다고 가정하지 않는다. 읽기·데이터 쓰기·Firebase Auth 관리·규칙 배포는 작업에 따라 최소 권한을 구분한다. 브라우저 Firebase 설정은 기존 공개 SDK 식별자이고 관리자 자격 증명이 아니다.
3. 기존 season-rollover.yml은 GitHub OIDC를 통해 경매·시즌 정산을 처리한다. 새 저장소로 복제할 때 연결을 자동으로 복사하지 않는다. 관리자 Google 계정의 touchlineAdmin 클레임, 인증 허용 도메인, 초대 코드 및 운영 백업은 Git 밖에서 관리한다. Google ADC 파일, Firebase CLI 로그인 캐시, 서비스 계정, 실제 DB 덤프, 사용자 UID와 쿠키는 커밋하지 않는다.
4. 12월 31일 공개 완료는 2024–25까지다. 다음 목표는 2025–26 한 시즌이다. PC 예약은 중지됐고 자동 대체 예약은 없다. 사용자가 요청한 클라우드 수동 실행만 허용한다. 승인된 클라우드 작업에서 한국 시각 16시 30~54분에 npm run build 성공 후 node tools/run-series.mjs --release 한 번만 실행한다. --check도 운영 조회 권한이 필요하다. 기존 GitHub Actions의 series_check는 수동 조회만 한다. 일일 한도 초과 시 당일 중단, 다음 날 재확인. finished와 전체 지급 검증 후에는 재실행하지 않는다. 시즌별 30팩은 스크립트가 공지와 함께 처리하므로 수동으로 다시 지급하지 않는다.

## 남은 확인 항목

- 장기 미접속 구단의 미정산 경기 누적과 개봉 타임아웃을 재현한다. 특정 구단만 이전 정산을 건너뛴 사례가 있다. 일괄 정산 초기화는 금지한다.
- 경기·퀴즈 보상 준비분이 늦을 때 잔여 수량과 대기 이유를 표시하고 재고 보충을 점검한다. 5팩 연속 처리 수정과 다른 문제다.
- SS 후보를 지급한 뒤 다른 팩으로 같은 선수를 먼저 얻는 경우, 빈 선수단, 수천 장 보유 상태, 자동판매·새로고침 중단 복구를 회귀 검사한다. 예외가 아직 확인되지 않은 항목은 재현부터 한다.
