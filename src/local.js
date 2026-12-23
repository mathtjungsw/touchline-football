import {gameSide} from './device-game.js';
import {MatchCards,TEMP_IDS} from './reserves.js';
import {
  unpackCards, carriedLineup, defaultLineup, ENGINE_VERSION, EXCHANGES_PER_POSITION, latestLineup, LIVE_MS, makeSeason, MILESTONES,
  packFor, POSITIONS, randomFrom, seasonFinished, standings, simulateMatch, fixtureCards, validateLineup
} from './game.js';
import {isEarnedReward,matchRewardIds,unopenedRewards} from './earned-rewards.js';
import {quizDay,quizQuestion,quizRewardId} from './daily-quiz.js';
import {addSeasonTitles,seasonTitleWinners} from './league.js';
import {applyEconomyRequest,blankWallet,condition,eligibleForPoints,madeMarket,matchPoints,topUpUpgrade,SALE_BATCH,SALE_PRICE,seasonPoints,settleMarket,walletEntry,wearContracts} from './economy.js';
import {dataset as catalog} from './catalog.js';
import {drawStarterSquad} from './starter-squad.js';
import {cardEnhancement} from './training.js';
import {rankedPackLabel} from './season-prizes.js';

import {acquiredProgress,mergeProgress} from './club-collection.js';
import {kitFor} from './club-kits.js';
import {packCredit} from './squad-rewards.js';

const KEY = 'touchline-local-v1';
const LEAGUE = [
  '서울 아틀라스','여의도 타이탄즈','성수 로버스','목동 애슬레틱',
  '동작 포레스트','마포 시티','노을 FC'
];

export function packOptions(club, season, played, expansionPack='',rewardsFrom=0,signupPacks=true,firstLoginPackIds=[]) {
  if (!club) return [];
  const used = new Set(club.receiptIds);
  const options = [];
  for(const id of firstLoginPackIds)if(!used.has(id))options.push({id,firstLogin:true});
  if (signupPacks && !used.has('welcome')) options.push({id:'welcome',label:'가입 일반 팩'});
  if (signupPacks && expansionPack && !used.has(expansionPack)) options.push({id:expansionPack,label:'5개 리그 출시 팩'});
  for (const id of club.pastPacks || []) {
    if (!used.has(id) && !isEarnedReward(id)) options.push({id,label:rankedPackLabel(id) ||
      (id.startsWith('shop-')?'포인트 구매 팩':'지난 경기 일반 팩')});
  }
  if (season) {
    for (const count of rewardsFrom ? [] : season.format>=2 ? [4] : MILESTONES) {
      const id = 'g-'+season.id+'-'+count;
      if (played>=count && !used.has(id)) options.push({id,label:count+'경기 보상 팩'});
    }
    if (club.tickets>=4) {
      for (const position of POSITIONS) {
        const id = Array.from({length:EXCHANGES_PER_POSITION},(_,i) => 'p-'+season.id+'-'+position+'-'+i)
          .find(candidate => !used.has(candidate));
        if (id) options.push({id,position});
      }
    }
  }
  return options;
}

import {privatePhase,faDay,faOpen,calendar,bidCheck,visibleSquad,dailyHold,DAY} from './fa.js';
export function createLocalStore(dataset, starters, {clock=Date.now,storage=globalThis.localStorage,loadDetails=async()=>{},earnedRewards=false,economy=false} = {}) {
  const cards = new MatchCards(dataset.map(p => [p.id,p]));

  let cache;
  let listener = () => {};
  let readError = '';
  function read() {
    try {
      const raw = storage?.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved.version !== 1 || !saved.seasons || !saved.results) throw new Error('저장 형식 오류');
        for(const [id,progress] of Object.entries(saved.wallet?.players||{})){
          const card=cards.get(id);
          if(card?.attributes && progress.level)
            saved.wallet.players[id]=topUpUpgrade(card,progress,{},'local/'+id);
        }
        return saved;
      }
    } catch {
      // Leave the stored copy in place for recovery.
      readError = '저장된 구단을 불러오지 못했습니다.';
    }
    return cache;
  }
  function write(saved) {
    if (readError) throw new Error(readError);
    if (!storage) throw new Error('이 브라우저에서 게임을 저장할 수 없습니다.');
    try { storage.setItem(KEY,JSON.stringify(saved)); }
    catch { throw new Error('게임을 저장하지 못했습니다. 브라우저 저장 공간을 확인해 주세요.'); }
    cache = saved;
  }
  const nowFor = saved => clock() + (saved?.offset || 0);
  const active = saved => saved?.seasons.at(-1);
  const resultList = (saved,season) => saved?.results[season?.id] || {};
  const history = (saved,season) => saved?.lineups[season?.id] || [];
  function edit(fn) {
    const task = () => {
      const current = read();
      if (readError) throw new Error(readError);
      const state = current ? structuredClone(current) : null;
      const [next,value] = fn(state);
      if (next) write(next);
      return value;
    };
    const browserLocks = globalThis.window?.navigator?.locks;
    return browserLocks ? browserLocks.request(KEY,task) : Promise.resolve().then(task);
  }
  const localDays=new Map();
  function localDay(day){
    if(!localDays.has(day)){
      const first=Math.floor(day/365)*365;
      for(const d of calendar(dataset,first,365,randomFrom('fa'+first)))localDays.set(d.day,d);
    }
    return {...localDays.get(day)};
  }
  function publish() {
    const state = read();
    const season = active(state);
    const latest=history(state,season).at(-1);
    const inherited=carriedLineup(season,'local');
    const submission=latest || inherited;
    listener({
      club:visibleSquad(state?.club),fa:state?.daily?{today:state.daily,tomorrow:nowFor(state)>=state.daily.opens?localDay(state.daily.day+1):null,own:state.listings||[]}:null,season,results:resultList(state,season),teamStyles:{local:state?.style},dataScope:'local',
      titleCounts:(state?.seasons || []).slice(0,-1).reduce((counts,old)=>
        addSeasonTitles(counts,seasonTitleWinners(old,resultList(state,old),nowFor(state))),{}),
      archives:(state?.seasons || []).slice(0,-1).map(s => ({id:s.id,number:s.number})).reverse(),
      submitted:submission?.lineup,submittedAt:submission?.at,inherited:!!inherited && !latest,
      error:readError,rewardsFrom:state?.rewardsFrom || 0,
      economy:economy && state?.club ? {wallet:state.wallet||blankWallet(),market:state.market,request:state.economyRequest,
        randomUpgrade:true,steppedUpgrade:true,starterIds:starters} : null,
    });
  }
  function updateEconomy(saved,now) {
    if (!economy || !saved?.club) return false;
    let changed=!saved.wallet;
    saved.wallet ||= blankWallet();
    const pending=saved.pointCredits||[];
    const ready=pending.filter(({fixture})=>eligibleForPoints(fixture,now));
    if (ready.length) {
      for (const credit of ready) walletEntry(saved.wallet,credit.id,now,'match','경기 보상',credit.points);
      saved.pointCredits=pending.filter(credit=>!eligibleForPoints(credit.fixture,now));
      changed=true;
    }
    if(saved.market){
      saved.market=null;saved.wallet.bids={};changed=true;
    }
    const day=faDay(now);
    if(saved.daily && saved.daily.closes<=now && !saved.daily.result){
      const k=saved.daily.card,b=dailyHold(saved.wallet);
      const won=b && !saved.club.owned.includes(k);
      if(won){saved.club.owned.push(k);saved.wallet.balance-=b.amount;}
      if(b)saved.daily.high=b.amount;
      saved.wallet.bids={};saved.daily.result=won?saved.club.name:'유찰';changed=true;
      saved.closedFA=[saved.daily,...(saved.closedFA||[])].slice(0,10);
    }
    if(saved.daily?.day!==day){saved.daily=localDay(day);changed=true;}
    for(const s of saved.listings||[])if(s.until<=now){
      delete saved.club.faListings[s.card];saved.listings=saved.listings.filter(x=>x.id!==s.id);changed=true;
    }
    return changed;
  }
  function teamList(club,number) {
    const random = randomFrom('local-opposition-'+number);
    const pools = Object.fromEntries(POSITIONS.map(pos => [pos,dataset.filter(p => p.position===pos && ['B','C'].includes(p.tier))]));
    return [
      {id:'local',name:club.name,owner:club.owner,lineup:defaultLineup(club.owned,cards)},
      ...LEAGUE.map((name,i) => {
        const ids = starters.map(id => cards.get(id).position).reduce((all,pos) => {
          const candidates = pools[pos].filter(p => !all.includes(p.id));
          all.push(candidates[Math.floor(random()*candidates.length)].id);
          return all;
        },[]);
        return {id:'cpu-'+i,name,owner:'연습 상대',lineup:defaultLineup(ids,cards,Object.keys({
          '4-4-2':1,'4-3-3':1,'4-2-3-1':1,
        })[i%3],['점유','역습','균형'][i%3])};
      }),
    ];
  }
  return {
    online:false,uid:'local',now:() => nowFor(read()),clock:() => nowFor(cache),quizClock:clock,
    scheduleDue:()=>{
      const now=nowFor(cache);
      return !!(economy && cache?.club && (cache.daily?.day!==faDay(now) || (!cache.daily?.result && cache.daily?.closes<=now) || cache.listings?.some(s=>s.until<=now) ||
        cache.pointCredits?.some(({fixture})=>eligibleForPoints(fixture,now))));
    },
    faHistory:async()=>read()?.closedFA||[],
    faListings:async()=>read()?.listings||[],
    async faAction(a){
      await edit(s=>{
        const now=nowFor(s);updateEconomy(s,now);
        if(a.op==='bid'){
          bidCheck(s.daily,now,a.amount,s.wallet.balance,s.club.owned.includes(s.daily.card),a.high,dailyHold(s.wallet));
          const sealed=privatePhase(s.daily,now);
          if(!sealed){s.daily.token=crypto.randomUUID();s.daily.high=a.amount;s.daily.leaderName=s.club.name;}
          s.wallet.bids={'1':{sealed,token:sealed?a.requestId:s.daily.token,amount:a.amount,card:s.daily.card,day:s.daily.day}};
        }else if(a.op==='list'){
          s.listings||=[];s.club.faListings||={};
          if(s.listings.length>=3||s.club.faListings[a.card]||!s.club.owned.includes(a.card))throw Error('판매 등록을 확인하세요.');
          const id=crypto.randomUUID(),player=condition(s.wallet,a.card);
          s.club.faListings[a.card]=id;
          s.listings.push({id,status:'open',seller:'local',name:s.club.name,card:a.card,player,remaining:player.remaining,amount:a.amount,until:now+DAY,seq:0});
        }else if(a.op==='cancel'){
          const s0=s.listings.find(x=>x.id===a.id);delete s.club.faListings[s0.card];s.listings=s.listings.filter(x=>x.id!==a.id);
        }
        return [s];
      });publish();return '연습 시장에 반영했습니다.';
    },
    pastMarkets:async()=>read()?.marketHistory||[],
    async saveFavorites(ids){
      await edit(saved=>{saved.club.favorites=ids.filter(id=>saved.club.owned.includes(id)).slice(0,300);return [saved]});publish();
    },
    async saveClubExtras({style,goal,progress}){
      await edit(saved=>{
        if(style)saved.style=style;
        if(goal)saved.club.goal=goal;
        if(progress)saved.club.progress=mergeProgress(saved.club.progress,progress);
        return [saved];
      });publish();
    },
    async seasonHistory(id){return this.archive(id);},
    async economyAction(action) {
      const message=await edit(saved=>{
        updateEconomy(saved,nowFor(saved));
        const season=active(saved);
        const latest=history(saved,season).at(-1) || carriedLineup(season,'local');
        const id=crypto.randomUUID();
        const context={club:saved.club,wallet:saved.wallet,cards,deck:dataset,
          market:saved.market,now:nowFor(saved),random:Math.random,protectedIds:action.kind==='sell' ?
            [...(latest?.lineup?.ids||season.teams.find(t=>t.id==='local')?.lineup.ids||[]),...(saved.club.favorites||[])] : [],
          weights:catalog.overallWeights,profileWeights:catalog.overallProfileWeights,randomUpgrade:action.kind==='upgrade',steppedUpgrade:true};
        let result;
        if(action.kind==='renew'&&action.items){
          for(const item of action.items)applyEconomyRequest({...context,request:{...item,kind:'renew',id:crypto.randomUUID()}});
          result={message:action.items.length+'명 계약 연장 완료 · '+action.items.reduce((s,x)=>s+x.amount,0)+'P 사용'};
        }else if (action.kind==='sell' && action.keys.length>SALE_BATCH) {
          for (let start=0;start<action.keys.length;start+=SALE_BATCH) {
            applyEconomyRequest({...context,request:{...action,id:id+'-'+start,keys:action.keys.slice(start,start+SALE_BATCH)}});
          }
          result={message:action.keys.length+'장을 판매해 '+action.keys.reduce((total,key)=>total+SALE_PRICE[cards.get(key).tier],0)+'P를 받았습니다.'};
        } else {
          const before=action.kind==='upgrade'?condition(saved.wallet,action.key):null;
          result=applyEconomyRequest({...context,request:{...action,id}});
          if(before){
            const outcome=result.removed?'destroyed':condition(saved.wallet,action.key).level>before.level?'success':'failure';
            Object.assign(saved.wallet.ledger[0],{card:action.key,level:before.level,failures:before.failures,outcome,
              skills:result.skills,beforeOverall:result.beforeOverall,afterOverall:result.afterOverall});
          }
        }
        if (result.packId) (saved.pointPacks ||= {})[result.packId]=result.pack;
        const message=result.skills?result.message+' · '+result.skills.map(skill=>catalog.ratingLabelsKo[skill]+' +1').join(', ')+
          ' · 종합 '+result.beforeOverall+' → '+result.afterOverall:result.message;
        saved.economyRequest={status:'complete',message};
        if(action.packSale)return [saved,{status:'complete',processed:action.keys.length,awarded:saved.wallet.ledger[0].delta}];
        return [saved,action.kind==='upgrade'?{...saved.wallet.ledger[0],message}:message];
      });
      publish();
      return message;
    },
    start(onChange) {
      listener = onChange;
      cache = read();
      globalThis.addEventListener?.('storage',event => {
        if (event.key === KEY) {
          cache = read();
          publish();
        }
      });
      if (earnedRewards && cache?.club && !cache.rewardsFrom) {
        void edit(saved=>{
          if (saved.rewardsFrom) return [null];
          const season=active(saved), now=nowFor(saved);
          const played=standings(season,resultList(saved,season),now).find(team=>team.id==='local').p;
          const earned=MILESTONES.filter(count=>played>=count).map(count=>'g-'+season.id+'-'+count);
          saved.club.pastPacks=[...new Set([...saved.club.pastPacks,...earned])];
          saved.rewardsFrom=Math.floor(now)+1;
          return [saved];
        }).then(publish,()=>{});
      }
      publish();
    },
    async register({name,owner}) {
      await edit(saved => {
        if (saved) return [null];
        const club = {name,owner,nextName:'',nextOwner:'',owned:drawStarterSquad(dataset),tickets:0,receiptIds:[],pastPacks:[]};
        const season = makeSeason(1,teamList(club,1),clock());
        season.tacticalVersion=2;
        club.progress=acquiredProgress(club);
        const savedGame={version:1,offset:0,club,seasons:[season],lineups:{},results:{},
          ...(earnedRewards?{rewardsFrom:Math.floor(clock())}:{})};
        updateEconomy(savedGame,clock());
        return [savedGame];
      });
      publish();
    },
    async changeNames({name,owner}) {
      await edit(saved => {
        Object.assign(saved.club,{nextName:name,nextOwner:owner});
        return [saved];
      });
      publish();
    },
    async saveLineup(lineup) {
      await edit(saved => {
        if (!validateLineup(lineup,saved.club.owned,cards) ||
          (economy && lineup.ids.some(id=>condition(saved.wallet,id).remaining===0))) throw new Error('선발 선수와 남은 계약을 확인해 주세요.');
        const season = active(saved);
        (saved.lineups[season.id] ||= []).push({at:nowFor(saved),lineup});
        return [saved];
      });
      publish();
    },
    async settle(onProgress) {
      if (economy) {
        const modified=await edit(saved=>updateEconomy(saved,nowFor(saved)) ? [saved,true] : [null,false]);
        if (modified) publish();
      }
      const initial = read();
      const season = active(initial);
      if (!season) return;
      const due = season.fixtures.filter(f => f.kickoff <= nowFor(initial) && !resultList(initial,season)[f.id]);
      if (!due.length) return;
      await loadDetails([...initial.club.owned,...season.teams.flatMap(team=>team.lineup.ids)]);
      onProgress(0,due.length);
      for (let i=0;i<due.length;i++) {
        const fixture = due[i];
        await edit(saved => {
          if (active(saved)?.id !== season.id) return [null];
          const results = saved.results[season.id] ||= {};
          if (results[fixture.id]) return [null];
          const clubLineup = team => {
            const fallback = season.teams.find(t => t.id===team).lineup;
            return team==='local' ? latestLineup(history(saved,season),fixture.kickoff,
              carriedLineup(season,team,fixture.kickoff)?.lineup || fallback) : fallback;
          };
          const ids=[fixture.home,fixture.away];
          const lineups=ids.map(clubLineup);
          let enhancements;
          const matchLoans={home:[],away:[]};
          if (economy && ids.includes('local')) {
            const at=ids.indexOf('local');
            const {lineup,loans,duplicates}=gameSide(lineups[at],{owned:saved.club.owned,players:saved.wallet.players},[],fixtureCards(cards,fixture.kickoff),TEMP_IDS);
            if(duplicates.length)matchLoans.duplicates={[at===0?'home':'away']:duplicates};
            lineups[at]=lineup;matchLoans[at===0?'home':'away']=loans;
            enhancements=ids.map((id,i)=>i===at?Object.fromEntries(lineup.ids.filter(id=>!loans.includes(id) && condition(saved.wallet,id).level)
              .map(id=>[id,cardEnhancement(condition(saved.wallet,id))])):{});
            wearContracts(saved.wallet,lineup.ids,loans);
          }
          const result=simulateMatch({...season,engine:ENGINE_VERSION,movementVersion:2,positionVersion:2,balanceVersion:2,matchTimingAt:1},fixture,...lineups,cards,undefined,enhancements);
          result.loans=matchLoans;
          if(result.ratings)result.ratings.loans=result.ratings.ids.flatMap((id,i)=>matchLoans[i<11?'home':'away'].includes(id)?[i]:[]);
          const kits=kitFor({local:saved.style},fixture.home,fixture.away);
          if(kits)result.kits=kits;
          results[fixture.id]=result;
          if (economy && ids.includes('local')) {
            (saved.pointCredits ||= []).push({id:season.id+'-'+fixture.id,fixture,points:matchPoints(result,'local')});
            updateEconomy(saved,nowFor(saved));
          }
          return [saved];
        });
        onProgress(i+1,due.length);
        if (i%4===3) await new Promise(resolve=>setTimeout(resolve,0));
      }
      publish();
    },
    async openPack(id) {
      const opened = await edit(saved => {
        const season = active(saved);
        const club = saved.club;
        const played = standings(season,resultList(saved,season),nowFor(saved)).find(team => team.id==='local').p;
        const option = packOptions(club,season,played,'',saved.rewardsFrom).find(pack => pack.id===id);
        const earned=unopenedRewards(club,season,resultList(saved,season),nowFor(saved),'local',saved.rewardsFrom);
        if (!option && !earned.matches.includes(id) && !earned.quizzes.includes(id)) {
          throw new Error('이 팩은 이미 사용했거나 아직 받을 수 없습니다.');
        }
        const selected = saved.pointPacks?.[id] || packFor(dataset,Math.random,option?.position);
        if (saved.pointPacks) delete saved.pointPacks[id];
        const {owned,duplicates,fresh} = unpackCards(club.owned,selected);
        club.owned = owned;
        const {fields,bonus}=packCredit(club,selected,duplicates,!option?.position);
        Object.assign(club,fields);
        if(option?.position)club.tickets-=4;
        club.receiptIds.push(id);
        return [saved,{cards:selected,duplicates,fresh,...(bonus?{bonus}:{})}];
      });
      publish();
      return opened;
    },
    async answerQuiz(day,topic,choice) {
      const correct=await edit(saved=>{
        if (!saved?.rewardsFrom || day!==quizDay(clock())) throw new Error('오늘의 퀴즈가 바뀌었습니다.');
        const id=quizRewardId(day,topic);
        if (!Number.isInteger(choice) || quizQuestion(day,topic)?.[2]!==choice) return [null,false];
        const earned=saved.club.quizEarned ||= [];
        if (earned.includes(id)) return [null,true];
        earned.push(id);
        return [saved,true];
      });
      publish();
      return correct;
    },
    async nextKickoff() {
      const fixture = await edit(saved => {
        const season = active(saved);
        const now = nowFor(saved);
        if (season.fixtures.some(f=>f.kickoff <= now && now < f.kickoff+LIVE_MS)) {
          throw new Error('지금 진행 중인 경기가 끝나면 다음 경기로 이동할 수 있습니다.');
        }
        const next = season.fixtures.find(f=>f.kickoff>now);
        if (!next) throw new Error('남은 예정 경기가 없습니다.');
        saved.offset = next.kickoff-clock();
        return [saved,next];
      });
      publish();
      return fixture;
    },
    archive(id) {
      const saved = read();
      return {season:saved.seasons.find(s=>s.id===id),results:saved.results[id]||{}};
    },
    async nextSeason() {
      await edit(saved => {
        const previous = active(saved);
        const now = nowFor(saved);
        const results = resultList(saved,previous);
        if (!seasonFinished(previous,results,now)) throw new Error('남은 경기를 모두 마쳐 주세요.');
        const {club} = saved;
        const played = standings(previous,results,now).find(row=>row.id==='local').p;
        if (economy && played) {
          updateEconomy(saved,now);
          const seeds=standings(previous,results,now).map(team=>team.id);
          walletEntry(saved.wallet,previous.id,now,'season','시즌 마감 보상',seasonPoints({...previous,seeds},null,'local'));
        }
        const ids=saved.rewardsFrom ? matchRewardIds(previous,results,now,'local',saved.rewardsFrom) :
          MILESTONES.filter(count=>played>=count).map(count=>'g-'+previous.id+'-'+count);
        for (const id of ids) {
          if (!club.receiptIds.includes(id)) club.pastPacks.push(id);
        }
        club.name = club.nextName || club.name;
        club.owner = club.nextOwner || club.owner;
        club.nextName = club.nextOwner = '';
        const number = previous.number+1;
        const next = makeSeason(number,teamList(club,number),now);
        next.tacticalVersion=2;
        const prior=history(saved,previous).at(-1) || carriedLineup(previous,'local');
        if (validateLineup(prior?.lineup,club.owned,cards)) {
          next.lineupEffectiveAt=now;
          next.carriedLineups={local:prior};
        }
        saved.seasons.push(next);
        return [saved];
      });
      publish();
    }
  };
}
