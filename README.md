# 터치라인

2010–11 프리미어리그 선수 카드 400장으로 구단을 운영하는 브라우저 축구 게임이다. 구단명과 구단주명을 정하면 C티어 선수 15명과 기본 선발 라인업을 받는다. 선수 배치와 전술을 바꾸고 카드팩을 열어 팀을 운영한다.

## 바로 실행

[온라인 리그](https://mathtjungsw.github.io/touchline-football/)에서 Google 로그인 후 구단을 만들면 빈 참가 자리를 자동으로 배정받는다. [브라우저 연습 리그](https://mathtjungsw.github.io/touchline-football/?practice=1)는 이 기기에 진행을 저장한다.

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

- 온라인 첫 시즌은 두 구단이 등록하면 자동으로 열리며 한국 시간 19시, 20시, 21시, 22시 중 다음 시각에 첫 경기가 열린다. 시즌은 14라운드다. 중간 가입 구단은 가입 이후 첫 경기 시각부터 편성한다. 홀수 라운드에는 한 구단이 쉬며, 새로 합류한 구단은 가능한 한 첫 라운드에서 우선 배정한다. 첫 라운드부터 8개 구단이 참여하면 상대별 홈·원정 한 경기씩 치른다. 그 외에는 종료된 일정을 보존하면서 되도록 여러 상대와 만난다.
- 로그인한 브라우저가 경기 예정 시각을 확인해 각 라운드의 편성을 확정하고 미처리 경기를 순서대로 계산한다. 이미 시작한 라운드의 참가 명단과 기록은 보존한다.
- 경기 시작 전 마지막으로 제출한 유효 라인업과 그 경기의 고정된 시작값을 사용한다. 순위표는 경기 시각과 결과를 함께 확인해 관전 시간이 지나면 갱신한다. 정산 화면은 공식 저장을 끝낸 경기 수를 표시한다.
- 온라인에서는 같은 킥오프 시각과 서버 시각으로 누구나 현재 경기 위치를 계산한다. 예정 시각에 뒤늦게 입장하면 현재 경기 시각부터 본다. 종료한 경기만 배속, 일시정지와 시간 이동을 할 수 있다.
- 구단 설정에서 이름 변경을 예약하면 새 시즌의 참가 명단부터 적용된다. 시즌별 구단 명단을 남겨 지난 시즌 순위와 리플레이에는 당시 이름이 표시된다.
- 온라인 리그의 **개선 의견**에서 등록한 구단주가 의견을 작성하고 다른 구단의 글을 읽을 수 있다. 작성자만 자기 글을 수정하거나 삭제한다. 목록은 최신 글부터 요청할 때 20개씩 불러온다.
- Firestore에는 라인업 제출, 일정, 결과와 주요 장면을 저장한다. 카드의 원본 목록과 경기 화면의 프레임은 브라우저에서 처리한다. 중복 계산 방지와 순위용 완료 경기 수 저장은 경기별 트랜잭션을 쓴다. 브라우저 계산 결과를 서버가 다시 계산해 검증하는 구조는 현재 테스트 범위를 벗어난다.

## 여러 사람과 로컬에서 시험

Java 21 이상과 Firebase CLI를 사용한다. 운영 프로젝트와 구분된 `demo-touchline` 에뮬레이터만 아래 절차에 사용한다.

~~~sh
npx firebase-tools emulators:start --only auth,firestore --project demo-touchline
npm run league -- init --emulator --seats=2
npm run dev
~~~

서로 다른 두 브라우저 프로필에서 http://127.0.0.1:4201/?online=emulator 에 들어가 로그인하고 각자 구단을 만든다. 두 구단이 등록되는 즉시 시즌이 열린다.

~~~sh
npm run test:rules
~~~

보안 규칙 테스트는 별도 에뮬레이터 프로젝트 이름인 `demo-touchline-rules`의 시험 자료를 사용한다.

## 운영 배포

웹 화면은 GitHub Actions가 `main`의 소스로 빌드하여 GitHub Pages에 배포한다. 온라인 데이터는 기존 Cloud 테스트 프로젝트를 전환한 Firebase Spark `tinywebdbstart-264506`의 오사카 리전 Firestore(`asia-northeast2`)에 저장한다. Google 로그인 허용 도메인은 `mathtjungsw.github.io`다. [Firebase 웹 설정](src/firebase-settings.js)은 공개 SDK 설정이다.

- Firestore 규칙을 변경하면 `npx firebase-tools deploy --only firestore:rules --project tinywebdbstart-264506`으로 적용한다.
- `npm run league -- init --project=tinywebdbstart-264506 --seats=8`로 최초 8개 참가 자리를 준비한다. 관리 명령은 프로젝트 권한이 있는 Google Cloud ADC 인증을 사용한다. 자리마다 가입 팩을 미리 만들고, 이용자가 개봉할 때에만 팩의 내용을 읽을 수 있다.
- 첫 시즌을 완주하면 `npm run league -- start --project=tinywebdbstart-264506`으로 다음 시즌을 연다. 예약된 구단 이름은 그때 적용한다.
- 과금 연결 없이 제공되는 Spark의 Firebase Authentication과 Firestore를 사용한다. 읽기·쓰기 사용량과 전송량은 접속자 수와 관전·리플레이 이용량에 따라 달라진다. 서버 예약 함수는 사용하지 않는다. [Firebase 요금제](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)

카드 선정 기준과 원본 데이터 이용 조건은 [선수 카드 명단](data/PLAYER_CARDS_2010-11.md)에 있다.
