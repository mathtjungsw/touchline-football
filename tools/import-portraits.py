"""Fetch licensed Commons portraits, credit their authors, and write versioned WebP files."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import html
from io import BytesIO
import json
from pathlib import Path
import re
from urllib.parse import unquote, urlparse

import duckdb
from PIL import Image, ImageOps
import requests

HTTP={"User-Agent":"TouchlineFootball/1.0 (https://github.com/mathtjungsw/touchline-football)"}

def image_info(titles):
    try:
        response=requests.get("https://commons.wikimedia.org/w/api.php",headers=HTTP,timeout=25,params={
            "action":"query","prop":"imageinfo","iiprop":"url|extmetadata|sha1|size",
            "iiextmetadatafilter":"LicenseShortName|LicenseUrl|Artist|AttributionRequired",
            "iiurlwidth":250,"redirects":1,"titles":"|".join(titles),"format":"json"})
        response.raise_for_status()
        query=response.json().get("query",{})
        pages={p["title"]:p["imageinfo"][0] for p in query.get("pages",{}).values() if p.get("imageinfo")}
        changes={item["from"]:item["to"] for key in ("normalized","redirects") for item in query.get(key,[])}
        for title in titles:
            actual=title
            for _ in range(4):
                if actual not in changes:
                    break
                actual=changes[actual]
            if actual in pages:
                yield title,pages[actual]
    except (ValueError, requests.RequestException):
        return

def clear(text):
    return " ".join(html.unescape(re.sub(r"<[^>]+>"," ",text)).split())

def save_image(item,out):
    title,info=item
    meta=info.get("extmetadata",{})
    get=lambda key:clear(meta.get(key,{}).get("value",""))
    license_name=get("LicenseShortName")
    if not re.fullmatch(r"CC (?:BY|BY-SA) (?:1\.0|2\.0|2\.5|3\.0|4\.0)(?: [A-Z]{2})?|CC0|Public domain",license_name):
        return None
    author=get("Artist")
    if not author or author.lower() in {"unknown","unknown author","own work"}:
        return None
    source=info["descriptionurl"]
    if urlparse(source).hostname!="commons.wikimedia.org":
        return None
    file="p-"+hashlib.sha256((title+info["sha1"]).encode()).hexdigest()[:19]+".webp"
    target=out/file
    if not target.exists():
        urls=[info.get("thumburl"),info["url"]] if info.get("size",0)<6_000_000 else [info.get("thumburl")]
        for url in dict.fromkeys(urls):
            if not url or urlparse(url).hostname!="upload.wikimedia.org":
                continue
            try:
                response=requests.get(url,headers=HTTP,timeout=10)
                response.raise_for_status()
                with Image.open(BytesIO(response.content)) as image:
                    scaled=ImageOps.fit(ImageOps.exif_transpose(image).convert("RGB"),(160,160),centering=(.5,.25))
                    scaled.save(target,"WebP",quality=73,method=4)
                break
            except (OSError, ValueError, requests.RequestException):
                continue
        else:
            return None
    return title,{"file":file,"source":source,"license":license_name,"author":author,"licenseUrl":get("LicenseUrl")}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profiles",type=Path)
    parser.add_argument("catalog",type=Path)
    parser.add_argument("portraits",type=Path)
    parser.add_argument("--limit",type=int,default=0)
    args=parser.parse_args()
    catalog=json.loads(args.catalog.read_text(encoding="utf8"))
    rows=duckdb.execute("select player_qid,photo_url from read_parquet(?) where photo_url is not null",[str(args.profiles)]).fetchall()
    names={qid:"File:"+unquote(urlparse(url).path.split("/Special:FilePath/")[-1]).replace("_"," ") for qid,url in rows}
    cards=sorted(catalog["cards"],key=lambda card:(card["tier"] not in {"S","A"},-card["overall"]))
    known=[card for card in cards if card.get("sourceQid") in names]
    titles=list(dict.fromkeys(names[card["sourceQid"]] for card in known))
    if args.limit:
        titles=titles[:args.limit]
    args.portraits.mkdir(parents=True,exist_ok=True)
    accepted={}
    with ThreadPoolExecutor(max_workers=3) as workers:
        for start in range(0,len(titles),24):
            batch=dict(image_info(titles[start:start+24]))
            for item in workers.map(lambda rec:save_image(rec,args.portraits),batch.items()):
                if item:
                    title,photo=item
                    accepted[title]=photo
            print(f"{min(start+24,len(titles))}/{len(titles)} · {len(accepted)} portraits",flush=True)
    for card in known:
        asset=accepted.get(names[card["sourceQid"]])
        if asset:
            card["photo"]=asset
    args.catalog.write_text(json.dumps(catalog,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf8")

if __name__=="__main__":
    main()
