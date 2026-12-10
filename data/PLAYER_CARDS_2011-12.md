# 2011–12 선수 카드

| 리그 | 구단 | 카드 |
| --- | ---: | ---: |
| 프리미어리그 | 20 | 400 |
| 분데스리가 | 18 | 360 |
| 세리에 A | 20 | 400 |
| 리그앙 | 20 | 400 |
| 라리가 | 20 | 400 |
| 합계 | 98 | 1,960 |

구단마다 골키퍼 1명, 수비수 4명, 미드필더 4명, 공격수 2명을 선발하고, 후보 9명에는 두 번째 골키퍼를 포함했다. 2011–12 전체 리그의 일관된 분 단위 자료가 확보되지 않아 경기 선발 횟수를 우선하고, 같은 횟수일 때 확인 가능한 리그 출전 횟수로 비교했다. 세리에 A 자료에는 358경기가 실려 있다. 실제 리그 경기 일부와 교체 출전은 선발 횟수에 반영되지 않는다. 렌·오사수나·에스파뇰 등 시즌 명단이 비어 있거나 짧은 구단은 경기 선발 기록으로 보완했다.

시즌 내 여러 구단에서 확인된 선수는 한 장만 선정했다. 이적일이 확인되는 사례는 실제 날짜를 우선한다. 이적일이 빠진 사례는 확인된 출전 기간과 출전 기록으로 비교했다. 예를 들어 박지성은 맨체스터 유나이티드, 손흥민은 함부르크, 지브릴 시세는 라치오에 배정했다. 같은 선수가 다른 시즌에도 나오면 연도마다 별도 카드다.

선수 능력치는 해당 시즌 선발과 확인된 득점·도움으로 산정한 게임용 추정치다. 티어는 포지션별로 책정했다. 맨유 박지성 카드는 S티어, 종합능력치 89로 조정했다. 활동량 20, 체력 20, 위치 선정 18, 판단력 17, 수비 15다. 한글명은 기존 카드, 위키데이터와 자체 음역을 사용했다. 기존 카드에서 같은 위키데이터 인물 번호의 사진을 재사용한 카드는 336장이다. 각 사진의 저작자와 이용 조건은 카드 데이터에 들어 있고, 다른 카드에는 기본 유니폼이 표시된다. [맨유의 박지성 선수 소개](https://www.manutd.com/en/news/who-have-been-man-utd-most-unsung-under-rated-players)

## 출처와 재생성

- 명단, 포지션과 이적일은 OpenFootballBase 1.38.1의 2011–12 자료와 위키백과 기여자 자료를 사용했다. 가공한 카드 자료에서 `sourceLang`과 `sourceRevision`으로 원래 위키백과 판을 확인할 수 있다. 위키백과 자료는 CC BY-SA 4.0, 위키데이터는 CC0이다. [배포 자료](https://github.com/florentfougeres/OpenFootballBase-Data/releases/tag/data-1.38.1) · [원본 데이터 사전과 출처](https://github.com/florentfougeres/OpenFootballBase-Data/blob/main/docs/en/data-model.md)
- 경기 선발·득점 기록은 Hugo Mathien의 European Soccer Database에서 2011/2012의 5개 리그에 한해 집계했다. 원본의 ODbL 1.0 출처를 유지했다. 가공한 자료는 이 폴더의 `players-2011-12.json`으로 제공한다. [원본 경기 데이터](https://www.kaggle.com/datasets/hugomathien/soccer) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
- 생성에는 OpenFootballBase 릴리스 아카이브의 `squad/2011-12.*`, `club_season/2011-12.*`, `stat_club`, `player_profile`, `birth`, `work_squad_movement`와 European Soccer Database의 `database.sqlite`가 필요하다. Python에 `duckdb`, `requests`, `hangulize`를 준비한 뒤 저장소 루트에서 아래 명령을 실행한다.

```sh
python tools/import-following-season.py <openfootballbase-풀어놓은-폴더> <database.sqlite> data/players-2010-11.json data/players-2011-12.json
```
