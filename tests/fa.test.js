import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,updateDoc,writeBatch,Timestamp} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
import {calendar,faRole,faWeekday,faDay,faPerson,bidCheck} from '../src/fa.js';
import {dataset} from '../src/catalog.js';
import {transactFA} from '../src/fa-store.js';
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
