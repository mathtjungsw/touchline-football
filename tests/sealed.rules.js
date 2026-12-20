import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,collection,getDocs,writeBatch} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {transactFA} from '../src/fa-store.js';
import {settleDue} from '../tools/sealed.mjs';
import {sealedFrom as day,faClose,privatePhase} from '../src/fa.js';
const projectId='demo-sealed',port=8399;
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:'+port;
const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port,rules:readFileSync('firestore.live.rules','utf8')}});
const admin=getFirestore(initializeApp({projectId}));
try{
 await env.clearFirestore();
 const ids=Array.from({length:10},(_,i)=>'club'+i),now=Date.now(),r={day,opens:now-3600000,closes:now+1200000,show:0,card:'card',min:50,token:'old',high:100,leaderName:ids[0]};
 const path='faDays/'+day;
 for(const d of [-1800001,-1800000,-600000,-1,0])assert.equal(privatePhase(r,r.closes+d),d>=-1800000&&d<0);
 await env.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore(),b=writeBatch(db);
   b.set(doc(db,'system/league'),{deviceGames:true});
   b.set(doc(db,path),r);b.set(doc(db,'faLeaders/'+day),{uid:ids[0],token:'old'});
   ids.forEach((u,i)=>{
     b.set(doc(db,'clubs/'+u),{name:u,owned:[]});
     b.set(doc(db,'wallets/'+u),{ledger:[],players:{},balance:500,bids:i?{}:{'1':{day,amount:100,token:'old',card:'card'}}});
   });
   await b.commit();
 });
 const clients=ids.map(u=>env.authenticatedContext(u).firestore());
 const send=(i,amount,previous='',requestId=crypto.randomUUID())=>transactFA(clients[i],ids[i],{op:'bid',day,high:100,amount,sealed:true,previous,requestId});
 const token=crypto.randomUUID();
 await send(1,300,'',token);await send(1,300,'',token);
 await Promise.all(ids.map((u,i)=>i===1?null:send(i,i===2?300:120+i,i?'':'old')));
 await assert.rejects(send(1,299,token));
 await assert.rejects(send(1,501,token));
 const col=collection(clients[0],path+'/sealedBids');
 await assertFails(getDoc(doc(col,ids[1])));await assertFails(getDocs(col));
 assert.equal((await getDoc(doc(clients[0],path))).data().high,100);
 await transactFA(clients[1],ids[1],{op:'release'});
 const after=faClose(day)+1;
 await settleDue(admin,after);await settleDue(admin,after);
 for(const [i,u] of ids.entries()){
   const w=(await admin.doc('wallets/'+u).get()).data();
   assert.deepEqual(w.bids,{});assert.equal(w.balance,i===1?200:500);
   assert.deepEqual((await admin.doc('clubs/'+u).get()).data().owned,i===1?['card']:[]);
 }
 console.log('10 clubs OK');
}finally{await env.cleanup();await admin.terminate()}
