import {fixtureCards,KOREA_RATINGS_AT} from '../src/game.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {
  applyPack, autoLineup, ballAt, carriedLineup, createStarter, defaultLineup, editFormation, ENGINE_VERSION, fixtureEngine, latestLineup, lineupPolicy, LIVE_MS, liveSeconds,
  makeSeason, MATCH_SECONDS, matchState, nextMatchSlot, packFor, planOnlineRound, randomFrom, roundKickoff,
  scoreAt, seasonFinished, simulateMatch, slots, standings, swapStarters, validateLineup,
} from '../src/game.js';
import {createLocalStore,packOptions} from '../src/local.js';
import {regularGameResumeAt,roundDrawTime} from '../src/league.js';
import {addSeasonTitles,advancePlayoff,bracketRounds,matchWinner,newOnlineSeason,nextOnlineSlot,nextSeasonOpening,planRegularRound,previewRegularSchedule,playoffResult,regularSlot,seasonCompletedAt,seasonTitleWinners} from '../src/league.js';
import {buildScene,sceneAt} from '../src/scene.js';
import {FORMATIONS,legalCells,lineupSlots,moveLineupSlot,nearbyCells} from '../src/formation.js';
import {contractLineup,quoteRenewal} from '../src/contracts.js';
import {boostedCards,cardEnhancement,DAY_MS,discountFor,growthAt,improveCard,trainingEnds} from '../src/training.js';
import {crossedGoal,placeMatchLabel} from '../src/viewer.js';
import {lineupStrength} from '../src/lineup-strength.js';
import {availableCards,cardSeason,cardSeasons,dataset as catalog} from '../src/catalog.js';
import {playerLeaders} from '../src/player-leaders.js';
import {matchRewardIds,unopenedRewards} from '../src/earned-rewards.js';
import {QUIZ_CYCLE,QUIZ_TOPICS,quizDay,quizQuestion,quizRewardId} from '../src/daily-quiz.js';
import {applyEconomyRequest,blankWallet,condition,heldPoints,rebalanceUpgrade,settleMarket,spendable,topUpUpgrade,UPGRADE_SKILLS,wearContracts} from '../src/economy.js';
import {bestAssignments,detailPosition} from '../src/player-positions.js';
import {positionsOf} from '../src/player-positions.js';
import {drawStarterSquad} from '../src/starter-squad.js';

const dataset=JSON.parse(readFileSync(new URL('../data/players-2010-11.json',import.meta.url),'utf8'));
const data=dataset.cards;
const cards=new Map(data.map(card=>[card.id,card]));
const starter=createStarter(data);

test('December 11 resumes at 18:00, ends at 22:00 and continues at 08:00 the next morning',()=>{
  const opening=Date.parse('2026-12-11T08:00:00+09:00');
  const resume=Date.parse('2026-12-11T18:00:00+09:00');
  const members=Object.fromEntries(['a','b','c','d'].map(id=>[id,{at:{toMillis:()=>opening-3600000}}]));
  let active=newOnlineSeason(1,opening-3600000,opening);
  active={...active,...planRegularRound(active,members)};
  active={...active,...planRegularRound(active,members),pending:0};
  assert.equal(active.nextAt,Date.parse('2026-12-11T10:00:00+09:00'));
  assert.equal(regularGameResumeAt(active),resume);
  assert.equal(regularSlot(active,members),resume);
  const resumed=planRegularRound(active,members);
  assert.equal(resumed.published,3);
  assert.deepEqual(resumed.fixtures.slice(0,active.fixtures.length),active.fixtures);
  assert(resumed.roundFixtures.every(fixture=>fixture.kickoff===resume));
  assert.equal(resumed.nextAt,resume+3600000);
  assert.equal(regularGameResumeAt({...active,...resumed}),0);
  assert.equal(regularSlot({...active,id:'s2'},members),active.nextAt);
  let slot=resume;
  const evening=[];
  for(let i=0;i<5;i++){evening.push(slot);slot=nextOnlineSlot(slot);}
  assert.deepEqual(evening.map(at=>new Date(at+9*3600000).getUTCHours()),[18,19,20,21,22]);
  assert.equal(slot,Date.parse('2026-12-12T08:00:00+09:00'));
});

test('opening draw freezes registered clubs half an hour before kickoff',()=>{
  const kickoff=Date.parse('2026-12-11T08:00:00+09:00'),cutoff=kickoff-1800000;
  const s={...newOnlineSeason(1,cutoff-86400000,kickoff),openingDrawAt:cutoff};
  const entry=ms=>({at:{toMillis:()=>ms}});
  const m={a:entry(cutoff-2),b:entry(cutoff-1),c:entry(cutoff),d:entry(cutoff+1)};
  const first=planRegularRound(s,m);
  assert.equal(roundDrawTime(s,regularSlot(s,m)),cutoff);
  assert.equal(first.roundFixtures[0].kickoff,kickoff);
  assert.deepEqual(first.founders,['a','b']);
  assert.deepEqual(first,planRegularRound(s,{a:m.a,b:m.b}));
  const second=planRegularRound({...s,...first},m);
  assert.equal(second.roundFixtures[0].kickoff,kickoff+3600000);
  assert.ok(second.activeIds.includes('c') && second.activeIds.includes('d'));
  assert.equal(regularSlot(s,{a:m.a,c:m.c}),kickoff+3600000);
  assert.deepEqual(packOptions({receiptIds:[],pastPacks:['shop-paid'],tickets:0},null,0,'release',1,false).map(p=>p.id),['shop-paid']);
});

test('random starter squads cover a 4-4-2 with fifteen different low-rated C players',()=>{
  const deck=catalog.cards,map=new Map(deck.map(p=>[p.id,p])),caps={};
  for(const pos of ['GK','DF','MF','FW']){
    const sorted=deck.filter(c=>c.tier==='C' && c.position===pos).sort((a,b)=>a.overall-b.overall);
    caps[pos]=sorted[Math.ceil(sorted.length/5)-1].overall;
  }
  const groups=new Set();
  for(let seed=0;seed<32;seed++){
    const ids=drawStarterSquad(deck,randomFrom('starter-'+seed));
    const squad=ids.map(id=>map.get(id)),lineup=defaultLineup(ids,map);
    assert.equal(new Set(squad.map(c=>c.name)).size,15);
    assert.deepEqual(['GK','DF','MF','FW'].map(pos=>squad.filter(c=>c.position===pos).length),[2,5,5,3]);
    assert.ok(squad.every(c=>c.tier==='C' && c.overall<=caps[c.position]));
    assert.ok(validateLineup(lineup,ids,map));
    for(const [i,role] of ['GK','LB','CB','CB','RB','LM','CM','CM','RM','ST','ST'].entries())assert.ok(positionsOf(map.get(lineup.ids[i])).main.includes(role));
    groups.add(ids.join(','));
  }
  assert.equal(groups.size,32);
});

test('finite contracts and card transactions share a balance and preserve sealed pack receipts',()=>{
  const candidate=catalog.cards.find(card=>card.tier==='C' && !starter.includes(card.id));
  const pool=new Map(catalog.cards.map(card=>[card.id,card]));
  const club={owned:[...starter,candidate.id],pastPacks:[],name:'테스트'};
  const wallet={...blankWallet(),balance:250};
  assert.equal(condition(wallet,candidate.id).remaining,30);
  for(let i=0;i<27;i++) wearContracts(wallet,[candidate.id],[]);
  const run=(request,random=()=>0)=>applyEconomyRequest({request:{id:crypto.randomUUID(),...request},club,wallet,
    cards:pool,deck:catalog.cards,now:Date.now(),random,protectedIds:[],weights:catalog.overallWeights,
    profileWeights:catalog.overallProfileWeights});
  run({kind:'renew',key:candidate.id});
  assert.equal(condition(wallet,candidate.id).remaining,13);
  run({kind:'upgrade',key:candidate.id,amount:0,confirmed:false});
  assert.equal(condition(wallet,candidate.id).level,1);
  run({kind:'upgrade',key:candidate.id,amount:1,confirmed:false},()=>.999);
  assert.throws(()=>run({kind:'upgrade',key:candidate.id,amount:1,confirmed:false},()=>.999),/소멸 위험/);
  run({kind:'upgrade',key:candidate.id,amount:1,confirmed:true},()=>.999);
  assert.ok(!club.owned.includes(candidate.id));
  const balance=wallet.balance;
  run({kind:'sell',keys:starter.slice(1,3)});
  assert.equal(wallet.balance,balance+2);
  const draw=run({kind:'pack'});
  assert.equal(draw.pack.length,3);
  assert.equal(wallet.balance,balance+2-40);
  assert.deepEqual(club.pastPacks,[draw.packId]);
});

test('FA honors a single winner per round and refunds losing holds',()=>{
  const [a,b]=catalog.cards.filter(card=>card.tier==='A');
  const pool=new Map([[a.id,a],[b.id,b]]);
  const market={id:'fa-example',items:[{id:'1',card:a.id},{id:'2',card:b.id}]};
  const team=(uid,first,second)=>({uid,club:{name:uid,owned:[]},wallet:{...blankWallet(),balance:200,bids:{
    1:{market:market.id,amount:first},2:{market:market.id,amount:second},
  }}});
  const alice=team('alice',65,70), bob=team('bob',45,50);
  assert.equal(spendable(alice.wallet),65);
  assert.deepEqual(settleMarket(market,[alice,bob],pool,()=>0,1).map(item=>item.uid),['alice','bob']);
  assert.deepEqual(alice.club.owned,[a.id]);
  assert.deepEqual(bob.club.owned,[b.id]);
  assert.equal(alice.wallet.balance,135);
  assert.equal(heldPoints(alice.wallet),0);
  assert.equal(alice.wallet.ledger[0].delta,70);
});

test('finite position assignment scores the full lineup and honors three forward lanes',()=>{
  assert.deepEqual(bestAssignments([[90,89],[87,65]]),[1,0]);
  assert.deepEqual([.23,.5,.77].map(x=>detailPosition({pos:'FW',x})),['LW','ST','RW']);
});

test('an on-time queued broadcast stays synchronized after its official result is delayed',()=>{
  const fixture={kickoff:1000};
  const result={broadcastAt:1000+2*LIVE_MS};
  assert.equal(matchState(fixture,result,result.broadcastAt+LIVE_MS-1),'live');
  assert.equal(matchState(fixture,result,result.broadcastAt+LIVE_MS),'past');
  assert.equal(matchState(fixture,{},1000+LIVE_MS),'past');
});
const base=defaultLineup(starter,cards);
test('goal effects start on a playback crossing and can play after rewinding',()=>{
  const events=[{kind:'goal',at:90,side:0},{kind:'save',at:115,side:1},{kind:'goal',at:180,side:1}];
  assert.equal(crossedGoal(events,undefined,90),undefined);
  assert.equal(crossedGoal(events,89,92),events[0]);
  assert.equal(crossedGoal(events,92,120),undefined);
  assert.equal(crossedGoal(events,180,89),undefined);
  assert.equal(crossedGoal(events,89,90),events[0]);
  assert.equal(crossedGoal(events,175,190),events[2]);
  assert.equal(crossedGoal(events,175,271),undefined);
});
test('pitch labels find a nearby edge when a scoreboard covers the usual positions',()=>{
  const point={x:130,y:42}, label={w:64,h:14}, canvas={width:844,height:390};
  const marker={x:120,y:32,w:20,h:20}, hud={x:10,y:8,w:256,h:77};
  const standard=placeMatchLabel(point,label,10,canvas,[marker],[]);
  assert.equal(standard.y,55);
  const placement=placeMatchLabel(point,label,10,canvas,[marker],[hud]);
  assert(placement.y>=hud.y+hud.h);
  assert(placement.y<hud.y+hud.h+8);
  assert(placement.x>=0 && placement.x+placement.w<=canvas.width);
});
test('team strength averages the actual 11 slots using the selected club cards',()=>{
  const result=lineupStrength(base,id=>cards.get(id));
  const scores=base.ids.map(id=>cards.get(id).overall);
  assert.equal(result.total,(scores.reduce((sum,value)=>sum+value,0)/11).toFixed(1));
  assert.equal(result.lines.GK,scores[0].toFixed(1));
  const stronger=lineupStrength(base,id=>id===base.ids[0]?{...cards.get(id),overall:90}:cards.get(id));
  assert.equal(stronger.lines.GK,'90.0');
  assert.equal(stronger.lines.MF,result.lines.MF);
});
const teams=Array.from({length:8},(_,i)=>({id:'t'+i,name:'팀 '+i,owner:'구단주 '+i,lineup:base}));
const time=Date.parse('2026-12-06T09:00:00Z');
const memory=()=>{
  const values=new Map();
  return {getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
};

test('match rewards appear at full time per participating club and persist as unopened rewards',()=>{
  const fixture={id:'r1m1',home:'a',away:'b',kickoff:time};
  const playoff={...fixture,id:'p2m1',kickoff:time+3600000,playoff:2};
  const missed={...fixture,id:'r2m1',home:'c',away:'b'};
  const season={id:'s1',fixtures:[fixture,missed,playoff,{...fixture,id:'r3m1',cancelled:true}]};
  const results={r1m1:{},r2m1:{},r3m1:{},p2m1:{}};
  assert.deepEqual(matchRewardIds(season,results,time+LIVE_MS-1,'a',time),[]);
  assert.deepEqual(matchRewardIds(season,results,time+LIVE_MS,'a',time),['m-s1-r1m1']);
  assert.deepEqual(matchRewardIds(season,results,time+LIVE_MS,'b',time),['m-s1-r1m1','m-s1-r2m1']);
  assert.deepEqual(matchRewardIds(season,results,time+3600000+LIVE_MS,'a',time+LIVE_MS+1),['m-s1-p2m1']);
  const club={receiptIds:['m-s1-r1m1','q-1-0'],pastPacks:['m-s1-r1m1','m-s1-p2m1'],quizEarned:['q-1-0','q-1-1']};
  assert.deepEqual(unopenedRewards(club,season,results,time+3600000+LIVE_MS,'a',time),{
    matches:['m-s1-p2m1'],quizzes:['q-1-1'],support:[],
  });
});

test('a correct daily quiz answer grants one sealed pack and the next KST day starts a new set',async()=>{
  const midnight=Date.parse('2026-12-10T00:00:00+09:00');
  let now=midnight-1000, state;
  const local=createLocalStore(data,starter,{clock:()=>now,storage:memory(),earnedRewards:true});
  local.start(next=>{state=next;});
  await local.register({name:'테스트 구단',owner:'감독'});
  assert.equal(QUIZ_TOPICS.length,5);
  assert(QUIZ_TOPICS.every(topic=>topic.questions.length===QUIZ_CYCLE && topic.questions.every(([,choices,index])=>
    choices.length===4 && new Set(choices).size===4 && index>=0 && index<4)));
  const first=quizDay(now), key=quizRewardId(first,0), correct=quizQuestion(first,0)[2];
  assert.equal(await local.answerQuiz(first,0,(correct+1)%4),false);
  assert.equal(await local.answerQuiz(first,0,correct),true);
  assert.equal(await local.answerQuiz(first,0,correct),true);
  assert.deepEqual(state.club.quizEarned,[key]);
  now=midnight;
  await assert.rejects(local.answerQuiz(first,1,quizQuestion(first,1)[2]),/바뀌었습니다/);
  const second=quizDay(now);
  assert.equal(second,first+1);
  assert.notDeepEqual(quizQuestion(first,0),quizQuestion(second,0));
  await local.answerQuiz(second,0,quizQuestion(second,0)[2]);
  assert.deepEqual(state.club.quizEarned,[key,quizRewardId(second,0)]);
  assert.equal((await local.openPack(key)).cards.length,3);
  await assert.rejects(local.openPack(key),/이미 사용했거나/);
});

test('season player leaders credit decisive passes to the right club and include completed playoff goals',()=>{
  const [firstPass,scorer,cornerTaker]=[6,7,4].map(index=>base.ids[index]);
  const playoff={id:'final',home:'a',away:'b',kickoff:time,playoff:2};
  const old={id:'old',home:'b',away:'a',kickoff:time-LIVE_MS};
  const live={id:'live',home:'a',away:'b',kickoff:time+LIVE_MS};
  const cancelled={...playoff,id:'cancelled',cancelled:true};
  const goal=(at,side,playerId,assistId='')=>({at,side,kind:'goal',playerId,assistId});
  const final={engine:'4',homeLineup:base,awayLineup:base,kicks:[4,3],events:[
    goal(30,0,scorer),goal(60,1,scorer),goal(90,0,scorer),
  ],moves:[
    [10,1,6,7],[20,0,7,7],[30,7,7,11],
    [40,4,5,7],[50,5,7,18],[60,7,18,0],
    [70,12,4,4],[80,13,4,7],[90,7,7,11],
  ].map(action=>action.concat(500,500).join(',')).join(';')};
  const legacy={engine:'1',homeLineup:base,awayLineup:base,events:[
    goal(30,0,scorer,firstPass),goal(60,0,scorer,scorer),{at:90,side:0,kind:'save',playerId:cornerTaker,assistId:firstPass},
  ]};
  const season={fixtures:[playoff,old,live,cancelled,{...old,id:'missing'}]};
  const results={final,old:legacy,live:final,cancelled:final};
  assert.deepEqual(playerLeaders(season,results,time+LIVE_MS),{
    goals:[{clubId:'b',playerId:scorer,count:3,rank:1},{clubId:'a',playerId:scorer,count:2,rank:2}],
    assists:[{clubId:'a',playerId:firstPass,count:1,rank:1},{clubId:'a',playerId:cornerTaker,count:1,rank:1},
      {clubId:'b',playerId:firstPass,count:1,rank:1}].sort((a,b)=>a.clubId.localeCompare(b.clubId)||a.playerId.localeCompare(b.playerId)),
    saves:[],
  });
  assert.equal(playerLeaders(season,results,time+LIVE_MS-1).goals.length,1);
});

test('player leader tables show no more than five players and give equal totals equal ranks',()=>{
  const game={id:'r1',home:'a',away:'b',kickoff:time};
  const ids=base.ids.slice(1,7);
  const events=ids.flatMap((playerId,i)=>Array.from({length:i<2?6:7-i},()=>({kind:'goal',side:0,playerId})));
  const leaders=playerLeaders({fixtures:[game]},{r1:{events,homeLineup:base}},time+LIVE_MS);
  assert.deepEqual(leaders.goals.map(({rank,count})=>[rank,count]),[[1,6],[1,6],[3,5],[4,4],[5,3]]);
  assert.deepEqual(leaders.assists,[]);
  assert.deepEqual(playerLeaders(null,{},time),{goals:[],assists:[],saves:[]});
});

test('goalkeeper leaders count official saves for the defending club',()=>{
  const goalkeeper=base.ids[0];
  const fixture={id:'match',home:'home',away:'away',kickoff:time,playoff:2};
  const old={...fixture,id:'old',home:'away',away:'home',kickoff:time-LIVE_MS,playoff:0};
  const cancelled={...fixture,id:'closed',cancelled:true};
  const recent={...fixture,id:'live',kickoff:time+LIVE_MS};
  const save=(side,playerId=goalkeeper)=>({kind:'save',side,playerId});
  const match={engine:'4',homeLineup:base,awayLineup:base,kicks:[4,3],events:[save(0),save(0),save(1),
    {...save(0),kind:'shot'},save(1,base.ids[2]),save(2)]};
  const legacy={engine:'1',homeLineup:base,awayLineup:base,events:[save(1),save(1)]};
  const results={match,old:legacy,closed:match,live:match};
  const season={fixtures:[fixture,old,cancelled,recent]};
  assert.deepEqual(playerLeaders(season,results,time+LIVE_MS).saves,[
    {clubId:'away',playerId:goalkeeper,count:4,rank:1},
    {clubId:'home',playerId:goalkeeper,count:1,rank:2},
  ]);
  assert.deepEqual(playerLeaders(season,results,time+LIVE_MS-1).saves,[{clubId:'away',playerId:goalkeeper,count:2,rank:1}]);
});

test('the final closes the season and fixes opening day at the next playable hour',()=>{
  const kickoff=Date.parse('2026-12-08T15:00:00+09:00');
  const fixture={id:'p2m1',kickoff,home:'t0',away:'t1'};
  const season={phase:'playoff',playoff:2,pending:0,byMatch:{p2m1:fixture}};
  const result={home:fixture.home,away:fixture.away,homeGoals:1,awayGoals:0,
    settledAt:{toMillis:()=>kickoff+5000}};
  const firstKickoff=Date.parse('2026-12-08T16:00:00+09:00');
  assert.equal(seasonCompletedAt(season,result),kickoff+LIVE_MS);
  assert.equal(nextSeasonOpening(season,result),firstKickoff);
  const finished={...season,phase:'finished'};
  const settledAt=Date.parse('2026-12-08T15:11:20+09:00');
  const saved={...result,settledAt:{toMillis:()=>settledAt}};
  assert.equal(seasonCompletedAt(finished,saved),settledAt);
  assert.equal(nextSeasonOpening(finished,saved),firstKickoff);
  const overnight=Date.parse('2026-12-08T22:00:00+09:00');
  assert.equal(nextSeasonOpening({...season,byMatch:{p2m1:{...fixture,kickoff:overnight}}},result),
    Date.parse('2026-12-09T08:00:00+09:00'));
  assert.equal(nextSeasonOpening({...season,pending:1},result),null);
  assert.equal(nextSeasonOpening({...season,closedAt:kickoff+LIVE_MS},result),null);
  assert.equal(nextSeasonOpening(season,{...result,homeGoals:0}),null);
  assert.equal(nextSeasonOpening(season,null),null);
  const morning=Date.parse('2026-12-10T08:00:00+09:00');
  const earlyFinal={...season,byMatch:{p2m1:{...fixture,kickoff:morning}}};
  const earlyResult={...result,settledAt:{toMillis:()=>morning+2000}};
  assert.equal(nextSeasonOpening(earlyFinal,earlyResult),Date.parse('2026-12-10T09:00:00+09:00'));
  assert.equal(nextSeasonOpening(earlyFinal,{...earlyResult,broadcastAt:morning+8*60*1000}),
    Date.parse('2026-12-10T09:00:00+09:00'));
});

test('championship counts use club IDs and only complete seasons',()=>{
  const kickoff=Date.parse('2026-12-10T08:00:00+09:00');
  const final={id:'p2m1',kickoff,home:'old-name-club-id',away:'runner-up'};
  const season={format:3,phase:'playoff',pending:0,byMatch:{p2m1:final},teams:[{id:final.home,name:'새 구단명'}]};
  const results={p2m1:{...final,homeGoals:2,awayGoals:1}};
  const complete=kickoff+LIVE_MS;
  assert.deepEqual(seasonTitleWinners(season,results,complete-1),[]);
  const previous={...season,closedAt:complete,champion:final.home,teams:[{id:final.home,name:'이전 구단명'}]};
  const counts=addSeasonTitles({},seasonTitleWinners(previous,{},complete));
  addSeasonTitles(counts,seasonTitleWinners(season,results,complete));
  addSeasonTitles(counts,seasonTitleWinners({...previous,earlyClose:true},{},complete));
  assert.deepEqual(counts,{[final.home]:2});
});

test('automatic selection ranks owned players by position for every formation',()=>{
  const owned = data.map(card=>card.id);
  for (const formation of Object.keys(FORMATIONS)) {
    const lineup=autoLineup({...base,formation},owned,cards);
    assert(validateLineup(lineup,owned,cards));
    for (const position of ['GK','DF','MF','FW']) {
      const selected = lineup.ids.map(id=>cards.get(id)).filter(p=>p.position===position).map(p=>p.overall).sort((a,b)=>b-a);
      assert.deepEqual(selected,data.filter(p=>p.position===position).map(p=>p.overall).sort((a,b)=>b-a).slice(0,selected.length));
    }
    assert.deepEqual(autoLineup(lineup,owned,cards),lineup);
  }
  const insufficient = starter.filter(id=>cards.get(id).position!=='GK');
  assert.equal(autoLineup(base,insufficient,cards).ids[0],null);
});

test('the five seasons use 98 real clubs with twenty unique cards in the agreed positions',()=>{
  assert.equal(dataset.clubs.length,98);
  assert.equal(data.length,1960);
  assert.equal(new Set(data.map(card=>card.id)).size,data.length);
  const qids=data.map(card=>card.sourceQid).filter(Boolean);
  assert.equal(new Set(qids).size,qids.length);
  assert(data.every(card=>/[가-힣]/.test(card.nameKo)));
  for (const [league,total] of Object.entries({'ENG-PL':400,'DEU-BL':360,'ITA-SA':400,'FRA-L1':400,'ESP-LL':400})) {
    assert.equal(data.filter(card=>card.league===league).length,total);
  }
  for (const club of dataset.clubs) {
    const squad=data.filter(card=>card.clubId===club.id);
    assert.equal(squad.length,20,club.name);
    const starters=squad.filter(card=>card.squadRole==='starter');
    assert.equal(starters.length,11,club.name);
    for (const [pos,count] of Object.entries({GK:1,DF:4,MF:4,FW:2})) {
      assert.equal(starters.filter(card=>card.position===pos).length,count,club.name);
    }
    assert.equal(squad.filter(card=>card.position==='GK').length,2,club.name);
  }
});

test('expanded seasons have separate sets of 20 cards per club and join draws only after activation',()=>{
  const next=cardSeasons.find(season=>season.season==='2011-12');
  const latest=cardSeasons.find(season=>season.season==='2012-13');
  assert.equal(catalog.cards.length,17640);
  assert.equal(new Set(catalog.cards.map(card=>card.id)).size,catalog.cards.length);
  assert.equal(new Set(catalog.clubs.map(club=>club.id)).size,catalog.clubs.length);
  for (const season of cardSeasons.slice(1)) {
    assert.equal(season.clubs.length,98);
    assert.equal(season.cards.length,1960);
    const identities=season.cards.map(card=>card.sourceQid).filter(Boolean);
    assert.equal(new Set(identities).size,identities.length);
    assert(season.cards.every(card=>cardSeason(card)===season.season && /[가-힣]/.test(card.nameKo) && !/[a-z]/i.test(card.nameKo)));
    for (const [league,count] of Object.entries({'ENG-PL':20,'DEU-BL':18,'ITA-SA':20,'FRA-L1':20,'ESP-LL':20})) {
      assert.equal(season.clubs.filter(club=>club.league===league).length,count,league);
    }
    for (const club of season.clubs) {
      const squad=season.cards.filter(card=>card.clubId===club.id && card.league===club.league);
      assert.equal(squad.length,20,club.name);
      const starters=squad.filter(card=>card.squadRole==='starter');
      assert.equal(starters.length,11,club.name);
      if(season.season<='2012-13')assert.deepEqual(['GK','DF','MF','FW'].map(position=>starters.filter(card=>card.position===position).length),[1,4,4,2],club.name);
      else assert.ok(['GK','DF','MF','FW'].every(position=>starters.some(card=>card.position===position)),club.name);
      assert.equal(squad.filter(card=>card.position==='GK').length,2,club.name);
    }
  }
  const previousPark=data.find(card=>card.nameKo==='박지성');
  const nextPark=next.cards.find(card=>card.sourceQid===previousPark.sourceQid);
  assert.equal(nextPark.nameKo,'박지성');
  assert.equal(next.clubs.find(club=>club.id===nextPark.clubId).nameKo,'맨체스터 유나이티드');
  assert.equal(next.clubs.find(club=>club.id===next.cards.find(card=>card.sourceQid==='Q1936').clubId).nameKo,'라치오');
  const latestPark=latest.cards.find(card=>card.sourceQid===previousPark.sourceQid);
  assert.equal(latest.clubs.find(club=>club.id===latestPark.clubId).nameKo,'퀸즈 파크 레인저스');
  assert.equal(latest.clubs.find(club=>club.id===latest.cards.find(card=>card.sourceQid==='Q129700').clubId).nameKo,'맨체스터 시티');
  assert.equal(latest.cards.filter(card=>card.nameKo==='안드레 쉬를레').length,1);
  assert.deepEqual(applyPack([previousPark.id,nextPark.id],[latestPark.id]),
    {owned:[previousPark.id,nextPark.id,latestPark.id],duplicates:0});
  assert.equal(availableCards().length,1960);
  const prior=availableCards({cardSeasons:['2010-11','2011-12']});
  assert.equal(prior.length,3920);
  assert.equal(prior.some(card=>cardSeason(card)===latest.season),false);
  const enabled=availableCards({cardSeasons:['2010-11','2011-12','2012-13']});
  assert.equal(enabled.length,5880);
  assert(packFor(enabled,()=>.999,'GK').every(id=>latest.cards.some(card=>card.id===id && card.position==='GK')));
});

test('2018-19 카드 활성화 전후 명단과 모든 포지션별 등급 추첨',()=>{
  const years=cardSeasons.map(d=>d.season);
  const prev=availableCards({cardSeasons:years.slice(0,-1)});
  const all=availableCards({cardSeasons:years});
  assert.equal(prev.length,15680);
  assert.ok(prev.every((c,i)=>c===all[i]));
  for(const pos of ['','GK','DF','MF','FW']){
    for(const [tier,roll] of [['SS',0],['S',.01],['A',.05],['B',.2],['C',.6]]){
      let i=0;
      const ids=packFor(all,()=>i++%2?.999999:roll,pos);
      for(const id of ids){
        const card=all.find(c=>c.id===id);
        assert.equal(card.season,'2018-19');
        assert.equal(card.tier,tier);
        if(pos)assert.equal(card.position,pos);
      }
    }
  }
});

test('한국 선수 51장만 S급으로 올리고 이전 경기와 성장 원본을 보존한다',()=>{
  const cards=new Map(catalog.cards.map(c=>[c.id,c]));
  const old=fixtureCards(cards,KOREA_RATINGS_AT-1),current=fixtureCards(cards,KOREA_RATINGS_AT);
  const korea=catalog.cards.filter(c=>c.scouting?.country==='KR');
  assert.equal(korea.length,51);
  assert.equal(new Set(korea.map(c=>c.nameKo)).size,15);
  assert.equal(korea.filter(c=>c.overall>=90).length,12);
  for(const card of catalog.cards){
    const prior=old.get(card.id);
    if(card.ssBefore||card.gradeBefore){assert.deepEqual(prior.attributes,card.previousRatings?.attributes||(card.ssBefore||card.gradeBefore).attributes);continue;}
    if(card.scouting?.country!=='KR'){assert.equal(prior,card);continue;}
    assert.equal(current.get(card.id),card);
    assert.equal(card.tier,'S');
    assert.ok(card.scouting.trait&&card.overall>prior.overall&&card.overall>=85&&card.overall<=94);
    for(const [key,v] of Object.entries(card.attributes))assert.ok(Number.isInteger(v)&&v>=prior.attributes[key]&&v<=20);
    const weights=Object.entries(catalog.overallProfileWeights[card.profile]||catalog.overallWeights[card.position]);
    assert.equal(Math.round(5*weights.reduce((n,[k,w])=>n+w*card.attributes[k],0)/weights.reduce((n,[,w])=>n+w,0)),card.overall);
  }
});

test('한국 카드 업데이트 시각 경계에서 경기 엔진과 강화 상한을 보존한다',()=>{
  const deck=new Map(catalog.cards.map(c=>[c.id,c]));
  const son=deck.get('euro-2017-18-q439722');
  const gains={legacyLevel:0,upgradeGains:{finishing:2,passing:1}};
  const trained=improveCard(son,{finishing:1},catalog.overallWeights,catalog.overallProfileWeights,gains);
  assert.equal(trained.attributes.finishing,20);
  assert.equal(trained.upgradeGains.finishing,2);
  assert.equal(son.attributes.finishing,19);
  const home={...base,ids:base.ids.with(9,son.id)};
  const old=new Map(deck).set(son.id,{...son,...son.previousRatings});
  const play=(cards,kickoff)=>simulateMatch({id:'s3',engine:'5',seed:11,movementVersion:2,tacticalVersion:2},
    {id:'m1',kickoff,home:'a',away:'b'},home,base,cards).moves;
  assert.equal(play(deck,KOREA_RATINGS_AT-1),play(old,KOREA_RATINGS_AT));
  assert.notEqual(play(deck,KOREA_RATINGS_AT),play(old,KOREA_RATINGS_AT));
});

test('Park’s Manchester United cards have S-tier pressing ratings',()=>{
  const [prior,later,qpr]=catalog.cards.filter(card=>card.sourceQid==='Q50603');
  for (const [card,overall] of [[prior,94],[later,93]]) {
    assert.equal(card.tier,'S');
    assert.equal(card.profile,'pressingMid');
    assert.equal(card.overall,overall);
    assert.equal(card.attributes.workRate,20);
    assert.equal(card.attributes.stamina,20);
    assert.equal(card.attributes.positioning,19);
    assert.equal(card.attributes.tackling,19);
    const weights=Object.entries(catalog.overallProfileWeights[card.profile]);
    assert.equal(card.overall,Math.round(5*weights.reduce((sum,[key,weight])=>sum+card.attributes[key]*weight,0) /
      weights.reduce((sum,[,weight])=>sum+weight,0)));
  }
  assert.equal(cardSeason(qpr),'2012-13');
  assert.equal(qpr.tier,'S');
  assert.equal(qpr.legacyTier,'A');
  assert.equal(qpr.overall,90);
});

test('manual starter swaps preserve the seats and auto selection keeps locked players',()=>{
  const lineup={...base,roles:Array(11).fill('기본').with(1,'수비 대기')};
  const modified=swapStarters(lineup,1,6,cards);
  assert.equal(modified.ids[1],base.ids[6]);
  assert.equal(modified.ids[6],base.ids[1]);
  assert.equal(modified.roles,lineup.roles);
  assert.equal(swapStarters(lineup,0,1,cards),null);
  const locked=new Set([base.ids[1],base.ids[6]]);
  const owned=data.map(card=>card.id);
  const selected=autoLineup(modified,owned,cards,locked);
  assert.equal(selected.ids[1],base.ids[6]);
  assert.equal(selected.ids[6],base.ids[1]);
  assert(validateLineup(selected,owned,cards));
  assert.deepEqual(autoLineup(modified,owned,cards,new Set(modified.ids)),modified);
});

test('random upgrades only add selected skills and use the same totals in cards and matches',()=>{
  const card=cards.get(base.ids[9]),key=card.id;
  const initial={remaining:24,level:2,failures:0};
  const saved=rebalanceUpgrade(card,initial,{},'club/'+key);
  assert.deepEqual(saved,rebalanceUpgrade(card,initial,{},'club/'+key));
  assert.equal(saved.level,2);
  assert.equal(saved.legacyLevel,0);
  assert.equal(Object.values(saved.upgradeGains).reduce((n,value)=>n+value,0),6);
  const first=cardEnhancement(saved), wallet={...blankWallet(),balance:90,players:{[key]:saved}};
  const weights=dataset.overallWeights,profileWeights=dataset.overallProfileWeights;
  const result=applyEconomyRequest({request:{kind:'upgrade',key,id:'test',amount:2,confirmed:false},
    club:{owned:[key]},wallet,cards,now:time,random:()=>0,protectedIds:[],weights,profileWeights,randomUpgrade:true});
  const raised=cardEnhancement(wallet.players[key]), display=improveCard(card,{},weights,profileWeights,raised);
  assert.equal(wallet.balance,60);
  assert.equal(result.skills.length,3);
  assert.equal(new Set(result.skills).size,3);
  assert.equal(result.beforeOverall,improveCard(card,{},weights,profileWeights,first).overall);
  assert.equal(result.afterOverall,display.overall);
  assert.deepEqual(display.attributes,boostedCards(cards,[{}],{[key]:raised}).get(key).attributes);
  assert.equal(boostedCards(cards,{}, {[key]:2}).get(key).attributes.passing,Math.min(20,card.attributes.passing+2));
  for(const [skill,value] of Object.entries(raised.upgradeGains))
    assert.equal(value,(first.upgradeGains[skill]||0)+Number(result.skills.includes(skill)));
});

test('stepped upgrades grant 3 to 7 skills and add old shortfalls without replacing earned gains',()=>{
  const card=cards.get(base.ids[9]),key=card.id,seed='club/'+key;
  const weights=dataset.overallWeights,profileWeights=dataset.overallProfileWeights;
  const total=state=>Object.values(state.upgradeGains).reduce((sum,value)=>sum+value,0);
  const wallet={...blankWallet(),balance:200};
  const tryUpgrade=(player,level,growth={})=>applyEconomyRequest({
    request:{kind:'upgrade',key,id:'step-'+level,amount:level,confirmed:false},club:{owned:[key]},
    wallet,cards:new Map([[key,player]]),now:time,random:()=>0,protectedIds:[],growth,weights,profileWeights,
    randomUpgrade:true,steppedUpgrade:true,
  });
  const cumulative=[3,7,12,18,25];
  for(let level=0;level<5;level++){
    const prior=wallet.players[key]?.upgradeGains||{};
    const result=tryUpgrade(card,level);
    assert.equal(new Set(result.skills).size,UPGRADE_SKILLS[level]);
    assert.equal(total(wallet.players[key]),cumulative[level]);
    for(const skill of result.skills)assert.equal(wallet.players[key].upgradeGains[skill],(prior[skill]||0)+1);
  }
  assert.equal(wallet.balance,28);
  for(let level=1;level<=5;level++){
    const old=rebalanceUpgrade(card,{remaining:24,level,failures:1},{},seed);
    const upgraded=topUpUpgrade(card,old,{},seed);
    assert.equal(total(upgraded),cumulative[level-1]);
    assert.equal(upgraded.level,level);
    assert.equal(upgraded.failures,1);
    assert.equal(upgraded.remaining,24);
    for(const [name,gain] of Object.entries(old.upgradeGains))assert.ok(upgraded.upgradeGains[name]>=gain);
    assert.strictEqual(topUpUpgrade(card,upgraded,{},seed),upgraded);
  }
  const capped={...card,attributes:{...Object.fromEntries(Object.keys(card.attributes).map(name=>[name,20])),passing:19,stamina:18}};
  wallet.balance=100;
  wallet.players[key]={level:4,remaining:24,failures:0,legacyLevel:0,upgradeGains:{}};
  const nearCap=tryUpgrade(capped,4,{passing:1});
  assert.deepEqual(nearCap.skills,['stamina']);
  assert.equal(nearCap.afterOverall,improveCard(capped,{passing:1},weights,profileWeights,cardEnhancement(wallet.players[key])).overall);
});

test('training benefits are capped, kickoff-bound, and separate for opposing copies of one card',()=>{
  const card=cards.get(base.ids[9]);
  const skill='finishing';
  assert.deepEqual(growthAt({[skill]:[time-1,time,time+1]},time),{[skill]:1});
  const boosted=improveCard(card,{[skill]:3},dataset.overallWeights,dataset.overallProfileWeights);
  assert.equal(boosted.attributes[skill],Math.min(20,card.attributes[skill]+3));
  assert.equal(discountFor(['head','FW','DF'],'FW'),25);
  assert.equal(trainingEnds({started:time,discount:25}),time+10.5*DAY_MS);
  const matchSeason={...makeSeason(1,teams.slice(0,2),time,time),engine:'4'};
  const match=matchSeason.fixtures[0];
  const result=simulateMatch(matchSeason,match,base,base,cards,[{[card.id]:{[skill]:3}},{}]);
  assert.deepEqual(result.growth,[{[card.id]:{[skill]:3}},{}]);
  assert.equal(match.home===match.away,false);
  assert.doesNotThrow(()=>buildScene(result,cards));
});

test('contract quotes enforce tier costs and protected cards, and replace expired players',()=>{
  const club={owned:starter,contracts:{[base.ids[0]]:time}};
  const extra=starter.filter(id=>!base.ids.includes(id));
  const prepared={club,id:base.ids[0],materials:extra.slice(0,2),cards,protectedIds:base.ids,effectiveAt:time-90*DAY_MS,now:time};
  assert.deepEqual(quoteRenewal(prepared),{cost:2,points:2,expires:time+30*DAY_MS});
  assert.throws(()=>quoteRenewal({...prepared,materials:[base.ids[2],extra[0]]}));
  const baseline={...prepared, effectiveAt:time-DAY_MS};
  const next=contractLineup(club,base,cards,baseline.effectiveAt,time);
  assert.notEqual(next.ids[0],base.ids[0]);
  assert.deepEqual(next.ids.slice(1),base.ids.slice(1));
});

test('new regular schedules respect kickoff hours and home/away caps at every roster size',()=>{
  const opening=Date.parse('2026-12-07T08:00:00+09:00');
  const member=at=>({at:{toMillis:()=>at}});
  assert.equal(nextOnlineSlot(opening-1),opening);
  assert.equal(nextOnlineSlot(Date.parse('2026-12-07T22:00:00+09:00')),opening+86400000);
  assert.equal(regularSlot(newOnlineSeason(2,opening-1,opening),{a:member(opening-5),b:member(opening)}),opening+3600000);
  for (const [number,perVenue] of [[1,2],[2,1]]) for (let count=2;count<=10;count++) {
    const members=Object.fromEntries(Array.from({length:count},(_,i)=>['t'+i,member(opening-1)]));
    let season=newOnlineSeason(number,opening-1,opening);
    for (let index=0;index<40 && !season.regularEnd;index++) {
      const plan=planRegularRound(season,members);
      assert(plan,'The remaining matches are schedulable');
      const participants=plan.roundFixtures.flatMap(game=>[game.home,game.away]);
      assert.equal(new Set(participants).size,participants.length);
      season={...season,...plan};
    }
    assert(season.regularEnd);
    assert.equal(season.fixtures.length,count*(count-1)*perVenue);
    assert.equal(season.requiredPlayed,season.fixtures.length);
    assert(Object.values(season.counts).every(([home,away])=>home===perVenue*(count-1) && away===perVenue*(count-1)));
    for (const home of Object.keys(members)) {
      for (const away of Object.keys(members).filter(id=>id!==home)) assert.equal(season.pairCounts[home][away],perVenue);
    }
  }
});

test('two new clubs can join eight founders in the next open round',()=>{
  const opening=Date.parse('2026-12-15T08:00:00+09:00');
  const roster=Object.fromEntries(Array.from({length:10},(_,i)=>['t'+i,{at:{toMillis:()=>opening+(i<8?-1:1)}}]));
  let season=newOnlineSeason(4,opening-1,opening);
  season={...season,...planRegularRound(season,roster)};
  assert.equal(season.founders.length,8);
  const round=planRegularRound(season,roster);
  assert.equal(round.activeIds.length,10);
  assert.equal(round.roundFixtures.length,5);
  assert.equal(round.roundFixtures[0].kickoff,opening+3600000);
});

test('전체 일정 미리보기는 실제 라운드와 일치하고 확정 경기나 정산 상태를 변경하지 않는다',()=>{
  const opening=Date.parse('2026-12-13T21:00:00+09:00');
  const roster=count=>Object.fromEntries(teams.slice(0,count).map(team=>[team.id,{at:{toMillis:()=>opening-3600000}}]));
  for (const count of [7,8]) {
    const members=roster(count);
    const initial=newOnlineSeason(2,opening-3600000,opening);
    const preview=previewRegularSchedule(initial,members);
    assert.equal(preview.fixtures.length,count*(count-1));
    assert.equal(preview.fixtures.filter(f=>f.home===teams[0].id).length,count-1);
    assert.equal(preview.fixtures.filter(f=>f.away===teams[0].id).length,count-1);
    assert.equal(preview.byeSlots.length,count===7?14:0);
    const dates=[...new Set(preview.fixtures.map(f=>f.kickoff))];
    assert.equal(dates[0],opening);
    assert.equal(dates[2],Date.parse('2026-12-14T08:00:00+09:00'));
    const round=planRegularRound(initial,members);
    assert.deepEqual(preview.next,round);
    assert.deepEqual(previewRegularSchedule({...initial,...round},members).fixtures,preview.fixtures.slice(round.roundFixtures.length));
    assert.deepEqual(initial.fixtures,[]);
    assert.deepEqual(initial.byMatch,{});
    assert.equal(initial.pending,0);
    assert.equal(previewRegularSchedule({...initial,openingDrawAt:opening-1800000},members),null);
    assert.equal(previewRegularSchedule({...initial,phase:'playoff'},members),null);
  }
  const season=newOnlineSeason(2,opening-3600000,opening);
  const regular=roster(2);
  const first=planRegularRound(season,regular);
  const live={...season,...first};
  const late={...regular,t2:{at:{toMillis:()=>live.nextAt-1}}};
  assert.ok(previewRegularSchedule(live,late).next.roundFixtures.some(f=>f.home==='t2' || f.away==='t2'));
  assert.deepEqual(live.fixtures,first.roundFixtures);
});

test('late joining teams can reach the playoffs with fewer regular games',()=>{
  const opening=Date.parse('2026-12-07T08:00:00+09:00');
  const member=at=>({at:{toMillis:()=>at}});
  const roster={t0:member(opening-1),t1:member(opening-1)};
  let season=newOnlineSeason(2,opening-1,opening);
  season={...season,...planRegularRound(season,roster)};
  const late={...roster,t2:member(season.nextAt-1)};
  const next=planRegularRound(season,late);
  assert(next.roundFixtures.some(game=>game.home==='t2' || game.away==='t2'));
  season={...season,...next,...planRegularRound({...season,...next},late),pending:0};
  assert.equal(season.requiredPlayed,2);
  assert.equal(season.pairCounts.t0.t1,1);
  assert.equal(season.pairCounts.t1.t0,1);
  assert.equal(season.counts.t2.reduce((sum,count)=>sum+count,0),1);
  const finalTeams=teams.slice(0,4);
  const results=Object.fromEntries(season.fixtures.map(f=>[f.id,{...f,homeGoals:0,awayGoals:0}]));
  const playoff=advancePlayoff(season,finalTeams,results,season.regularEnd);
  assert.equal(playoff.seeds.at(-1),'t3');
  assert.equal(playoff.roundFixtures.length,2);
  assert(playoff.roundFixtures.every(f=>f.kickoff>season.regularEnd));
});

test('playoff brackets produce a single champion and n-1 matches for 2–10 seeds',()=>{
  for (let count=2;count<=10;count++) {
    const seeds=Array.from({length:count},(_,i)=>'t'+i);
    const results={};
    const rounds=bracketRounds(seeds,results);
    assert.equal(rounds[0].games.filter(game=>game.bye).length,rounds[0].level-count);
    for (const {level} of rounds) {
      for (const game of bracketRounds(seeds,results).find(round=>round.level===level).games) {
        if (!game.bye) results[game.id]=playoffResult({home:game.home,away:game.away,homeGoals:0,awayGoals:0,
          homeLineup:base,awayLineup:base},{id:game.id,kickoff:time,playoff:level});
      }
    }
    assert.equal(Object.keys(results).length,count-1);
    const final=bracketRounds(seeds,results).at(-1).games[0];
    assert.equal(final.winner,matchWinner(results.p2m1));
    assert(seeds.includes(final.winner));
  }
});

test('each scene shot and save touches the player named by the official event',()=>{
  const season={...makeSeason(1,teams,time),engine:'1'};
  const result=simulateMatch(season,season.fixtures[0],base,base,cards);
  const scene=buildScene(result);
  assert.deepEqual(scene,buildScene(result));
  assert.equal(scene.ids.length,22);
  for (const call of scene.calls) {
    if (call.kind==='goal') continue;
    const state=sceneAt(scene,call.at);
    const position=state.players[call.actor];
    assert(Math.hypot(state.ball[0]-position[0],state.ball[1]-position[1])<.03);
    assert.equal(state.call.kind,call.kind);
  }
  for (const event of result.events.filter(event=>['goal','save'].includes(event.kind))) {
    const call=sceneAt(scene,event.at).call;
    assert.equal(call.kind,event.kind);
    assert.equal(scene.ids[call.actor],event.playerId);
    assert.equal(call.actor<11 ? 0 : 1,event.kind==='save' ? 1-event.side : event.side);
  }
});

test('tactical matches reproduce actions, move supporting players and keep goals in sync',()=>{
  const season={...makeSeason(1,teams,time),engine:'3'};
  const home={...base,tactic:'역습'};
  const away={...base,tactic:'점유'};
  const kinds=new Set();
  for (let i=0;i<8;i++) {
    const fixture={...season.fixtures[0],id:'tactics-'+i};
    const result=simulateMatch(season,fixture,home,away,cards);
    assert.deepEqual(result,simulateMatch(season,fixture,home,away,cards));
    assert.equal(result.engine,'3');
    assert(result.moves.length<8192);
    const scene=buildScene(result,cards);
    assert.deepEqual(scene,buildScene(result,cards));
    for (const call of scene.calls) kinds.add(call.kind);
    const moved=scene.frames.slice(1).some(frame=>frame.players.filter((point,index)=>index!==frame.owner &&
      Math.hypot(point[0]-scene.frames[0].players[index][0],point[1]-scene.frames[0].players[index][1])>.09).length>=8);
    assert(moved);
    assert(scene.frames.every(frame=>frame.players.every(point=>point.every(n=>n>=0 && n<=1))));
    assert.deepEqual(scoreAt(result,MATCH_SECONDS),[result.homeGoals,result.awayGoals]);
    for (const event of result.events.filter(event=>['goal','save'].includes(event.kind))) {
      const sample=sceneAt(scene,event.at);
      assert.equal(sample.call.kind,event.kind);
      assert.equal(scene.ids[sample.call.actor],event.playerId);
      if (event.kind==='goal') assert([0,1].includes(sample.ball[0]));
      else assert(Math.hypot(sample.ball[0]-sample.players[sample.call.actor][0],sample.ball[1]-sample.players[sample.call.actor][1])<.02);
    }
  }
  for (const kind of ['pass','through','switch','cross','carry','tackle','intercept','shot','save','goal']) assert(kinds.has(kind),kind);
});

test('passing styles, defensive lines and off-ball routes change independently',()=>{
  const season={...makeSeason(1,teams,time),engine:'3'};
  const fixture=season.fixtures[0];
  const tiki={...base,tactic:'점유',mentality:'수비적'};
  const direct={...base,tactic:'다이렉트',mentality:'공격적'};
  assert(validateLineup(direct,starter,cards));
  assert(!validateLineup({...direct,mentality:'압박만'},starter,cards));
  assert.equal(editFormation(direct,'4-3-3',starter,cards).mentality,'공격적');
  assert.equal(autoLineup(tiki,starter,cards).tactic,'점유');

  function averagePassLength(result) {
    let last=[500,500];
    const distances=[];
    for (const record of result.moves.split(';')) {
      const [,kind,actor,,x,y]=record.split(',').map(Number);
      if (actor<11 && [1,2,3,4].includes(kind)) distances.push(Math.hypot(x-last[0],y-last[1]));
      last=[x,y];
    }
    assert(distances.length>10);
    return distances.reduce((a,b)=>a+b)/distances.length;
  }

  const short=simulateMatch(season,fixture,{...tiki,mentality:'균형'},base,cards);
  const long=simulateMatch(season,fixture,{...direct,mentality:'균형'},base,cards);
  assert(averagePassLength(long)>averagePassLength(short)*1.45);
  const centered=buildScene(short,cards);
  const attack=buildScene({...short,homeLineup:{...short.homeLineup,mentality:'공격적'}},cards);
  const defense=buildScene({...short,homeLineup:{...short.homeLineup,mentality:'수비적'}},cards);
  const averageBackLine=scene=>scene.frames.reduce((total,frame)=>total+(frame.players[2][0]+frame.players[3][0])/2,0)/scene.frames.length;
  assert(averageBackLine(attack)>averageBackLine(defense)+.07);
  assert(centered.frames.some((middle,index)=>{
    if (index%2!==1) return false;
    const [start,end]=[centered.frames[index-1],centered.frames[index+1]];
    const fraction=(middle.at-start.at)/(end.at-start.at);
    return middle.players.filter(([x,y],player)=>{
      const [a,b]=start.players[player];
      const [c,d]=end.players[player];
      return Math.hypot(x-(a+(c-a)*fraction),y-(b+(d-b)*fraction))>.004;
    }).length>=4;
  }));
  const legacy=simulateMatch({...season,engine:'2'},fixture,base,base,cards);
  assert.equal(legacy.engine,'2');
  assert.equal(buildScene(legacy,cards).frames.length,legacy.moves.split(';').length+1);
});

test('nine presets support a limited asymmetric layout, retain valid roles, and still auto-select starters',()=>{
  assert.equal(Object.keys(FORMATIONS).length,9);
  for (const [formation,cells] of Object.entries(FORMATIONS)) {
    const original=editFormation(base,formation,starter,cards);
    assert(validateLineup(original,starter,cards));
    assert.deepEqual(legalCells(original,0),[35]);
    const index=cells.findIndex((cell,index)=>index>0 && legalCells(original,index).length>1);
    const moved=moveLineupSlot(original,index,legalCells(original,index).find(cell=>cell!==cells[index]));
    assert(validateLineup(moved,starter,cards));
    assert.deepEqual(autoLineup(moved,starter,cards).cells,moved.cells);
    assert.equal(moveLineupSlot(moved,index,35),null);
  }
  const roles=Array(11).fill('기본');
  roles[1]='오버래핑';
  const moved=moveLineupSlot({...base,roles},1,21);
  assert.equal(moved.roles[1],'오버래핑');
  assert.equal(lineupSlots(moved)[1].pos,'MF');
  assert.equal(lineupSlots(moved)[4].pos,'DF');
  assert.equal(moveLineupSlot(moved,1,14),null);
  assert.equal(moveLineupSlot(moved,2,21),null);
  assert(!validateLineup({...moved,roles:roles.with(0,'수비 대기')},starter,cards));
  assert(!validateLineup({...moved,cells:moved.cells.with(0,27)},starter,cards));
  assert(!validateLineup({...moved,instructions:{tempo:'최대'}},starter,cards));
  assert.deepEqual(autoLineup(moved,starter,cards).roles,moved.roles);
  assert.equal(editFormation(moved,'4-3-3',starter,cards).cells,undefined);
});

test('Firestore placement patterns match the allowed cells for every preset',()=>{
  const rules=readFileSync(new URL('../firestore.rules',import.meta.url),'utf8');
  const patterns=Object.fromEntries([...rules.matchAll(/formation=='([^']+)' \? '(35,[^']+)'/g)].map(([,name,pattern])=>[name,new RegExp('^'+pattern+'$')]));
  for (const [name,cells] of Object.entries(FORMATIONS)) {
    assert(patterns[name]);
    for (const [index,origin] of cells.entries()) {
      for (let candidate=0;candidate<=35;candidate++) {
        assert.equal(patterns[name].test(cells.with(index,candidate).join(',')),nearbyCells(origin).includes(candidate));
      }
    }
  }
});

test('team instructions and individual roles change a repeatable match at the chosen moments',()=>{
  const season=makeSeason(1,teams,time);
  const fixture=season.fixtures[0];
  const match=simulateMatch(season,fixture,base,base,cards);
  assert.equal(match.engine,ENGINE_VERSION);
  // The home team attacks down the left, loses possession, and then recovers it.
  const moves='56,1,5,6,594,230;112,1,6,5,661,175;168,5,5,16,659,184;224,0,16,16,635,204;280,5,16,5,603,246';
  function scene(instructions={},roles) {
    const homeLineup=roles ? {...base,instructions,roles} : {...base,instructions};
    return buildScene({...match,moves,homeLineup},cards);
  }
  const normal=scene();
  const high=scene({pressure:'전방',transition:'즉시 압박'});
  const low=scene({pressure:'우리 진영',transition:'대형 복귀'});
  const attackingWidth=(scene)=>sceneAt(scene,112).players.slice(1,11).reduce((sum,p)=>sum+Math.abs(p[1]-.5),0);
  assert(attackingWidth(scene({width:'넓게'}))>attackingWidth(scene({width:'좁게'}))+.30);
  const pressure=(scene)=>{
    const frame=sceneAt(scene,168);
    return frame.players.slice(1,11).map(p=>Math.hypot(p[0]-frame.ball[0],p[1]-frame.ball[1])).sort((a,b)=>a-b).slice(0,3).reduce((a,b)=>a+b,0);
  };
  assert(pressure(high)<pressure(low)-.06);
  assert(pressure(scene({pressure:'전방'}))<pressure(scene({pressure:'우리 진영'})));
  const roles=Array(11).fill('기본').with(1,'오버래핑').with(4,'수비 대기');
  const moved=sceneAt(scene({},roles),112);
  assert(moved.players[1][0]>sceneAt(normal,112).players[1][0]+.13);
  assert(moved.players[4][0]<sceneAt(normal,112).players[4][0]);
  const fastest=simulateMatch(season,fixture,{...base,instructions:{tempo:'빠르게'}},base,cards);
  const slowest=simulateMatch(season,fixture,{...base,instructions:{tempo:'느리게'}},base,cards);
  assert(Number(fastest.moves.split(',')[0])+16===Number(slowest.moves.split(',')[0]));
  assert(fastest.moves.split(';').length>slowest.moves.split(';').length);
});

test('corner routines separate goal kicks, short delivery and both sides of the goal',()=>{
  const season=makeSeason(1,teams,time);
  const summaries={};
  const visited=new Set();
  for (const corner of ['짧게','가까운 골대','먼 골대']) {
    const lineup={...base,instructions:{corner}};
    const deliveries=[];
    for (let seed=0;seed<12;seed++) {
      const fixture={...season.fixtures[0],id:'corner-'+seed};
      const result=simulateMatch(season,fixture,lineup,lineup,cards);
      const scene=buildScene(result,cards);
      assert(result.moves.length<8192);
      assert.deepEqual(scoreAt(result,MATCH_SECONDS),[result.homeGoals,result.awayGoals]);
      const plays=result.moves.split(';').map(row=>row.split(',').map(Number));
      for (let index=1;index<plays.length-2;index++) {
        const [at,kind,,keeper,,y]=plays[index];
        if (kind===9) assert.equal(plays[index+1][1],15);
        if (kind!==11) continue;
        const [setupTime,setup]=plays[index+1];
        const [kickTime,kick,,,,deliveryY]=plays[index+2];
        assert.equal(setup,12);
        assert([13,14].includes(kick));
        const contact=sceneAt(scene,Math.floor((plays[index-1][0]+at)/2));
        assert(Math.hypot(contact.players[keeper][0]-contact.ball[0],contact.players[keeper][1]-contact.ball[1])<.02);
        assert.equal(sceneAt(scene,setupTime).call.kind,'corner');
        if (kick===14) assert.equal(sceneAt(scene,kickTime).call.kind,'cornerClear');
        else deliveries.push(y<500 ? deliveryY : 1000-deliveryY);
        visited.add(y<500?'left':'right');
      }
    }
    assert(deliveries.length>4);
    summaries[corner]=deliveries.reduce((a,b)=>a+b,0)/deliveries.length;
  }
  assert.deepEqual([...visited].sort(),['left','right']);
  assert(summaries['짧게']<summaries['가까운 골대']-100);
  assert(summaries['가까운 골대']<summaries['먼 골대']-100);
});

test('a carried submission starts at the forward-only activation time',()=>{
  const entry={at:time-1000,lineup:{...base,tactic:'역습'}};
  const season={lineupEffectiveAt:time,carriedLineups:{local:entry}};
  assert.equal(carriedLineup(season,'local',time-1),undefined);
  assert.deepEqual(carriedLineup(season,'local',time),entry);
  assert.deepEqual(lineupPolicy(season,time-1),{});
  assert.deepEqual(lineupPolicy(season,time),{lineupPolicy:2});
  assert.deepEqual(latestLineup([{at:time,lineup:base}],time,carriedLineup(season,'local',time).lineup),entry.lineup);
});

test('an active season switches engine at kickoff without changing a match already underway or overdue',()=>{
  const legacy={...makeSeason(3,teams,time),engine:'1'};
  const effective={seconds:time/1000,nanoseconds:0};
  const switched={...legacy,engine:ENGINE_VERSION,previousEngine:legacy.engine,engineEffectiveAt:effective};
  const overdue={...legacy.fixtures[0],kickoff:time-1};
  assert.deepEqual(simulateMatch(switched,overdue,base,base,cards),simulateMatch(legacy,overdue,base,base,cards));
  const next={...legacy.fixtures[1],kickoff:time};
  const custom=moveLineupSlot(editFormation(base,'5-4-1',starter,cards),1,21);
  const upgraded=simulateMatch(switched,next,custom,base,cards);
  assert.equal(upgraded.engine,ENGINE_VERSION);
  assert.deepEqual(upgraded.homeLineup,custom);
  assert.equal(fixtureEngine({...switched,engineEffectiveAt:{...effective,nanoseconds:1000}},time),'1');
});

test('15 different C-tier cards cover the starting positions and all formations',()=>{
  assert.equal(new Set(starter).size,15);
  assert(starter.every(id=>cards.get(id).tier==='C'));
  assert.deepEqual(Object.fromEntries(['GK','DF','MF','FW'].map(pos=>[pos,starter.filter(id=>cards.get(id).position===pos).length])),{GK:2,DF:5,MF:5,FW:3});
  for (const formation of Object.keys(FORMATIONS)) {
    const selected=editFormation(base,formation,starter,cards);
    assert(validateLineup(selected,starter,cards));
    assert(selected.ids.every((id,i)=>cards.get(id).position===slots(formation)[i].pos));
  }
  assert(!validateLineup({...base,ids:[base.ids[1],base.ids[1],...base.ids.slice(2)]},starter,cards));
});

test('eight teams have 56 home-away games and 19–22 Seoul kickoff slots',()=>{
  const season=makeSeason(1,teams,time);
  assert.equal(season.fixtures.length,56);
  assert.equal(season.rounds,14);
  const pairs=new Set(season.fixtures.map(f=>f.home+'-'+f.away));
  assert.equal(pairs.size,56);
  for (const game of season.fixtures) {
    assert(pairs.has(game.away+'-'+game.home));
    assert([10,11,12,13].includes(new Date(game.kickoff).getUTCHours()));
  }
  const odd=makeSeason(1,teams.slice(0,5),time);
  assert.equal(odd.fixtures.length,20);
  for (const team of teams.slice(0,5)) {
    assert.equal(odd.fixtures.filter(f=>f.home===team.id || f.away===team.id).length,8);
  }
});

test('a saved lineup at or after kickoff does not change that fixture',()=>{
  const late={...base,tactic:'역습'};
  const saved=[{at:100,lineup:base},{at:200,lineup:late}];
  assert.equal(latestLineup(saved,200,null),base);
  assert.equal(latestLineup(saved,201,null),late);
  assert.equal(latestLineup(saved,100,null),null);
});

test('online rounds use the next evening slot and include a new club from its first eligible round',()=>{
  const start=Date.parse('2026-12-06T20:00:00+09:00');
  const HOUR=3_600_000;
  assert.equal(nextMatchSlot(start-1),start);
  assert.equal(nextMatchSlot(start),start+HOUR);
  assert.equal(roundKickoff(start,3),Date.parse('2026-12-07T19:00:00+09:00'));
  assert.equal(nextMatchSlot(start+2*HOUR),roundKickoff(start,3));
  const season={rolling:true,published:0,rounds:14,firstKickoff:start,rests:[],fixtures:[]};
  const member=at=>({at:{toMillis:()=>at}});
  const roster={a:member(start-2000),b:member(start-1000),new:member(start)};
  const r1=planOnlineRound(season,roster);
  assert.deepEqual(r1.fixtures.flatMap(f=>[f.home,f.away]).sort(),['a','b']);
  assert.equal(r1.rest,'');
  assert.equal(seasonFinished(season,{},start),false);
  const r2=planOnlineRound({...season,published:1,fixtures:r1.fixtures,rests:['']},roster);
  assert.equal(r2.fixtures[0].kickoff,start+HOUR);
  const active=r2.fixtures.flatMap(f=>[f.home,f.away]);
  assert(active.includes('new'));
  assert(!active.includes(r2.rest));
  const next={...season,published:2,fixtures:[...r1.fixtures,...r2.fixtures],rests:['',r2.rest]};
  assert.notEqual(planOnlineRound(next,roster).rest,r2.rest);
  const even=planOnlineRound(next,{...roster,four:member(start+HOUR)});
  assert.equal(even.rest,'');
  assert.equal(new Set(even.fixtures.flatMap(f=>[f.home,f.away])).size,4);
});

test('all live viewers use kickoff and wall time and convert to replay at full time',()=>{
  const fixture={kickoff:time};
  assert.equal(liveSeconds(fixture.kickoff,time-3000),0);
  assert.equal(liveSeconds(fixture.kickoff,time+60_000),2700);
  assert.equal(liveSeconds(fixture.kickoff,time+LIVE_MS+1000),MATCH_SECONDS);
  assert.equal(matchState(fixture,null,time-1),'scheduled');
  assert.equal(matchState(fixture,null,time),'pending');
  assert.equal(matchState(fixture,{},time+LIVE_MS-1),'live');
  assert.equal(matchState(fixture,{},time+LIVE_MS),'past');
});

test('engine is repeatable and every goal and shot contributes to score and playback',()=>{
  const season={...makeSeason(1,teams,time),engine:'1'};
  const fixture=season.fixtures[0];
  const match=simulateMatch(season,fixture,base,base,cards);
  assert.deepEqual(match,simulateMatch(season,fixture,base,base,cards));
  assert.notDeepEqual(match,simulateMatch(season,fixture,{...base,tactic:'역습'},base,cards));
  assert.deepEqual(scoreAt(match,0),[0,0]);
  assert.deepEqual(scoreAt(match,5400),[match.homeGoals,match.awayGoals]);
  assert.notDeepEqual(ballAt(match,0),ballAt(match,120));
  assert.deepEqual(match.shots, [0,1].map(side=>match.events.filter(e=>e.side===side&&e.kind!=='build').length));
  for (const event of match.events) {
    const delta=scoreAt(match,event.at)[event.side]-scoreAt(match,event.at-1)[event.side];
    assert.equal(delta,event.kind==='goal'?1:0);
  }
  const results={[fixture.id]:match};
  assert.equal(standings(season,results,fixture.kickoff).reduce((n,p)=>n+p.p,0),0);
  assert.equal(standings(season,results,fixture.kickoff+LIVE_MS).reduce((n,p)=>n+p.p,0),2);
});

test('tier probabilities draw real positions and every duplicate converts into one ticket',()=>{
  assert(packFor(data,()=>.01,'GK').every(id=>cards.get(id).tier==='S' && cards.get(id).position==='GK'));
  assert(packFor(data,()=>.03).every(id=>cards.get(id).tier==='A'));
  assert(packFor(data,()=>.15).every(id=>cards.get(id).tier==='B'));
  assert(packFor(data,()=>.51).every(id=>cards.get(id).tier==='C'));
  for(const [roll,tier] of [[.0005,'S'],[.0204,'S'],[.0205,'A'],[.1404,'A'],[.1405,'B'],[.5004,'B'],[.5005,'C']]){
    assert.ok(packFor(data,()=>roll).every(id=>cards.get(id).tier===tier));
  }
  const merged=new Map(catalog.cards.map(card=>[card.id,card]));
  for(const p of catalog.cards.filter(card=>card.scouting?.country==='KR')){
    assert.equal(p.tier,'S',p.id);
    assert.ok(p.scouting.trait,p.id);
  }
  const next=randomFrom('catalog expansion pack distribution'), counts={SS:0,S:0,A:0,B:0,C:0};
  for(let i=0;i<50000;i++)for(const id of packFor(catalog.cards,next))counts[merged.get(id).tier]++;
  for(const [tier,p] of [['SS',.0005],['S',.02],['A',.12],['B',.36],['C',.4995]])assert.ok(Math.abs(counts[tier]/150000-p)<.004);
  assert.deepEqual(applyPack(['a'],['a','b','b']),{owned:['a','b'],duplicates:2});
});

test('local club, one-time packs, backlog recovery and season name history survive reopening',async()=>{
  let now=time;
  const storage=memory();
  let save;
  const a=createLocalStore(data,starter,{storage,clock:()=>now});
  a.start(s=>{save=s;});
  await a.register({name:'한강',owner:'이구단주'});
  assert.equal(save.club.owned.length,15);
  await a.register({name:'잘못된 등록',owner:'홍길동'});
  assert.equal(save.club.name,'한강');
  await a.openPack('welcome');
  await assert.rejects(a.openPack('welcome'));
  const initialLineup=save.season.teams.find(t=>t.id==='local').lineup;
  await a.saveLineup({...initialLineup,tactic:'점유'});
  await a.changeNames({name:'한강 FC',owner:'새 구단주'});
  assert.equal(save.club.name,'한강');
  const first=save.season.fixtures[0];
  now=first.kickoff+LIVE_MS;
  const progress=[];
  await a.settle((n,total)=>progress.push([n,total]));
  assert.deepEqual(progress.at(-1),[4,4]);
  const result=save.results[first.id];
  assert(result);
  await a.saveLineup({...initialLineup,tactic:'역습'});
  await a.settle(()=>{throw new Error('Already processed');});
  assert.deepEqual(save.results[first.id],result);
  let reopened;
  const b=createLocalStore(data,starter,{storage,clock:()=>now});
  b.start(s=>{reopened=s;});
  assert.deepEqual(reopened.club.owned,save.club.owned);
  now=reopened.season.fixtures.at(-1).kickoff+LIVE_MS;
  await b.settle(()=>{});
  const oldId=reopened.season.id;
  assert.equal(Object.keys(reopened.results).length,56);
  await b.nextSeason();
  assert.equal(reopened.club.name,'한강 FC');
  assert.equal(reopened.club.owner,'새 구단주');
  assert.equal(b.archive(oldId).season.teams.find(t=>t.id==='local').name,'한강');
  assert.equal(reopened.club.pastPacks.length,3);
});
