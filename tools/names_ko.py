from concurrent.futures import ThreadPoolExecutor
import re
import requests
from hangulize import hangulize

from importlib import import_module

HTTP = {"User-Agent":"TouchlineFootball/1.0 (https://github.com/mathtjungsw/touchline-football)"}

def wikidata(chunk):
    try:
        req=requests.get("https://www.wikidata.org/w/api.php",headers=HTTP,timeout=16,
            params={"action":"wbgetentities","ids":"|".join(chunk),"props":"labels","languages":"ko","format":"json"})
        req.raise_for_status()
        return {qid:entry.get("labels",{}).get("ko",{}).get("value") for qid,entry in req.json()["entities"].items()}
    except (requests.RequestException, KeyError):
        return {}

def transliterate(players):
    importer=import_module("import-history")
    ids=sorted({p["qid"] for p in players if p.get("qid") and not p.get("nameKo")})
    with ThreadPoolExecutor(max_workers=3) as workers:
        batches=workers.map(wikidata,(ids[i:i+45] for i in range(0,len(ids),45)))
        ko={key:value for batch in batches for key,value in batch.items() if value and re.search("[가-힣]",value)}
    result={}
    for p in players:
        name=p["name"]
        league_lang=importer.LEAGUES.get(p["league"],("","","lat"))[2]
        lang=importer.ORIGINS.get(p.get("country"),league_lang)
        translated=p.get("nameKo") or importer.FAMILIAR.get(name) or ko.get(p["qid"])
        if not translated:
            if lang=="fra":
                phonetic=re.sub(r"eaux\b|eau\b|ault\b","o",name.lower())
                phonetic=re.sub(r"(?<=[aeiouéèà])(?:t|d|s|x|z)\b","",phonetic)
                phonetic=re.sub(r"ou","u",phonetic)
                phonetic=re.sub(r"ch","š",phonetic)
                phonetic=re.sub(r"gn","ñ",phonetic)
                translated=hangulize(phonetic,"ita")
            else:
                try:
                    translated=hangulize(name,lang)
                except (ValueError, ImportError, TypeError):
                    translated=hangulize(name,"lat")
            translated=re.sub(r"[A-Za-zÀ-ž]+",lambda match:hangulize(match.group(),"lat"),translated)
        if not re.search("[가-힣]",translated):
            raise ValueError(name)
        result[p["pid"]]=translated
    print("Wikidata Korean labels:",len(ko))
    return result
