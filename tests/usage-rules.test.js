import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,writeBatch,updateDoc} from 'firebase/firestore';
import {dataset,catalogRelease,cardSeason} from '../src/catalog.js';
import {blankWallet} from '../src/economy.js';
import {newOnlineSeason} from '../src/league.js';
import {collectGameCredits} from '../src/device-settlement.js';
import {usageReport} from '../src/firestore-usage.js';
import {settleDirectSale} from '../src/direct-sales.js';
import {openGiftPack} from '../src/gift-packs.js';

test('계약 100명, 선물 15팩, 판매 60장 정상 경로의 직접 조회와 저장 요청',async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-touchline-budget',firestore:{
    host:'127.0.0.1',port:8280,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  try{
    await env.clearFirestore();
    const cards=new Map(dataset.cards.map(c=>[c.id,c])),owned=[...cards.keys()].slice(0,100);
    const sale=owned.slice(30,90),job='targetedGift00000001',path='clubs/u/gifts/'+job;
    const kickoff=Date.now()-10000,id=crypto.randomUUID();
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore(),b=writeBatch(admin),put=(path,data)=>b.set(doc(admin,path),data);
      put('system/league',{deviceGames:true,seasonId:'s1',catalogRelease,browserSales:true,packsPaused:false});
      put('seasons/s1',{...newOnlineSeason(1,kickoff,kickoff),engine:'5',pending:0,roundFixtures:[]});
      put('clubs/u',{owned,tickets:0,openedStandard:0,lineupHead:{ids:owned.slice(0,11)},pendingPack:''});
      put('wallets/u',blankWallet());
      put('matchBooks/u',{seq:1,sid:'s1',mid:'m'});
      put('matchBooks/u/games/1',{seq:1,sid:'s1',mid:'m',ready:kickoff+120000,kickoff,contractIds:owned,used:owned.slice(0,11)});
      put(path,{quantity:15,opened:0,remaining:15,pending:false,prepared:15});
      const fresh=[...cards.keys()].slice(100,145);
      for(let i=0;i<15;i++)put(path+'/packs/'+i,{index:i,cards:fresh.slice(3*i,3*i+3)});
      put('economyRequests/u',{id,kind:'sell',keys:sale,status:'pending',route:'direct',processed:0,awarded:0,receipt:''});
      put('cardRegistries/'+catalogRelease+'/seasons/'+cardSeason(cards.get(sale[0])),{cards:Object.fromEntries(sale.map(k=>[k,cards.get(k).tier]))});
      await b.commit();
    });
    const db=env.authenticatedContext('u').firestore();
    await collectGameCredits(db,'u',()=>kickoff+100,1,cards);
    const wallet=(await getDoc(doc(db,'wallets/u'))).data();
    assert.equal(wallet.gameSeq,1);
    assert.ok(owned.every(k=>wallet.players[k]?.remaining===29));
    const gift=doc(db,path);
    await assertFails(updateDoc(gift,{pending:true,batch:10}));
    for(let i=0;i<15;i+=5){
      const result=await openGiftPack(db,'u',job,i,()=>true,true,{id:job,opened:i,remaining:15-i},5,undefined,wallet);
      assert.equal(result.cards.length,15);
      assert.deepEqual(result.fresh,Array(15).fill(true));
      assert.ok(result.version);
      assert.equal((await getDoc(doc(db,'matchBooks/u/source/current'))).data().version,result.version);
    }
    const profile=(await getDoc(doc(db,'clubs/u'))).data();
    assert.equal(profile.tickets,1);
    assert.equal(profile.owned.length,145);
    const year26={renew:2,reset:2,lotto:[100]};
    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'wallets/u'),{year26}));
    const resume=()=>settleDirectSale(db,{uid:'u',requestId:id,seasonId:'s1',cards,clock:Date.now,deviceGames:true});
    const result=await resume();
    assert.equal(result.processed,60);
    assert.equal((await getDoc(doc(db,'clubs/u'))).data().owned.length,85);
    const stats=usageReport();
    for(const k of ['contracts-and-rewards','gift-packs','direct-sales'])console.log(k,stats[k]);
    assert.equal(stats['contracts-and-rewards'].reads,3);
    assert.equal(stats['gift-packs'].reads,18);
    assert.equal(stats['direct-sales'].reads,24);
    const after=(await getDoc(doc(db,'wallets/u'))).data();
    assert.deepEqual(after.year26,year26);
    await assertFails(updateDoc(doc(db,'wallets/u'),{'year26.renew':99}));
    assert.equal((await resume()).status,'complete');
    assert.deepEqual((await getDoc(doc(db,'wallets/u'))).data(),after);
  }finally{await env.cleanup();}
});
