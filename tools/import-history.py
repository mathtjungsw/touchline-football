"""Build the noncommercial 2010–11 cards from the historical source files."""
import argparse
import hashlib
import json
import re
import sqlite3
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from datetime import date

import duckdb

LEAGUES = {
    "DEU-BL": ("분데스리가", "germany.bundesliga", "deu",
        "뉘른베르크|바이어 레버쿠젠|바이에른 뮌헨|보루시아 도르트문트|보루시아 묀헨글라트바흐|아인트라흐트 프랑크푸르트|쾰른|함부르크|하노버 96|카이저슬라우테른|마인츠|프라이부르크|샬케 04|장크트파울리|호펜하임|슈투트가르트|볼프스부르크|베르더 브레멘"),
    "ITA-SA": ("세리에 A", "italy.serie-a", "ita",
        "AC 밀란|AS 로마|바리|볼로냐|브레시아|칼리아리|카타니아|체세나|키에보 베로나|피오렌티나|제노아|인테르|유벤투스|라치오|레체|나폴리|팔레르모|파르마|삼프도리아|우디네세"),
    "FRA-L1": ("리그앙", "france.ligue-1", "fra",
        "오세르|모나코|낭시|아를 아비뇽|보르도|브레스트|캉|랑스|릴|로리앙|리옹|마르세유|몽펠리에|니스|파리 생제르맹|생테티엔|소쇼|렌|툴루즈|발랑시엔"),
    "ESP-LL": ("라리가", "spain.la-liga", "spa",
        "알메리아|아틀레틱 빌바오|아틀레티코 마드리드|바르셀로나|데포르티보 라코루냐|에스파뇰|헤타페|에르쿨레스|레반테|마요르카|말라가|오사수나|라싱 산탄데르|레알 마드리드|레알 소시에다드|레알 사라고사|세비야|스포르팅 히혼|발렌시아|비야레알"),
}
POSITIONS = {"goalkeeper": "GK", "defender": "DF", "midfielder": "MF", "forward": "FW"}
FIRST = {"GK": 1, "DF": 4, "MF": 4, "FW": 2}
PROFILE = {"GK": "keeper", "DF": "centreBack", "MF": "creator", "FW": "striker"}
ORIGINS = {"Germany":"deu", "Austria":"deu", "France":"fra", "Belgium":"fra", "Italy":"ita",
    "Spain":"spa", "Argentina":"spa", "Uruguay":"spa", "Chile":"spa", "Brazil":"por",
    "Portugal":"por", "Netherlands":"nld", "Poland":"pol", "Czech Republic":"ces",
    "Slovakia":"slk", "Croatia":"hrv", "Serbia":"srp", "Turkey":"tur", "Russia":"rus",
    "Denmark":"dan", "Sweden":"swe", "Norway":"nor", "Finland":"fin"}
FAMILIAR = {"Lionel Messi":"리오넬 메시","Cristiano Ronaldo":"크리스티아누 호날두","Xavi":"차비",
    "Andrés Iniesta":"안드레스 이니에스타","Mesut Özil":"메수트 외질","Manuel Neuer":"마누엘 노이어",
    "Thomas Müller":"토마스 뮐러","Philipp Lahm":"필리프 람","Arjen Robben":"아르연 로번",
    "Franck Ribéry":"프랑크 리베리","Zlatan Ibrahimović":"즐라탄 이브라히모비치",
    "Samuel Eto'o":"사뮈엘 에토","Wesley Sneijder":"베슬레이 스네이더르",
    "Gianluigi Buffon":"잔루이지 부폰","Iker Casillas":"이케르 카시야스","Karim Benzema":"카림 벤제마",
    "Robert Lewandowski":"로베르트 레반도프스키","Shinji Kagawa":"가가와 신지",
    "Atsuto Uchida":"우치다 아쓰토","Makoto Hasebe":"하세베 마코토","Yasuhito Endo":"엔도 야스히토",
    "Park Chu-young":"박주영","Park Young-kwon":"박영권","Koo Ja-cheol":"구자철",
    "Jong Tae-se":"정대세","Daisuke Matsui":"마쓰이 다이스케","Yuto Nagatomo":"나가토모 유토"}

def normal(name):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", name or "").casefold())

def ofb_names(source):
    names = defaultdict(dict)
    path = next((source / "squad").glob("2010-11.*.parquet"))
    for name, link, qid, country, revision in duckdb.execute(
            "select player,link_title,player_qid,nationality,source_revid from read_parquet(?) where player_qid is not null",
            [str(path)]).fetchall():
        for alias in [name, re.sub(r" \(.*\)$", "", link or "")]:
            if alias:
                names[normal(alias)][qid] = (qid, country, revision)
    return {key: next(iter(matches.values())) for key, matches in names.items() if len(matches)==1}

def overlap(start, end):
    a, b = max("2010-07-01", start), min("2011-06-30", end)
    return max(0,(date.fromisoformat(b)-date.fromisoformat(a)).days+1)

def season_records(source, stem, league):
    with sqlite3.connect(source / (stem+".db")) as db:
        db.row_factory = sqlite3.Row
        db.execute("attach database ? as people", (str(source / "players.db"),))
        match_source = ("from matches m join seasons s using(season_id) "
                        "where s.season=2010 and m.stage is null and m.tie_id is null")
        clubs = dict(db.execute("select team_id,name from teams where team_id in (select distinct home_team_id "+match_source+") order by name"))
        result = []
        records = db.execute("""
          select p.player_id, p.team_id, n.name, n.usual_position_group, p.position_group,
                 m.local_date, p.shirt_number, p.minutes_played, p.started
          from match_players p join matches m using(match_id) join seasons s using(season_id)
          join people.players n using(player_id)
          where s.season=2010 and m.stage is null and m.tie_id is null
        """)
        by_stint = defaultdict(list)
        for row in records:
            by_stint[(row["player_id"], row["team_id"])].append(row)
        seasons = db.execute("""
          select player_id,team_id,goals,assists from player_season_totals
          join seasons using (season_id) where season=2010
        """).fetchall()
        scoring = {(p,t):(g or 0,a or 0) for p,t,g,a in seasons}
        for (player, team), rows in by_stint.items():
            position = Counter(row["position_group"] for row in rows if row["position_group"])
            # Started positions carry better evidence than unplayed bench entries.
            position.update(row["position_group"] for row in rows if row["position_group"] and row["started"])
            primary = position.most_common(1)[0][0] if position else rows[0]["usual_position_group"]
            if primary not in POSITIONS:
                continue
            dates = [row["local_date"] for row in rows]
            shirt = Counter(row["shirt_number"] for row in rows if row["shirt_number"])
            goals, assists = scoring.get((player,team),(0,0))
            result.append(dict(pid=player, club=team, league=league, name=rows[0]["name"],
                               position=POSITIONS[primary], first=min(dates), last=max(dates),
                               minutes=sum(row["minutes_played"] or 0 for row in rows),
                               matches=len(rows), goals=goals, assists=assists,
                               shirt=shirt.most_common(1)[0][0] if shirt else None))
        if league=="FRA-L1":
            # The first-team reserve goalkeeper made no league appearances.
            # https://fr.wikipedia.org/wiki/Saison_2010-2011_du_Stade_brestois_29
            brest=next(team for team,name in clubs.items() if name=="Brest")
            result.append(dict(pid=34172,club=brest,league=league,name="Gaëtan Deneuve",position="GK",
                first="2010-07-01",last="2011-06-30",minutes=0,matches=0,goals=0,assists=0,shirt=16))
    return clubs,result

def select_for_club(pool, name):
    pool=sorted(pool,key=lambda row:(-row["minutes"],-row["matches"],row["name"]))
    picks=[]
    for pos,count in FIRST.items():
        players=[p for p in pool if p["position"]==pos]
        if len(players)<count+(pos=="GK"):
            raise ValueError(f"{name}: {pos} {len(players)}")
        picks.extend(players[:count])
    reserve=[p for p in pool if p not in picks]
    picks.append(next(p for p in reserve if p["position"]=="GK"))
    picks.extend([p for p in reserve if p["position"]!="GK"][:8])
    if len(picks)!=20:
        raise ValueError(f"{name}: {len(picks)}")
    return picks

def make_card(person, club, rank, labels, name_ko):
    pos=person["position"]
    profile,attrs,overall=labels.rating_for(
        {"name":person["name"],"position":pos,"qid":person.get("qid"),"stats":person},rank)
    if pos=="GK" and overall < 65:
        overall=65
    return {"id":"euro-2010-11-p"+str(person["pid"]), "name":person["name"],
            "nameKo":name_ko,"clubId":club,"position":pos,"profile":profile,"overall":overall,
            "attributes":attrs,"shirtNumber":person["shirt"],"minutes":person["minutes"],
            "sourcePlayer":person["pid"],**({"sourceQid":person["qid"]} if person.get("qid") else {})}

def assign_tiers(cards):
    for pos in FIRST:
        ordered=sorted((card for card in cards if card["position"]==pos),
                       key=lambda card:(-card["overall"],-card["minutes"],card["id"]))
        tiers=(.05,.20,.55)
        for i,card in enumerate(ordered):
            card["tier"]="S" if i<len(ordered)*tiers[0] else "A" if i<len(ordered)*tiers[1] else "B" if i<len(ordered)*tiers[2] else "C"

def build(source, base, labels, translate):
    names=ofb_names(source)
    legacy_name={normal(card["name"]) for card in base["cards"]}
    legacy_qid={card["id"].split("-")[-1].upper() for card in base["cards"] if re.search(r"-q\d+$",card["id"])}
    _, england=season_records(source,"england.premier-league","ENG-PL")
    legacy_players={p["pid"] for p in england if normal(p["name"]) in legacy_name or
                    names.get(normal(p["name"]),("",))[0] in legacy_qid}
    clubs,all_rows={},[]
    for league,(label,stem,lang,korean) in LEAGUES.items():
        teams,rows=season_records(source,stem,league)
        local_names=dict(zip(teams,korean.split("|"),strict=True))
        for team,name in teams.items():
            key=f"{league.lower()}-{team}"
            clubs[key]=dict(id=key,name=name,nameKo=local_names[team],league=league)
        all_rows.extend(rows)
    eligible={}
    for p in all_rows:
        normalized=normal(p["name"])
        if p["pid"] in legacy_players or normalized in legacy_name:
            continue
        qid,country,revision=names.get(normalized,(None,None,None))
        if qid in legacy_qid:
            continue
        p.update(qid=qid,country=country,sourceRevision=revision)
        key=qid or p["pid"]
        previous=eligible.get(key)
        score=lambda player:(overlap(player["first"],player["last"]),player["minutes"],player["matches"])
        if previous is None or score(p)>score(previous):
            eligible[key]=p
    team_pools=defaultdict(list)
    for player in eligible.values():
        team_pools[f"{player['league'].lower()}-{player['club']}"].append(player)
    selected={key:select_for_club(team_pools[key],club["name"]) for key,club in clubs.items()}
    translations=translate([p for picks in selected.values() for p in picks])
    cards=[]
    for club,picks in selected.items():
        for i,p in enumerate(picks):
            new=make_card(p,club,10,labels,translations[p["pid"]])
            new.update(league=p["league"],squadRole="starter" if i<11 else "reserve")
            cards.append(new)
    assign_tiers(cards)
    for club in base["clubs"]:
        club["league"]="ENG-PL"
    for card in base["cards"]:
        card["league"]="ENG-PL"
        labels.apply_card_adjustment(card)
        qid=card["id"].split("-")[-1].upper()
        qid=qid if re.fullmatch("Q[0-9]+",qid) else names.get(normal(card["name"]),(None,))[0]
        if qid:
            card["sourceQid"]=qid
    base["leagues"]={"ENG-PL":"프리미어리그",**{key:value[0] for key,value in LEAGUES.items()}}
    base["clubs"].extend(clubs.values())
    base["cards"].extend(cards)
    return base

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",type=Path)
    parser.add_argument("base",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    import card_ratings
    from names_ko import transliterate
    base=json.loads(args.base.read_text(encoding="utf8"))
    base["cards"]=[card for card in base["cards"] if card.get("league","ENG-PL")=="ENG-PL"]
    base["clubs"]=[club for club in base["clubs"] if club.get("league","ENG-PL")=="ENG-PL"]
    data=build(args.source,base,card_ratings,transliterate)
    args.output.write_text(json.dumps(data,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf8")
    print(Counter(card["league"] for card in data["cards"]))

if __name__=="__main__":
    main()
