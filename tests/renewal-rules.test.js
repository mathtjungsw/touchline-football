import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,updateDoc,writeBatch,Timestamp} from 'firebase/firestore';
import {cardSeasons,catalogRelease,dataset} from '../src/catalog.js';
import {newOnlineSeason} from '../src/league.js';
import {blankWallet,contractCost,condition,contractQuote,renewalSums} from '../src/economy.js';
import {improveCard,cardEnhancement} from '../src/training.js';
import {settleDeviceRenewal} from '../src/device-renewals.js';
import {renewalPriceTable} from '../tools/renewal-prices.mjs';

import {settleDeviceUpgrade} from '../src/device-upgrades.js';

test('기기 연장은 실제 가격, 입찰 보류액, 중복 차감, 계약 조건과 경기용 기록을 검증한다',async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-touchline-renewal',firestore:{host:'127.0.0.1',port:Number(process.env.RENEW_PORT||8280),
    rules:readFileSync(new URL(process.env.RENEW_PORT?'../firestore.live.rules':'../firestore.rules',import.meta.url),'utf8')}});
  try{
    await env.clearFirestore();
    const db=env.authenticatedContext('club').firestore(),other=env.authenticatedContext('other').firestore();
    const edition=cardSeasons[0],cards=new Map(edition.cards.map(p=>[p.id,p]));
    const card=edition.cards.find(p=>p.nameKo==='박지성');
    const midfield=edition.cards.find(p=>p.position==='MF'&&!dataset.overallProfileWeights[p.profile]&&p.id!==card.id);
    const threshold=edition.cards.find(p=>p.tier!=='SS'&&p.overall>=80&&p.id!==card.id&&p.id!==midfield.id);
    const fresh=edition.cards.find(p=>p.tier==='C'&&p.id!==midfield.id&&p.id!==threshold.id&&p.id!==card.id);
    const ss=edition.cards.find(p=>p.tier==='SS'&&p!==midfield);
    const now=Date.now(),owned=[ss.id,card.id,midfield.id,threshold.id,fresh.id];
    const skill=Object.keys((dataset.overallProfileWeights[card.profile]||dataset.overallWeights[card.position]))[0];
    const player={remaining:0,level:2,failures:1,legacyLevel:1,upgradeGains:{[skill]:1}};
    const wallet={...blankWallet(),balance:200,bids:{'1':{amount:45}},players:{
      [ss.id]:{level:0,failures:0,remaining:30,ssAt:3,ssPrice:62,renewalCount:3,lastRenewalPrice:52,renewalBasePrice:36},[card.id]:player,[midfield.id]:{remaining:9,level:0,failures:0},[threshold.id]:{remaining:11,level:0,failures:0},
    }};
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore(),batch=writeBatch(admin);
      for(const base of [72,contractCost(threshold),contractCost(fresh)])batch.set(doc(admin,'renewalRates/'+base),{sums:renewalSums(base)});
      batch.set(doc(admin,'system/league'),{seasonId:'s2',deviceGames:true,browserRenewals:true,koreaRatingsAt:1,catalogRelease});
      batch.set(doc(admin,'seasons/s2'),{...newOnlineSeason(2,now,now+3600000),engine:'5'});
      batch.set(doc(admin,'clubs/club'),{owned});
      batch.set(doc(admin,'clubs/other'),{owned:[]});
      batch.set(doc(admin,'wallets/club'),wallet);
      batch.set(doc(admin,'cardRegistries',catalogRelease,'seasons',edition.season,'blocks','contract-renewals-v2'),renewalPriceTable(edition));
      batch.set(doc(admin,'workshops/club/players',card.id),{stamps:{[skill]:{first:Timestamp.fromMillis(now-5000)}}});
      await batch.commit();
    });
    const request=(key,remaining,amount)=>({kind:'renew',id:randomUUID(),key,remaining,amount,reset:''});
    const send=(intent,deck=cards,connection=db)=>settleDeviceRenewal(connection,{uid:'club',seasonId:'s2',intent,cards:deck,clock:Date.now});
    const improved=improveCard(card,{[skill]:1},dataset.overallWeights,dataset.overallProfileWeights,cardEnhancement(player));
    const price=contractCost(improved),first=request(card.id,0,price);
    assert.equal(price,36);
    const forgedCard={...card,overall:40,scouting:{}};
    const forgedDeck=new Map(cards).set(card.id,forgedCard);
    await assertFails(send(request(card.id,0,contractCost(forgedCard)),forgedDeck));
    await assertFails(send(first,cards,other));
    await assertFails(updateDoc(doc(db,'wallets/club'),{['players.'+card.id+'.remaining']:50}));
    assert.equal((await getDoc(doc(db,'wallets/club'))).data().balance,200);

    const [a,b]=await Promise.all([send(first),send(first)]);
    for(const result of [a,b]){
      assert.equal(result.receipt.id,first.id);
      assert.equal(result.receipt.remaining,10);
      assert.equal(result.receipt.delta,-price);
    }
    const after=(await getDoc(doc(db,'wallets/club'))).data();
    assert.equal(after.balance,200-price);
    assert.deepEqual(condition(after,card.id),{...player,...contractQuote(price).terms,remaining:10});
    assert.equal(after.ledger.length,1);
    await assert.rejects(send(request(card.id,0,price)),/남은 계약이 바뀌었습니다/);
    const source=(await getDoc(doc(db,'matchBooks/club/source/current'))).data();
    const version=(await getDoc(doc(db,'matchBooks/club/versions',source.version))).data();
    assert.deepEqual(version.players,after.players);
    await env.withSecurityRulesDisabled(async ctx=>updateDoc(doc(ctx.firestore(),'wallets/club'),{balance:600}));
    assert.equal((await send(request(card.id,10,43))).receipt.last,43);
    const long={...request(threshold.id,11,contractQuote(contractCost(threshold),{},3).amount),rounds:3};
    assert.equal((await settleDeviceRenewal(db,{uid:'club',seasonId:'s2',intent:long,cards,clock:Date.now,
      live:{season:{engine:'5',pending:0},seq:0}})).receipt.remaining,41);
    assert.equal((await send(long)).receipt.remaining,41);
    await assert.rejects(send({...request(threshold.id,41,contractCost(threshold)),rounds:2}),/비용/);
    const second=request(midfield.id,9,contractCost(midfield));
    assert.equal((await send(second)).receipt.remaining,19);
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore();
      await updateDoc(doc(admin,'wallets/club'),{balance:500});
    });
    assert.equal((await send({...request(fresh.id,30,contractQuote(contractCost(fresh),{},5).amount),rounds:5})).receipt.remaining,80);
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore();
      await updateDoc(doc(admin,'wallets/club'),{balance:45});
    });
    await assert.rejects(send(request(card.id,20,52)),/포인트가 부족/);
    assert.equal((await getDoc(doc(db,'wallets/club'))).data().balance,45);
    await env.withSecurityRulesDisabled(async ctx=>updateDoc(doc(ctx.firestore(),'wallets/club'),{balance:500}));
    assert.equal((await send({...request(ss.id,30,211),rounds:2})).receipt.remaining,50);
    assert.equal((await send(request(ss.id,50,179))).receipt.remaining,60);
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore(),batch=writeBatch(admin);
      batch.update(doc(admin,'system/league'),{browserUpgrades:true,randomUpgradeAt:1,steppedUpgradesAt:1});
      const path='cardRegistries/'+catalogRelease+'/seasons/'+edition.season;
      batch.set(doc(admin,path),{cards:{[ss.id]:'SS'},buckets:{[ss.id.at(-1)]:'test'}});
      batch.set(doc(admin,path+'/blocks/test'),{cards:{[ss.id]:{tier:'SS',attributes:ss.attributes}}});
      batch.set(doc(admin,'workshops/club'),{slots:['','','']});
      await batch.commit();
    });
    const intent={kind:'upgrade',auto:true,id:randomUUID(),key:ss.id,amount:0,failures:0,confirmed:false,roll:0};
    const opts={uid:'club',seasonId:'s2',intent,cards,clock:Date.now,randomUpgrade:true,steppedUpgrade:true};
    const upgraded=await settleDeviceUpgrade(db,opts);
    assert.equal(upgraded.receipt.delta,-36);
    assert.equal((await settleDeviceUpgrade(db,opts)).receipt.id,intent.id);
    assert.equal((await getDoc(doc(db,'wallets/club'))).data().balance,74);
  }finally{await env.cleanup();}
});
