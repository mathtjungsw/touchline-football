"""The original Touchline estimates for historical player cards."""
import hashlib
import re
import unicodedata


def canonical(name):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", name).casefold())

LABELS = {
    "ballControl": "볼 컨트롤", "passing": "패스", "finishing": "마무리",
    "tackling": "수비", "crossing": "크로스", "aerialPlay": "공중볼",
    "vision": "시야", "decisions": "판단력", "composure": "침착성",
    "workRate": "활동량", "positioning": "위치 선정",
    "acceleration": "가속력", "speed": "스피드", "stamina": "체력", "strength": "힘",
    "reflexes": "반사 신경", "handling": "볼 처리", "oneOnOne": "일대일 방어",
    "distribution": "배급",
}

ABILITY_KEYS = list(LABELS)

BASE_VALUES = {
    "GK": [7, 9, 4, 5, 4, 12, 9, 12, 12, 9, 12, 8, 8, 9, 12, 13, 13, 12, 11],
    "DF": [10, 11, 6, 13, 9, 13, 9, 12, 11, 12, 13, 10, 11, 12, 13],
    "MF": [12, 13, 9, 10, 11, 8, 13, 12, 11, 13, 11, 11, 11, 13, 10],
    "FW": [12, 10, 13, 6, 8, 12, 10, 11, 12, 11, 13, 12, 12, 11, 12],
}

WEIGHTS = {
    "GK": {"reflexes": 3, "handling": 3, "oneOnOne": 2, "distribution": 1, "positioning": 2, "composure": 1, "decisions": 1},
    "DF": {"tackling": 3, "positioning": 3, "aerialPlay": 2, "strength": 2, "decisions": 2, "speed": 2, "workRate": 1, "passing": 1},
    "MF": {"passing": 3, "vision": 2, "decisions": 2, "ballControl": 2, "workRate": 2, "stamina": 2, "composure": 1, "positioning": 1, "tackling": 1},
    "FW": {"finishing": 3, "positioning": 2, "composure": 2, "ballControl": 2, "acceleration": 2, "aerialPlay": 1, "speed": 1, "strength": 1, "decisions": 1},
}

PROFILE_WEIGHTS = {
    "fullBack": {"tackling": 2, "positioning": 2, "crossing": 2, "speed": 2, "stamina": 2, "passing": 1, "decisions": 1},
    "wideMid": {"crossing": 2, "acceleration": 2, "speed": 2, "passing": 2, "ballControl": 2, "stamina": 1, "vision": 1},
    "pressingMid": {"workRate": 3, "stamina": 3, "positioning": 2, "tackling": 2, "decisions": 2, "passing": 1, "ballControl": 1},
}

PROFILE = {
    "keeper": {},
    "centreBack": {"tackling": 1, "aerialPlay": 1, "strength": 1, "crossing": -1},
    "fullBack": {"crossing": 2, "speed": 2, "acceleration": 1, "aerialPlay": -2, "stamina": 1},
    "creator": {"vision": 2, "passing": 2, "ballControl": 1, "tackling": -1},
    "pressingMid": {"workRate": 2, "stamina": 2, "positioning": 1},
    "wideMid": {"crossing": 2, "acceleration": 2, "speed": 1, "ballControl": 1},
    "holdingMid": {"tackling": 2, "positioning": 2, "strength": 1, "finishing": -1},
    "striker": {"finishing": 1, "positioning": 1},
    "targetForward": {"aerialPlay": 2, "strength": 2, "finishing": 1, "acceleration": -1},
    "mobileForward": {"acceleration": 2, "speed": 1, "ballControl": 1, "aerialPlay": -1},
}

CURATED = {
    "Patrick Vieira": ("holdingMid", {"passing": 14, "tackling": 16, "positioning": 17, "strength": 17}),
    "Emmanuel Eboué": ("fullBack", {"speed": 15, "acceleration": 15, "crossing": 13}),
    "Florent Malouda": ("wideMid", {"ballControl": 17, "crossing": 17, "finishing": 15, "passing": 16, "speed": 16}),
    "Maxi Rodríguez": ("wideMid", {"ballControl": 16, "finishing": 15, "passing": 15}),
    "Park Ji-sung": ("pressingMid", {"workRate": 19, "stamina": 19, "positioning": 16, "decisions": 16, "passing": 14, "ballControl": 14, "composure": 15, "finishing": 13}),
    "Edwin van der Sar": ("keeper", {"reflexes": 18, "handling": 18, "oneOnOne": 17, "distribution": 16, "positioning": 19, "composure": 19, "decisions": 18}),
    "Petr Čech": ("keeper", {"reflexes": 18, "handling": 18, "oneOnOne": 18, "positioning": 18, "composure": 17}),
    "Joe Hart": ("keeper", {"reflexes": 18, "handling": 17, "oneOnOne": 18, "positioning": 17}),
    "Nemanja Vidić": ("centreBack", {"tackling": 19, "aerialPlay": 19, "strength": 18, "positioning": 18, "decisions": 17, "speed": 12}),
    "Rio Ferdinand": ("centreBack", {"tackling": 17, "aerialPlay": 17, "positioning": 18, "passing": 16, "composure": 18}),
    "John Terry": ("centreBack", {"tackling": 18, "aerialPlay": 18, "positioning": 18, "strength": 17, "speed": 11}),
    "Vincent Kompany": ("centreBack", {"tackling": 17, "aerialPlay": 17, "positioning": 17, "strength": 18, "decisions": 17}),
    "Ashley Cole": ("fullBack", {"tackling": 17, "positioning": 17, "speed": 18, "stamina": 18, "crossing": 17}),
    "Leighton Baines": ("fullBack", {"crossing": 19, "passing": 16, "stamina": 17, "tackling": 15}),
    "Patrice Evra": ("fullBack", {"tackling": 16, "positioning": 16, "speed": 17, "stamina": 17, "crossing": 15}),
    "Cesc Fàbregas": ("creator", {"passing": 19, "vision": 19, "decisions": 18, "ballControl": 18, "composure": 17}),
    "David Silva": ("creator", {"passing": 18, "vision": 18, "ballControl": 19, "decisions": 17}),
    "Luka Modrić": ("creator", {"passing": 18, "vision": 18, "decisions": 17, "ballControl": 18, "stamina": 16}),
    "Paul Scholes": ("creator", {"passing": 19, "vision": 19, "decisions": 17, "speed": 8, "stamina": 11}),
    "Frank Lampard": ("creator", {"passing": 17, "vision": 17, "composure": 17, "finishing": 17, "workRate": 17}),
    "Steven Gerrard": ("creator", {"passing": 17, "vision": 17, "finishing": 16, "workRate": 17, "strength": 16}),
    "Nani": ("wideMid", {"crossing": 18, "ballControl": 18, "speed": 18, "acceleration": 18, "vision": 16}),
    "Gareth Bale": ("wideMid", {"speed": 19, "acceleration": 19, "crossing": 17, "stamina": 17, "ballControl": 16}),
    "Theo Walcott": ("wideMid", {"speed": 20, "acceleration": 20, "crossing": 14, "finishing": 15}),
    "Scott Parker": ("holdingMid", {"tackling": 17, "workRate": 18, "stamina": 18, "positioning": 17, "decisions": 16}),
    "Wayne Rooney": ("mobileForward", {"finishing": 17, "passing": 17, "vision": 17, "workRate": 18, "ballControl": 17, "positioning": 17}),
    "Dimitar Berbatov": ("striker", {"finishing": 19, "ballControl": 19, "positioning": 18, "composure": 19, "acceleration": 11}),
    "Javier Hernández": ("mobileForward", {"finishing": 17, "positioning": 18, "acceleration": 17, "passing": 11}),
    "Carlos Tevez": ("mobileForward", {"finishing": 19, "ballControl": 18, "workRate": 19, "strength": 16, "positioning": 17}),
    "Robin van Persie": ("striker", {"finishing": 19, "ballControl": 18, "composure": 18, "positioning": 18}),
    "Didier Drogba": ("targetForward", {"finishing": 17, "strength": 19, "aerialPlay": 19, "positioning": 17}),
}

# Keep the two Manchester United editions distinct from the QPR card.
PARK_UNITED_ATTRIBUTES = {"workRate": 20, "stamina": 20, "positioning": 18, "tackling": 15}
CARD_ADJUSTMENTS = {
    "epl-2010-11-q50603": PARK_UNITED_ATTRIBUTES | {
        "decisions": 18, "passing": 15, "ballControl": 15, "acceleration": 14, "finishing": 14,
    },
    "euro-2011-12-q50603": PARK_UNITED_ATTRIBUTES | {"decisions": 17, "acceleration": 13},
}


def overall_for(attributes, profile, position):
    weight = PROFILE_WEIGHTS.get(profile, WEIGHTS[position])
    return round(5 * sum(attributes[key] * value for key, value in weight.items()) / sum(weight.values()))


def apply_card_adjustment(card):
    if attributes := CARD_ADJUSTMENTS.get(card["id"]):
        card["attributes"].update(attributes)
        card["overall"] = overall_for(card["attributes"], card["profile"], card["position"])
        card["tier"] = "S"


def choose_profile(row, position, goals, assists, noise):
    if row["name"] in CURATED:
        return CURATED[row["name"]][0]
    if position == "GK":
        return "keeper"
    if position == "DF":
        return "fullBack" if assists >= 3 else "centreBack"
    if position == "MF":
        return "creator" if assists >= 5 else "pressingMid" if goals >= 4 else "holdingMid" if noise[0] % 2 else "wideMid"
    return "striker" if goals >= 7 else "mobileForward" if noise[0] % 2 else "targetForward"

def rating_for(row, club_rank):
    position = row["position"]
    identity = row["qid"] or canonical(row["name"])
    noise = hashlib.sha256(f"epl-{row.get('season', '2010-11')}:{identity}".encode()).digest()
    stats = row.get("stats", {})
    minutes, goals, assists = (stats.get(key, 0) for key in ("minutes", "goals", "assists"))
    profile = choose_profile(row, position, goals, assists, noise)
    seasonal_role = min(minutes / 2700, 1) * 2.6
    club_effect = (21 - club_rank) / 20 * 0.9
    production = min(1.5, (goals + assists) * 145 / (minutes + 750))
    if position == "GK":
        production = min(1.5, stats.get("clean_sheets", 0) * 225 / (minutes + 750))
    elif position == "DF":
        production *= 0.55
    weight = PROFILE_WEIGHTS.get(profile, WEIGHTS[position])
    attributes = {}
    for i, (attribute, base) in enumerate(zip(ABILITY_KEYS, BASE_VALUES[position])):
        estimate = base + club_effect + PROFILE[profile].get(attribute, 0)
        estimate += ((noise[i + 1] % 21) - 10) / 10
        estimate += (seasonal_role + production) * (0.85 if attribute in weight else 0.35)
        attributes[attribute] = max(1, min(20, round(estimate)))
    if row["name"] in CURATED:
        attributes.update(CURATED[row["name"]][1])
    overall = overall_for(attributes, profile, position)
    return profile, attributes, overall
