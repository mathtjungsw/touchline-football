import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {assertFails,assertSucceeds,initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {collection,doc,getDoc,getDocs,limit,query,serverTimestamp,setDoc,updateDoc,where,writeBatch} from 'firebase/firestore';
import {applyPack,createStarter,defaultLineup,makeSeason,simulateMatch} from '../src/game.js';

const data=JSON.parse(readFileSync(new URL('../data/players-2010-11.json',import.meta.url),'utf8')).cards;
const cards=new Map(data.map(card=>[card.id,card]));
const owned=createStarter(data);
const lineup=defaultLineup(owned,cards);
const origin=Date.now()-100_000;
const teams=['alice','bob'].map(id=>({id,name:id,owner:id,lineup}));
const season=makeSeason(1,teams,origin,origin);
const fixture=season.fixtures[0];
const result=simulateMatch(season,fixture,lineup,lineup,cards);
const pack=[owned[0],owned[0],data.find(card=>!owned.includes(card.id)).id];

test('Firestore restricts club ownership, pack reveal, lineups and atomic result publishing',async()=>{
  const env=await initializeTestEnvironment({
    projectId:'demo-touchline-rules',
    firestore:{host:'127.0.0.1',port:8280,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')},
  });
  try {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      const batch=writeBatch(db);
      batch.set(doc(db,'system','league'),{seasonId:'s1',starterIds:owned,keepers:data.filter(p=>p.position==='GK').map(p=>p.id)});
      batch.set(doc(db,'seasons','s1'),season);
      for (const f of season.fixtures) batch.set(doc(db,'seasons','s1','fixtures',f.id),f);
      for (const uid of ['alice','bob']) {
        batch.set(doc(db,'invites',uid+'-seat'),{ownerUid:''});
        batch.set(doc(db,'invites',uid+'-seat','packs','welcome'),{kind:'welcome',cards:pack});
        batch.set(doc(db,'invites',uid+'-seat','packs','p-s1-GK-0'),{kind:'position',seasonId:'s1',position:'GK',cards:pack});
        batch.set(doc(db,'seasons','s1','table',uid),{p:0,lastMatch:''});
      }
      await batch.commit();
    });
    const alice=env.authenticatedContext('alice').firestore();
    const bob=env.authenticatedContext('bob').firestore();
    const guest=env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(guest,'system','league')));
    const available = db => query(collection(db,'invites'),where('ownerUid','==',''),limit(1));
    await assertFails(getDocs(available(guest)));
    await assertFails(getDocs(query(collection(alice,'invites'),limit(1))));
    await assertFails(getDocs(query(collection(alice,'invites'),where('ownerUid','==',''),limit(2))));
    assert.equal((await assertSucceeds(getDocs(available(alice)))).docs[0].id,'alice-seat');
    for (const [db,uid] of [[alice,'alice'],[bob,'bob']]) {
      const candidate=(await assertSucceeds(getDocs(available(db)))).docs[0];
      const batch=writeBatch(db);
      batch.update(candidate.ref,{ownerUid:uid});
      batch.set(doc(db,'clubs',uid),{
        name:uid,owner:uid,nextName:'',nextOwner:'',invite:candidate.id,owned,tickets:0,
        receiptIds:[],pastPacks:[],pendingPack:'',createdAt:serverTimestamp(),
      });
      await assertSucceeds(batch.commit());
    }
    assert.equal((await assertSucceeds(getDocs(available(alice)))).empty,true);
    const club=doc(alice,'clubs','alice');
    await assertFails(getDoc(doc(bob,'clubs','alice')));
    await assertFails(updateDoc(club,{name:'즉시 이름 바꾸기'}));
    await assertSucceeds(updateDoc(club,{nextName:'다음 시즌',nextOwner:'다음 구단주'}));
    await assertSucceeds(setDoc(doc(alice,'clock','alice'),{at:serverTimestamp()}));
    await assertFails(setDoc(doc(alice,'clock','bob'),{at:serverTimestamp()}));
    const hidden=doc(alice,'invites','alice-seat','packs','welcome');
    await assertFails(getDoc(hidden));
    await assertFails(getDocs(collection(alice,'invites','alice-seat','packs')));
    await assertFails(updateDoc(club,{pendingPack:'p-s1-GK-0',tickets:0}));
    await assertSucceeds(updateDoc(club,{pendingPack:'welcome',tickets:0}));
    await assertFails(getDoc(doc(bob,'invites','alice-seat','packs','welcome')));
    assert.deepEqual((await assertSucceeds(getDoc(hidden))).data().cards,pack);
    const applied=applyPack(owned,pack);
    await assertFails(updateDoc(club,{owned:applied.owned,tickets:5,pendingPack:'',receiptIds:['welcome']}));
    await assertSucceeds(updateDoc(club,{owned:applied.owned,tickets:applied.duplicates,pendingPack:'',receiptIds:['welcome']}));
    await assertFails(updateDoc(club,{pendingPack:'welcome',tickets:applied.duplicates}));
    await assertFails(getDoc(hidden));
    const entry=doc(alice,'seasons','s1','lineups','alice','entries','own');
    await assertSucceeds(setDoc(entry,{at:serverTimestamp(),lineup}));
    await assertFails(setDoc(entry,{at:serverTimestamp(),lineup:{...lineup,tactic:'점유'}}));
    await assertFails(setDoc(doc(alice,'seasons','s1','lineups','bob','entries','another'),{at:serverTimestamp(),lineup}));
    const lease=doc(alice,'seasons','s1','leases',fixture.id);
    await assertFails(setDoc(doc(alice,'seasons','s1','leases',season.fixtures[1].id),{uid:'alice',tab:'a',until:Date.now()+24000}));
    await assertSucceeds(setDoc(lease,{uid:'alice',tab:'a',until:Date.now()+24000}));
    await assertFails(setDoc(doc(bob,'seasons','s1','leases',fixture.id),{uid:'bob',tab:'b',until:Date.now()+24000}));
    const official=doc(alice,'seasons','s1','results',fixture.id);
    const publication={...result,settledAt:serverTimestamp(),tab:'a'};
    await assertFails(setDoc(official,publication));
    const commit=writeBatch(alice);
    commit.set(official,publication);
    for (const team of teams) commit.update(doc(alice,'seasons','s1','table',team.id),{p:1,lastMatch:fixture.id});
    await assertSucceeds(commit.commit());
    assert.equal((await getDoc(doc(bob,'seasons','s1','results',fixture.id))).data().homeGoals,result.homeGoals);
    await assertFails(updateDoc(official,{homeGoals:99}));
    await assertFails(updateDoc(doc(alice,'seasons','s1','table','alice'),{p:2,lastMatch:fixture.id}));
  } finally {
    await env.cleanup();
  }
});
