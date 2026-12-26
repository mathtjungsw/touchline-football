import {saleOrder,SALE_CHUNK} from '../src/direct-sales.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyEconomyRequest,blankWallet,contractCost,condition,contractQuote,renewalSums,SALE_BATCH,SALE_PRICE} from '../src/economy.js';
import {dataset} from '../src/catalog.js';
import {createStarter,defaultLineup} from '../src/game.js';
import {saleProtection,bulkEligible,marketPrices,marketFit,upgradeName,upgradeRange,budgetFor,replacementPlan,starterContracts} from '../src/squad-model.js';
import {confirmUpgrade} from '../src/upgrade-recovery.js';
import {previewRenewal} from '../src/device-renewals.js';

test('계약 누진 단가, 묶음 합계, 승계와 중복 요청',()=>{
  const q=contractQuote(36,{},3);
  assert.deepEqual(q.prices,[36,43,52]);
  assert.equal(q.amount,131);
  assert.equal(q.next,62);
  assert.equal(contractQuote(4,q.terms).amount,62);
  assert.equal(contractQuote(36,{},20).amount,6685);
  assert.deepEqual(contractQuote(4,{},5).prices,[4,5,6,7,8]);
  for(let base=4;base<=36;base++){
    const sums=renewalSums(base);
    let state={};
    for(let i=1;i<=30;i++){
      const one=contractQuote(base,state);
      assert.equal(one.amount,sums[i]-sums[i-1]);
      assert.equal(contractQuote(base,{},i).amount,sums[i]);
      state=one.terms;
    }
  }
  const w={...blankWallet(),balance:131},item={key:'k',base:36,start:0,rounds:3,remaining:30,amount:131,id:'a'};
  const projected=previewRenewal(w,item,['k']);
  assert.equal(projected.balance,0);
  assert.equal(projected.players.k.lastRenewalPrice,52);
  assert.equal(previewRenewal(projected,item,['k']),projected);
  assert.throws(()=>contractQuote(4,{},Number.MAX_SAFE_INTEGER));
});
import {listingCard} from '../src/fa-view.js';
test('같은 선수의 매물별 훈련·강화가 다른 매물과 경매 원본에 섞이지 않는다',()=>{
  const base=dataset.cards.find(c=>c.attributes.passing<17);
  const before=base.attributes.passing;
  const trained=listingCard(base,{training:{stamps:{passing:{one:100}}},player:{level:1,legacyLevel:0,upgradeGains:{passing:2}}},dataset);
  const regular=listingCard(base,{player:{level:0}},dataset);
  assert.equal(trained.attributes.passing,before+3);
  assert.equal(trained.increases.passing,1);
  assert.equal(trained.upgradeGains.passing,2);
  assert.equal(regular.attributes.passing,before);
  assert.equal(base.attributes.passing,before);
});

import {nextMembers,retainedLineups} from '../src/attendance.js';
test('시즌 종료 전 접속과 다음 시즌 신규 등록만 승계하고 이전 명단은 보존한다',()=>{
  const before=Object.fromEntries(['a','b','c','d'].map((id,i)=>[id,{at:{toMillis:()=>i===3?100:0}}]));
  const kept=nextMembers(before,{a:99,b:100,d:101},100);
  assert.deepEqual(Object.keys(kept),['a','d']);
  assert.deepEqual(retainedLineups({a:1,b:2,c:3},kept),{a:1});
  assert.equal(Object.keys(before).length,4);
  assert.equal(nextMembers(before,null,100),before);
});
const cards=new Map(dataset.cards.map(card=>[card.id,card]));

test('사전 연장은 보류액, 중복 영수증, 30경기 기본값과 전체 비용을 함께 확인한다',()=>{
  const wallet={...blankWallet(),balance:100,bids:{1:{amount:10}},players:{x:{remaining:18,level:1,failures:0}}};
  const owned=['x','y'],second={id:'b',key:'y',remaining:30,amount:30,rounds:3};
  const first={id:'a',key:'x',remaining:18,amount:60,rounds:3,rest:[second]};
  for(const rounds of [0,-1,1.5,Number.MAX_SAFE_INTEGER])
    assert.equal(previewRenewal(wallet,{...first,rounds},owned),wallet);
  const short={...wallet,balance:99};
  assert.equal(previewRenewal(short,first,owned),short);
  assert.equal(previewRenewal(wallet,first,['x']),wallet);
  const view=previewRenewal(wallet,first,owned);
  assert.equal(view.balance,10);
  assert.equal(view.players.x.remaining,48);
  assert.equal(view.players.y.remaining,60);
  const partial={...previewRenewal(wallet,{...first,rest:[]},owned),ledger:[{id:'a',kind:'renew'}]};
  assert.deepEqual(previewRenewal(partial,first,owned).players,view.players);
  assert.equal(previewRenewal(partial,first,owned).balance,10);
  assert.equal(wallet.players.x.remaining,18);
});

test('계약 연장 미리보기는 화면만 반영하고 확정 영수증 수신 후 중복 적용하지 않는다',()=>{
  const wallet={...blankWallet(),balance:50,bids:{'1':{amount:10}},
    players:{x:{remaining:9,level:2,failures:0}}};
  const intent={id:'renew-x',key:'x',remaining:9,amount:18};
  const draft=previewRenewal(wallet,intent,['x']);
  assert.deepEqual(draft.players.x,{remaining:19,level:2,failures:0});
  assert.equal(draft.balance,32);
  assert.equal(wallet.players.x.remaining,9);
  assert.equal(wallet.balance,50);
  const committed={...draft,ledger:[{id:intent.id,kind:'renew'}]};
  assert.equal(previewRenewal(committed,intent,['x']),committed);
  assert.equal(previewRenewal(wallet,intent,[]),wallet);
  assert.equal(previewRenewal(wallet,{...intent,amount:41},['x']),wallet);
  assert.equal(previewRenewal(wallet,{...intent,remaining:8},['x']),wallet);
});
const starter=createStarter(dataset.cards);
const team=defaultLineup(starter,cards);
test('주전 계약은 제출된 카드만 집계하고 잔여 경기와 라인업 자리 순으로 정렬한다',()=>{
  const remaining=[11,9,0,3,4,10,1,3,13,30,30];
  const wallet={...blankWallet(),balance:100,players:Object.fromEntries(team.ids.map((id,i)=>[id,{remaining:remaining[i]}]))};
  const owned=new Set(starter);
  const rows=starterContracts(team,owned,wallet);
  assert.deepEqual(rows.rows.map(row=>row.remaining),[0,1,3,3,4,9,10,11,13,30,30]);
  assert.deepEqual(rows.rows.filter(row=>row.remaining===3).map(row=>row.id),[team.ids[3],team.ids[7]]);
  assert.equal(rows.rows.find(row=>row.id===team.ids[0]).position,'GK');
  assert.equal(rows.expired,1);
  assert.equal(rows.urgent,3);
  assert.equal(rows.rows[0].renewalCount,0);
  const renewed=structuredClone(wallet);
  renewed.players[team.ids[1]].renewalCount=3;
  assert.equal(starterContracts(team,owned,renewed).rows.find(r=>r.id===team.ids[1]).renewalCount,3);
  assert.deepEqual([...rows.ids],team.ids);
  const preview=previewRenewal(wallet,{id:'renew-starter',key:team.ids[1],remaining:9,amount:18},starter);
  assert.equal(starterContracts(team,owned,preview).rows.find(row=>row.id===team.ids[1]).remaining,19);
  assert.equal(starterContracts(team,owned,wallet).rows.find(row=>row.id===team.ids[1]).remaining,9);
  const incomplete={...team,ids:team.ids.with(1,team.ids[2]).with(3,null)};
  assert.equal(starterContracts(incomplete,owned,wallet).rows.length,9);
  assert.equal(starterContracts(null,owned,wallet).rows.length,0);
});
test('계약 대비 잔액에서 보류액을 빼고 겹치는 선수를 한 번만 센다',()=>{
  const wallet={...blankWallet(),balance:127,bids:{a:{amount:33}},players:{
    a:{remaining:1},b:{remaining:0},c:{remaining:3},d:{remaining:4}}};
  const forecast=budgetFor({ids:['a','a','b','c','d']},['a','b','c','d'],wallet,id=>
    id==='a'?{tier:'S',overall:91,scouting:{trait:'x'}}:{tier:'A',overall:82});
  assert.deepEqual([forecast.cost,forecast.free,forecast.expired,forecast.targets.length],[72,22,1,3]);
  assert.equal(forecast.free-40,-18);
});

test('복수 만료의 대체 선수는 중복되지 않으며 원본 계약을 차감하지 않는다',()=>{
  const wallet=blankWallet(),original=structuredClone(team);
  wallet.players[team.ids[0]]={remaining:1};wallet.players[team.ids[1]]={remaining:1};
  const plan=replacementPlan(team,starter,wallet,cards,starter,id=>cards.get(id),1);
  assert.equal(plan.length,2);assert.equal(new Set(plan.map(row=>row.sub)).size,2);
  assert.ok(plan.every(row=>!row.loan&&Number.isFinite(row.change)));
  assert.deepEqual(team,original);
  assert.equal(condition(wallet,team.ids[0]).remaining,1);
  const loans=replacementPlan(team,team.ids,wallet,cards,starter,id=>cards.get(id),1);
  assert.ok(loans.every(row=>row.loan));
});

test('강화 후보와 표본은 상한, 강화 단계와 원본을 보존한다',()=>{
  const card=cards.get(starter[0]),copy=structuredClone(card);
  const weights=dataset.overallProfileWeights[card.profile]||dataset.overallWeights[card.position];
  const sample=upgradeRange(card,card,weights,4);
  assert.equal(sample.count,7);assert.ok(sample.low>=card.overall&&sample.high>=sample.low);
  assert.deepEqual(sample,upgradeRange(card,card,weights,4));
  assert.deepEqual(card,copy);
  const maxed={...card,attributes:Object.fromEntries(Object.keys(card.attributes).map(key=>[key,20]))};
  assert.equal(upgradeRange(maxed,card,weights,0),null);
  assert.match(upgradeName({outcome:'destroyed',level:2}),/소멸/);
});

test('판매 대상에서 보호·S·강화 선수를 제외하고 등급 조건을 지킨다',()=>{
  const protectedIds=saleProtection(['a'],['b'],['c']);
  const wallet={players:{d:{level:1}}};
  for(const id of ['a','b','c','d'])assert.equal(bulkEligible({id,tier:'C'},wallet,protectedIds),false);
  assert.equal(bulkEligible({id:'e',tier:'S'},wallet,protectedIds),false);
  assert.equal(bulkEligible({id:'e',tier:'B'},wallet,protectedIds,'C'),false);
  assert.equal(bulkEligible({id:'e',tier:'B'},wallet,protectedIds,'B'),true);
  assert.equal(bulkEligible({id:'e',tier:'C'},wallet,protectedIds,'B'),false);
  assert.equal(bulkEligible({id:'e',tier:'B'},wallet,protectedIds,'BC'),true);
  assert.equal(bulkEligible({id:'e',tier:'C'},wallet,protectedIds,'BC'),true);
  assert.equal(bulkEligible({id:'e',tier:'A'},wallet,protectedIds,'BC'),false);
  assert.equal(bulkEligible({id:'c',tier:'B'},wallet,protectedIds,'B'),false);
  assert.equal(bulkEligible({id:'d',tier:'B'},wallet,protectedIds,'BC'),false);
  assert.equal(bulkEligible({id:'e',tier:'A'},wallet,protectedIds,'all'),true);
});

test('새 일괄판매는 시즌별로 묶고 기존 선택 순서와 가격은 보존한다',()=>{
  const groups=Array.from({length:8},(_,i)=>dataset.cards.filter(c=>c.id.includes('-'+(2010+i)+'-')).slice(0,12));
  const keys=Array.from({length:96},(_,i)=>groups[i%8][Math.floor(i/8)].id);
  const original=[...keys],sorted=saleOrder(keys);
  assert.deepEqual(keys,original);
  assert.deepEqual([...sorted].sort(),[...original].sort());
  for(let i=0;i<sorted.length;i+=SALE_CHUNK){
    const group=sorted.slice(i,i+SALE_CHUNK);
    assert.equal(new Set(group.map(id=>id.split('-')[1])).size,1);
  }
  const total=list=>list.reduce((sum,id)=>sum+SALE_PRICE[cards.get(id).tier],0);
  assert.equal(total(sorted),total(original));
});

test('판매 경계 4·5·67·68·101장과 보호 중단 후 재검토에서 카드·가격이 중복되지 않는다',()=>{
  const extras=dataset.cards.map(c=>c.id).filter(id=>!starter.includes(id));
  for(const size of [4,5,67,68,101])for(const batch of [4,SALE_BATCH]){
    const list=extras.slice(0,size);
    const club={owned:[...starter,...list]},wallet=blankWallet(),removed=[];
    let total=0;
    for(let start=0;start<list.length;start+=batch) {
      const keys=list.slice(start,start+batch);
      const request={id:'test-'+start,kind:'sell',keys};
      if(start===4){
        assert.throws(()=>applyEconomyRequest({club,wallet,request,cards,protectedIds:[keys.at(-1)],now:start}));
        assert.equal(wallet.balance,total);assert.equal(club.owned.length,starter.length+list.length-start);
      }
      const result=applyEconomyRequest({club,wallet,request,cards,protectedIds:team.ids,now:start});
      removed.push(...result.removed);
      total+=wallet.ledger[0].sold.reduce((sum,card)=>sum+card.price,0);
      assert.throws(()=>applyEconomyRequest({club,wallet,request,cards,protectedIds:team.ids,now:start}));
    }
    assert.equal(wallet.balance,total);
    assert.equal(total,list.reduce((n,id)=>n+SALE_PRICE[cards.get(id).tier],0));
    assert.deepEqual(club.owned,starter);
    assert.deepEqual(removed,list);
  }
});

test('비공개 시장 진행중 입찰과 유찰은 참고가에 섞이지 않는다',()=>{
  const card=cards.get(starter[0]);
  const history=[{status:'open',items:[{card:card.id,amount:1000,uid:'other'}]},
    {status:'closed',items:[{card:card.id,uid:'t',amount:50},{card:card.id,uid:'',amount:0},
    {card:starter[1],uid:'u',amount:42},{card:card.id,uid:'j',amount:61}]}];
  assert.ok(contractCost(card)>0);
  const {same,similar}=marketPrices(card,history,cards);
  assert.deepEqual(same,{count:2,unsold:1,min:50,max:61,median:55.5});
  assert.equal(similar.count,1);assert.equal(marketFit(team,card,id=>cards.get(id)).position,'GK');
});

test('강화 저장 응답을 놓쳐도 기존 영수증만 조회하고 횟수를 제한한다',async()=>{
  const work=new Promise(()=>{}),receipt={id:'initial',outcome:'success'};
  let checks=0;
  const recovered=await confirmUpgrade(work,async()=>++checks===2?receipt:null,{delays:[1,1,1]});
  assert.deepEqual(recovered.receipt,receipt);assert.equal(checks,2);
  checks=0;
  const pending=await confirmUpgrade(work,async()=>{checks++;return null;},{delays:[1,1,1]});
  assert.equal(pending.uncertain,true);assert.equal(checks,3);
  const fast=await confirmUpgrade(Promise.resolve({receipt}),()=>{throw Error('no extra read');});
  assert.deepEqual(fast.receipt,receipt);
  const hidden=await confirmUpgrade(work,()=>{throw Error('no background read');},{canCheck:()=>false,delays:[1]});
  assert.equal(hidden.uncertain,true);
});

import {ratingDisplay,loadWithRetry} from '../src/lineup-display.js';
import {lineupSlots} from '../src/formation.js';

test('lineup display retains only confirmed values for matching placements',()=>{
  const view=ratingDisplay(),card=dataset.cards.find(c=>c.attributes && c.position==='FW');
  const slots=lineupSlots({formation:'4-4-2'});
  const rating=(ready,slot=slots[9])=>view.rating(card,slot,ready).value;
  assert.equal(rating(false),'…');
  const value=rating(true);
  assert.equal(typeof value,'number');
  assert.equal(view.rating({...card,attributes:null},slots[9],true).value,value);
  assert.equal(rating(false,slots[1]),'…');
  view.retain([]);
  assert.equal(rating(false),'…');
  rating(true);view.clear();
  assert.equal(rating(false),'…');
});
test('detail loading deduplicates and waits for network, then retries twice',async()=>{
  let online=false,calls=0,redraws=0;
  const queue=[],loads=loadWithRetry({online:()=>online,schedule:(fn,ms)=>queue.push({fn,ms}),cancel:()=>{}});
  const run=()=>loads.run('details',()=>{if(++calls<4)throw Error();},()=>redraws++);
  run();run();assert.equal(calls,0);
  online=true;loads.resume();run();
  for(const ms of [2000,5000]){
    const next=queue.shift();assert.equal(next.ms,ms);await next.fn();
  }
  assert.ok(loads.failed());loads.retry();await Promise.resolve();
  assert.equal(calls,4);assert.equal(redraws,2);assert.ok(!loads.failed());
});
import {withProjectionWallet} from '../src/device-settlement.js';

test('팩 개봉은 지갑 불일치 때만 한 번 재조회하고 한도 초과와 구단 변경 때는 중단한다',async()=>{
  const hint={gameSeq:1},calls=[];
  const commit=async wallet=>{
    calls.push(wallet);
    if(wallet)throw Object.assign(Error('changed'),{code:'permission-denied'});
    return 'saved';
  };
  assert.equal(await withProjectionWallet(hint,()=>true,commit),'saved');
  assert.deepEqual(calls,[hint,undefined]);
  await assert.rejects(withProjectionWallet(hint,()=>false,commit),/changed/);
  let attempts=0;
  await assert.rejects(withProjectionWallet(hint,()=>true,async()=>{
    attempts++;throw Object.assign(Error('quota'),{code:'resource-exhausted'});
  }),/quota/);
  assert.equal(attempts,1);
  assert.equal(calls.length,3);
});

import {runAutoUpgrade,autoLimit,stopReason,maxSpend} from '../src/auto-upgrade.js';

test('auto upgrades protect each tier, carry failures and stop at the quoted budget',async()=>{
  const base={tier:'S',level:0,failures:0,available:500};
  assert.equal(maxSpend(base),367);
  for(const [tier,cap] of Object.entries({S:4,A:3,B:2,C:1})){
    assert.equal(autoLimit(tier),cap);
    assert.equal(maxSpend({...base,tier,failures:cap}),0);
  }
  async function play(initial,results){
    let state={...base,...initial},i=0;
    const run=await runAutoUpgrade({start:state,id:'a',read:()=>state,render:()=>{},wait:()=>{},cancelled:()=>false,
      attempt:async action=>{
        const {level,failures}=state,outcome=results[i++],delta=-[12,20,30,45,65][level];
        if(!outcome)return 'pending';
        state={...state,available:state.available+delta,level:level+(outcome==='success'),failures:failures+(outcome==='failure')};
        return {id:String(i),level,failures,delta,available:state.available,outcome,card:action.key};
      }});
    assert.equal(i,results.length);
    return run;
  }
  const r=await play({level:2,failures:3},['success','failure']);
  assert.equal(r.spent,75);
  assert.equal(r.failures,4);
  assert.equal((await play({available:12},['success'])).spent,12);
  assert.equal((await play({available:11},[])).spent,0);
  assert.equal((await play({},[null])).reason,'pending');
  assert.ok(stopReason({...base,level:5}));
  assert.equal((await play({},[...Array(4).fill('success'),...Array(4).fill('failure')])).spent,367);
});

import {saleCandidates,saleLabel,updatePackSale,packOptions as revealOptions} from '../src/pack-options.js';
import {unpackCards} from '../src/game.js';

test('빠른 공개와 등급별 판매는 독립적이며 기존 카드와 팩 내 중복을 보호한다',()=>{
  const cards=new Map(['S','A','B','C','B1','C1'].map(id=>[id,{tier:id[0]}]));
  const ids=['S','A','B','B','C','B1','C1'];
  const pack={cards:ids,...unpackCards(['B1'],ids)};
  assert.equal(pack.duplicates,2);
  for(let i=0;i<8;i++){
    const prefs=revealOptions({fast:!!(i&1),B:!!(i&2),C:!!(i&4)});
    assert.deepEqual(saleCandidates(pack,prefs,cards,new Set(['C1'])),[...(prefs.B?['B']:[]),...(prefs.C?['C']:[])]);
    assert.deepEqual(saleCandidates({...pack,alreadyRedeemed:true},prefs,cards,new Set()),[]);
  }
  pack.sale={id:'x',keys:['B','C'],processed:0,status:'pending'};
  const saved={kind:'sell',id:'x',keys:['C','B'],processed:1,awarded:1,status:'partial'};
  updatePackSale(pack,{...saved,id:'other'});
  assert.equal(pack.sale.processed,0);
  updatePackSale(pack,saved);
  assert.equal(saleLabel(pack,4),'판매 완료');
  assert.equal(saleLabel(pack,2),'판매 보류');
  assert.equal(saleLabel(pack,3),'중복 · 교환권');
  assert.equal(saleLabel(pack,5),'중복 · 교환권');
});

import {axes,advice,quote,advantage} from '../src/comparison.js';
import {lineupRating as comparisonRating} from '../src/player-positions.js';
test('comparison uses actual slot, keeper scales, opposite advantages and next renewal cost',()=>{
 const a={...dataset.cards.find(c=>c.position==='FW'),overall:90,positions:'LW|RW|R1'};
 const b={...a,overall:89,positions:'ST||R1'};
 const g=dataset.cards.find(c=>c.position==='GK');
 assert.equal(comparisonRating(a,{detail:'RW'}).value,86);
 assert.equal(comparisonRating(g,{detail:'RW'}).value,null);
 assert.equal(axes(g)[0][1],g.attributes.reflexes);
 assert.equal(axes(a).length,6);
 assert.equal(advantage(12,15,true),3);
 assert.equal(advantage(null,15),0);
 assert.equal(quote(a,{}),contractCost(a));
 assert.equal(quote(a,{renewalCount:1,renewalBasePrice:25,lastRenewalPrice:25}),30);
 assert.match(advice([a,b],{detail:'LW'},'측면',dataset.ratingLabelsKo),/높습니다/);
 assert.match(advice([a,g],{detail:'LW'},'측면',dataset.ratingLabelsKo),/보류/);
});

import {arrangeLabels} from '../src/pitch-labels.js';
import {gridSlot as pitchSlot} from '../src/grid.js';
test('fixed grid leaves central defenders at submitted coordinates and moves only captions',()=>{
  for(const cells of [[63,46,40,57,52,7,20,24,59,4,1],[63,45,46,47,48,49,50,51,52,53,58]]){
  const players=cells.map(cell=>{
    const {x,y}=pitchSlot(cell);
    return {x:x*360,y:y*440,r:17,width:88,height:30,badge:[46,47,48,52].includes(cell)?[36,16]:null};
  });
  const copy=structuredClone(players),layout=arrangeLabels(players,360,440);
  assert.deepEqual(players,copy);
  assert.deepEqual(layout,arrangeLabels(players,360,440));
  const boxes=players.map(({x,y,r})=>({x:x-r,y:y-r,w:r*2,h:r*2}));
  for(const b of layout.flatMap(row=>[row.badge,row.label]).filter(Boolean)){
    assert.ok(b.x>=0&&b.y>=0&&b.x+b.w<=360&&b.y+b.h<=440);
    assert.ok(!boxes.some(a=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y));
    boxes.push(b);
  }
  }
});
