import test from 'node:test';
import assert from 'node:assert/strict';
import {matchReview,headToHead,seedOutlook} from '../src/matchday.js';
import {earnedStockWaiting} from '../src/earned-rewards.js';
import {catalogBuckets} from '../tools/card-release.mjs';
import {cardSeasons} from '../src/catalog.js';
import {createStarter,defaultLineup,simulateMatch,MATCH_SECONDS} from '../src/game.js';
import {tacticalActions} from '../src/tactical.js';

test('earned rewards wait without blocking first-login packs or a previously reserved opening',()=>{
  const claim='q-123-1';
  assert.equal(earnedStockWaiting({rewardStockLow:true},claim),true);
  assert.equal(earnedStockWaiting({rewardStockLow:true},'first-login-1'),false);
  assert.equal(earnedStockWaiting({earnedThrough:12,rewardOpened:12},claim),true);
  assert.equal(earnedStockWaiting({earnedThrough:12,rewardOpened:12,pendingReward:claim},claim),false);
  assert.equal(earnedStockWaiting({},claim),false);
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
