import {roundName,competitionBadge} from '../src/fixture-label.js';
test('대회 배지는 컵과 플레이오프의 동일한 라운드를 구별한다',()=>{
  assert.equal(roundName({round:6}),'정규시즌 6라운드');
  assert.equal(roundName({round:6,cup:true,playoff:4}),'컵대회 4강');
  assert.equal(roundName({playoff:4}),'플레이오프 준결승');
  assert.match(competitionBadge({cup:true,playoff:2}),/tl-comp-cup.*컵대회 결승/);
  assert.match(competitionBadge({playoff:2}),/tl-comp-playoff.*플레이오프 결승/);
  assert.match(competitionBadge({round:1}),/tl-comp-league/);
});
import {calendar,faDay,auctionHours,bidCheck} from '../src/fa.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {cupSlots,caps,draw,gateChange,ticket,attendance,prizes,starList,costs} from '../src/circuit.js';
import {newOnlineSeason,planRegularRound,previewRegularSchedule} from '../src/league.js';
test('FA closes at 15:00 KST from 2026-12-18 without changing the previous day',()=>{
  const pool=Array.from({length:20},(_,i)=>({tier:'S',id:String(i),overall:87,nameKo:'선수'+i}));
  const [today,next]=calendar(pool,faDay(Date.UTC(2026,11,17)),2,()=>0);
  assert.equal(auctionHours(today),'08:00~22:00');
  assert.equal(auctionHours(next),'08:00~15:00');
  assert.equal(next.show,today.opens);
  assert.equal(next.closes,Date.parse('2026-12-18T15:00:00+09:00'));
  for(const time of [next.opens,next.closes-1])bidCheck(next,time,next.min,500,false,0);
  for(const time of [next.opens-1,next.closes])assert.throws(()=>bidCheck(next,time,next.min,500,false,0),/15:00/);
});
test('stadium capacity, price and star overlap',()=>{
  assert.equal(costs.reduce((a,b)=>a+b),1200);
  caps.forEach((p,i)=>assert.equal(ticket(i*5000),p));
  assert.equal(ticket(27500),10);assert.equal(ticket(33000),14);
  const s={circuit:{fans:{a:43,b:100},rivals:{a:{id:'b'}}},seeds:[],gates:{},byMatch:{}};
  for(let i=0;i<3;i++){s.gates[i]={w:'b',end:i};s.byMatch[i]={home:'a',away:'b'};}
  const g=attendance(s,{home:'a',away:'b',kickoff:10},[1,2,3],6);
  assert.deepEqual([g.d,g.n,g.fee],[33000,30000,12]);
  const cards=new Map('abcdef'.split('').map(id=>[id,{id,nameKo:id,tier:'S',overall:90}]));
  assert.equal(starList([['a','b','c','d'],['a','e','f']],cards).length,6);
});
test('2–10 clubs, independent cup rounds, no duplicate fixtures or gaps in league',()=>{
  for(let n=2;n<=10;n++){
    const ids=Array.from({length:n},(_,i)=>'team'+i);
    const members=Object.fromEntries(ids.map(id=>[id,{at:{toMillis:()=>1}}]));
    const start=Date.UTC(2026,11,16,23);
    const s={...newOnlineSeason(6,start-1,start),circuit:{order:draw('s6',ids),fans:{},rivals:{}}};
    const preview=previewRegularSchedule(s,members);
    assert.equal(preview.fixtures.filter(f=>!f.cup).length,n*(n-1));
    const seen=[];
    while(!s.regularEnd&&seen.length<35){
      const change=planRegularRound(s,members);assert.ok(change);
      Object.assign(s,change);
      const f=s.roundFixtures[0];
      assert.ok(!seen.includes(f.kickoff));seen.push(f.kickoff);
      if(f.cup)assert.equal(s.published,cupSlots(n)[s.cupStep-1]);
      for(const game of s.roundFixtures){
        Object.assign(s,gateChange(s,game,{...game,broadcastAt:game.kickoff,homeGoals:1,awayGoals:0,homeLineup:{ids:[]},awayLineup:{ids:[]}},new Map()));
        s.pending--;
      }
    }
    assert.equal(s.fixtures.filter(f=>f.cup).length,n-1);
    assert.equal(s.fixtures.filter(f=>!f.cup).length,n*(n-1));
    assert.equal(prizes(s,s.gates.c2m1.w)[1],25);
    assert.deepEqual(s.fixtures.filter(f=>!f.cup),preview.fixtures.filter(f=>!f.cup));
    if(n===9)assert.deepEqual([...new Set(s.fixtures.filter(f=>f.cup).map(f=>f.kickoff))].map(at=>(at-start)/3600000),[3,8,13,27]);
  }
});
test('playoff final adds prize once and keeps match points separate',()=>{
  const f={id:'p2m1',playoff:2,home:'a',away:'b',kickoff:100};
  const s={circuit:{order:['a','b'],fans:{},rivals:{}},seeds:['a','b'],counts:{a:[1,1],b:[1,1]},fixtures:[f],byMatch:{p2m1:f}};
  const update=gateChange(s,f,{...f,broadcastAt:100,homeGoals:0,awayGoals:0,kicks:[4,5],homeLineup:{ids:[]},awayLineup:{ids:[]}},new Map());
  assert.deepEqual(update.income,{a:65,b:70});
  assert.deepEqual(prizes({...s,...update},'b',120099),[30,0,0]);
});

test('cup path covers the full field while the playoff field is capped',async()=>{
  const {cupView}=await import('../src/circuit-view.js');
  const {playoffField}=await import('../src/league.js');
  const {seedOutlook}=await import('../src/matchday.js');
  for(let n=2;n<=10;n++){
    const ids=Array.from({length:n},(_,i)=>'club'+i);
    const s={number:15,seeds:ids,circuit:{order:ids},fixtures:[],byMatch:{},firstKickoff:1};
    const html=cupView(s,ids.at(-1),{},0,id=>id,String);
    assert.ok(html.includes('tl-tree-scroll')&&html.includes('tl-own')&&ids.every(id=>html.includes(id)));
    assert.equal(playoffField(s).length,Math.min(5,n));
    assert.equal(playoffField({...s,number:14}).length,n);
    if(n>5)assert.match(seedOutlook(ids.map((id,i)=>({id,pts:n-i})),ids.at(-1),s),/진출권 밖/);
  }
});
