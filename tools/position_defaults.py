import hashlib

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
