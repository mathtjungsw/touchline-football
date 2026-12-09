# 2012–13 선수 카드

| 리그 | 구단 | 카드 |
| --- | ---: | ---: |
| 프리미어리그 | 20 | 400 |
| 분데스리가 | 18 | 360 |
| 세리에 A | 20 | 400 |
| 리그앙 | 20 | 400 |
| 라리가 | 20 | 400 |
| 합계 | 98 | 1,960 |

2012–13 당시 1부 참가 구단마다 선발 11명과 후보 9명을 편성했다. 선발은 골키퍼 1명, 수비수 4명, 미드필더 4명, 공격수 2명이다. 후보에는 두 번째 골키퍼가 포함된다. 경기별 교체 시각이 빠진 자료여서 리그 선발 횟수와 확인된 출전 횟수로 명단을 골랐다. 5개 리그의 경기 1,826건을 사용했고, 시즌 명단이 빠진 헤타페·그라나다·라요 바예카노는 경기 선발 기록으로 구성했다.

시즌 중 여러 구단에 소속된 선수는 확인된 이적일로 소속 기간을 비교해 한 구단에 편성했다. 이적일을 확보하지 못한 경우에는 출전 기간과 횟수로 추정했다. 안드레 쉬를레처럼 원문 표기가 다른 같은 선수는 하나로 합쳤다. 박지성은 퀸즈 파크 레인저스, 손흥민은 함부르크, 기성용은 스완지 시티에 수록했다. [독일축구협회 쉬를레 기록](https://datencenter.dfb.de/datencenter/personen/andre-schuerrle/spieler) · [분데스리가 손흥민 기록](https://www.bundesliga.com/en/bundesliga/news/heung-min-son-tottenham-spurs-leverkusen-hamburg-made-in-bundesliga-3293-2268) · [프리미어리그 박지성·기성용 기록](https://www.premierleague.com/es/news/1254968)

모든 카드에 한국어 이름과 시즌을 표시한다. 능력치는 해당 시즌 선발 횟수와 확인된 득점·도움을 바탕으로 산정한 게임용 추정치다. 포지션별로 S·A·B·C 티어를 책정했다. 기존 시즌과 같은 인물로 확인한 선수 카드 289장에는 기존 사진을 재사용한다. 사진 사용 조건과 저작자는 카드 데이터에 들어 있으며, 사진이 없는 카드에는 기본 유니폼을 표시한다.

## 출처와 재생성

- 명단, 포지션과 이적일은 OpenFootballBase 1.38.1의 위키백과 기여자 자료를 사용했다. 가공한 카드 자료의 `sourceLang`과 `sourceRevision`으로 원래 위키백과 판을 확인할 수 있다. 위키백과 자료는 CC BY-SA 4.0, 위키데이터는 CC0이다. [배포 자료](https://github.com/florentfougeres/OpenFootballBase-Data/releases/tag/data-1.38.1) · [원본 데이터 사전과 출처](https://github.com/florentfougeres/OpenFootballBase-Data/blob/main/docs/en/data-model.md)
- 경기 선발·득점 기록은 Hugo Mathien의 European Soccer Database에서 2012/2013의 5개 리그에 한해 집계했다. 원본의 ODbL 1.0 출처를 유지했다. 가공한 자료는 [players-2012-13.json](players-2012-13.json)에서 확인할 수 있다. [원본 경기 데이터](https://www.kaggle.com/datasets/hugomathien/soccer) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
- 재생성에는 OpenFootballBase의 `squad/2012-13.*`, `club_season/2012-13.*`, `stat_club`, `player_profile`, `birth`, `work_squad_movement`와 European Soccer Database의 `database.sqlite`가 필요하다. Python에 `duckdb`, `requests`, `hangulize`를 준비하고 저장소 루트에서 실행한다.

```sh
python tools/import-following-season.py <openfootballbase-폴더> <database.sqlite> data/players-2011-12.json data/players-2012-13.json --season 2012-13 --older-cards data/players-2010-11.json
```
