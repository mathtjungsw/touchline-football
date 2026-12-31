import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,updateDoc,writeBatch} from 'firebase/firestore';
import {blankWallet} from '../src/economy.js';
import {redeemYearGift} from '../src/year-gifts.js';
import {claimChristmas} from '../src/gift-packs.js';

test('year-end gifts spend once and preserve paid contract and upgrade history',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-touchline',firestore:{host:'127.0.0.1',port:8280,rules:readFileSync('firestore.live.rules','utf8')}});
 try{
  await env.clearFirestore();
  const player={remaining:8,level:2,failures:3,renewals:4};
  const job='TLYearSS20261231Pick';
  await env.withSecurityRulesDisabled(async ctx=>{
   const a=ctx.firestore(),b=writeBatch(a);
   b.set(doc(a,'system/league'),{deviceGames:true,packsPaused:false,browserSales:true});
   b.set(doc(a,'clubs/u'),{owned:['k','j','listed'],tickets:0,openedStandard:0,pendingPack:'',faListings:{listed:'x'}});
   b.set(doc(a,'clubs/u/gifts/'+job),{pending:true,picks:['a','b','c'],kind:'yearSS',quantity:1,remaining:1,prepared:1,opened:0});
   b.set(doc(a,'wallets/u'),{...blankWallet(),players:{k:player},year26:{renew:2,reset:2,lotto:[10,1000]}});
   await b.commit();
  });
  const db=env.authenticatedContext('u').firestore(),w=doc(db,'wallets/u');
  const use=(kind,key,count)=>redeemYearGift(db,'u',kind,key,count,()=>true);
  await assertFails(updateDoc(w,{'year26.renew':9}));
  await assert.rejects(use('reset','j',2));
  await assert.rejects(use('renew','listed',2));
  assert.deepEqual(await use('renew','k',2),{...player,remaining:38});
  await assert.rejects(use('renew','k',2));
  assert.deepEqual(await use('reset','k',2),{...player,remaining:38,failures:0});
  assert.equal((await use('renew','j',1)).remaining,60);
  const one=await Promise.allSettled([use('lotto','',2),use('lotto','',2)]);
  assert.equal(one.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(await use('lotto','',1),1000);
  await assert.rejects(use('lotto','',0));
  assert.equal((await getDoc(w)).data().balance,1010);
  await claimChristmas(db,'u',job,'b');
  await assert.rejects(claimChristmas(db,'u',job,'a'));
 }finally{await env.cleanup();}
});
