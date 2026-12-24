import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,updateDoc,writeBatch,Timestamp} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
import {calendar,faRole,faWeekday,faDay,faPerson,bidCheck} from '../src/fa.js';
import {dataset} from '../src/catalog.js';
import {faClient,transactFA} from '../src/fa-store.js';
import {blankWallet} from '../src/economy.js';
import {randomFrom} from '../src/game.js';
test('해마다 365일 예고와 14일 제외',()=>{
 const cards=new Map(dataset.cards.map(c=>[c.id,c]));
 const days=calendar(dataset.cards,20000,365,randomFrom('FA'));
 const keys=days.map(d=>faPerson(cards.get(d.card)));
 days.forEach((r,i)=>{
  if(faWeekday(r.day)!==6)assert.equal(faRole(cards.get(r.card)),faWeekday(r.day));
  assert.ok(r.rating>=85 && cards.get(r.card).tier==='S');
  assert.ok(!keys.slice(Math.max(0,i-14),i).includes(keys[i]));
  if(i)assert.equal(r.show,days[i-1].opens);
  assert.throws(()=>bidCheck(r,r.closes,500,500,false,0));
  assert.throws(()=>bidCheck(r,r.opens-1,500,500,false,0));
  bidCheck(r,r.opens,r.min,500,false,0);
 });
});
test('FA 입찰, 증액, 추월 해제, 낙찰과 선수 거래',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-touchline-fa2',firestore:{host:'127.0.0.1',port:Number(process.env.FA_PORT||8280),rules:readFileSync('firestore.rules','utf8')}});
 try{
 console.log('prepared');await env.clearFirestore();console.log('seed');
 const seed=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.firestore()));
 const now=Date.now(),day=Math.min(20807,faDay(now)),r=calendar(dataset.cards,day,1,Math.random)[0];
 const key=dataset.cards.find(c=>c.tier==='B').id;
 await seed(async db=>{
  const b=writeBatch(db);
  b.set(doc(db,'system/league'),{attendanceFrom:1,dailyFA:{first:day},deviceGames:true,seasonId:'s1',trainingEffectiveAt:1});
  b.set(doc(db,'system/roster'),{members:{a:{},b:{},c:{}}});
  b.set(doc(db,'seasons/s1'),{id:'s1',pending:0,roundFixtures:[],engine:'5'});
  b.set(doc(db,'faDays/'+day),{...r,show:now-10000,opens:now-10000,closes:now+300000});
  for(const u of ['a','b','c']){
   b.set(doc(db,'clubs/'+u),{owned:u==='a'?[key]:[],name:u,pendingPack:'',favorites:[]});
   b.set(doc(db,'wallets/'+u),{...blankWallet(),balance:500,players:u==='a'?{[key]:{remaining:18,level:3,failures:1}}:{}});
  }
  b.set(doc(db,'workshops/a/players/'+key),{started:null,stamps:{passing:{one:Timestamp.fromMillis(now-5000)}}});
  console.log('commit');await b.commit();
 });
 const [a,b,c]=['a','b','c'].map(u=>env.authenticatedContext(u).firestore());
 const read=async(db,path)=>(await getDoc(doc(db,path))).data();
 const bid=(db,u,high,amount)=>transactFA(db,u,{op:'bid',high,amount,day});
 console.log('bid');
 await bid(a,'a',0,200);
 assert.equal((await read(c,'faDays/'+day)).leaderName,'a');
 await assertFails(getDoc(doc(c,'faLeaders/'+day)));
 await assertFails(updateDoc(doc(a,'faDays/'+day),{leaderName:'b'}));
 const fake=writeBatch(b),token=crypto.randomUUID();
 fake.update(doc(b,'faDays/'+day),{high:210,token,leaderName:'a'});
 fake.set(doc(b,'faLeaders/'+day),{day,token,uid:'b',name:'b'});
 fake.update(doc(b,'wallets/b'),{bids:{'1':{day,amount:210,token,card:r.card}}});
 await assertFails(fake.commit());
 await bid(a,'a',200,220);
 await assert.rejects(bid(a,'a',220,210));
 await assertFails(updateDoc(doc(a,'wallets/a'),{bids:{}}));
 await bid(b,'b',220,225);
 const live=await read(c,'faDays/'+day);
 assert.deepEqual([live.high,live.leaderName,live.uid],[225,'b',undefined]);await transactFA(a,'a',{op:'release'});
 assert.deepEqual((await read(a,'wallets/a')).bids,{});
 await seed(db=>updateDoc(doc(db,'faDays/'+day),{closes:Date.now()-100}));
 console.log('release');
 await transactFA(b,'b',{op:'release'});await transactFA(b,'b',{op:'release'});
 assert.equal((await read(b,'wallets/b')).balance,275);
 assert.ok((await read(b,'clubs/b')).owned.includes(r.card));
 console.log('list');
 const post=()=>transactFA(a,'a',{op:'list',card:key,amount:100});
 const getId=async()=>(await read(a,'clubs/a')).faListings[key];
 await post();
 await transactFA(a,'a',{op:'cancel',id:await getId()});
 await post();
 const id=await getId(),purchase={op:'buy',id,amount:100,remaining:18};
 console.log('buy',id);
 await transactFA(b,'b',purchase);
 await assert.rejects(transactFA(c,'c',purchase));
 assert.equal((await read(b,'wallets/b')).balance,175);
 assert.equal((await read(a,'wallets/a')).balance,600);
 assert.equal((await read(b,'wallets/b')).players[key].level,3);
 assert.ok(!(await read(a,'clubs/a')).owned.includes(key));
 assert.ok((await read(b,'workshops/b/players/'+key)).stamps.passing.one);
 }finally{await env.cleanup();}
});

import {settleAuction} from '../src/fa-close.js';
import {deviceFAFrom,faClose} from '../src/fa.js';
test('FA 마감 후 접속 기기가 동시 정산해도 최고가 한 구단에만 지급',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-touchline-end',firestore:{host:'127.0.0.1',port:Number(process.env.FA_PORT||8280),rules:readFileSync(process.env.FA_RULES||'firestore.rules','utf8')}});
 try{
  await env.clearFirestore();
  const seed=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.firestore()));
  const day=deviceFAFrom,now=Date.now(),path='faDays/'+day;
  const [a,b,c]=['a','b','c'].map(u=>env.authenticatedContext(u).firestore());
  const read=async(db,key)=>(await getDoc(doc(db,key))).data();
  await seed(async db=>{
   const batch=writeBatch(db);
   batch.set(doc(db,'system/league'),{deviceGames:true,seasonId:'s1',trainingEffectiveAt:1,contractsAt:1});
   batch.set(doc(db,path),{day,show:now-10000,opens:now-10000,closes:now+3600000,card:'son',min:90,high:0,token:''});
   for(const u of ['a','b','c']){
    batch.set(doc(db,'clubs/'+u),{owned:[],name:u});
    batch.set(doc(db,'wallets/'+u),{...blankWallet(),balance:500});
   }
   await batch.commit();
  });
  await transactFA(a,'a',{op:'bid',day,high:0,amount:130});
  const close=ms=>seed(db=>updateDoc(doc(db,path),{closes:Date.now()+ms}));
  await close(300000);
  const bid=(db,u,amount,previous='')=>transactFA(db,u,{op:'bid',day,amount,sealed:true,previous});
  await bid(b,'b',160);
  await bid(c,'c',180);
  await bid(b,'b',200,(await read(b,'wallets/b')).bids['1'].token);
  await bid(c,'c',200,(await read(c,'wallets/c')).bids['1'].token);
  await assertFails(getDoc(doc(a,'faBoxes/'+day)));
  await assertFails(settleAuction(a,day));
  await close(-500);
  const box=await read(a,'faBoxes/'+day);
  await assertFails(updateDoc(doc(a,'faBoxes/'+day),{b:{c:box.b.c},drop:'b',best:'c'}));
  await Promise.all([settleAuction(a,day),settleAuction(c,day)]);
  assert.equal((await read(a,path)).result,'b');
  assert.equal((await read(b,'wallets/b')).balance,300);
  assert.deepEqual((await read(b,'clubs/b')).owned,['son']);
  await transactFA(c,'c',{op:'release',day});
  assert.deepEqual((await read(c,'wallets/c')).bids,{});
  assert.equal((await read(c,'wallets/c')).balance,500);
  await settleAuction(b,day);
  assert.equal((await read(b,'wallets/b')).balance,300);
  await transactFA(a,'a',{op:'release',day});
  assert.deepEqual((await read(a,'wallets/a')).bids,{});
  for(const n of [1,2,3]){
    const d=day+n,lot='faDays/'+d;
    await seed(db=>setDoc(doc(db,lot),{day:d,show:now-5000,opens:now-5000,closes:Date.now()+3600000,
      high:0,token:'',card:'star'+n,min:90}));
    if(n!==1)await transactFA(b,'b',{op:'bid',day:d,high:0,amount:100});
    if(n===3)await seed(async db=>{
      const owned=['son','star2','star3'];
      await updateDoc(doc(db,'clubs/b'),{owned});
      await setDoc(doc(db,'matchBooks/b/source/current'),{version:'duplicate'});
      await setDoc(doc(db,'matchBooks/b/versions/duplicate'),{owned,players:{},seq:0});
    });
    // Both the simulated client clock and the emulator clock must be past closing.
    await seed(db=>updateDoc(doc(db,lot),{closes:Math.min(faClose(d),Date.now()-500)}));
    if(n===1){
      await seed(db=>setDoc(doc(db,'faDays/'+(d+1)),{day:d+1,show:now-5000,closes:faClose(d+1)}));
      const client=faClient(c,()=> 'c',()=>faClose(d)+1000,()=>{});
      await client.refresh({dailyFA:{first:day}}, {owned:[]},blankWallet(),'lineup',0);
      for(let i=0;i<100&&!client.view.today?.closed;i++)await new Promise(resolve=>setTimeout(resolve,50));
      assert.equal(client.view.today.result,'유찰');
      await client.refresh(null);
    }else await settleAuction(n===2?b:c,d);
    assert.equal((await read(a,lot)).result,n===2?'b':'유찰');
    assert.equal((await read(b,'wallets/b')).balance,n===1?300:200);
  }
 }finally{await env.cleanup();}
});
