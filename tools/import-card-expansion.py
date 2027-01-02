"""Build the 2013–19 season cards from attributed club squads and match records."""

import argparse
from collections import Counter, defaultdict
from datetime import date
from hashlib import sha256
from importlib import import_module
import json
from pathlib import Path
import re
import sqlite3

import duckdb
from hangulize import hangulize

from card_ratings import apply_card_adjustment, canonical, rating_for
from names_ko import transliterate

source_tools = import_module("import-following-season")
profiles = import_module("import-position-profiles")
history = import_module("import-history")
LEAGUE_IDS = source_tools.TEAM_LEAGUES
LEAGUES = tuple(LEAGUE_IDS.values())
FIRST = source_tools.LINEUP
SEASONS = tuple(f"{y}-{(y+1)%100:02}" for y in range(2013, 2018))
MATCH_TEAM_ALIASES = {
    "ACF Fiorentina": 8535, "Athletic Bilbao": 8315, "Bologna FC 1909": 9857,
    "Carpi F.C. 1909": 208931, "Celta de Vigo": 9910, "Deportivo de La Coruña": 9783,
    "FSV Mainz 05": 9905, "Gazélec Ajaccio": 6391, "Hertha BSC": 8177,
    "Inter Milan": 8636, "Lille OSC": 8639, "Montpellier HSC": 10249, "Real Betis": 8603,
    "SSC Napoli": 9875, "Sporting de Gijón": 9869, "Stade Malherbe Caen": 7819,
    "Troyes AC": 10242, "U.S. Livorno 1915": 8537, "U.S. Sassuolo Calcio": 7943,
    "US Città di Palermo": 8540,
}
KOREAN_NAMES = {
    "Q50603": "박지성", "Q439722": "손흥민", "Q217104": "이청용", "Q313083": "기성용",
    "Q348543": "구자철", "Q371788": "지동원", "Q210928": "박주영", "Q488923": "홍정호",
    "Q6514208": "이준협", "Q211698": "박주호", "Q13961034": "류승우", "Q368408": "김보경",
    "Q13278515": "김영규", "Q492597": "김진수", "Q485775": "윤석영", "Q28699329": "서영재",
    "Q766423": "권창훈", "Q16182353": "이승우", "Q211691": "석현준",
}
CLUB_KOREAN = {
    "AC ChievoVerona": "키에보 베로나", "AC Milan": "AC 밀란", "AS Monaco FC": "모나코", "AS Roma": "AS 로마",
    "Athletic Bilbao": "아틀레틱 빌바오", "Atlético Madrid": "아틀레티코 마드리드", "ACF Fiorentina": "피오렌티나",
    "FSV Mainz 05": "마인츠 05", "FC Ingolstadt 04": "잉골슈타트 04", "RB Leipzig": "RB 라이프치히",
    "SV Darmstadt 98": "다름슈타트 98", "FC Augsburg": "아우크스부르크", "Eintracht Braunschweig": "아인트라흐트 브라운슈바이크",
    "SC Paderborn 07": "파더보른 07", "FC Köln": "쾰른", "Hamburger SV": "함부르크", "1. FC Köln": "쾰른",
    "TSG 1899 Hoffenheim": "호펜하임", "Cardiff City F.C.": "카디프 시티", "Hull City A.F.C.": "헐 시티",
    "AFC Bournemouth": "본머스", "Brighton & Hove Albion F.C.": "브라이턴 앤 호브 앨비언",
    "Huddersfield Town A.F.C.": "허더즈필드 타운", "Burnley F.C.": "번리", "Leicester City F.C.": "레스터 시티",
    "Dijon FCO": "디종", "Gazélec Ajaccio": "가젤레크 아작시오", "Angers SCO": "앙제", "Troyes AC": "트루아",
    "Stade Malherbe Caen": "캉", "EA Guingamp": "갱강", "Amiens SC": "아미앵", "FC Metz": "메스",
    "RC Strasbourg Alsace": "스트라스부르", "Paris Saint-Germain F.C.": "파리 생제르맹", "FC Girondins de Bordeaux": "보르도",
    "UC Sampdoria": "삼프도리아", "Inter Milan": "인테르", "U.S. Sassuolo Calcio": "사수올로",
    "U.S. Livorno 1915": "리보르노", "Hellas Verona F.C.": "엘라스 베로나", "SPAL": "스팔",
    "Benevento Calcio": "베네벤토", "FC Crotone": "크로토네", "Carpi F.C. 1909": "카르피",
    "Frosinone Calcio": "프로시노네", "US Città di Palermo": "팔레르모", "AC Cesena": "체세나",
    "Elche CF": "엘체", "SD Eibar": "에이바르", "CD Leganés": "레가네스", "Deportivo Alavés": "데포르티보 알라베스",
    "Girona FC": "지로나", "UD Las Palmas": "라스팔마스", "Celta de Vigo": "셀타 비고",
    "Sporting de Gijón": "스포르팅 히혼", "Deportivo de La Coruña": "데포르티보 라코루냐",
}


def club_key(name):
    tokens = re.sub(r"\b([afbcu]|afc|fsv|fck|bsc|osc|hsc|cfc|calcio|cf|fc|bc|sv|ss|sc|ac|ud|as|us|uc)\b",
                    " ", name.lower().replace(".", " "))
    return canonical(tokens)


def season_teams(connection, match_db, season, old_names):
    pages = source_tools.records(connection, "select * from club_season")
    selected = [p for p in pages if p["competition"] in LEAGUES]
    year = int(season[:4])
    sql_era = f"{year}/{year+1}"
    teams_in_matches = defaultdict(set)
    if 2010 <= year <= 2015:
        for league, home, away in match_db.execute(
            "select distinct league_id,home_team_api_id,away_team_api_id from Match where season=?", (sql_era,)
        ):
            if code := LEAGUE_IDS.get(league):
                teams_in_matches[code].update((home, away))
    match_names = dict(match_db.execute("select team_api_id,team_long_name from Team")) if 2010<=year<=2015 else {}
    teams = {}
    for page in selected:
        league, title = page["competition"], page["club"]
        if 2010 <= year <= 2015:
            aliases = MATCH_TEAM_ALIASES.get(title)
            matches = [team for team in teams_in_matches[league]
                       if team == aliases or (aliases is None and club_key(match_names[team]) == club_key(title))]
            if len(matches) != 1:
                raise ValueError(f"{season}: unverified club {league} {title} {matches}")
            key = matches[0]
        else:
            key = title
        name_ko = CLUB_KOREAN.get(title) or old_names.get(club_key(title))
        if not name_ko:
            name_ko = hangulize(title, {"ENG-PL": "lat", "DEU-BL": "deu", "ITA-SA": "ita", "FRA-L1": "ita", "ESP-LL": "spa"}[league])
        fingerprint = sha256(f"{league}:{title}".encode()).hexdigest()[:10]
        teams[key] = {**page, "id": f"club-{season}-{fingerprint}", "name": title, "nameKo": name_ko,
                      "league": league, "matchName": match_names.get(key, title)}
    assert Counter(x["league"] for x in teams.values()) == {
        "ENG-PL": 20, "DEU-BL": 18, "ITA-SA": 18 if year<2004 else 20, "FRA-L1": 18 if year<2002 or year>=2023 else 20, "ESP-LL": 20,
    },Counter(x["league"] for x in teams.values())
    return teams


def domestic_points(connection, season):
    points = Counter()
    for league, home, away, hf, af in connection.execute(
        "select competition,home_club,away_club,ft_home,ft_away from matches where season=? and ft_home is not null",
        (season.replace("-", "/"),)
    ).fetchall():
        if league in LEAGUES and home and away and af is not None:
            points[home] += 3 if hf > af else int(hf == af)
            points[away] += 3 if af > hf else int(af == hf)
    return points


def match_positions(match_db, season):
    data = defaultdict(Counter)
    year = int(season[:4])
    coordinates = ",".join(f"{side}_player_{i},{side}_player_X{i},{side}_player_Y{i}"
                           for side in ("home", "away") for i in range(1, 12))
    for row in match_db.execute(f"select {coordinates} from Match where season=? and league_id in (1729,4769,7809,10257,21518)",
                                (f"{year}/{year+1}",)):
        for player, x, y in zip(row[::3], row[1::3], row[2::3]):
            if player and x is not None and y is not None:
                data[player][profiles.role(x, y)] += 1
    return data


def team_stats(connection, season, teams, positions, korean):
    names = {club_key(t["name"]): i for i, t in teams.items()}
    rows = source_tools.records(connection, """select player_qid,player,club,club_link,apps,goals,assists from stat_club
            where season=? and competition_group='League' and player_qid is not null and apps>0""", (season.replace("-", "–"),))
    result = defaultdict(dict)
    for row in rows:
        team = names.get(club_key(row["club_link"] or row["club"]))
        qid = row["player_qid"]
        if team and qid in positions:
            result[team][qid] = row | {"position": positions[qid], "kr": qid in korean}
    return result


def pick_squads(stints, teams, start, end, extra=()):
    by_person = defaultdict(list)
    for row in stints:
        by_person[row["qid"] or row["key"]].append(row)
    eligible = defaultdict(list)
    for options in by_person.values():
        row = max(options, key=lambda p: (source_tools.membership(p,start,end), p["starts"], p["apps"], str(p["team"])))
        eligible[row["team"]].append(row)
    for row in extra:
        team=row["team"]
        group=eligible[team]
        pos=row["position"]
        if row.get("source_url") and not (team=="CD Numancia" and row["birth"]=="1973-11-29" and pos=="GK") and any(str(x.get("birth"))[:10]==row["birth"] for x in group):continue
        if (row["qid"] or row["key"]) in by_person or any(canonical(x["name"])==canonical(row["name"]) for x in group): continue
        if sum(x["position"]==pos for x in group)<(2 if pos=="GK" else FIRST[pos]) or (pos!="GK" and sum(x["position"]!="GK" for x in group)<18):
            group.append(row)
            by_person[row["qid"] or row["key"]]=[row]
    selected = {}
    for team, club in teams.items():
        award_leaders={2000:{"Q45901","Q216917"},2003:{"Q41244"},2008:{"Q357860"}}.get(start.year,set())
        ordered = sorted(eligible[team], key=lambda p: (p["qid"] not in award_leaders,-p["starts"], -p["apps"], p["name"], p["key"]))
        if start.year<2010:
            for pos,count in FIRST.items():
                while sum(x["position"]==pos for x in ordered)<count and pos!="GK":
                    candidates=[x for x in ordered if x["position"]=="MF" and pos=="FW"]
                    if len(candidates)<=4:break
                    max(candidates,key=lambda x:x["goals"])["position"]=pos
        starters = [player for pos, count in FIRST.items() for player in [p for p in ordered if p["position"] == pos][:count]]
        remaining = [p for p in ordered if p not in starters]
        # Real teams sometimes use a different shape with fewer registered forwards or defenders.
        starters += [p for p in remaining if p["position"] != "GK"][:11-len(starters)]
        remaining = [p for p in ordered if p not in starters]
        reserves = [p for p in remaining if p["position"] == "GK"][:1] + [p for p in remaining if p["position"] != "GK"][:8]
        if len(starters) != 11 or len(reserves) != 9 or sum(p["position"] == "GK" for p in starters + reserves) != 2:
            raise ValueError(f"{club['season']} {club['name']}: {Counter(p['position'] for p in ordered)}")
        selected[team] = starters + reserves
    return selected


def build(source, match_path, output, offline_names):
    old = [json.loads((output/f"players-{year}-{(year+1)%100:02}.json").read_text(encoding="utf8")) for year in range(2010,2026 if "2026-27" in SEASONS else int(SEASONS[0][:4]))]
    old_names = {club_key(c["name"]): c["nameKo"] for season in old for c in season["clubs"]}
    names = {c["sourceQid"]: c["nameKo"] for season in old for c in season["cards"] if c.get("sourceQid")} | KOREAN_NAMES
    photos = {c["sourceQid"]: c["photo"] for season in old for c in season["cards"] if c.get("sourceQid") and c.get("photo")}
    with duckdb.connect() as connection, sqlite3.connect(match_path) as match_db:
        for table in ("stat_club", "player_profile", "birth", "work_squad_movement", "national", "work_entity_label"):
            source_tools.read_view(connection, source, table, "")
        connection.from_parquet(str(source/"match"/"*.parquet")).create_view("matches")
        connection.from_parquet(str(source/"squad"/"*.parquet")).create_view("all_squads")
        positions = dict(connection.execute("""select player_qid,mode(position) from all_squads
            where player_qid is not null and position in ('GK','DF','MF','FW') group by player_qid""").fetchall())
        korean = set(KOREAN_NAMES) | {qid for (qid,) in connection.execute("""select distinct player_qid from all_squads
            where player_qid is not null and (lower(nat_flag)='kr' or nationality in ('South Korea','Korea Republic'))
            union select distinct player_qid from national where player_qid is not null and team_name in ('South Korea','Korea Republic')""").fetchall()}
        official_names = dict(connection.execute("select qid,label from work_entity_label where lang='ko' and label is not null").fetchall())
        names = official_names | names
        birthdays = dict(connection.execute("select player_qid,birth_date from birth where precision=11").fetchall())
        if "2026-27" in SEASONS:
            positions=dict(connection.execute("select player_qid,position from read_parquet(?) where position is not null",[str(source/"player_rating"/"*.parquet")]).fetchall()) | positions
            club_links=connection.execute("select distinct club_link,club_qid from read_parquet(?) where club_qid is not null",[str(source/"career"/"*.parquet")]).fetchall()
        for season in SEASONS:
            if args.only and season not in args.only.split(","):continue
            for table in ("squad","club_season"):
                file = next((source/table).glob(season+".*.parquet"))
                connection.from_parquet(str(file)).create_view(table, replace=True)
            if season in ("2000-01","2001-02"):
                connection.from_parquet(str(file)).create_view("original_pages", replace=True)
                connection.execute("""create or replace temp view club_season as
                    select * from original_pages union all by name
                    select distinct season,competition,home_club as club,NULL as source_lang,NULL as source_revid
                    from matches where competition='ITA-SA' and season='"""+season.replace('-','/')+"""'
                    and home_club not in (select club from original_pages where competition='ITA-SA' and club is not null)""")
            teams = season_teams(connection,match_db,season,old_names)
            squads,_ = source_tools.historical_squads(connection,teams)
            if season=="2013-14":
                # The season source lacks the reserve goalkeeper's squad row.
                norwich=next(team for team,club in teams.items() if club["name"]=="Norwich City F.C.")
                squads[norwich].append({"player":"Mark Bunn","player_qid":"Q949198","link_title":"Mark Bunn",
                                        "position":"GK","nationality":"England","shirt_number":13})
            selected_stats = team_stats(connection,season,teams,positions,korean)
            for team, rows in squads.items():
                if teams[team]["name"]=="Troyes AC":
                    for row in rows:
                        if canonical(row["player"]) == "hyunjunsuk":
                            row["player_qid"]="Q211691"
            for team, stats in selected_stats.items():
                assigned = {row["player_qid"] for row in squads[team]}
                for qid,row in stats.items():
                    if qid not in assigned:
                        squads[team].append({"player":row["player"],"player_qid":qid,"link_title":row["player"],
                                             "nationality":"South Korea" if row["kr"] else None,"position":row["position"],
                                             "shirt_number":None,"source_lang":None,"source_revid":None})
            year = int(season[:4])
            if 2010 <= year <= 2015:
                appearances, players, counts = source_tools.official_starts(match_path,teams,f"{year}/{year+1}")
                roles = match_positions(match_db,season)
            else:
                appearances,players,counts,roles = {},{}, {},{}
            moves = source_tools.read_moves(connection,teams,season)
            stints = source_tools.merge_stints(teams,squads,appearances,players,source_tools.known_players(connection,squads,[]),
                                             source_tools.read_appearances(connection,season),birthdays,moves,{})
            starts={}
            if year<2010 or year==2026:
                connection.from_parquet(str(source/"match_lineup"/"*.parquet")).create_view("lineups",replace=True)
                starts={(team,q):(n,apps) for team,q,n,apps in connection.execute("""select if(side='home',home_club,away_club),player_qid,
                    count(*) filter(where role='start'),count(*) from lineups join matches using(match_id)
                    where season=? and competition in ('ENG-PL','DEU-BL','ITA-SA','FRA-L1','ESP-LL') and player_qid is not null
                    group by 1,2""",(season.replace("-","/"),)).fetchall()}
            for row in stints:
                if starts:
                    n,apps=starts.get((row["team"],row["qid"]),(0,0))
                    row["starts"]=n
                    row["apps"]=max(row["apps"],apps)
                row["kr"] = row["qid"] in korean or row.get("country") in ("South Korea","Korea Republic")
                if row["qid"] == "Q488923":
                    row["position"] = "DF"
                if row["qid"] == "Q13278515":
                    row["name"] = "Kim Young-gyu"
                row["birth"] = birthdays.get(row["qid"])
            extra=[]
            if year<2010 or year==2026:
                career=connection.from_parquet(str(source/"career"/"*.parquet"))
                career.create_view("career_pool",replace=True)
                aliases={club_key(t):t for t in teams}
                identified={q:t for t,q in club_links if t in teams}
                aliases.update({club_key(t):identified[q] for t,q in club_links if t and q in identified})
                for qid,name,team,lang,rev in connection.execute("""select player_qid,player,club_link,source_lang,source_revid from career_pool
                    where start_year<=? and coalesce(end_year,2027)>? order by apps desc,player_qid""",(year,year)).fetchall():
                    if not team: continue
                    if team.startswith("RC Strasbourg"): team="Racing Club de Strasbourg Alsace"
                    if team not in teams: team=aliases.get(club_key(team),team)
                    if team in teams and qid in positions:
                        extra.append(dict(qid=qid,key=qid,team=team,league=teams[team]["league"],position=positions[qid],name=name,kr=qid in korean,starts=0,apps=0,goals=0,assists=0,shirt_number=None,source_lang=lang,source_revid=rev))
            if year<2010:
                supplement=json.loads((Path(__file__).parent/"archive-reserves.json").read_text("utf8"))
                for x in extra:x["birth"]=birthdays.get(x["qid"])
                for team,info in supplement.get(str(year),{}).items():
                    for name,pos,dob in info["rows"]:
                        d=re.fullmatch(r"(\d\d)-(\d\d)-(\d\d)",dob)
                        if not d:continue
                        born="19"+d[3]+"-"+d[2]+"-"+d[1]

                        key=canonical(name)+born
                        extra.append(dict(qid=None,key=key,team=team,league=teams[team]["league"],position=pos,name=name,kr=False,starts=0,apps=0,goals=0,assists=0,shirt_number=None,source_url=info["url"],birth=born))
            selected = pick_squads(stints,teams,date(year,7,1),date(year+1,6,30),extra)

            people = {p["qid"] or p["key"]: p for rows in selected.values() for p in rows}
            for key,player in people.items():
                player["nameKo"]=names.get(key)
                player["matchId"]=player.get("pid")
                player["pid"]=key
            if offline_names:
                source_tools.transliterate.__globals__["wikidata"]=lambda chunk:{}
            translated=transliterate(list(people.values()))
            points = domestic_points(connection,season)
            rank = {club["id"]: index for league in LEAGUES for index,club in enumerate(
                sorted((t for t in teams.values() if t["league"]==league),
                       key=lambda t:(-points[t["name"]],t["name"])),1)}
            cards = []
            broad_roles={"GK":{"GK"}, "DF":{"LB","CB","RB"}, "MF":{"LM","CM","RM","CDM","CAM"}, "FW":{"LW","ST","RW"}}
            for team,rows in selected.items():
                club = teams[team]
                for index,p in enumerate(rows):
                    key = (p["qid"] or p["key"]).lower()
                    suffix = key if re.fullmatch(r"[qp]\d+",key) else sha256(key.encode()).hexdigest()[:16]
                    stats = {"minutes": min(p["starts"] * 90 or p["apps"] * 60,3420),"goals":p["goals"],"assists":p["assists"]}
                    profile,attributes,overall=rating_for({"name":p["name"],"position":p["position"],"qid":p["qid"],
                                                            "season":season,"stats":stats},rank[club["id"]])
                    card={"id":f"euro-{season}-{suffix}","name":p["name"],"nameKo":translated[p["qid"] or p["key"]],
                          "season":season,"clubId":club["id"],"league":p["league"],"position":p["position"],
                          "profile":profile,"overall":overall,"attributes":attributes,"shirtNumber":p["shirt_number"],
                          "squadRole":"starter" if index<11 else "reserve","starts":p["starts"],"appearances":p["apps"]}
                    if p["qid"]: card["sourceQid"]=p["qid"]
                    if p["kr"]: card["country"]="KR"
                    if p["qid"] in photos: card["photo"]=photos[p["qid"]]
                    if p.get("source_revid"):
                        card["sourceRevision"],card["sourceLang"]=p["source_revid"],p["source_lang"]
                    if own_roles := roles.get(p.get("matchId")):
                        ordered=[r for r,n in own_roles.most_common() if r in broad_roles[p["position"]] and n>0]
                        if ordered: card["scouting"]={"main":ordered[0],"other":ordered[1:4]}
                    if p.get("source_url"):card["archiveSource"]=p["source_url"]
                    cards.append(card)
            for position in FIRST:
                ranked=sorted((c for c in cards if c["position"]==position),key=lambda c:(-c["overall"],-c["starts"],c["id"]))
                for i,c in enumerate(ranked):
                    c["tier"]="S" if i<len(ranked)*.05 else "A" if i<len(ranked)*.20 else "B" if i<len(ranked)*.55 else "C"
                    apply_card_adjustment(c)
                    if c.get("country")=="KR": c["tier"]="S"
            if year>=2018 or year<2010:
                from edition_2018 import enrich
                if year<2010 or year==2026:
                    labels=json.loads((Path(__file__).parent/"archive-names.json").read_text("utf8"))
                    for card in cards:
                        card["nameKo"]=labels.get(card["name"],card["nameKo"])
                enrich(cards,teams,old,output)
            clubs=[{k:v for k,v in club.items() if k in ("id","name","nameKo","league","source_revid","source_lang")} for club in teams.values()]
            assert len(cards)==len({c["id"] for c in cards})==len(teams)*20
            data={"schemaVersion":old[0]["schemaVersion"],"cardSetId":"euro-"+season,"season":season,"leagues":old[0]["leagues"],
                  "clubs":clubs,"cards":cards}
            (output/f"players-{season}.json").write_text(json.dumps(data,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf8")
            old.append(data)
            names |= {p["sourceQid"]:p["nameKo"] for p in cards if "sourceQid" in p}
            print(season,len(cards),Counter(c["league"] for c in cards),sum(c.get("country")=="KR" for c in cards),flush=True)


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    for name in ("source","matches","output"):
        parser.add_argument(name,type=Path)
    parser.add_argument("--offline-names",action="store_true")
    parser.add_argument("--next",action="store_true",help="Build only 2018-19")
    parser.add_argument("--series",action="store_true")
    parser.add_argument("--archive",action="store_true")
    parser.add_argument("--only")
    args=parser.parse_args()
    if args.archive: SEASONS=tuple(f"{y}-{(y+1)%100:02}" for y in [2026,*range(2009,1999,-1)])
    if args.series: SEASONS=tuple(f"{y}-{y-1999}" for y in range(2019,2026))
    if args.next: SEASONS=("2018-19",)
    build(args.source,args.matches,args.output,args.offline_names)
