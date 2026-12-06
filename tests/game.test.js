import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {
  applyPack, ballAt, createStarter, defaultLineup, editFormation, latestLineup, LIVE_MS, liveSeconds,
  makeSeason, MATCH_SECONDS, matchState, nextMatchSlot, packFor, planOnlineRound, roundKickoff,
  scoreAt, seasonFinished, simulateMatch, slots, standings, validateLineup,
} from '../src/game.js';
import {createLocalStore} from '../src/local.js';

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
  const season=makeSeason(1,teams,time);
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
