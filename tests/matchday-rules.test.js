import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,writeBatch,Timestamp,updateDoc} from 'firebase/firestore';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {onlineWorkshop} from '../src/workshop-store.js';
import {publishGrantNotice} from '../src/card-grant-notices.js';
import {saveGrantJob,sendGiftPacks} from '../src/card-grants.js';
import {openGiftPack} from '../src/gift-packs.js';
import {stageCardRelease,stageSeasonRegistry} from '../tools/card-release.mjs';
import {refillEarnedPacks,refillGiftStock} from '../tools/rewards.mjs';
import {cardSeasons,catalogRelease} from '../src/catalog.js';
import {defaultLineup,createStarter} from '../src/game.js';
import {newOnlineSeason} from '../src/league.js';
import {settleDeviceGame} from '../src/device-settlement.js';
import {finishMatchdayRollout} from '../tools/matchday-rollout.mjs';
import {decemberResumeAt} from '../src/league.js';

const projectId='demo-touchline-matchday';
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8280';
const makeEnv=()=>initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8280,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
test('catalog resumes, gifts reserve privately and reward replenishment only visits an active seat',async()=>{
  const env=await makeEnv(),app=initializeApp({projectId},'matchday-pack'),admin=getFirestore(app);
  try{
    await env.clearFirestore();
    const db=env.authenticatedContext('u').firestore(),other=env.authenticatedContext('v').firestore();
    const operator=env.authenticatedContext('operator',{touchlineAdmin:true}).firestore();
    const settings=admin.doc('system/league'),config={seasonId:'s1',catalogRelease,rewardsFrom:1,trainingEffectiveAt:1,deviceGames:true};
    const data={...cardSeasons[0],cards:cardSeasons[0].cards.slice(0,20)};
    const count=await stageSeasonRegistry(admin,data);assert.ok(count>1);assert.equal(await stageSeasonRegistry(admin,data),0);
    data.cards[0]={...data.cards[0],attributes:{...data.cards[0].attributes,passing:19}};
    assert.equal(await stageSeasonRegistry(admin,data),2);
    const targets=Array.from('uvwxyzq');
    const setup=admin.batch();setup.set(settings,config);setup.set(admin.doc('system/roster'),{members:Object.fromEntries(targets.map(uid=>[uid,{name:uid}]))});
    for(const uid of targets)setup.set(admin.doc('clubs/'+uid),{owned:[],invite:uid,tickets:0,rewardStockLow:true});
    for(const uid of [...targets,'unused'])setup.set(admin.doc('invites/'+uid),{ownerUid:uid==='unused'?'':uid});
    await setup.commit();
    await refillEarnedPacks(admin,settings,config,Math.random);
    assert.equal((await admin.doc('invites/u').get()).get('rewardThrough'),12);
    assert.equal((await admin.doc('invites/unused').get()).get('rewardThrough'),undefined);
    const job=await saveGrantJob(operator,{id:'ABCDEFGHIJKLMNOPQRST',operator:'operator',targets,reason:'감독 선물',quantity:10,announce:true,catalogRelease,stockVersion:catalogRelease});
    for(const uid of targets)await sendGiftPacks(operator,job,uid,[]);
    await sendGiftPacks(operator,job,'u',[]);
    await publishGrantNotice(operator,job);await publishGrantNotice(operator,job);
    assert.equal((await admin.collection('cardGrantNotices').get()).size,1);
    const player=data.cards[0];await admin.doc('clubs/v').update({owned:[player.id]});
    const workshop=onlineWorkshop(other,()=> 'v',Date.now,new Map([[player.id,player]]),()=>[player.id]);
    await workshop.startTraining(player.id,'passing');
    const gift=admin.doc('clubs/u/gifts/'+job.id);
    assert.equal((await gift.get()).get('remaining'),10);assert.equal((await gift.collection('packs').get()).size,0);
    await assert.rejects(openGiftPack(db,'u',job.id,0),/재고/);
    await refillGiftStock(admin,config,Math.random);
    const stock=admin.doc('clubs/u/giftStock/'+catalogRelease);
    await assertFails(getDoc(doc(db,stock.path+'/packs/1')));
    await assertFails(getDoc(doc(other,stock.path+'/packs/1')));
    const [a,b]=await Promise.allSettled([openGiftPack(db,'u',job.id,0,()=>true,true),openGiftPack(db,'u',job.id,0,()=>true,true)]);
    assert.ok(a.status==='fulfilled'||b.status==='fulfilled',String(a.reason||b.reason));
    assert.equal((await stock.get()).get('used'),1);assert.equal((await gift.get()).get('remaining'),9);
    assert.equal((await admin.collection('cardGrants').get()).size,7);
    await assertFails(updateDoc(doc(db,gift.path),{opened:5,remaining:5}));
    assert.ok(await stageCardRelease(admin)>0);
    assert.equal(await stageCardRelease(admin),0);
    assert.equal(await finishMatchdayRollout(admin,settings,config,Math.random,decemberResumeAt-1),false);
    assert.equal(await finishMatchdayRollout(admin,settings,config,Math.random,decemberResumeAt),true);
    const ready=(await settings.get()).data();
    assert.equal(ready.matchdayStockV1,true);
    assert.equal(await finishMatchdayRollout(admin,settings,ready,Math.random,decemberResumeAt+60000),false);
  }finally{await env.cleanup();await deleteApp(app);}
});
test('regular settlement writes compact counts and replaying the commit cannot consume a second match',async()=>{
  const env=await makeEnv();
  try{
    await env.clearFirestore();
    const data=cardSeasons[0].cards,cards=new Map(data.map(c=>[c.id,c])),starters=createStarter(data),lineup=defaultLineup(starters,cards);
    const start=Date.now()-240000,fixture={id:'r1m1',round:1,home:'a',away:'b',kickoff:start};
    const active={...newOnlineSeason(1,start,start),engine:'5',movementVersion:2,tableFormat:2,regularGames:{},pending:1,fixtures:[fixture],byMatch:{r1m1:fixture}};
    const db=env.authenticatedContext('a').firestore();
    await env.withSecurityRulesDisabled(async ctx=>{
      const adm=ctx.firestore(),b=writeBatch(adm);
      for(const id of ['a','b']){
        b.set(doc(adm,'clubs',id),{owned:starters,name:id});
        b.set(doc(adm,'matchBooks',id,'versions','initial'),{at:Timestamp.fromMillis(start-1000),owned:starters,players:{},seq:0});
      }
      b.set(doc(adm,'system/league'),{deviceGames:true,seasonId:'s1',starterIds:starters});b.set(doc(adm,'seasons/s1'),active);
      await b.commit();
    });
    const params={active,fixture,db,uid:'a',tab:'test',now:Date.now,cards,starters,loadDetails:async()=>{},growth:async()=>({}),findLineup:async()=>lineup,observed:Date.now()};
    assert.ok(await settleDeviceGame(params));assert.ok(await settleDeviceGame(params));
    const s=(await getDoc(doc(db,'seasons/s1'))).data();
    assert.deepEqual(s.regularGames,{a:{p:1,lastMatch:'r1m1'},b:{p:1,lastMatch:'r1m1'}});
    assert.equal((await getDoc(doc(db,'seasons/s1/table/a'))).exists(),false);
    assert.equal((await getDoc(doc(db,'seasons/s1/results/r1m1'))).get('movementVersion'),2);
    await assertFails(updateDoc(doc(db,'seasons/s1'),{regularGames:{}}));
  }finally{await env.cleanup();}
});
