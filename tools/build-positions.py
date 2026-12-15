"""Rebuild from European Soccer Database and Transfermarkt datasets CSV files."""
import csv, json, sys, sqlite3, unicodedata, re, hashlib, runpy
from collections import defaultdict, Counter
from pathlib import Path

root = Path(__file__).resolve().parents[1]
data = root/'data'
src = Path(sys.argv[1])
ref = runpy.run_path(str(root/'tools/import-position-profiles.py'))
leagues = dict(zip(['GB1','L1','FR1','IT1','ES1'],['ENG-PL','DEU-BL','FRA-L1','ITA-SA','ESP-LL']))
roles = dict(zip('Goalkeeper|Centre-Back|Left-Back|Right-Back|Left Winger|Right Winger|Defensive Midfield|Central Midfield|Attacking Midfield|Left Midfield|Right Midfield|Centre-Forward|Second Striker|Sweeper'.split('|'),
                 'GK CB LB RB LW RW CDM CM CAM LM RM ST CF SW'.split()))
def key(s):
    s=(s or '').casefold().translate(str.maketrans('øłđıð','oldid'))
    return re.sub('[^a-z0-9]','',unicodedata.normalize('NFKD',s))
def names(s):
    s=s or ''
    words=re.split(r'[\s-]+',s)
    german=s.casefold().replace('ä','ae').replace('ö','oe').replace('ü','ue')
    alternatives={'papugomez':'alejandrogomez','chicharito':'javierhernandez','xabierprieto':'xabiprieto',
                  'nicolasgaitan':'nicogaitan','marcoslopes':'ronylopes','cristianstuani':'christhianstuani',
                  'kostasmanolas':'konstantinosmanolas','gaetanimbula':'gianelliimbula','giannelliimbula':'gianelliimbula',
                  'yevhenkonoplianka':'yevhenkonoplyanka','evgenkonoplyanka':'yevhenkonoplyanka','davidselke':'davieselke',
                  'franciscoromanalarcon':'isco','pedrorodriguez':'pedro','pedrorodriguezledesma':'pedro',
                  'victorrodriguezromero':'victorrodriguez','benats':'benat','benatetxebarria':'benat','davidjimenezsilva':'davidsilva',
                  'raulgarciaescudero':'raulgarcia','fernandomarcal':'marcal','fabianruiz':'fabian','lorenmoron':'loren',
                  'gerardmoreno':'gerard','saulniguez':'saul','nachofernandez':'nacho','marianodiaz':'mariano'}
    return {key(s),key(german),alternatives.get(key(s),''),
key(''.join(sorted(words))),ref['ALIASES'].get(key(s),key(s))}-{''}
def read(p):return json.loads(p.read_text('utf8'))
clubs=defaultdict(lambda:defaultdict(lambda:defaultdict(set)))
matches=defaultdict(dict)
titles={}
def add(year,league,club,player,aliases,role,game,title):
    side=(year,league,club)
    for alias in aliases:clubs[year,league][club][alias].add(player)
    titles[side]=title
    if role:matches[side,player][str(game)]=role

db=sqlite3.connect(src/'database.sqlite')
people=dict(db.execute('select player_api_id,player_name from Player'))
teams=dict(db.execute('select team_api_id,team_long_name from Team'))
db.row_factory=sqlite3.Row
for g in db.execute("select * from Match where season >= '2010' order by id"):
    y=int(g['season'][:4])
    if g['league_id'] not in ref['LEAGUES']:continue
    for side in ['home','away']:
        team=g[side+'_team_api_id']
        for i in range(1,12):
            p,x,h=[g[f'{side}_player_{k}{i}'] for k in ['','X','Y']]
            if p in people and x and h:
                add(y,ref['LEAGUES'][g['league_id']],'es'+str(team),p,names(people[p]),ref['role'](x,h),g['id'],teams[team])

import duckdb
if not (src/'tm.parquet').exists():
    duckdb.sql(f"""select g.season,g.competition_id,l.club_id,l.player_id,l.player_name,l.position,l.type,l.game_id,p.name,c.name club from read_csv_auto('{src.as_posix()}/tl-game_lineups.csv.gz',all_varchar=true) l join read_csv_auto('{src.as_posix()}/tl-games.csv.gz',all_varchar=true) g using(game_id) left join read_csv_auto('{src.as_posix()}/tl-players.csv.gz',all_varchar=true) p using(player_id) left join read_csv_auto('{src.as_posix()}/tl-clubs.csv.gz',all_varchar=true) c using(club_id) where g.season between '2010' and '2017' and competition_id in ('GB1','L1','FR1','IT1','ES1')""").write_parquet(str(src/'tm.parquet'))
for y,l,t,p,n,r,typ,g,alias,title in duckdb.sql(f"select * from '{src.as_posix()}/tm.parquet' order by game_id,player_id").fetchall():
    if typ=='starting_lineup':add(int(y),leagues[l],'tm'+t,p,names(n)|names(alias),roles.get(r),g,title)

old=read(data/'scouting.json')
cards={}
evidence={}
for path in sorted(data.glob('players-*.json')):
    league=read(path)
    y=int(league['season'][:4])
    for club in league['clubs']:
        squad=[c for c in league['cards'] if c['clubId']==club['id']]
        l=squad[0]['league']
        groups=clubs[y,l]
        roster={c['id']:names(c['name']) for c in squad}
        for c in squad:
            c['year']=y
            c['scouting']={**old.get(c['id'],{}),**c.get('scouting',{})}
            cards[c['id']]=c
        for source in ['tm','es']:
            rank=sorted([(sum(bool(s & a.keys()) for s in roster.values()),t) for t,a in groups.items() if t.startswith(source)],reverse=True)
            if not rank:continue
            score,t=rank[0]
            if score<4 or score<=rank[1][0]+1:
                print('team review',y,club['name'],t,titles[y,l,t],score)
                continue
            byname=groups[t]
            mapped={k:set().union(*(byname.get(n,set()) for n in ns)) for k,ns in roster.items()}
            # Only consider a full given name + surname in a longer name on the same squad.
            for k,ids in mapped.items():
                if ids:continue
                w=key(cards[k]['name'])
                if len(w)<9:continue
                for a,values in byname.items():
                    if min(len(w),len(a))>=9 and (a.startswith(w) or w.startswith(a) or a.endswith(w) or w.endswith(a)):
                        ids.update(values)
            for k,ids in mapped.items():
                if len(ids)!=1 or sum(ids==q for q in mapped.values())!=1:continue
                pid=next(iter(ids))
                games=matches[(y,l,t),pid]
                counts=Counter(games.values())
                if not counts or ('GK' in counts)!=(cards[k]['position']=='GK'):continue
                if k in evidence:continue
                evidence[k]=dict(team=t,player=pid,counts=dict(counts),games=games)

skills={'CB':'positioning tackling aerialPlay','LB':'tackling speed stamina','RB':'tackling speed stamina','LM':'crossing passing stamina','RM':'crossing passing stamina','CM':'passing decisions workRate','CAM':'vision passing ballControl','CDM':'positioning tackling decisions','LW':'speed acceleration crossing','RW':'speed acceleration crossing','ST':'finishing positioning composure'}
pool={'DF':['CB','LB','RB'],'MF':['CM','CDM','CAM','LM','RM'],'FW':['ST','LW','RW']}
prefs={'centreBack':['CB'],'fullBack':['LB','RB'],'holdingMid':['CDM'],'creator':['CAM','CM'],'wideMid':['LM','RM'],'winger':['LW','RW'],'striker':['ST']}
def virtual(c):
    p=c['position']
    a=c['attributes']
    foot=c['scouting'].get('foot')
    def score(r):return sum(a[s] for s in skills[r].split())
    def priority(r):
        return (score(r),r in prefs.get(c['profile'],[]),foot in ['왼발','오른발'] and r.startswith('L' if foot=='왼발' else 'R'),hashlib.sha256((c['id']+r).encode()).hexdigest())
    best,*others=sorted(pool[p],key=priority,reverse=True)
    other=[]
    for r in others:
        if score(best)-score(r)>3:break
        if any({r[0],role[0]}=={'L','R'} for role in [best,*other]):continue
        other.append(r)
    return [best],other[:2]

def real(c):
    d=evidence.get(c['id'],{})
    counts=d.get('counts',{})
    n=sum(counts.values())
    prev=c['scouting'].get('main')
    if c['position']=='GK':return ['GK'],[],'R',n
    if n:
        ranked=sorted(counts,key=lambda k:(-counts[k],k!=prev,k))
        main=[ranked[0]]
        if n>=8:
            main.extend(k for k in ranked[1:] if counts[k]>=5 and counts[k]*4>=n)
        other=[k for k in ranked if k not in main and counts[k]>=2 and counts[k]*10>=n]
        return main,other,'R',n
    if prev:return [prev],c['scouting'].get('other',[]),'R',c['scouting'].get('starts',0)

profiles={}
near={}
for k,c in cards.items():
    info=real(c)
    if info:
        profiles[k]=info
        if c.get('sourceQid'):near[c['sourceQid'],c['year']]=(k,info)
        near[c['league'],key(c['name']),c['year']]=(k,info)
for k,c in cards.items():
    if k in profiles:continue
    for year in [c['year']-1,c['year']+1]:
        q=near.get((c.get('sourceQid'),year))
        if not q and len(key(c['name']))>=9:
            possible=near.get((c['league'],key(c['name']),year))
            if possible and not (c.get('sourceQid') and cards[possible[0]].get('sourceQid') and c['sourceQid']!=cards[possible[0]]['sourceQid']):
                q=possible
        if not q:continue
        origin,(primary,other,_,n)=q
        good=[r for r in primary if r in pool[c['position']]]
        if not good:continue
        profiles[k]=good[:1],good[1:]+[r for r in other if r in pool[c['position']]],'N',0
        evidence[k]={'adjacent':origin}
        break
    if k not in profiles:profiles[k]=*virtual(c),'V',0
def encode(row):
    main,other,src_type,n=row
    return ','.join(main)+'|'+','.join(other)+'|'+src_type+str(n or '')
out={k:encode(profiles[k]) for k in cards}
(data/'positions-v2.json').write_text(json.dumps(out,ensure_ascii=False,indent=1)+'\n','utf8')
(src/'evidence.json').write_text(json.dumps(evidence,sort_keys=True),'utf8')
for y in range(2010,2018):
    ids=[k for k,c in cards.items() if c['year']==y]
    print(y,Counter(profiles[k][2] for k in ids),sum(len(profiles[k][0])>1 for k in ids),sum(k in evidence and 'games' in evidence[k] for k in ids))
for k,c in cards.items():
    if c.get('sourceQid') in ['Q50603','Q439722']:print(k,out[k],evidence.get(k,{}).get('counts'))
