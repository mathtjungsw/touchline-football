"""Extract field roles from European Soccer Database starting coordinates."""
import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
import sqlite3

from card_ratings import canonical

LEAGUES = {1729: "ENG-PL", 4769: "FRA-L1", 7809: "DEU-BL", 10257: "ITA-SA", 21518: "ESP-LL"}
ALIASES = {"parksungji": "jisungpark", "parkjisung": "jisungpark", "sonheungmin": "heungminson",
           "kisungyueng": "sungyuengki", "jidongwon": "dongwonji", "andreschurrle": "andreschuerrle"}
FEET = {"Q50603": "양발", "Q439722": "양발"}
KOREANS = {"Q50603", "Q439722", "Q217104", "Q313083", "Q348543", "Q371788", "Q210928"}


def name_key(name):
    key = canonical(name)
    return ALIASES.get(key, key)


def role(x, y):
    if y == 1:
        return "GK"
    if y <= 3:
        return "RB" if x <= 2 else "LB" if x >= 8 else "CB"
    side = "R" if x <= 3 else "L" if x >= 7 else ""
    if y >= 9:
        return side + "W" if side else "ST"
    if side:
        return side + "M"
    return "CDM" if y <= 5 else "CAM" if y >= 8 else "CM"


def build(match_path, data_dir):
    base = Path(__file__).parent
    known_clubs = {}
    for file in base.glob("teams-*.tsv"):
        with file.open(encoding="utf-8") as rows:
            for league, team, name, _ in csv.reader(rows, delimiter="\t"):
                known_clubs[league, canonical(name)] = int(team)
    samples = defaultdict(lambda: defaultdict(Counter))
    identities = defaultdict(lambda: defaultdict(set))
    feet = defaultdict(dict)
    with sqlite3.connect(match_path) as connection:
        connection.row_factory = sqlite3.Row
        players = dict(connection.execute("select player_api_id,player_name from Player"))
        match_names = {canonical(name): uid for uid,name in connection.execute("select team_api_id,team_long_name from Team")}
        for pid, day, foot in connection.execute("""select player_api_id,date,preferred_foot from Player_Attributes
                   where preferred_foot in ('left','right') and date>='2010-07-01' and date<'2013-07-01' order by date"""):
            year,month=int(day[:4]),int(day[5:7])
            first=year if month>=7 else year-1
            feet[f"{first}/{first+1}"][pid]="왼발" if foot=="left" else "오른발"
        leagues = ",".join(map(str, LEAGUES))
        for game in connection.execute(f"select * from Match where season in ('2010/2011','2011/2012','2012/2013') and league_id in ({leagues})"):
            league = LEAGUES[game["league_id"]]
            for side in ("home","away"):
                for index in range(1,12):
                    pid = game[f"{side}_player_{index}"]
                    x, y = game[f"{side}_player_X{index}"], game[f"{side}_player_Y{index}"]
                    if pid not in players or not x or not y:
                        continue
                    key=(game["season"],league,name_key(players[pid]))
                    team=game[f"{side}_team_api_id"]
                    samples[key][team][role(x,y)] += 1
                    identities[key][team].add(pid)
    result = {}
    for file in sorted(data_dir.glob("players-*.json")):
        data = json.loads(file.read_text(encoding="utf-8"))
        season = data["season"]
        first = int(season.split("-")[0])
        clubs = {c["id"]:c["name"] for c in data["clubs"]}
        for card in data["cards"]:
            club_id, league = card["clubId"], card["league"]
            title = canonical(clubs[club_id])
            team = int(club_id.rsplit("-",1)[1]) if club_id.startswith("club-") else known_clubs.get((league,title),match_names.get(title))
            match_season=f"{first}/{first+1}"
            lookup=(match_season,league,name_key(card["name"]))
            outings = samples.get(lookup,{})
            counts = outings.get(team,Counter())
            matched=identities.get(lookup,{}).get(team,set())
            profile = {}
            if card["position"] == "GK":
                profile["main"] = "GK"
            elif counts.total() >= 8:
                played = counts.most_common()
                if played[0][1] * 3 >= counts.total():
                    profile.update(main=played[0][0],other=[p for p,n in played[1:] if n >= 2 and n*5 >= counts.total()],
                                   complete=counts.total()>=14,starts=counts.total())
            typical=feet[match_season].get(next(iter(matched))) if len(matched)==1 else None
            if foot := FEET.get(card.get("sourceQid"),typical):
                profile["foot"] = foot
            if card.get("sourceQid") in KOREANS:
                profile["country"] = "KR"
                if card["tier"] == "S":
                    profile["trait"] = ("two-hearts" if card["nameKo"] == "박지성" else "quick-support")
            if profile:
                result[card["id"]] = profile
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("matches", type=Path)
    parser.add_argument("data", type=Path)
    args = parser.parse_args()
    data = build(args.matches,args.data)
    (args.data/"scouting.json").write_text(json.dumps(data,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    print(len(data), Counter(entry.get("trait") for entry in data.values()))
