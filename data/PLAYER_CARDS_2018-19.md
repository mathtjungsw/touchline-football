# 2018–19 선수 카드

프리미어리그·라리가·세리에 A·리그앙 각 400장과 분데스리가 360장으로 총 1,960장이다. 98개 구단별 주전 11명과 후보 9명을 선정했고 GK는 각 2명이다. 복수 소속은 기간과 출전 기록을 이용해 한 구단에 배정한다.

[OpenFootballBase Public 1.60.1](https://github.com/florentfougeres/OpenFootballBase-Public/releases/tag/data-1.60.1)의 위키백과 기여자 명단·기록([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/))과 위키데이터(CC0)를 바탕으로 선별·한글화한 명단은 CC BY-SA 4.0으로 공유한다. 원본에 있는 문서 판 번호와 언어를 함께 기록했다. 사진은 기존 카드의 동일 인물 자료와 사진별 출처·이용 조건을 유지했다. 나머지는 기본 유니폼을 쓴다.

세부 위치는 이전 시즌의 동일 선수·동일 포지션에서 추정하거나 게임용으로 배정했다. 능력치와 티어는 게임 설정이다. 한국 선수 6명은 S등급과 고유특성을 적용했다.

압축을 푼 폴더를 지정해 기존 8시즌 뒤에 추가한다.

```sh
python -X utf8 tools/import-card-expansion.py output/ofb19 :memory: data --offline-names --next
```

기존 선물과 호환되도록 서버 등록 경로는 cards-2017-18을 유지한다. 활성 시즌은 system/league의 cardSeasons로 판정한다.
