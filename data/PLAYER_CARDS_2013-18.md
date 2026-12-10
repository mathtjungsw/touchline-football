# 2013–14~2017–18 선수 카드

| 리그 | 시즌당 구단 | 5시즌 카드 |
| --- | ---: | ---: |
| 프리미어리그 | 20 | 2,000 |
| 분데스리가 | 18 | 1,800 |
| 세리에 A | 20 | 2,000 |
| 리그앙 | 20 | 2,000 |
| 라리가 | 20 | 2,000 |
| 합계 | 98 | 9,800 |

실제 참가 구단마다 주전 11명과 후보 9명을 수록했다. 골키퍼는 구단당 두 명이다. 같은 시즌에 소속 구단이 여러 곳이면 확인된 소속 기간을 비교하고, 기간을 가르기 어려울 때는 선발·출전 기록을 비교한다. 새 5시즌의 한국인 카드 32장과 기존 13장을 S등급으로 표시한다. 능력치는 터치라인의 게임용 모델에서 계산했다.

- 기본 명단·이적·출전·국적은 OpenFootballBase 1.45.5의 시즌 명단과 경기·경력 기록으로 대조했다. 위키백과의 명단·경력 자료는 CC BY-SA 4.0, 위키데이터는 CC0이다. [OpenFootballBase 1.45.5](https://github.com/florentfougeres/OpenFootballBase-Data/releases/tag/data-1.45.5) · [자료 구조와 출처](https://github.com/florentfougeres/OpenFootballBase-Data/blob/main/docs/en/data-model.md)
- 2013–14~2015–16에는 European Soccer Database의 과거 리그 선발과 좌표 기록을 함께 사용했다. 그라나다 2013–14 명단과 노리치의 예비 골키퍼 기록도 대조했다. [European Soccer Database](https://www.kaggle.com/hugomathien/soccer/) · [그라나다 기록](https://www.bdfutbol.com/en/t/t2013-1459.html) · [노리치 기록](https://en.wikipedia.org/wiki/2013%E2%80%9314_Norwich_City_F.C._season)
- 사진은 동일 인물로 연결된 기존 사진과 라이선스 표기를 재사용한다. 이력이 연결되지 않은 선수에게는 기본 유니폼을 표시한다.

Python에 `duckdb`, `hangulize`, `requests`를 준비하고, OpenFootballBase의 압축을 푼 디렉터리와 European Soccer Database의 SQLite 파일을 지정한다. `--offline-names`는 원본 자료에 포함된 한글 표기와 기존 명단을 사용하고 나머지를 로컬에서 음역한다.

```sh
python tools/import-card-expansion.py <openfootballbase-폴더> <database.sqlite> data --offline-names
```
