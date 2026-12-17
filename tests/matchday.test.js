import test from 'node:test';
import assert from 'node:assert/strict';
import {matchReview,headToHead,recentTeamResults,seedOutlook,teamMatchResult} from '../src/matchday.js';
import {earnedStockWaiting} from '../src/earned-rewards.js';
import {catalogBuckets} from '../tools/card-release.mjs';
import {cardSeasons} from '../src/catalog.js';
import {createStarter,defaultLineup,simulateMatch,MATCH_SECONDS,LIVE_MS,liveSeconds,scoreAt,standings} from '../src/game.js';
import {tacticalActions} from '../src/tactical.js';
import {matchTimeline,matchTimeLabel} from '../src/match-time.js';
import {confirmedRanks} from '../src/rank-certainty.js';
import {buildScene,sceneAt} from '../src/scene.js';
import {contributions} from '../src/player-leaders.js';
import {rankedPackIds,rankedPackLabel,rankedPlacements} from '../src/season-prizes.js';
import {packOptions} from '../src/local.js';
import {cellSlot,moveLineupSlot} from '../src/formation.js';
import {positionScore,positionSkills,roleSkill} from '../src/player-positions.js';
import {opponentAdvice,tacticalEdit,teamAnalysis} from '../src/manager-advice.js';

test('earned rewards wait without blocking first-login packs or a previously reserved opening',()=>{
  const claim='q-123-1';
  assert.equal(earnedStockWaiting({rewardStockLow:true},claim),true);
  assert.equal(earnedStockWaiting({rewardStockLow:true},'first-login-1'),false);
  assert.equal(earnedStockWaiting({earnedThrough:12,rewardOpened:12},claim),true);
  assert.equal(earnedStockWaiting({earnedThrough:12,rewardOpened:12,pendingReward:claim},claim),false);
  assert.equal(earnedStockWaiting({},claim),false);
});

test('season packs keep separate ranks and growth rewards across seasons and bracket sizes',()=>{
  const now=1_000_000;
  const match=(home,away)=>({home,away});
  const seeds=[...'abcdefgh'],byMatch={p4m1:match('a','h'),p4m2:match('b','c'),p2m1:match('a','c')};
  const season={id:'s2',number:2,format:3,phase:'playoff',regularEnd:now-10000,seeds,byMatch};
  assert.deepEqual(rankedPackIds(season,'a',3,now),[]);
  assert.deepEqual(rankedPackIds({...season,phase:'regular'},'a',2,now),[]);
  assert.deepEqual(rankedPackIds(season,'late',2,now),[]);
  assert.equal(rankedPackIds(season,'a',2,now).length,10);
  assert.equal(rankedPackIds(season,'a',2,now).at(-1),'z-s2-r-10');
  assert.deepEqual(rankedPlacements(season,'playoff',2,now),[]);
  const closed={...season,phase:'finished',closedAt:now,champion:'c'};
  assert.deepEqual(rankedPlacements(closed,'playoff',2,now).map(r=>[r.id,r.rankPacks,r.growthPacks]),
    [['c',6,0],['a',4,0],['b',3,0],['h',3,0],['d',2,0],['e',2,0],['f',1,2],['g',1,2]]);
  const seven=rankedPackIds(closed,'g',2,now);
  assert.equal(seven.length,7);
  assert.equal(seven.filter(id=>/-(g|h)-/.test(id)).length,4);
  const remaining=packOptions({receiptIds:[seven[0]],pastPacks:seven},null,0,'',0,false);
  assert.equal(remaining.length,6);
  assert.equal(rankedPackLabel('z-s2-h-1'),'시즌 2 플레이오프 성장 격려');
  assert.equal(earnedStockWaiting({rewardStockLow:true},'z-s2-h-1'),false);
  assert.equal(rankedPackIds({...closed,earlyClose:true},'g',2,now).length,4);
  const short={...closed,seeds:['a','c'],byMatch:{p2m1:match('a','c')}};
  assert.deepEqual(rankedPlacements(short,'playoff',2,now).map(r=>[r.id,r.rankPacks,r.growthPacks]),[['c',6,2],['a',4,2]]);
  const three={...closed,seeds:['a','b','c'],byMatch:{p4m2:match('b','c'),p2m1:match('a','c')}};
  assert.deepEqual(rankedPlacements(three,'playoff',2,now).map(r=>[r.id,r.rankPacks,r.growthPacks]),[['c',6,0],['a',4,2],['b',1,2]]);
  const five={...closed,seeds:['a','b','c','d','e'],byMatch:{p4m1:match('a','e'),p4m2:match('b','c'),p2m1:match('a','c')}};
  assert.deepEqual(rankedPlacements(five,'playoff',2,now).map(r=>r.id),['c','a','b','e','d']);
});
test('review selects the actual winner, preserves chronological order and supports older replays',()=>{
  const events=[0,1,1,0,1].map((side,i)=>({side,kind:'goal',at:(i+1)*500}));
  const r=matchReview({events,homeGoals:2,awayGoals:3});
  assert.equal(r.moments.length,3);assert.equal(r.moments.at(-1).title,'결승골');
  assert.deepEqual(r.moments.map(m=>m.at),r.moments.map(m=>m.at).sort((a,b)=>a-b));
  assert.equal(r.observation,undefined);
  assert.deepEqual(matchReview({homeGoals:0,awayGoals:0,events:[]}).moments,[]);
  const save=matchReview({homeGoals:0,awayGoals:0,events:[{side:0,kind:'save',at:540}]});
  assert.equal(save.moments[0].title,'골키퍼 선방');
});
test('regular meetings exclude live, cancelled, playoff games and seven seeds have a bye',()=>{
  const now=1000000;
  const fixtures=[['a','b'],['b','a'],['a','b'],['a','b'],['a','b']].map(([home,away],i)=>({home,away,id:String(i),kickoff:i===2?now:100+i,...(i===3?{playoff:2}:i===4?{cancelled:true}:{})}));
  const results=Object.fromEntries(fixtures.map(f=>[f.id,{homeGoals:1,awayGoals:0}]));
  const r=headToHead({fixtures},results,'a','b',now);
  assert.deepEqual([r.w,r.d,r.l,r.latest.id],[1,0,1,'1']);
  const rows=Array.from('abcdefg',(id,i)=>({id,name:id,pts:9-i}));
  assert.match(seedOutlook(rows,'a'),/부전승/);assert.match(seedOutlook(rows,'b'),/예상 상대 g/);
});
test('recent results use the selected club perspective and wait for public full time',()=>{
  const now=1_000_000;
  const fixtures=Array.from({length:6},(_,i)=>({id:String(i),home:'us',away:'other',kickoff:100+i}));
  fixtures.push({id:'final',home:'other',away:'us',kickoff:500,playoff:2},
    {id:'cancelled',home:'us',away:'other',kickoff:600,cancelled:true},
    {id:'bye',home:'us',away:null,kickoff:700,playoff:4},
    {id:'pending',home:'us',away:'other',kickoff:800},
    {id:'live',home:'us',away:'other',kickoff:now-1000},
    {id:'future',home:'us',away:'other',kickoff:now+1000});
  const settled={homeGoals:1,awayGoals:0};
  const results={...Object.fromEntries(fixtures.filter(f=>f.id!=='pending').map(f=>[f.id,settled])),
    final:{homeGoals:2,awayGoals:2,kicks:[4,5]},'5':{homeGoals:0,awayGoals:0},live:{...settled,broadcastAt:now}};
  const recent=recentTeamResults({fixtures},results,'us',now+LIVE_MS-1);
  assert.deepEqual(recent.map(({id,outcome})=>[id,outcome]),[['final','승'],['5','무'],['4','승'],['3','승'],['2','승']]);
  assert.deepEqual(recent[0],{id:'final',opponent:'other',home:false,scored:2,allowed:2,kicks:[5,4],outcome:'승'});
  assert.equal(teamMatchResult(fixtures[0],settled,'other').outcome,'패');
  assert.equal(recentTeamResults({fixtures},results,'us',now+LIVE_MS)[0].id,'live');
  assert.deepEqual(recentTeamResults({fixtures:[]},results,'us',now),[]);
});

test('a starting player and a substitute use the same position fit and role skills',()=>{
  const cm={...cellSlot(17),role:'패스 지원'}, cdm=cellSlot(24), forward=cellSlot(3);
  const card={overall:80,position:'MF',scouting:{main:'CM',other:['CDM'],complete:true}};
  assert.deepEqual([cm,cdm,forward].map(slot=>positionScore(card,slot).toFixed(1)),['80.0','76.8','66.4']);
  assert.equal(positionScore({...card,overall:85},cm),85);
  assert.equal(positionScore(undefined,cm),null);
  assert.deepEqual(positionSkills(cm),['passing','decisions','workRate']);
  assert.equal(roleSkill(cm),'vision');
});

test('tactical advice follows asymmetric coverage, opponent roles and local lineup skills',()=>{
  const ids=Array.from({length:11},(_,i)=>'card-'+i);
  const lineup={formation:'4-3-3',ids,tactic:'균형',instructions:{corner:'짧게'}};
  const card=(id)=>({nameKo:id,attributes:{crossing:id===ids[8]?17:8,speed:10,passing:14,decisions:13,finishing:9}});
  const symmetric={formation:lineup.formation,ids,tactic:'균형'};
  assert.equal(opponentAdvice(symmetric,lineup,card).tactic,'균형');
  const asymmetric=moveLineupSlot(symmetric,7,18);
  const flank=opponentAdvice(asymmetric,lineup,card);
  assert.equal(flank.tactic,'측면');
  assert.match(flank.reason,/상대 오른쪽.*우리 왼쪽/);
  const roles=Array(11).fill('기본');
  roles[4]='오버래핑';
  assert.equal(opponentAdvice({...symmetric,roles},lineup,card).tactic,'측면');
  const pressing=opponentAdvice({...symmetric,instructions:{pressure:'전방'}},lineup,card);
  const central=moveLineupSlot(moveLineupSlot(lineup,5,16),7,18);
  assert.equal(pressing.tactic,'균형');
  assert.equal(opponentAdvice({...symmetric,instructions:{pressure:'전방'}},central,card).tactic,'점유');
  const counter=opponentAdvice({...symmetric,mentality:'공격적'},lineup,id=>{
    const p=card(id);
    return {...p,attributes:{...p.attributes,speed:ids.indexOf(id)>=8?16:8}};
  });
  assert.equal(counter.tactic,'역습');
  const {lineup:edit,changes}=tacticalEdit(flank,lineup);
  assert.deepEqual(edit.ids,ids);
  assert.deepEqual(edit.instructions,{corner:'짧게',width:'넓게'});
  assert.deepEqual(changes,['패스 전개 측면 전개','공격 폭 넓게']);
  assert.deepEqual(tacticalEdit(flank,edit).changes,[]);
  assert.equal(teamAnalysis(central,card)[0].value,14);
  assert.equal(teamAnalysis(lineup,()=>null)[0].value,null);
});
test('card verification has deterministic, bounded buckets and one changed player affects one bucket',()=>{
  let count=0,bytes=0;
  for(const data of cardSeasons){
    const groups=catalogBuckets(data);count+=groups.length;
    bytes=Math.max(bytes,...groups.map(g=>Buffer.byteLength(JSON.stringify(g.cards))));
    assert.equal(groups.reduce((sum,g)=>sum+Object.keys(g.cards).length,0),data.cards.length);
    const edited=data.cards.map((c,i)=>i?c:{...c,attributes:{...c.attributes,passing:99}});
    const changed=catalogBuckets({...data,cards:edited});
    assert.equal(changed.filter((g,i)=>g.hash!==groups[i].hash).length,1);
  }
  console.info('선수 묶음',count,'최대 바이트',bytes);
});
test('tactical movement version is recorded and old deterministic replays remain available',()=>{
  const data=cardSeasons[0].cards,cards=new Map(data.map(c=>[c.id,c])),lineup=defaultLineup(createStarter(data),cards);
  const fixture={id:'r1m1',home:'h',away:'a',kickoff:100};
  const sim=movementVersion=>simulateMatch({id:'s1',seed:42,engine:'5',movementVersion},fixture,lineup,lineup,cards);
  const old=sim(undefined),next=sim(2);
  assert.equal(old.movementVersion,undefined);assert.equal(next.movementVersion,2);
  assert.deepEqual(sim(undefined).moves,old.moves);assert.deepEqual(sim(2).moves,next.moves);assert.notEqual(old.moves,next.moves);
  assert.ok([...tacticalActions(next,MATCH_SECONDS)].every(p=>Number.isFinite(p.point[0])));
});

test('regular ranks use possible head-to-head results, hide live scores and respect late registration',()=>{
  const now=1_000_000;
  const past=[
    ['a','b',1,0],['a','c',1,0],['b','d',6,0],['b','d',0,0],['d','b',0,0],
    ['c','d',1,0],['c','d',0,0],['d','c',0,0],
  ];
  const f=(id,home,away,kickoff)=>({id:String(id),home,away,kickoff});
  const fixtures=past.map(([home,away],i)=>f(i,home,away,i));
  fixtures.push(f(8,'b','c',now));
  fixtures.push({...f(9,'a','d',now),cancelled:true},{...f(10,'a','d',now),playoff:2});
  const results=Object.fromEntries(past.map(([, ,homeGoals,awayGoals],i)=>[i,{homeGoals,awayGoals}]));
  results[8]={homeGoals:2,awayGoals:0,broadcastAt:now};
  const fixed={id:'rank',format:3,rolling:true,phase:'regular',regularEnd:now+LIVE_MS,
    byeSlots:[{id:'a',kickoff:now}],teams:Array.from('abcd',id=>({id})),fixtures,gamesPerVenue:2};
  const ranks=(s=fixed,at=now)=>confirmedRanks(s,standings(s,results,at),results,at);
  assert.deepEqual(ranks().get('a'),{rank:2,shared:false});
  assert.equal(ranks().has('b'),false);
  assert.equal(ranks({...fixed,regularEnd:0}).has('a'),false);
  assert.deepEqual(ranks(fixed,now+LIVE_MS).get('b'),{rank:1,shared:false});
  assert.deepEqual(ranks(fixed,now+LIVE_MS).get('a'),{rank:2,shared:false});

  const tied={id:'tied',format:3,teams:[{id:'a'},{id:'b'}],fixtures:[f(0,'a','b',0),f(1,'b','a',1)]};
  const draws={0:{homeGoals:0,awayGoals:0},1:{homeGoals:0,awayGoals:0}};
  assert.deepEqual(confirmedRanks(tied,standings(tied,draws,now),draws,now).get('b'),{rank:1,shared:true});
});

test('timed matches play both added periods, change ends and fit the common live window',()=>{
  const data=cardSeasons[0].cards,cards=new Map(data.map(c=>[c.id,c])),lineup=defaultLineup(createStarter(data),cards);
  const fixture={id:'r1m1',home:'h',away:'a',kickoff:1000};
  const season={id:'s1',seed:42,engine:'5',movementVersion:2};
  const sim=s=>simulateMatch(s,fixture,lineup,lineup,cards);
  assert.deepEqual(sim({...season,matchTimingAt:1001}),sim(season));
  const modern={...season,matchTimingAt:1000};
  const result=sim(modern),timeline=matchTimeline(result);
  const {halfEnd,restart,regulationEnd,end}=timeline;
  assert.deepEqual(sim(modern),result);
  assert.ok(result.stoppage[0]>=1 && result.stoppage[0]<=3 && result.stoppage[1]>=2 && result.stoppage[1]<=5);
  const actions=[...tacticalActions(result,end)];
  assert.ok(actions.some(a=>a.at>2700 && a.at<=halfEnd));
  assert.ok(actions.some(a=>a.at>regulationEnd));
  assert.ok(actions.every(a=>a.at<=halfEnd || a.at>restart));
  assert.equal(actions.at(-1).at,end);
  assert.equal(matchTimeLabel(timeline,2701),'45+1′');
  assert.equal(matchTimeLabel(timeline,halfEnd),'하프타임');
  assert.equal(matchTimeLabel(timeline,restart,true),'45:00');
  assert.equal(matchTimeLabel(timeline,regulationEnd+61),'90+2′');
  assert.equal(liveSeconds(fixture.kickoff,fixture.kickoff+LIVE_MS,end),end);
  assert.ok(result.moves.length<=12000 && result.events.length<=40);
  const scene=buildScene(result,cards);
  assert.deepEqual(sceneAt(scene,halfEnd+.5).players,sceneAt(scene,restart-.5).players);
  const after=sceneAt(scene,restart);
  assert.deepEqual(after.ball,[.5,.5]);
  assert.ok(after.owner>=11);
  assert.ok(sceneAt(scene,0).players[0][0]<.5 && after.players[0][0]>.5);
  assert.deepEqual(scoreAt(result,end),[result.homeGoals,result.awayGoals]);

  const goals=sim({...modern,seed:42});
  const simulatedEnd=matchTimeline(goals).end;
  const example={...goals,events:[{at:simulatedEnd-1,side:0,kind:'goal',playerId:lineup.ids[9]}],homeGoals:1,awayGoals:0};
  assert.equal(contributions(example).find(row=>row.stat==='goals').playerId,lineup.ids[9]);
  assert.equal(matchReview(example).moments.at(-1).at,simulatedEnd-1);
});
test('rolling ranks use only actual participants and deduplicate preview rounds across seasons',()=>{
  const rows=[41,35,31,24,20,17,15,11,0].map((pts,i)=>({id:String(i),p:i===7?16:15,pts,gd:0,gf:0,rank:i+1}));
  const next=[[0,8],[1,6],[2,5],[3,4]].map(([a,b],i)=>({home:String(a),away:String(b),id:'r18m'+i,kickoff:2000}));
  const past={id:'r1m1',home:'0',away:'1',kickoff:0};
  const results={r1m1:{homeGoals:1,awayGoals:0}};
  for(const id of ['s5','s6','s20']){
    const season={id,rolling:true,format:3,phase:'regular',gamesPerVenue:1,fixtures:[past,...next],
      schedulePreview:{fixtures:[...next,{...next[1],cup:true,id:'c2m1'},{...next[1],playoff:2,id:'p2m1'}]}};
    const ranks=confirmedRanks(season,rows,results,1e6);
    assert.deepEqual([...ranks.values()].map(r=>r.rank),[1,2,3,4,8,9]);
    const joined=[...rows,{id:'9',p:0,pts:0,gd:0,gf:0,rank:10}];
    const changed={...season,schedulePreview:{fixtures:[...next,{id:'r18m5',home:'9',away:'7',kickoff:2000}]}};
    assert.equal(confirmedRanks(changed,joined,results,1e6).has('8'),false);
    const extended={...season,schedulePreview:{fixtures:[...next,{id:'r19m1',home:'1',away:'2',kickoff:3000}]}};
    assert.equal(confirmedRanks(extended,rows,results,1e6).has('0'),false);
  }
});
