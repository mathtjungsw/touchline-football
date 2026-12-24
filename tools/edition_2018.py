import json
from card_ratings import WEIGHTS, PROFILE_WEIGHTS
from position_defaults import virtual

CLUBS = dict(zip(['Crystal Palace F.C.', 'Empoli F.C.', 'En Avant de Guingamp', 'FC Nantes', 'Nîmes Olympique',
                  'Racing Club de Strasbourg Alsace', 'S.P.A.L.', 'SD Huesca', 'Watford F.C.'],
                 ['크리스털 팰리스','엠폴리','갱강','낭트','님 올랭피크','스트라스부르','스팔','우에스카','왓퍼드']))
NAMES = {'야돈 잔호':'제이든 산초','하리 카네':'해리 케인','킬리안 므바페':'킬리안 음바페','모하메드 살라흐':'모하메드 살라',
         '제르게 크나브리':'세르주 그나브리','비르길 반 디이크':'버질 판데이크','느골로 칸테':'은골로 캉테',
         '벤 킬벨':'벤 칠웰','야메스 마디손':'제임스 매디슨','안드레브 로베르트손':'앤디 로버트슨',
         '미케 마이난':'마이크 메냥','마르쿠스 아오아스 코헤아':'마르키뉴스',
         '파베ł 야로스친스키':'파베우 야로신스키','필리프 đ오르đ에비크':'필리프 조르제비치','크리스티안 느ø르가르드':'크리스티안 뇌르고르',
         'ł우카스츠 스코룹스키':'우카시 스코룹스키','ł우카스츠 피스츠크체크':'우카시 피슈체크','요하는 베르그 구ð문드손':'요한 베르그 그뷔드뮌손',
         '알렉산데르 스ø를로트':'알렉산데르 쇠를로트','프레데리크 르ø노브':'프레데리크 뢰노우','바르트ł오미에이 드라고브스키':'바르트워미에이 드롱고프스키',
         '길피 시구르ð손':'길피 시구르드손','알프레ð 핀보가존':'알프레드 핀보가손','마티아스 이ø르겐센':'마티아스 예르겐센',
         '피에레-에밀레 흐ø이비에르그':'피에르에밀 호이비에르','필리프 đ우리치크':'필리프 주리치치','ł우카스츠 테오도르크치크':'우카시 테오도르치크','위우누스 말ı':'유누스 말르'}
ROLES = {'손흥민':'LW,ST|RW','권창훈':'RM,CAM|LM','구자철':'CM,CAM|CDM','기성용':'CDM,CM|','지동원':'ST|LW','석현준':'ST|',
         '리오넬 메시':'RW,ST|','킬리안 음바페':'ST,RW|LW','크리스티아누 호날두':'ST,LW|','네이마르':'LW|ST',
         '해리 케인':'ST|','모하메드 살라':'RW|ST','사디오 마네':'LW|RW,ST','에덴 아자르':'LM,CAM|RM',
         '루카 모드리치':'CM|CAM,CDM','버질 판데이크':'CB|','제이든 산초':'RM,LM|CAM','라힘 스털링':'LW,RW|ST'}
TARGET = {'손흥민':94,'기성용':89,'구자철':88,'권창훈':87,'지동원':86,'석현준':85}

SERIES_NAMES = dict(Q14320553='황의조',Q16174734='이강인',Q18551518='황희찬',Q36346274='정우영',
    Q16234741='이재성',Q28699707='김민재',Q61905360='홍현석',Q77862076='권혁규')
LABELS = {'데클란 리케':'데클란 라이스','콜레 팔메르':'콜 파머','유데 벨링함':'주드 벨링엄','요베 벨링함':'조브 벨링엄','에를링 할란트':'엘링 홀란','야말 무지알라':'자말 무시알라','올리에 바트킨스':'올리 왓킨스','1. 프크 하이덴하임':'하이덴하임','1. 프크 우니온 베를린':'우니온 베를린','브렌트포르드 프.크.':'브렌트퍼드','레 아브레 아크':'르아브르','레에드스 우니테드 프.크.':'리즈 유나이티드','노팅그함 포레스트 프.크.':'노팅엄 포리스트','파리스 프크':'파리 FC','피사 스크':'피사','르크 렌스':'랑스','우.스. 크레모네세':'크레모네세'}
def enrich(cards,teams,old,output):
    for t in teams.values():
        t['nameKo']=CLUBS.get(t['name'],t['nameKo'])
        t['nameKo']=LABELS.get(t['nameKo'],t['nameKo'])
    prev={c['sourceQid']:c for c in old[-1]['cards'] if c.get('sourceQid')}
    positions=json.loads((output/'positions-v2.json').read_text('utf8'))
    ratings=output/'korea-ratings.json'
    table=json.loads(ratings.read_text('utf8'))
    positions.update({c['id']:c['positions'] for c in old[-1]['cards'] if c.get('positions')})
    for c in cards:
        name=c['nameKo']=NAMES.get(c['nameKo'],c['nameKo'])
        name=c['nameKo']=SERIES_NAMES.get(c.get('sourceQid'),LABELS.get(name,name))
        prior=prev.get(c.get('sourceQid'),{})
        pos=c['position']
        if name in ROLES:
            code=ROLES[name]+'|V'
        elif pos=='GK':
            code='GK||R'
        elif prior.get('position')==pos and prior['id'] in positions:
            code=positions[prior['id']].rsplit('|',1)[0]+'|N'
        else:
            main,extra=virtual({**c,'scouting':{}})
            code=','.join(main)+'|'+','.join(extra)+'|V'
        c['positions']=code
        if c.get('country')!='KR':continue
        weights=PROFILE_WEIGHTS.get(c['profile'],WEIGHTS[pos])
        attrs=c['attributes'].copy()
        def overall():
            return int(5*sum(attrs[k]*w for k,w in weights.items())/sum(weights.values())+.5)
        while overall()<TARGET.get(name,86):
            key=min((k for k in weights if attrs[k]<20),key=lambda k:(attrs[k]-c['attributes'][k],-weights[k]))
            attrs[key]+=1
        table[c['id']]=dict(name=name,overall=overall(),skills={k:v for k,v in attrs.items() if v!=c['attributes'][k]})
    ratings.write_bytes(('{\n'+',\n'.join('  '+json.dumps(k)+': '+json.dumps(v,ensure_ascii=False,separators=(',',':')) for k,v in table.items())+'\n}\n').encode())
