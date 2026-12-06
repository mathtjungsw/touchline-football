# 터치라인

2010–11 프리미어리그 선수 카드 400장으로 구단을 운영하는 브라우저 축구 게임이다. 구단명과 구단주명을 정하면 C티어 선수 15명과 기본 선발 라인업을 받는다. 선수 배치와 전술을 바꾸고 카드팩을 열어 팀을 운영한다.

## 바로 실행

[온라인 리그](https://mathtjungsw.github.io/touchline-football/)에서 Google 로그인과 초대 코드로 참여한다. [브라우저 연습 리그](https://mathtjungsw.github.io/touchline-football/?practice=1)는 이 기기에 진행을 저장한다.

빌드한 [index.html](dist/index.html)을 브라우저에서 열면 내 컴퓨터의 연습 리그로 시작한다. 가상 상대 7개 구단과 경기하며 구단과 진행은 브라우저에 저장된다. **연습 경기 시작**으로 다음 라운드의 킥오프로 이동할 수 있다. 경기 중에는 정해진 약 2분 동안 함께 관전하는 화면이 진행되고, 끝난 경기의 다시 보기에는 1×·2×·4×가 표시된다.

원본에서 실행하거나 다시 빌드할 때는 이 폴더에서 다음을 실행한다.

~~~sh
npm ci
npm run dev
npm test
npm run build
~~~

개발 주소는 http://127.0.0.1:4201/ 이다. 빌드 결과는 카드 데이터와 게임 코드를 함께 담은 단일 HTML이다.

## 경기와 저장

- 한국 시간 19시, 20시, 21시, 22시에 한 라운드씩 편성한다. 8개 구단이면 홈·원정 각 한 번씩 구단당 14경기를 치른다. 로그인한 브라우저가 예정 시각이 지난 미처리 경기를 순서대로 계산한다.
- 경기 시작 전 마지막으로 제출한 유효 라인업과 그 경기의 고정된 시작값을 사용한다. 순위표는 경기 시각과 결과를 함께 확인해 관전 시간이 지나면 갱신한다. 정산 화면은 공식 저장을 끝낸 경기 수를 표시한다.
- 온라인에서는 같은 킥오프 시각과 서버 시각으로 누구나 현재 경기 위치를 계산한다. 예정 시각에 뒤늦게 입장하면 현재 경기 시각부터 본다. 종료한 경기만 배속, 일시정지와 시간 이동을 할 수 있다.
- 구단 설정에서 이름 변경을 예약하면 새 시즌의 참가 명단부터 적용된다. 시즌별 구단 명단을 남겨 지난 시즌 순위와 리플레이에는 당시 이름이 표시된다.
- Firestore에는 라인업 제출, 일정, 결과와 주요 장면을 저장한다. 카드의 원본 목록과 경기 화면의 프레임은 브라우저에서 처리한다. 중복 계산 방지와 순위용 완료 경기 수 저장은 경기별 트랜잭션을 쓴다. 브라우저 계산 결과를 서버가 다시 계산해 검증하는 구조는 현재 테스트 범위를 벗어난다.

## 여러 사람과 로컬에서 시험

Java 21 이상과 Firebase CLI를 사용한다. 운영 프로젝트와 구분된 `demo-touchline` 에뮬레이터만 아래 절차에 사용한다.

~~~sh
npx firebase-tools emulators:start --only auth,firestore --project demo-touchline
npm run league -- init --emulator --invites=2
npm run dev
~~~

서로 다른 두 브라우저 프로필에서 http://127.0.0.1:4201/?online=emulator 에 들어가 각자 받은 초대 코드로 구단을 만든다. 구단을 만든 뒤 관리 명령을 실행하면 시즌이 생긴다.

~~~sh
npm run league -- start --emulator
npm run test:rules
~~~

`start`의 기본은 다음 한국 시간 저녁 경기다. 에뮬레이터에서 바로 관전하려면 `--first=2026-12-06T20:00:00+09:00` 형태로 원하는 첫 시각을 넘긴다. 보안 규칙 테스트는 별도 에뮬레이터 프로젝트 이름인 `demo-touchline-rules`의 시험 자료를 사용한다.

## 운영 배포

웹 화면은 GitHub Actions가 `main`의 소스로 빌드하여 GitHub Pages에 배포한다. 온라인 데이터는 기존 Cloud 테스트 프로젝트를 전환한 Firebase Spark `tinywebdbstart-264506`의 오사카 리전 Firestore(`asia-northeast2`)에 저장한다. Google 로그인 허용 도메인은 `mathtjungsw.github.io`다. [Firebase 웹 설정](src/firebase-settings.js)은 공개 SDK 설정이다. 초대 코드는 별도의 비공개 파일에 보관한다.

- Firestore 규칙을 변경하면 `npx firebase-tools deploy --only firestore:rules --project tinywebdbstart-264506`으로 적용한다.
- `npm run league -- init --project=tinywebdbstart-264506 --invites=8`로 새 초대 코드를 준비할 수 있다. 관리 명령은 프로젝트 권한이 있는 Google Cloud ADC 인증을 사용한다. 코드별 카드팩을 미리 생성하고, 개봉할 때에만 팩의 내용을 읽을 수 있게 한다.
- 초대받은 구단의 등록이 끝나면 `npm run league -- start --project=tinywebdbstart-264506`으로 시즌을 시작한다. 같은 명령으로 다음 시즌을 연다. 이전 시즌의 모든 경기를 마쳐야 하고, 예약된 이름은 그때 적용한다.
- 과금 연결 없이 제공되는 Spark의 Firebase Authentication과 Firestore를 사용한다. 읽기·쓰기 사용량과 전송량은 접속자 수와 관전·리플레이 이용량에 따라 달라진다. 서버 예약 함수는 사용하지 않는다. [Firebase 요금제](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)

카드 선정 기준과 원본 데이터 이용 조건은 [선수 카드 명단](data/PLAYER_CARDS_2010-11.md)에 있다.
