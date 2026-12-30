import test from 'node:test';
import assert from 'node:assert/strict';
import {allCardSeasons,dataset} from '../src/catalog.js';
import {contractCost,contractQuote,upgradePrice} from '../src/economy.js';
import {packFor,fixtureCards} from '../src/game.js';
import {addPack,jobKey,totalPacks,packQueue} from '../src/all-packs.js';
import {signature} from '../src/ss.js';

test('승급된 모든 시즌의 실제 가중치·수상 등급·재현 원본을 보존한다',()=>{
  for(const s of allCardSeasons){
    const cards=new Map(s.cards.map(c=>[c.id,c]));
    const replay=fixtureCards(cards,Date.parse('2026-12-29T00:00:00Z'));
    for(const card of s.cards){
      const prior=card.ssBefore||card.gradeBefore;
      if(!prior)continue;
      assert.equal(replay.get(card.id).tier,prior.tier);
      const weights=Object.entries(dataset.overallProfileWeights[card.profile]||dataset.overallWeights[card.position]);
      const actual=Math.round(5*weights.reduce((n,[k,v])=>n+card.attributes[k]*v,0)/weights.reduce((n,[,v])=>n+v,0));
      assert.equal(actual,card.overall,card.id);
      assert.ok(card.overall>=prior.overall);
      for(const [key,val] of Object.entries(card.attributes))assert.ok(val>=prior.attributes[key]&&val<=20);
      if(card.ssBefore){
        assert.ok(!card.awards.includes('youth'));assert.equal(card.tier,'SS');assert.ok(signature[card.scouting.trait]);
        assert.equal(contractCost(card),72);assert.ok(card.overall>=95&&card.overall<=97);
      }else assert.equal(card.tier,prior.tier==='B'?'A':'S');
    }
  }
});
test('일반팩 1만 추첨 구간과 SS 승급 첫 할인·일괄 연장',()=>{
  const deck=dataset.cards,byId=new Map(deck.map(c=>[c.id,c.tier]));
  const counts={SS:0,S:0,A:0,B:0,C:0};
  for(let i=0;i<10000;i++)counts[byId.get(packFor(deck,()=>i/10000)[0])]++;
  assert.deepEqual(counts,{SS:5,S:200,A:1200,B:3600,C:4995});
  const start={renewalCount:3,lastRenewalPrice:52,renewalBasePrice:36,ssAt:3,ssPrice:62};
  assert.deepEqual(contractQuote(72,start,3).prices,[62,149,179]);
  const next={...start,...contractQuote(72,start).terms};
  assert.equal(contractQuote(72,next).amount,149);
  assert.deepEqual([0,1,2,3,4].map(n=>upgradePrice('SS',n)),[36,60,90,135,195]);
});
test('모두 개봉 수량, 예약 우선, 선택팩 제외, 중복 지급 방지와 결과 합산',()=>{
  const rewards={matches:[],support:[],quizzes:[]};
  for(const n of [0,1,4,5,6,30,128,500]){
    const jobs=packQueue({},[],rewards,[{id:'a',opened:3,remaining:n},{id:'skip',picks:['a'],remaining:1}]);
    assert.equal(totalPacks(jobs),n);
    assert.equal(new Set(jobs.map(jobKey)).size,jobs.length);
    assert.ok(jobs.every(j=>[1,5].includes(j.n)&&j.id==='a'));
  }
  const mixed=packQueue({pendingPack:'shop-1'},[{id:'shop-1'},{id:'shop-1'},{id:'p',position:'GK'}],rewards,
    [{id:'old',stockVersion:1,remaining:2,opened:0},{id:'b',pending:true,batch:5,remaining:6,opened:2}]);
  assert.equal(totalPacks(mixed),9);
  assert.ok(mixed[0].resume);assert.equal(mixed.filter(j=>j.n===5).length,1);
  const run={ids:[],kept:[],duplicates:0,sold:0,bonus:0,points:0};
  const pack={cards:['a','a','b'],fresh:[true,false,true],sale:{keys:['a'],processed:1,awarded:3},duplicates:1};
  addPack(run,pack);addPack(run,{...pack,alreadyRedeemed:true});
  assert.deepEqual(run.kept,['b']);assert.equal(run.points,3);assert.equal(run.ids.length,3);
});
