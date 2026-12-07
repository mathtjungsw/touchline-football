import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {
  applyPack, autoLineup, ballAt, carriedLineup, createStarter, defaultLineup, editFormation, latestLineup, lineupPolicy, LIVE_MS, liveSeconds,
  makeSeason, MATCH_SECONDS, matchState, nextMatchSlot, packFor, planOnlineRound, roundKickoff,
  scoreAt, seasonFinished, simulateMatch, slots, standings, validateLineup,
} from '../src/game.js';
import {createLocalStore} from '../src/local.js';
import {advancePlayoff,bracketRounds,matchWinner,newOnlineSeason,nextOnlineSlot,nextSeasonOpening,planRegularRound,playoffResult,regularSlot} from '../src/league.js';
import {buildScene,sceneAt} from '../src/scene.js';

const data=JSON.parse(readFileSync(new URL('../data/players-2010-11.json',import.meta.url),'utf8')).cards;
const cards=new Map(data.map(card=>[card.id,card]));
const starter=createStarter(data);
const base=defaultLineup(starter,cards);
const teams=Array.from({length:8},(_,i)=>({id:'t'+i,name:'팀 '+i,owner:'구단주 '+i,lineup:base}));
const time=Date.parse('2026-12-06T09:00:00Z');
const memory=()=>{
  const values=new Map();
  return {getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
};

test('the next season opens an hour after the last official match is over and saved',()=>{
  const kickoff=Date.parse('2026-12-07T13:00:00+09:00');
  const fixture={id:'p2m1',kickoff,home:'t0',away:'t1'};
  const season={phase:'playoff',playoff:2,pending:0,byMatch:{p2m1:fixture}};
  const result={home:fixture.home,away:fixture.away,homeGoals:1,awayGoals:0,
    settledAt:{toMillis:()=>kickoff+5000}};
  assert.equal(nextSeasonOpening(season,result),Date.parse('2026-12-07T14:02:00+09:00'));
  assert.equal(nextSeasonOpening({...season,phase:'finished'},{...result,settledAt:{toMillis:()=>kickoff+LIVE_MS+5000}}),
    kickoff+LIVE_MS+5000+3600000);
  assert.equal(nextSeasonOpening({...season,pending:1},result),null);
  assert.equal(nextSeasonOpening({...season,closedAt:kickoff+LIVE_MS},result),null);
  assert.equal(nextSeasonOpening(season,{...result,homeGoals:0}),null);
  assert.equal(nextSeasonOpening(season,null),null);
});

test('automatic selection ranks owned players by position for every formation',()=>{
  assert.equal(data.length,400);
  assert(data.every(card=>/^[가-힣 ]+$/.test(card.nameKo)));
  const owned = data.map(card=>card.id);
  for (const formation of ['4-4-2','4-3-3','4-2-3-1']) {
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

test('new regular schedules respect kickoff hours and home/away caps at every roster size',()=>{
  const opening=Date.parse('2026-12-07T08:00:00+09:00');
  const member=at=>({at:{toMillis:()=>at}});
  assert.equal(nextOnlineSlot(opening-1),opening);
  assert.equal(nextOnlineSlot(Date.parse('2026-12-07T22:00:00+09:00')),opening+86400000);
  assert.equal(regularSlot(newOnlineSeason(2,opening-1,opening),{a:member(opening-5),b:member(opening)}),opening+3600000);
  for (let count=2;count<=8;count++) {
    const members=Object.fromEntries(teams.slice(0,count).map(team=>[team.id,member(opening-1)]));
    let season=newOnlineSeason(2,opening-1,opening);
    for (let index=0;index<32 && !season.regularEnd;index++) {
      const plan=planRegularRound(season,members);
      assert(plan,'The remaining matches are schedulable');
      const participants=plan.roundFixtures.flatMap(game=>[game.home,game.away]);
      assert.equal(new Set(participants).size,participants.length);
      season={...season,...plan};
    }
    assert(season.regularEnd);
    assert.equal(season.fixtures.length,count*(count-1)*2);
    assert.equal(season.requiredPlayed,season.fixtures.length);
    assert(Object.values(season.counts).every(([home,away])=>home===2*(count-1) && away===2*(count-1)));
    for (const home of Object.keys(members)) {
      for (const away of Object.keys(members).filter(id=>id!==home)) assert.equal(season.pairCounts[home][away],2);
    }
  }
});

test('late joining teams can reach the playoffs with fewer regular games',()=>{
  const opening=Date.parse('2026-12-07T08:00:00+09:00');
  const member=at=>({at:{toMillis:()=>at}});
  const roster={t0:member(opening-1),t1:member(opening-1)};
  let season=newOnlineSeason(2,opening-1,opening);
  for (let round=0;round<3;round++) season={...season,...planRegularRound(season,roster)};
  const late={...roster,t2:member(season.nextAt-1)};
  const next=planRegularRound(season,late);
  assert(next.roundFixtures.some(game=>game.home==='t2' || game.away==='t2'));
  season={...season,...next,...planRegularRound({...season,...next},late),pending:0};
  assert.equal(season.requiredPlayed,4);
  assert.equal(season.pairCounts.t0.t1,2);
  assert.equal(season.pairCounts.t1.t0,2);
  assert.equal(season.counts.t2.reduce((sum,count)=>sum+count,0),1);
  const finalTeams=teams.slice(0,4);
  const results=Object.fromEntries(season.fixtures.map(f=>[f.id,{...f,homeGoals:0,awayGoals:0}]));
  const playoff=advancePlayoff(season,finalTeams,results,season.regularEnd);
  assert.equal(playoff.seeds.at(-1),'t3');
  assert.equal(playoff.roundFixtures.length,2);
  assert(playoff.roundFixtures.every(f=>f.kickoff>season.regularEnd));
});

test('playoff brackets produce a single champion and n-1 matches for 2–8 seeds',()=>{
  for (let count=2;count<=8;count++) {
    const seeds=teams.slice(0,count).map(team=>team.id);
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
  const season=makeSeason(1,teams,time);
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
  const season=makeSeason(1,teams,time);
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

test('a carried submission starts at the forward-only activation time',()=>{
  const entry={at:time-1000,lineup:{...base,tactic:'역습'}};
  const season={lineupEffectiveAt:time,carriedLineups:{local:entry}};
  assert.equal(carriedLineup(season,'local',time-1),undefined);
  assert.deepEqual(carriedLineup(season,'local',time),entry);
  assert.deepEqual(lineupPolicy(season,time-1),{});
  assert.deepEqual(lineupPolicy(season,time),{lineupPolicy:2});
  assert.deepEqual(latestLineup([{at:time,lineup:base}],time,carriedLineup(season,'local',time).lineup),entry.lineup);
});

test('15 different C-tier cards cover the starting positions and all formations',()=>{
  assert.equal(new Set(starter).size,15);
  assert(starter.every(id=>cards.get(id).tier==='C'));
  assert.deepEqual(Object.fromEntries(['GK','DF','MF','FW'].map(pos=>[pos,starter.filter(id=>cards.get(id).position===pos).length])),{GK:2,DF:5,MF:5,FW:3});
  for (const formation of ['4-4-2','4-3-3','4-2-3-1']) {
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
  assert(packFor(data,()=>0,'GK').every(id=>cards.get(id).tier==='S' && cards.get(id).position==='GK'));
  assert(packFor(data,()=>.03).every(id=>cards.get(id).tier==='A'));
  assert(packFor(data,()=>.15).every(id=>cards.get(id).tier==='B'));
  assert(packFor(data,()=>.50).every(id=>cards.get(id).tier==='C'));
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
  await a.saveLineup({...base,tactic:'점유'});
  await a.changeNames({name:'한강 FC',owner:'새 구단주'});
  assert.equal(save.club.name,'한강');
  const first=save.season.fixtures[0];
  now=first.kickoff+LIVE_MS;
  const progress=[];
  await a.settle((n,total)=>progress.push([n,total]));
  assert.deepEqual(progress.at(-1),[4,4]);
  const result=save.results[first.id];
  assert(result);
  await a.saveLineup({...base,tactic:'역습'});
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
