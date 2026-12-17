import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,writeBatch,Timestamp,updateDoc} from 'firebase/firestore';
import {createStarter,defaultLineup} from '../src/game.js';
import {newOnlineSeason,planRegularRound} from '../src/league.js';
import {settleDeviceGame,collectGameCredits} from '../src/device-settlement.js';
import {dataset} from '../src/catalog.js';
import {blankWallet} from '../src/economy.js';
import {expand,receiveIncome} from '../src/ground.js';
test('cup round, settlement, income and stand',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-cup-test',firestore:{host:'127.0.0.1',port:Number(process.env.CUP_PORT||8280),rules:readFileSync('firestore.live.rules','utf8')}});
 try{
 await env.clearFirestore();
 const db=env.authenticatedContext('a').firestore(),start=Date.UTC(2026,0,1,1),starters=createStarter(dataset.cards);
 const cards=new Map(dataset.cards.map(c=>[c.id,c])),lineup=defaultLineup(starters,cards);
 const active={...newOnlineSeason(2,start,start),engine:'5',published:1,tableFormat:2,regularGames:{},founders:['a','b'],circuit:{order:['a','b'],fans:{},rivals:{}}};
 await env.withSecurityRulesDisabled(async ctx=>{
   const admin=ctx.firestore(),b=writeBatch(admin);
   for(const uid of ['a','b']){
     b.set(doc(admin,'clubs',uid),{owned:starters,name:uid,owner:uid,createdAt:Timestamp.fromMillis(start)});
     b.set(doc(admin,'matchBooks',uid,'versions','initial'),{at:Timestamp.fromMillis(start-1000),owned:starters,players:{},seq:0});
   }
   b.set(doc(admin,'wallets/a'),{...blankWallet(),balance:100});
   b.set(doc(admin,'system','league'),{deviceGames:true,formFrom:2,formRevision:2,seasonId:'s2',starterIds:starters});
   b.set(doc(admin,'seasons','s2'),active);await b.commit();
 });
 const change=planRegularRound(active,{});
 await updateDoc(doc(db,'seasons/s2'),change);
 console.log('expand');await expand(db,'a',1,Date.now);
 console.log('settle');assert.ok(await settleDeviceGame({active:{...active,...change},now:Date.now,cards,starters,loadDetails:async()=>{},growth:async()=>({}),findLineup:async()=>lineup,observed:Date.now(),db,uid:'a',tab:'one',fixture:change.roundFixtures[0]}));
 const s=(await getDoc(doc(db,'seasons/s2'))).data();
 assert.equal(s.gates.c2m1.level,1);
 assert.equal((await getDoc(doc(db,'matchBooks/a'))).exists(),false);
 console.log('collect');await Promise.all([receiveIncome(db,'a',s,Date.now),receiveIncome(db,'a',s,Date.now)]);
 assert.equal((await getDoc(doc(db,'wallets/a'))).data().balance,60+s.income.a);
 const f={home:'a',away:'b',id:'r2m1',round:2,kickoff:start+3600000,required:true};
 const next={...s,formFrom:2,formRevision:2,pending:1,published:2,fixtures:[...s.fixtures,f],byMatch:{...s.byMatch,r2m1:f}};
 await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'seasons/s2'),next));
 assert.ok(await settleDeviceGame({active:next,now:Date.now,cards,starters,loadDetails:async()=>{},growth:async()=>({}),findLineup:async()=>lineup,observed:Date.now(),db,uid:'a',tab:'one',fixture:f}));
 await collectGameCredits(db,'a',Date.now,1,cards);
 assert.equal((await getDoc(doc(db,'seasons/s2/results/c2m1'))).data().formVersion,undefined);
 assert.equal((await getDoc(doc(db,'seasons/s2/results/r2m1'))).data().formVersion,2);
 const game=(await getDoc(doc(db,'seasons/s2'))).data().gates.r2m1;
 assert.equal((await getDoc(doc(db,'wallets/a'))).data().balance,60+s.income.a+1+(!game.w?11:game.w==='a'?14:10));
 }finally{await env.cleanup();}
});
