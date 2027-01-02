import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {assertFails,initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,updateDoc,writeBatch,Timestamp} from 'firebase/firestore';
import {createStarter,defaultLineup} from '../src/game.js';
import {newOnlineSeason} from '../src/league.js';
import {settleDeviceGame} from '../src/device-settlement.js';
import {dataset} from '../src/catalog.js';
import {clubStyle} from '../src/club-kits.js';
import {acquiredProgress} from '../src/club-collection.js';
import {CHOICES,WELCOME,packCredit,welcomeOptions} from '../src/squad-rewards.js';
import {prepareFirstLoginPacks} from '../tools/first-login-packs.mjs';

test('개인 목표와 도감, 다섯 번째 포지션 선택, 일반팩 10회, 공식 전술과 평점 저장',async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-touchline-v2',firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  try{
    await env.clearFirestore();
    const db=env.authenticatedContext('a').firestore(),other=env.authenticatedContext('b').firestore();
    const players=dataset.cards,starters=createStarter(players),cards=new Map(players.map(c=>[c.id,c]));
    const seed=Date.now()-600000,fixture={id:'r1m1',round:1,home:'a',away:'b',kickoff:seed};
    const active={...newOnlineSeason(1,seed,seed),engine:'5',tacticalVersion:2,movementVersion:2,
      pending:1,fixtures:[fixture],byMatch:{r1m1:fixture}};
    const sealed=new Map();
    prepareFirstLoginPacks({create:(id,pack)=>sealed.set(id,pack)},{collection:()=>({doc:id=>id})},players,Math.random,true);
    assert.equal(sealed.size,8);
    for(const key of CHOICES)assert.ok(sealed.get(key).cards.every(id=>cards.get(id).position===key.split('-').at(-1)));
    const club=doc(db,'clubs/a'),look=doc(db,'clubLooks/a'),owner=clubStyle(null,'한강');
    const ids=[...new Set([...starters,...[...sealed.values()].flatMap(pack=>pack.cards)])];
    const example={owned:ids,name:'한강',invite:'seat',tickets:0,chooseFifth:true,openedStandard:9,
      pastPacks:[],pendingPack:'',receiptIds:WELCOME.slice(0,3)};
    await env.withSecurityRulesDisabled(async ctx=>{
      const adm=ctx.firestore(),batch=writeBatch(adm);
      for(const uid of ['a','b']){
        batch.set(doc(adm,'clubs',uid),uid==='a'?example:{name:uid,owned:starters});
        batch.set(doc(adm,'matchBooks',uid,'versions','initial'),{at:Timestamp.fromMillis(seed-1000),owned:starters,players:{},seq:0});
      }
      batch.set(doc(adm,'invites/seat'),{ownerUid:'a',chooseFifth:true});
      for(const [id,pack] of sealed)batch.set(doc(adm,'invites/seat/packs/'+id),pack);
      batch.set(doc(adm,'system/league'),{seasonId:'s1',firstLoginPackIds:WELCOME,deviceGames:true,starterIds:starters});
      batch.set(doc(adm,'seasons/s1'),active);
      await batch.commit();
    });
    await setDoc(look,owner);
    assert.deepEqual((await getDoc(doc(other,'clubLooks/a'))).data(),owner);
    await assertFails(setDoc(doc(other,'clubLooks/a'),owner));
    await assertFails(updateDoc(look,{main:'url(test)'}));
    const extras={goal:{sid:'s1',kind:'streak',value:3,at:Date.now()},favorites:[ids[0]],progress:acquiredProgress(example)};
    await updateDoc(club,extras);
    await assertFails(updateDoc(doc(other,'clubs/a'),extras));
    await assertFails(updateDoc(club,{favorites:['unowned']}));
    await assertFails(updateDoc(club,{tickets:3,progress:extras.progress}));
    await assertFails(updateDoc(club,{pendingPack:CHOICES[0]}));
    async function claim(id,ordinary){
      await updateDoc(club,{pendingPack:id});
      const profile=(await getDoc(club)).data();
      const pack=(await getDoc(doc(db,'invites/seat/packs/'+id))).data();
      const {fields}=packCredit(profile,pack.cards,3,ordinary);
      const patch={...fields,pendingPack:'',receiptIds:[...profile.receiptIds,id]};
      await assertFails(updateDoc(club,{...patch,tickets:fields.tickets+1}));
      await updateDoc(club,patch);
      await assertFails(updateDoc(club,{pendingPack:id}));
      return (await getDoc(club)).data();
    }
    const earned=await claim(WELCOME[3],true);
    assert.equal(earned.tickets,4);
    assert.equal(welcomeOptions(earned,WELCOME).active,true);
    await assertFails(getDoc(doc(db,'invites/seat/packs/'+CHOICES[0])));
    const fifth=await claim(CHOICES[2],false);
    assert.equal(fifth.openedStandard,10);assert.equal(fifth.tickets,7);
    assert.equal(welcomeOptions(fifth,WELCOME).active,false);
    await assertFails(updateDoc(club,{pendingPack:CHOICES[3]}));
    const lineup={...defaultLineup(starters,cards),instructions:{direction:'오른쪽 집중'}};
    const params={db,uid:'a',tab:'v2',fixture,active,now:Date.now,cards,starters,teamStyles:{a:owner},
      loadDetails:async()=>{},growth:async()=>({}),findLineup:async()=>lineup,observed:Date.now()};
    assert.ok(await settleDeviceGame(params));
    const match=(await getDoc(doc(db,'seasons/s1/results/r1m1'))).data();
    const summary=(await getDoc(doc(db,'seasons/s1/scores/r1m1'))).data();
    assert.equal(match.tacticalVersion,2);
    assert.equal(match.ratings.scores.length,22);assert.deepEqual(summary.ratings,match.ratings);
    assert.equal(match.kits.home.main,owner.home.main);
    await assertFails(updateDoc(doc(db,'seasons/s1/scores/r1m1'),{'ratings.mvp':2}));
    await updateDoc(club,{'progress.seen':'A'.repeat(5208)});
    await assertFails(updateDoc(club,{'progress.seen':'A'.repeat(4096)}));
    await updateDoc(club,{'progress.seen':'A'.repeat(8756)});
    await assertFails(updateDoc(club,{'progress.seen':'A'.repeat(9004)}));
  }finally{await env.cleanup();}
});
