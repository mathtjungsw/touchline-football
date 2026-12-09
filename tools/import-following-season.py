"""Build the 2011–12 card set from attributed squads and league starting lineups."""
import argparse
import csv
from collections import Counter, defaultdict
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3
import xml.etree.ElementTree as ET

import duckdb

from card_ratings import canonical, rating_for
from names_ko import transliterate

SEASON = "2011-12"
START, END = date(2011, 7, 1), date(2012, 6, 30)
LINEUP = {"GK": 1, "DF": 4, "MF": 4, "FW": 2}
TEAM_FILE = Path(__file__).with_name("teams-2011-12.tsv")
TEAM_LEAGUES = {1729: "ENG-PL", 4769: "FRA-L1", 7809: "DEU-BL", 10257: "ITA-SA", 21518: "ESP-LL"}
NAME_ALIASES = {
    "Ji-Sung Park": "Park Ji-sung", "Chu-Young Park": "Park Chu-young",
    "Ja-Cheol Koo": "Koo Ja-cheol", "Tae-Se Jong": "Jong Tae-se",
    "Heung-Min Son": "Son Heung-min", "Dong-Won Ji": "Ji Dong-won",
    "Chung-Yong Lee": "Lee Chung-yong",
}
KOREAN = {"Son Heung-min": "손흥민", "Ji Dong-won": "지동원", "Lee Chung-yong": "이청용",
          "Thierry Henry": "티에리 앙리"}


def name_keys(name):
    value = re.sub(r"\s*\([^)]*\)\s*$", "", name or "").replace("’", "'")
    value = NAME_ALIASES.get(value, value)
    sequence = [canonical(word) for word in value.replace("-", " ").split()]
    return {"".join(sequence), "|".join(sorted(sequence))} - {""}


def read_view(connection, directory, name):
    pattern = f"{SEASON}.*.parquet" if name in ("squad", "club_season") else "*.parquet"
    connection.from_parquet(str(next((directory / name).glob(pattern)))).create_view(name)


def records(connection, query):
    cursor = connection.execute(query)
    headers = [column[0] for column in cursor.description]
    return [dict(zip(headers, row)) for row in cursor.fetchall()]


def official_starts(match_file, teams):
    outings = defaultdict(lambda: {"dates": [], "positions": Counter(), "goals": 0, "assists": 0})
    points = Counter()
    match_totals = Counter()
    with sqlite3.connect(match_file) as connection:
        connection.row_factory = sqlite3.Row
        players = {pid: (name, birthday[:10] if birthday else None) for pid, name, birthday in
                   connection.execute("select player_api_id,player_name,birthday from Player")}
        for game in connection.execute("""select * from Match where season='2011/2012'
                and league_id in (1729,4769,7809,10257,21518)"""):
            league = TEAM_LEAGUES[game["league_id"]]
            match_totals[league] += 1
            day = date.fromisoformat(game["date"][:10])
            for side, other in (("home", "away"), ("away", "home")):
                team = game[f"{side}_team_api_id"]
                if teams[team]["league"] != league:
                    raise ValueError(f"Unexpected team {team} in {league}")
                goal_delta = game[f"{side}_team_goal"] - game[f"{other}_team_goal"]
                points[team] += 3 if goal_delta > 0 else int(goal_delta == 0)
                for i in range(1, 12):
                    player = game[f"{side}_player_{i}"]
                    if not player:
                        continue
                    y = game[f"{side}_player_Y{i}"]
                    row = outings[team, player]
                    row["dates"].append(day)
                    if y is not None:
                        group = "GK" if y == 1 else "DF" if y <= 3 else "MF" if y <= 8 else "FW"
                        row["positions"][group] += 1
            try:
                goals = ET.fromstring(game["goal"] or "<goal/>")
            except ET.ParseError:
                continue
            for goal in goals:
                team = goal.findtext("team")
                if not team or goal.findtext("goal_type") == "o" or goal.findtext("stats/goals") != "1":
                    continue
                for tag, field in (("player1", "goals"), ("player2", "assists")):
                    if pid := goal.findtext(tag):
                        outings[int(team), int(pid)][field] += 1
    print("Match coverage:", dict(match_totals))
    return outings, players, points


def historical_squads(connection, teams):
    by_title = {team["name"]: key for key, team in teams.items()}
    pages = records(connection, """select competition,club,source_lang,source_title,source_revid from club_season
        where competition in ('ENG-PL','DEU-BL','ITA-SA','FRA-L1','ESP-LL')""")
    if {page["club"] for page in pages} != set(by_title):
        raise ValueError("Team list does not match the five 2011–12 leagues")
    sources = {by_title[page["club"]]: page for page in pages}
    squads = defaultdict(list)
    for row in records(connection, "select * from squad where position in ('GK','DF','MF','FW')"):
        team = by_title.get(row["club"])
        if team and row["competition"] == teams[team]["league"]:
            squads[team].append(row)
    return squads, sources


def known_players(connection, squads, previous):
    aliases = defaultdict(set)
    for card in previous:
        if qid := card.get("sourceQid"):
            for alias in name_keys(card["name"]):
                aliases[alias].add(qid)
    for row in records(connection, "select player_qid,player,full_name from player_profile where player_qid is not null"):
        for alias in name_keys(row["player"]) | name_keys(row["full_name"]):
            aliases[alias].add(row["player_qid"])
    for row in (row for squad in squads.values() for row in squad):
        if qid := row["player_qid"]:
            for alias in name_keys(row["player"]) | name_keys(row["link_title"]):
                aliases[alias].add(qid)
    return aliases


def read_appearances(connection):
    result = defaultdict(list)
    for row in records(connection, """select player_qid,club,club_link,apps,goals,assists from stat_club
                         where season='2011–12' and competition_group='League' and player_qid is not null"""):
        result[row["player_qid"]].append(row)
    return result


def merge_stints(teams, squads, outings, players, aliases, appearances, birthdays, moves):
    qids = {}
    for team, player in outings:
        name, birth = players.get(player, (None, None))
        keys = name_keys(name)
        slug = canonical(name or "")
        def same_birth(qid):
            return not (birth and birthdays.get(qid)) or birth == birthdays[qid]
        matched = {row["player_qid"] for row in squads[team] if row["player_qid"] and
                   same_birth(row["player_qid"]) and (
                       keys & (name_keys(row["player"]) | name_keys(row["link_title"])) or
                       slug and birth and birthdays.get(row["player_qid"]) == birth and
                       canonical(row["link_title"] or "").startswith(slug))}
        if len(matched) != 1:
            matched = {qid for key in keys for qid in aliases[key] if same_birth(qid)}
        if len(matched) == 1:
            qids.setdefault(player, set()).update(matched)
    qids = {player: next(iter(found)) for player, found in qids.items() if len(found) == 1}
    names_by_team = defaultdict(dict)
    stints = {}
    for team, rows in squads.items():
        for row in rows:
            qid = row["player_qid"]
            key = qid or min(name_keys(row["player"]))
            stints[team, key] = row | {"key": key, "team": team, "name": row["player"], "qid": qid,
                                      "country": row["nationality"], "dates": [], "starts": 0}
            for name in name_keys(row["player"]) | name_keys(row["link_title"]):
                names_by_team[team].setdefault(name, set()).add(key)
    for (team, player), match in outings.items():
        name, _ = players.get(player, (None, None))
        if not name:
            continue
        qid = qids.get(player)
        candidates = {key for alias in name_keys(name) for key in names_by_team[team].get(alias, [])}
        if qid:
            candidates &= {key for key in candidates if key == qid or not stints[team, key]["qid"]}
        key = qid if (team, qid) in stints else next(iter(candidates)) if len(candidates) == 1 else (qid or f"p{player}")
        record = stints.get((team, key))
        if not record:
            if not match["positions"]:
                continue
            record = {"key": key, "team": team, "name": NAME_ALIASES.get(name, name), "qid": qid, "country": None,
                      "position": match["positions"].most_common(1)[0][0], "shirt_number": None}
            stints[team, key] = record
        record.update(dates=match["dates"], starts=len(match["dates"]), goals=match["goals"], assists=match["assists"], pid=player)
    for record in stints.values():
        team = teams[record["team"]]
        aliases = name_keys(team["name"]) | name_keys(team["matchName"])
        stats = [row for row in appearances.get(record["qid"], [])
                 if aliases & (name_keys(row["club"]) | name_keys(row["club_link"]))]
        for field in ("apps", "goals", "assists"):
            record[field] = max([record.get(field, 0), *(row[field] or 0 for row in stats)])
        record["league"] = team["league"]
        record["moves"] = moves.get((team["name"], record["qid"]), []) if record["qid"] else []
    return stints.values()


def membership(record):
    dates = record["dates"]
    first, last = (min(dates), max(dates)) if dates else (None, None)
    moves = list(record["moves"])
    direction = {"arrived_mid": "in", "loan_in": "in", "left_mid": "out"}.get(record.get("stint"))
    if direction and record.get("stint_date"):
        moves.append((direction, record["stint_date"]))
    starts, ends = [], []
    for direction, recorded in moves:
        try:
            moved = date.fromisoformat(recorded)
        except ValueError:
            continue
        if START <= moved <= END:
            if direction == "in" and (not first or moved <= first):
                starts.append(moved)
            elif direction == "out" and (not last or moved >= last):
                ends.append(moved)
    if first and first < START + timedelta(days=75):
        first = START
    if last and last > END - timedelta(days=60):
        last = END
    first = max(starts) if starts else first or (START if ends else None)
    last = min(ends) if ends else last or (END if starts else None)
    if first and last:
        return max(0, (last - first).days + 1)
    return 0


def select(stints, teams):
    by_player = defaultdict(list)
    for row in stints:
        by_player[row["key"]].append(row)
    squads = defaultdict(list)
    for rows in by_player.values():
        player = max(rows, key=lambda row: (membership(row), row["starts"], row["apps"], -row["team"]))
        squads[player["team"]].append(player)
    selected = {}
    for team, club in teams.items():
        ordered = sorted(squads[team], key=lambda row: (-row["starts"], -row["apps"], row["name"], row["key"]))
        starters = [row for pos, count in LINEUP.items() for row in [p for p in ordered if p["position"] == pos][:count]]
        remaining = [row for row in ordered if row not in starters]
        keepers = [row for row in remaining if row["position"] == "GK"]
        reserves = keepers[:1] + [row for row in remaining if row["position"] != "GK"][:8]
        if len(starters) != 11 or len(reserves) != 9:
            raise ValueError(f"{club['name']}: {Counter(row['position'] for row in ordered)}, {len(starters)} + {len(reserves)}")
        selected[team] = starters + reserves
    return selected


def build(source, matches, base):
    connection = duckdb.connect()
    for table in ("squad", "club_season", "stat_club", "player_profile", "birth", "work_squad_movement"):
        read_view(connection, source, table)
    with sqlite3.connect(matches) as db:
        match_names = dict(db.execute("select team_api_id,team_long_name from Team"))
    with TEAM_FILE.open(encoding="utf8") as file:
        teams = {int(team): {"id": f"club-{SEASON}-{team}", "name": title, "nameKo": ko,
                              "league": league, "matchName": match_names[int(team)]}
                 for league, team, title, ko in csv.reader(file, delimiter="\t")}
    squads, sources = historical_squads(connection, teams)
    outings, players, points = official_starts(matches, teams)
    aliases = known_players(connection, squads, base["cards"])
    birthdays = dict(connection.sql("select player_qid,birth_date from birth where precision=11").fetchall())
    moves = defaultdict(list)
    for title, qid, direction, moved in connection.sql("""select club,player_qid,direction,moved_on from work_squad_movement
                    where season like '2011%' and player_qid is not null and moved_on is not null""").fetchall():
        moves[title, qid].append((direction, moved))
    selected = select(merge_stints(teams, squads, outings, players, aliases, read_appearances(connection), birthdays, moves), teams)
    previous = {row["sourceQid"]: row for row in base["cards"] if row.get("sourceQid")}
    previous_names = {key: row for row in base["cards"] for key in name_keys(row["name"])}
    all_players = [p for players in selected.values() for p in players]
    for player in all_players:
        player["pid"] = player["key"]
        old = previous.get(player["qid"])
        if not old and not player["qid"]:
            old = next((previous_names[key] for key in sorted(name_keys(player["name"])) if key in previous_names), None)
        if old:
            player["nameKo"] = old["nameKo"]
            if player["qid"] and old.get("photo"):
                player["photo"] = old["photo"]
        if player["name"] in KOREAN:
            player["nameKo"] = KOREAN[player["name"]]
    translated = transliterate(all_players)
    output = []
    for league in TEAM_LEAGUES.values():
        league_teams = sorted((key for key, team in teams.items() if team["league"] == league),
                              key=lambda key: (-points[key], teams[key]["name"]))
        for rank, team in enumerate(league_teams, 1):
            club = teams[team]
            for index, p in enumerate(selected[team]):
                key = p["key"].lower()
                card_id = 'euro-' + SEASON + '-' + (key if re.fullmatch(r"[qp]\d+", key) else sha256(key.encode()).hexdigest()[:16])
                row = {"name": p["name"], "position": p["position"], "qid": p["qid"], "season": SEASON,
                       "stats": {"minutes": p["starts"] * 90, "goals": p["goals"], "assists": p["assists"]}}
                profile, attributes, overall = rating_for(row, rank)
                card = {"id": card_id, "name": p["name"], "nameKo": translated[p["key"]], "season": SEASON,
                        "clubId": club["id"], "league": league, "position": p["position"], "profile": profile,
                        "overall": overall, "attributes": attributes, "shirtNumber": p["shirt_number"],
                        "squadRole": "starter" if index < 11 else "reserve", "starts": p["starts"]}
                if p["qid"]:
                    card["sourceQid"] = p["qid"]
                if p.get("photo"):
                    card["photo"] = p["photo"]
                if p.get("source_revid"):
                    card["sourceRevision"] = p["source_revid"]
                    card["sourceLang"] = p["source_lang"]
                output.append(card)
    for position in LINEUP:
        tier_order = sorted((card for card in output if card["position"] == position),
                            key=lambda card: (-card["overall"], -card["starts"], card["id"]))
        for i, card in enumerate(tier_order):
            n = len(tier_order)
            card["tier"] = "S" if i < n * .05 else "A" if i < n * .20 else "B" if i < n * .55 else "C"
    assert len(output) == len({card["id"] for card in output}) == 1960
    for key, team in teams.items():
        team.pop("matchName")
        if revision := sources[key]["source_revid"]:
            team["sourceRevision"] = revision
            team["sourceLang"] = sources[key]["source_lang"]
    return {"schemaVersion": base["schemaVersion"], "cardSetId": "euro-" + SEASON, "season": SEASON,
            "leagues": base["leagues"], "clubs": list(teams.values()), "cards": output}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("source", "matches", "base", "output"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    data = build(args.source, args.matches, json.loads(args.base.read_text(encoding="utf8")))
    args.output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")
    print(Counter(card["league"] for card in data["cards"]))
