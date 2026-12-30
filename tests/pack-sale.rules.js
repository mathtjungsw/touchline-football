import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,writeBatch,updateDoc,runTransaction} from 'firebase/firestore';
import {dataset,catalogRelease,cardSeason} from '../src/catalog.js';
import {blankWallet} from '../src/economy.js';
import {newOnlineSeason} from '../src/league.js';
import {collectGameCredits} from '../src/device-settlement.js';
import {usageReport} from '../src/firestore-usage.js';
import {packCredit} from '../src/squad-rewards.js';
import {packQueue} from '../src/all-packs.js';
import {openQueuedGift,openGiftPack,settleOpenedCards,claimChristmas} from '../src/gift-packs.js';

test('기념 5팩 개봉 및 12장 자동판매 단일 정산',async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-touchline-autosale',firestore:{
    host:'127.0.0.1',port:8280,rules:readFileSync(new URL('../firestore.live.rules',import.meta.url),'utf8')}});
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
      const candidates=dataset.cards.slice(150);
      const fresh=['B','C','A'].flatMap(t=>candidates.filter(c=>c.tier===t).slice(0,t==='A'?33:6).map(c=>c.id));
      for(let i=0;i<15;i++)put(path+'/packs/'+i,{index:i,cards:fresh.slice(3*i,3*i+3),B:i<2?fresh.slice(3*i,3*i+3):[],C:i>=2&&i<4?fresh.slice(3*i,3*i+3):[]});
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
    const result=await openGiftPack(db,'u',job,0,()=>true,true,{id:job,opened:0,remaining:15},5,undefined,wallet,{B:true,C:true});
    const stats=usageReport()['gift-packs'];
    console.log(stats);
    assert.equal(result.sale.processed,12);
    assert.equal(result.sale.awarded,24);
    assert.equal(stats.reads,7);
    assert.equal(stats.writes,6);
    assert.equal((await getDoc(doc(db,'clubs/u'))).data().owned.length,103);
    const w=doc(db,'wallets/u'),account=(await getDoc(w)).data();
    assert.equal(account.balance,wallet.balance+24);
    await assertFails(updateDoc(w,{balance:account.balance+24}));
    await assert.rejects(openGiftPack(db,'u',job,0,()=>true,true,{id:job,opened:0,remaining:15},5,undefined,wallet,{B:true,C:true}));
    assert.equal((await getDoc(w)).data().balance,account.balance);
    const draw=[...cards.keys()].slice(200,203),owner=doc(db,'clubs/u');
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore(),b=writeBatch(admin);
      b.update(doc(admin,'clubs/u'),{invite:'seat',pendingPack:'shop-1',receiptIds:[]});
      b.set(doc(admin,'invites/seat/packs/shop-1'),{kind:'shop',cards:draw});
      b.set(doc(admin,'cardRegistries/'+catalogRelease+'/seasons/'+cardSeason(cards.get(draw[0]))),{cards:{[draw[0]]:'C',[draw[1]]:'B',[draw[2]]:'C'}});
      await b.commit();
    });
    const open=first=>runTransaction(db,async tx=>{
      const snap=(await tx.get(owner)).data();
      const tiers=new Map([[draw[0],first],[draw[1],'B'],[draw[2],'C']]);
      const result=await settleOpenedCards(db,tx,'u','shop-1',snap,draw,snap.owned.concat(draw),{B:true,C:true,tiers},account);
      tx.update(owner,{owned:result.kept,...packCredit(snap,draw,0).fields,pendingPack:'',receiptIds:['shop-1']});
    });
    await assertFails(open('B'));
    await open('C');
    assert.equal((await getDoc(w)).data().balance,account.balance+5);
    const picks=dataset.cards.filter(c=>c.tier==='S'&&!owned.includes(c.id)).slice(-3).map(c=>c.id);
    const box='TLChristmas2026Gift1';
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore(),b=writeBatch(admin);
      b.set(doc(admin,'clubs/u/gifts/'+box),{quantity:1,prepared:1,remaining:1,opened:0,pending:true,picks});
      await b.commit();
    });
    const before=(await getDoc(owner)).data();
    const forged=writeBatch(db);
    forged.update(owner,{owned:before.owned.concat(draw[0]),lastGift:{job:box,index:0,pick:draw[0]}});
    forged.update(doc(db,'clubs/u/gifts/'+box),{remaining:0,opened:1,pending:false});
    await assertFails(forged.commit());
    const results=await Promise.allSettled(picks.slice(0,2).map(k=>claimChristmas(db,'u',box,k)));
    if(!results.some(r=>r.status==='fulfilled'))throw results[0].reason;
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    const after=(await getDoc(owner)).data();
    assert.equal(after.owned.length,before.owned.length+1);
    assert.equal(after.openedStandard,before.openedStandard);
    assert.equal(after.tickets,before.tickets);
    assert.equal(after.owned.at(-1),after.lastGift.pick);
    await assert.rejects(claimChristmas(db,'u',box,picks[2]));
    const giftId='queuedThirty00000001',giftPath='clubs/u/gifts/'+giftId;
    const stale={opened:0,remaining:30,pending:false,quantity:30,prepared:30};
    const pool=dataset.cards.slice(1500).filter(c=>c.tier==='B'&&!after.owned.includes(c.id)).slice(0,90).map(c=>c.id);
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore(),b=writeBatch(admin);
      b.set(doc(admin,giftPath),stale);
      for(let i=0;i<30;i++){
        const B=pool.slice(i*3,i*3+3);
        b.set(doc(admin,giftPath+'/packs/'+i),{index:i,cards:B,B,C:[]});
      }
      await b.commit();
    });
    stale.id=giftId;
    const cursor={},start=(await getDoc(w)).data(),seen=[];
    const jobs=packQueue({},[],{matches:[],quizzes:[],support:[]},[stale]);
    let paid=0;
    for(const j of jobs){
      const res=await openQueuedGift(db,'u',giftId,j.index,j.n,cursor,stale,()=>true,
        row=>openGiftPack(db,'u',giftId,j.index,()=>true,true,row,j.n,undefined,start,{B:true}));
      seen.push(...res.cards);
      paid+=res.sale.awarded;
    }
    assert.deepEqual(seen,pool);
    assert.equal((await getDoc(doc(db,giftPath))).data().remaining,0);
    assert.equal((await getDoc(w)).data().balance,start.balance+paid);
    assert.deepEqual((await getDoc(owner)).data().owned,after.owned);
  }finally{await env.cleanup();}
});
