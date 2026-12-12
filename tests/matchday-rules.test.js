import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,writeBatch,Timestamp,updateDoc,serverTimestamp} from 'firebase/firestore';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {onlineWorkshop} from '../src/workshop-store.js';
import {publishGrantNotice} from '../src/card-grant-notices.js';
import {saveGrantJob,sendGiftPacks} from '../src/card-grants.js';
import {openGiftPack} from '../src/gift-packs.js';
import {stageCardRelease,stageSeasonRegistry} from '../tools/card-release.mjs';
import {prepareOutstandingGiftPacks,refillEarnedPacks} from '../tools/rewards.mjs';
import {cardSeasons,catalogRelease} from '../src/catalog.js';
import {defaultLineup,createStarter} from '../src/game.js';
import {decemberPreparationAt,decemberResumeAt,decemberUpgrade,newOnlineSeason,planRegularRound} from '../src/league.js';
import {settleDeviceGame} from '../src/device-settlement.js';
import {finishMatchdayRollout,prepareDecemberSeason} from '../tools/matchday-rollout.mjs';

const projectId='demo-touchline-matchday';
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8280';
const productionRules=readFileSync(new URL('../firestore.rules',import.meta.url),'utf8');
const makeEnv=(rules=productionRules)=>initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8280,rules}});
test('large gifts open immediately and previously issued stock gifts can be fully covered',async()=>{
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
    assert.ok(await stageCardRelease(admin)>0);
    assert.equal(await stageCardRelease(admin),0);
    const deck=cardSeasons.flatMap(edition=>['S','A','B','C'].map(tier=>edition.cards.find(card=>card.tier===tier)));
    const spec={id:'ABCDEFGHIJKLMNOPQRST',operator:'operator',targets,reason:'감독 선물',quantity:15,announce:true,catalogRelease};
    await assertFails(setDoc(doc(operator,'cardGrantJobs',spec.id),{
      ...Object.fromEntries(Object.entries(spec).filter(([key])=>key!=='id')),
      kind:'pack',at:serverTimestamp(),stockVersion:catalogRelease,
    }));
    const job=await saveGrantJob(operator,spec);
    for(const uid of targets)await sendGiftPacks(operator,job,uid,deck);
    await sendGiftPacks(operator,job,'u',deck);
    await publishGrantNotice(operator,job);await publishGrantNotice(operator,job);
    assert.equal((await admin.collection('cardGrantNotices').get()).size,1);
    const player=data.cards[0];await admin.doc('clubs/v').update({owned:[player.id]});
    const workshop=onlineWorkshop(other,()=> 'v',Date.now,new Map([[player.id,player]]),()=>[player.id]);
    await workshop.startTraining(player.id,'passing');
    const gift=admin.doc('clubs/u/gifts/'+job.id);
    assert.equal((await gift.get()).get('remaining'),15);assert.equal((await gift.collection('packs').get()).size,15);
    await assertFails(getDoc(doc(db,gift.path+'/packs/0')));
    const first=await Promise.allSettled([openGiftPack(db,'u',job.id,0,()=>true,true),openGiftPack(db,'u',job.id,0,()=>true,true)]);
    assert.ok(first.some(attempt=>attempt.status==='fulfilled'));
    assert.equal((await gift.get()).get('remaining'),14);
    for(let i=1;i<15;i++)await openGiftPack(db,'u',job.id,i,()=>true,true);
    assert.equal((await gift.get()).get('remaining'),0);
    assert.equal((await admin.collection('cardGrants').get()).size,7);

    const older='OldStockGrantJob0001', oldGift=admin.doc('clubs/u/gifts/'+older);
    const resumeSpec={operator:'operator',targets:['u','v'],reason:'이전 선물',quantity:15,kind:'pack',catalogRelease,stockVersion:catalogRelease,at:new Date()};
    await admin.doc('cardGrantJobs/'+older).set(resumeSpec);
    const partial=await saveGrantJob(operator,{...spec,id:older});
    assert.equal(partial.stockVersion,undefined);
    const oldFields={quantity:15,prepared:15,remaining:15,opened:0,pending:false,stockVersion:catalogRelease};
    await assertFails(setDoc(doc(operator,oldGift.path),{...oldFields,at:serverTimestamp()}));
    await oldGift.set({...oldFields,at:new Date()});
    await sendGiftPacks(operator,partial,'v',deck);
    assert.equal((await admin.doc('clubs/v/gifts/'+older).get()).get('remaining'),15);
    await assert.rejects(openGiftPack(db,'u',older,0),/재고/);
    assert.equal(await prepareOutstandingGiftPacks(admin,Math.random),15);
    assert.equal(await prepareOutstandingGiftPacks(admin,Math.random),0);
    const stock=admin.doc('clubs/u/giftStock/'+catalogRelease);
    await assertFails(getDoc(doc(db,stock.path+'/packs/1')));
    await assertFails(getDoc(doc(other,stock.path+'/packs/1')));
    const oldClientRef=doc(db,oldGift.path),cursor=doc(db,stock.path),reserve=writeBatch(db);
    reserve.update(oldClientRef,{pending:true,sequence:1});
    reserve.update(cursor,{pendingJob:older,used:1});
    await reserve.commit();
    assert.equal(await prepareOutstandingGiftPacks(admin,Math.random),0);
    for(let i=0;i<15;i++)await openGiftPack(db,'u',older,i,()=>true,true);
    assert.equal((await stock.get()).get('used'),15);assert.equal((await oldGift.get()).get('remaining'),0);
    await assertFails(updateDoc(oldClientRef,{opened:5,remaining:5}));
    assert.equal(await finishMatchdayRollout(admin,settings,config,Math.random,decemberPreparationAt-1),false);
    assert.equal(await finishMatchdayRollout(admin,settings,config,Math.random,decemberPreparationAt),true);
    const ready=(await settings.get()).data();
    assert.equal(ready.matchdayStockV1,true);
    assert.equal(await finishMatchdayRollout(admin,settings,ready,Math.random,decemberResumeAt+60000),false);
  }finally{await env.cleanup();await deleteApp(app);}
});
test('December cutover verifies all seven legacy rows and schedules the next match at 18:00 with movement version two',async()=>{
  const rules=productionRules.replace('function clockMs() { return request.time.toMillis(); }','function clockMs() { return request.auth.token.testClock; }');
  assert.notEqual(rules,productionRules);
  const env=await makeEnv(rules),app=initializeApp({projectId},'december-season'),admin=getFirestore(app);
  try{
    await env.clearFirestore();
    const opening=Date.parse('2026-12-11T08:00:00+09:00');
    const members=Object.fromEntries(Array.from('abcdefg',(uid,i)=>[uid,{at:Timestamp.fromMillis(opening+(i<5?-1:1)*60000)}]));
    let season={...newOnlineSeason(1,opening-3600000,opening),engine:'5'};
    for(let i=0;i<2;i++)season={...season,...planRegularRound(season,members),pending:0};
    season.scoreIds=season.fixtures.map(f=>f.id);
    const patch=decemberUpgrade(season),rows=patch.regularGames;
    assert.equal(Object.keys(rows).length,7);
    assert.equal(Object.values(rows).reduce((n,row)=>n+row.p,0),10);
    assert.throws(()=>decemberUpgrade({...season,pending:1}));
    await env.withSecurityRulesDisabled(async ctx=>{
      const adm=ctx.firestore(),b=writeBatch(adm);
      b.set(doc(adm,'system/league'),{seasonId:'s1',deviceGames:true});
      b.set(doc(adm,'system/roster'),{members});b.set(doc(adm,'clubs/a'),{name:'a'});
      b.set(doc(adm,'seasons/s1'),season);
      for(const [uid,row] of Object.entries(rows))b.set(doc(adm,'seasons/s1/table/'+uid),row);
      await b.commit();
    });
    const db=env.authenticatedContext('a',{testClock:decemberPreparationAt}).firestore(),ref=doc(db,'seasons/s1');
    const changed=structuredClone(rows);changed.g.p++;
    await assertFails(updateDoc(ref,{...patch,regularGames:changed}));
    await assertFails(updateDoc(ref,{...patch,nextAt:decemberPreparationAt}));
    await assertFails(updateDoc(ref,{...patch,fixtures:[]}));
    await updateDoc(ref,patch);
    const saved=(await getDoc(ref)).data(),next=planRegularRound(saved,members);
    assert.deepEqual(saved.scoreIds,season.scoreIds);assert.deepEqual(saved.fixtures,season.fixtures);
    assert.equal(saved.movementVersion,2);assert.equal(saved.tableFormat,2);
    assert.equal(decemberUpgrade(saved),null);
    assert.ok(next.roundFixtures.every(f=>f.kickoff===decemberResumeAt));
    const seasonRef=admin.doc('seasons/s1');
    await seasonRef.set(season);
    assert.equal(await prepareDecemberSeason(admin,seasonRef),true);
    assert.equal(await prepareDecemberSeason(admin,seasonRef),false);
    assert.deepEqual((await seasonRef.get()).get('regularGames'),rows);
    function publishRound(client){
      const batch=writeBatch(client);
      for(const f of next.roundFixtures)batch.set(doc(client,'seasons/s1/fixtures/'+f.id),f);
      batch.update(doc(client,'seasons/s1'),next);
      return batch.commit();
    }
    await assertFails(publishRound(db));
    const kickoffClient=env.authenticatedContext('b',{testClock:decemberResumeAt}).firestore();
    await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'clubs/b'),{name:'b'}));
    await publishRound(kickoffClient);
    const published=(await seasonRef.get()).data();
    assert.equal(published.nextAt,decemberResumeAt+3600000);
    assert.equal(published.published,3);
  }finally{await env.cleanup();await deleteApp(app);}
});
test('regular settlement writes compact counts and replaying the commit cannot consume a second match',async()=>{
  const env=await makeEnv();
  try{
    await env.clearFirestore();
    const data=cardSeasons[0].cards,cards=new Map(data.map(c=>[c.id,c])),starters=createStarter(data);
    const lineup={...defaultLineup(starters,cards),cells:[35,28,30,32,34,15,17,19,21,2,4],
      roles:Array(11).fill('기본'),
      instructions:{transition:'즉시 압박',width:'넓게',pressure:'전방',tempo:'빠르게',corner:'짧게'}};
    const start=Date.now()-240000,fixture={id:'r1m1',round:1,home:'a',away:'b',kickoff:start};
    const boosted=lineup.ids[1],boost={legacyLevel:0,upgradeGains:{passing:1,vision:1,stamina:1}};
    const active={...newOnlineSeason(1,start,start),engine:'5',movementVersion:2,tableFormat:2,regularGames:{},pending:1,fixtures:[fixture],byMatch:{r1m1:fixture}};
    const db=env.authenticatedContext('a').firestore();
    await env.withSecurityRulesDisabled(async ctx=>{
      const adm=ctx.firestore(),b=writeBatch(adm);
      for(const id of ['a','b']){
        b.set(doc(adm,'clubs',id),{owned:starters,name:id});
        b.set(doc(adm,'matchBooks',id,'versions','initial'),{at:Timestamp.fromMillis(start-1000),owned:starters,
          players:id==='a'?{[boosted]:{remaining:30,level:1,failures:0,...boost}}:{},seq:0});
      }
      b.set(doc(adm,'system/league'),{deviceGames:true,seasonId:'s1',starterIds:starters,randomUpgradeAt:start-2000,matchTimingAt:start});b.set(doc(adm,'seasons/s1'),active);
      await b.commit();
    });
    const params={active,fixture,db,uid:'a',tab:'test',now:Date.now,cards,starters,loadDetails:async()=>{},growth:async()=>({}),findLineup:async()=>lineup,observed:start+30000};
    await assertFails(settleDeviceGame(params));
    await assertFails(settleDeviceGame({...params,randomUpgradeAt:start-2000}));
    const updated={...params,active:{...active,matchTimingAt:start},randomUpgradeAt:start-2000};
    assert.ok(await settleDeviceGame(updated));assert.ok(await settleDeviceGame(updated));
    const s=(await getDoc(doc(db,'seasons/s1'))).data();
    assert.deepEqual(s.regularGames,{a:{p:1,lastMatch:'r1m1'},b:{p:1,lastMatch:'r1m1'}});
    assert.equal((await getDoc(doc(db,'seasons/s1/table/a'))).exists(),false);
    const saved=(await getDoc(doc(db,'seasons/s1/results/r1m1'))).data();
    assert.equal(saved.movementVersion,2);
    assert.equal(saved.stoppage.length,2);
    assert.equal((await getDoc(doc(db,'seasons/s1/deviceControl/lease'))).get('timingFormat'),2);
    assert.deepEqual(saved.enhancements[0][boosted],boost);
    assert.deepEqual(saved.homeLineup.roles,lineup.roles);
    assert.deepEqual(saved.awayLineup.instructions,lineup.instructions);
    await assertFails(updateDoc(doc(db,'seasons/s1'),{regularGames:{}}));
  }finally{await env.cleanup();}
});
