import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {assertFails,assertSucceeds,initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {collection,deleteDoc,doc,getDoc,getDocs,limit,orderBy,query,serverTimestamp,setDoc,Timestamp,updateDoc,where,writeBatch} from 'firebase/firestore';
import {applyPack,createStarter,defaultLineup,makeSeason,nextMatchSlot,planOnlineRound,roundKickoff,simulateMatch} from '../src/game.js';
import {advancePlayoff,newOnlineSeason,nextOnlineSlot,planRegularRound,playoffResult} from '../src/league.js';
import {FORMATIONS,moveLineupSlot} from '../src/formation.js';
import {onlineWorkshop} from '../src/workshop-store.js';
import {DAY_MS} from '../src/training.js';
import {grantedCards,MAX_GIFT_PACKS,saveGrantJob,sendGiftPacks} from '../src/card-grants.js';
import {acknowledgeGrantNotices,publishGrantNotice,readGrantNotices} from '../src/card-grant-notices.js';
import {openGiftPack} from '../src/gift-packs.js';
import {QUIZ_CYCLE,QUIZ_TOPICS,quizDay,quizQuestion,quizRewardId} from '../src/daily-quiz.js';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore as adminFirestore,Timestamp as AdminTimestamp} from 'firebase-admin/firestore';
import {activateRandomUpgrades,tickEconomy} from '../tools/economy.mjs';
import {blankWallet,walletEntry} from '../src/economy.js';
import {settleDirectSale} from '../src/direct-sales.js';
import {buyPointPack} from '../src/point-packs.js';
import {usageReport} from '../src/firestore-usage.js';
import {settleDeviceUpgrade} from '../src/device-upgrades.js';
import {compactMatchResult,runPreparedMatch} from '../src/browser-match.js';
import {availableCards,catalogRelease,dataset,expandedCardSeasons} from '../src/catalog.js';
import {resetOpeningSquads} from '../tools/opening-reset.mjs';
import {activateFirstLoginPacks,firstLoginPackIds} from '../tools/first-login-packs.mjs';
import {packOptions} from '../src/local.js';

const data=JSON.parse(readFileSync(new URL('../data/players-2010-11.json',import.meta.url),'utf8')).cards;
const cards=new Map(data.map(card=>[card.id,card]));
const owned=createStarter(data);

test('seat-cap accepts clubs nine and ten only',async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-touchline-cap',firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  try {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore(),batch=writeBatch(db);
      batch.set(doc(db,'system','league'),{starterIds:owned,seasonId:'s4',attendanceFrom:4});
      batch.set(doc(db,'system','roster'),{members:Object.fromEntries(Array.from({length:8},(_,i)=>['old'+i,{name:'기존'+i}]))});
      for(const i of [9,10,11])batch.set(doc(db,'invites','seat'+i),{ownerUid:'',startingIds:owned,chooseFifth:true});
      await batch.commit();
    });
    for(const i of [9,10,11]){
      const uid='new'+i,invite='seat'+i,db=env.authenticatedContext(uid).firestore(),batch=writeBatch(db);
      const entry={name:'테스트'+i,owner:'감독'+i,startingIds:owned};
      batch.update(doc(db,'invites',invite),{ownerUid:uid});
      batch.set(doc(db,'clubs',uid),{...entry,owned,invite,nextName:'',nextOwner:'',chooseFifth:true,
        tickets:0,receiptIds:[],pastPacks:[],pendingPack:'',createdAt:serverTimestamp()});
      batch.set(doc(db,'system','roster'),{members:{[uid]:{...entry,at:serverTimestamp()}}},{merge:true});
      batch.set(doc(db,'seasonVisits/s4'),{[uid]:serverTimestamp()},{merge:true});
      await (i===11?assertFails:assertSucceeds)(batch.commit());
    }
  } finally { await env.cleanup(); }
});

test('first-login packs reach both registered and new clubs once, and stay sealed until opening',async()=>{
  const projectId='demo-touchline-first-login';
  process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8280';
  const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  const app=initializeApp({projectId},projectId), admin=adminFirestore(app);
  const makeClub=invite=>({name:'테스트 구단',owner:'테스트 감독',nextName:'',nextOwner:'',invite,owned,
    tickets:0,receiptIds:[],pastPacks:[],pendingPack:''});
  try {
    await env.clearFirestore();
    const seed=admin.batch();
    seed.set(admin.doc('system/league'),{seasonId:'s1',starterIds:owned,signupPacks:false,catalogRelease,cardSeasons:expandedCardSeasons});
    seed.set(admin.doc('clubs/old'),makeClub('taken'));
    seed.set(admin.doc('invites/taken'),{ownerUid:'old'});
    seed.set(admin.doc('invites/available'),{ownerUid:''});
    await seed.commit();
    assert.deepEqual(await activateFirstLoginPacks(admin,()=>0.4),{existing:1,packsPerClub:5});
    const newcomer=env.authenticatedContext('new').firestore();
    const signUp=writeBatch(newcomer);
    signUp.update(doc(newcomer,'invites','available'),{ownerUid:'new'});
    signUp.set(doc(newcomer,'clubs','new'),{...makeClub('available'),createdAt:serverTimestamp()});
    signUp.set(doc(newcomer,'system','roster'),{members:{new:{name:'테스트 구단',owner:'테스트 감독',at:serverTimestamp()}}});
    await assertSucceeds(signUp.commit());
    for(const [uid,user,seat] of [['old',env.authenticatedContext('old').firestore(),'taken'],['new',newcomer,'available']]){
      const profile=doc(user,'clubs',uid), id=firstLoginPackIds[0], pack=doc(user,'invites',seat,'packs',id);
      const options=club=>packOptions(club,null,0,'',0,false,firstLoginPackIds).map(row=>row.id);
      let current=(await getDoc(profile)).data();
      assert.deepEqual(options(current),firstLoginPackIds);
      await assertFails(getDoc(pack));
      await assertSucceeds(updateDoc(profile,{pendingPack:id}));
      const cards=(await assertSucceeds(getDoc(pack))).get('cards');
      const next=applyPack(current.owned,cards);
      assert.equal(cards.length,3);
      await assertSucceeds(updateDoc(profile,{owned:next.owned,tickets:next.duplicates,pendingPack:'',receiptIds:[id]}));
      await assertFails(updateDoc(profile,{pendingPack:id}));
      current=(await getDoc(profile)).data();
      assert.deepEqual(options(current),firstLoginPackIds.slice(1));
    }
    assert.deepEqual(await activateFirstLoginPacks(admin,()=>0.8),{existing:2,alreadyActive:true});
    assert.equal((await admin.doc('invites/taken').collection('packs').count().get()).data().count,5);
  }finally{
    await env.cleanup();
    await admin.terminate();
    await deleteApp(app);
  }
});

test('opening reset replaces card progress atomically and allows a fresh quiz pack',async()=>{
  const projectId='demo-touchline-opening-reset', uid='club';
  process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8280';
  const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  const app=initializeApp({projectId},projectId), admin=adminFirestore(app);
  try {
    await env.clearFirestore();
    const day=quizDay(Date.now()), quiz=quizRewardId(day,0), spare=quizRewardId(day,1);
    const now=Date.now(), opening=newOnlineSeason(1,now,nextOnlineSlot(now+86400000));
    opening.openingDrawAt=opening.firstKickoff-1800000;
    const config={seasonId:'s1',packsPaused:true,browserPacks:true,rewardsFrom:now-1,catalogRelease,
      cardSeasons:expandedCardSeasons,signupPacks:false};
    const createdAt=AdminTimestamp.fromMillis(now-100);
    const source={name:'테스트 구단',owner:'감독',invite:'seat',createdAt,owned,tickets:3,receiptIds:[quiz],
      pastPacks:['shop-stock-1'],quizEarned:[quiz,spare],pendingPack:'',rewardOpened:1};
    const seed=admin.batch();
    for(const [path,value] of [
      ['system/league',config],['system/roster',{members:{[uid]:{name:source.name,owner:source.owner,at:createdAt}}}],
      ['seasons/s1',opening],['clubs/'+uid,source],
      ['invites/seat',{ownerUid:uid,shopSold:1,shopRemaining:11}],
      ['invites/seat/packs/shop-stock-1',{kind:'points',cards:owned.slice(0,3)}],
      ['system/dailyQuiz',{cycle:1,answers:{'0':[0]}}],
      ['workshops/'+uid,{coaches:['head'],slots:['','','']}],
      ['wallets/'+uid,{...blankWallet(),balance:20}],['wallets/'+uid+'/ledger/test',{kind:'sell'}],
      ['seasons/s1/lineups/'+uid+'/entries/old',{at:createdAt,lineup:defaultLineup(owned,cards)}],
    ])seed.set(admin.doc(path),value);
    await seed.commit();
    const report=await resetOpeningSquads(admin,'test-reset',Math.random);
    assert.deepEqual(report,{clubs:1,ownedCards:15,openedPacks:1,unopenedPacks:2});
    const updated=(await admin.doc('clubs/'+uid).get()).data();
    const eligible=new Map(availableCards(config).map(card=>[card.id,card]));
    assert.equal(updated.owner,source.owner);
    assert.equal(updated.createdAt.toMillis(),createdAt.toMillis());
    assert.equal(updated.owned.length,15);
    assert(updated.owned.every(id=>eligible.get(id)?.tier==='C'));
    assert.equal(updated.tickets,0);
    assert.deepEqual(updated.receiptIds,[]);
    assert.deepEqual(updated.pastPacks,[]);
    assert.equal(updated.quizEarned,undefined);
    assert.equal((await admin.doc('seasons/s1/lineups/'+uid+'/entries/'+updated.lineupHead.entry).get()).get('lineup.formation'),'4-4-2');
    assert.equal((await admin.doc('seasons/s1/lineups/'+uid+'/entries/old').get()).exists,false);
    assert.equal((await admin.doc('workshops/'+uid).get()).exists,false);
    assert.equal((await admin.doc('wallets/'+uid+'/ledger/test').get()).exists,false);
    assert.equal((await admin.doc('invites/seat/packs/shop-stock-1').get()).exists,false);
    assert.equal((await admin.doc('invites/seat').get()).get('shopRemaining'),11);
    assert.equal((await admin.doc('system/league').get()).get('packsPaused'),false);
    assert.equal((await admin.doc('seasons/s1').get()).get('firstKickoff'),opening.firstKickoff);
    const user=env.authenticatedContext(uid).firestore(), club=doc(user,'clubs',uid);
    await assertFails(updateDoc(club,{pendingPack:'earned-1',pendingReward:quiz}));
    await assertSucceeds(updateDoc(club,{quizEarned:[quiz],lastQuiz:{day,topic:0,choice:0}}));
    await assertSucceeds(updateDoc(club,{pendingPack:'earned-1',pendingReward:quiz}));
    await assertSucceeds(getDoc(doc(user,'invites','seat','packs','earned-1')));
    assert.deepEqual(await resetOpeningSquads(admin,'test-reset',Math.random),report);
    assert.equal((await admin.doc('clubs/'+uid).get()).get('pendingReward'),quiz);
  }finally{
    await env.cleanup();
    await admin.terminate();
    await deleteApp(app);
  }
});

test('point packs are created on purchase and old packs can still be opened',async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-touchline-point-shop',firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  const seed=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.firestore()));
  const uid='shopper';
  const a=env.authenticatedContext(uid).firestore(), b=env.authenticatedContext(uid).firestore();
  const profile=doc(a,'clubs',uid), wallet=doc(a,'wallets',uid);
  const seat=doc(a,'invites','seat'), legacy=doc(seat,'packs','shop-stock-1');
  const seasons=['2010-11','2013-14','2017-18'];
  const selection=seasons.map(year=>dataset.cards.find(card=>card.id.includes('-'+year+'-') && !owned.includes(card.id)));
  const draw={draw:async()=>selection.map(card=>card.id)};
  try {
    await env.clearFirestore();
    await seed(async db=>{
      const batch=writeBatch(db);
      for (const [path,body] of [
        ['system/league',{seasonId:'s1',browserPacks:true,catalogRelease}],['seasons/s1',{engine:'5'}],
        ['clubs/'+uid,{owned,tickets:0,pendingPack:'',receiptIds:[],pastPacks:['shop-stock-1'],invite:'seat'}],
        ['invites/seat',{ownerUid:uid}],['invites/seat/packs/shop-stock-1',{kind:'points',cards:pack}],
        ['wallets/'+uid,{...blankWallet(),balance:69,bids:{'1':{amount:30}}}],
      ]) batch.set(doc(db,path),body);
      for(const [index,card] of selection.entries())
        batch.set(doc(db,'cardRegistries',catalogRelease,'seasons',seasons[index]),{cards:{[card.id]:card.tier}});
      await batch.commit();
    });
    const id=crypto.randomUUID();
    const bought='shop-'+id, sealed=doc(seat,'packs',bought);
    await assert.rejects(buyPointPack(a,uid,id,draw),/부족/);
    await seed(db=>updateDoc(doc(db,'wallets',uid),{balance:70}));
    await seed(db=>updateDoc(doc(db,'system','league'),{packsPaused:true}));
    await assertFails(buyPointPack(a,uid,crypto.randomUUID(),draw));
    assert.equal((await getDoc(wallet)).get('balance'),70);
    await seed(db=>updateDoc(doc(db,'system','league'),{packsPaused:false}));
    await assertFails(setDoc(sealed,{kind:'points',cards:selection.map(card=>card.id)}));
    await assertFails(buyPointPack(a,uid,crypto.randomUUID(),{draw:async()=>[selection[0].id,selection[1].id,'x-2017-18-missing']}));
    assert.equal((await getDoc(wallet)).get('balance'),70);
    await assertFails(getDoc(sealed));
    await assertFails(updateDoc(profile,{pastPacks:['shop-stock-1',bought]}));
    const results=await Promise.all([buyPointPack(a,uid,id,draw),buyPointPack(b,uid,id,draw)]);
    assert.deepEqual(results,[bought,bought]);
    assert.equal((await getDoc(wallet)).get('balance'),30);
    assert.equal((await getDoc(wallet)).get('ledger').length,1);
    assert.deepEqual((await getDoc(seat)).data(),{ownerUid:uid});
    await assertFails(getDoc(sealed));
    await assertFails(updateDoc(sealed,{cards:[selection[0].id,selection[0].id,selection[0].id]}));
    await seed(db=>updateDoc(doc(db,'system','league'),{browserPacks:false}));
    await assertSucceeds(updateDoc(profile,{pendingPack:bought}));
    await seed(db=>updateDoc(doc(db,'system','league'),{packsPaused:true}));
    await assertFails(getDoc(sealed));
    await seed(db=>updateDoc(doc(db,'system','league'),{packsPaused:false}));
    const received=(await getDoc(sealed)).get('cards');
    assert.deepEqual(received,selection.map(card=>card.id));
    const result=applyPack(owned,received);
    await assertSucceeds(updateDoc(profile,{pendingPack:'',receiptIds:[bought],owned:result.owned,tickets:result.duplicates}));
    await assertSucceeds(updateDoc(profile,{pendingPack:'shop-stock-1'}));
    assert.deepEqual((await getDoc(legacy)).get('cards'),pack);
    await seed(db=>updateDoc(doc(db,'system','league'),{browserPacks:true}));
    await seed(db=>updateDoc(doc(db,'wallets',uid),{balance:70}));
    const race=await Promise.allSettled([buyPointPack(a,uid,crypto.randomUUID(),draw),buyPointPack(b,uid,crypto.randomUUID(),draw)]);
    assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
    assert.equal((await getDoc(wallet)).get('balance'),30);
    await seed(db=>updateDoc(doc(db,'wallets',uid),{balance:630}));
    for(let i=0;i<15;i++){
      const request=crypto.randomUUID();
      assert.equal(await buyPointPack(a,uid,request,{...draw,fresh:true}),'shop-'+request);
    }
    assert.equal((await getDoc(wallet)).get('balance'),30);
    assert.equal((await getDoc(profile)).get('pastPacks').length,18);
  } finally { await env.cleanup(); }
});
test('device upgrades settle once, enforce the cost and preserve training history on destruction',async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-touchline-upgrade',firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  const uid='coach',seasonId='s1',card=owned.find(id=>cards.get(id).tier==='C');
  const a=env.authenticatedContext(uid).firestore(),b=env.authenticatedContext(uid).firestore();
  const wallet=doc(a,'wallets',uid),team=doc(a,'clubs',uid),staff=doc(a,'workshops',uid);
  const source=doc(a,'matchBooks',uid,'source','current');
  const start=Date.now()-60000,fixture={id:'r1m1',round:1,home:uid,away:'rival',kickoff:start};
  const state={...newOnlineSeason(1,start,start),engine:'5',pending:1,roundFixtures:[fixture]};
  const seed=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.firestore()));
  const intent=(amount,failures,roll,confirmed=false)=>({kind:'upgrade',key:card,id:crypto.randomUUID(),amount,failures,roll,confirmed});
  const settle=(db,pending)=>settleDeviceUpgrade(db,{uid,seasonId,intent:pending,cards,clock:Date.now});
  try{
    await env.clearFirestore();
    await seed(async db=>{
      const batch=writeBatch(db);
      for(const [path,value] of [
        ['system/league',{seasonId,deviceGames:true,browserUpgrades:true,catalogRelease}],['seasons/s1',state],
        ['clubs/'+uid,{name:'강화 시험',owned}],['wallets/'+uid,{...blankWallet(),balance:100,bids:{'1':{amount:30}}}],
        ['cardRegistries/'+catalogRelease+'/seasons/2010-11',{cards:{[card]:'C'}}],
        ['workshops/'+uid,{slots:[card,'','']}],
        ['workshops/'+uid+'/players/'+card,{started:null,stamps:{pace:{first:Timestamp.fromMillis(start-1000)}}}],
      ])batch.set(doc(db,path),value);
      await batch.commit();
    });
    const first=intent(0,0,0);
    assert.match((await settle(a,first)).waiting,/경기 정산/);
    assert.equal((await getDoc(wallet)).get('balance'),100);
    await seed(db=>updateDoc(doc(db,'seasons/s1'),{pending:0}));
    await assert.rejects(settle(a,first),/훈련/);
    await seed(db=>updateDoc(doc(db,'workshops',uid),{slots:['','','']}));
    await seed(db=>updateDoc(doc(db,'wallets',uid),{balance:41}));
    await assert.rejects(settle(a,first),/포인트/);
    await seed(db=>updateDoc(doc(db,'wallets',uid),{balance:100}));
    const race=await Promise.all([settle(a,first),settle(b,first)]);
    assert.ok(race.every(x=>x.receipt.outcome==='success'));
    assert.equal((await getDoc(wallet)).get('balance'),88);
    assert.equal((await getDoc(wallet)).get('players')[card].level,1);
    const initialVersion=(await getDoc(source)).get('version');
    await assertFails(updateDoc(wallet,{balance:1000}));
    await assert.rejects(settle(a,intent(0,0,0)),/상태가 바뀌었습니다/);
    await assertFails(setDoc(doc(a,'economyRequests',uid),{id:crypto.randomUUID(),kind:'upgrade',key:card,keys:[],
      amount:1,confirmed:false,market:'',at:serverTimestamp(),status:'pending'}));
    const failure=intent(1,0,.99);
    assert.equal((await settle(a,failure)).receipt.outcome,'failure');
    assert.equal((await getDoc(source)).get('version'),initialVersion);
    await assert.rejects(settle(a,intent(1,1,.99)),/소멸 위험/);
    const destroy=intent(1,1,.99,true);
    assert.equal((await settle(a,destroy)).receipt.outcome,'destroyed');
    assert.equal((await settle(b,destroy)).receipt.outcome,'destroyed');
    assert.equal((await getDoc(wallet)).get('balance'),48);
    assert.equal((await getDoc(wallet)).get('players')[card],undefined);
    assert.equal((await getDoc(team)).get('owned').includes(card),false);
    assert.equal((await getDoc(doc(staff,'players',card))).exists(),false);
    assert.equal((await getDoc(doc(a,'matchBooks',uid,'departures',destroy.id))).get('card'),card);
    const version=(await getDoc(source)).get('version');
    assert.equal((await getDoc(doc(a,'matchBooks',uid,'versions',version))).get('owned').includes(card),false);
  }finally{await env.cleanup();}
});

test('random upgrades rebalance existing cards once and save exactly the selected gains',async()=>{
  const projectId='demo-touchline-random-upgrade';
  process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8280';
  const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  const app=initializeApp({projectId},projectId),admin=adminFirestore(app);
  const uid='coach',seasonId='s1',key=owned.find(id=>cards.get(id).tier==='C'),card=cards.get(key);
  const web=env.authenticatedContext(uid).firestore(),wallet=admin.doc('wallets/'+uid);
  const original={remaining:22,level:1,failures:0};
  const now=Date.now(),fixture={home:uid,away:'rival',id:'r1m1',kickoff:now-60_000};
  const registry=admin.doc('cardRegistries/'+catalogRelease+'/seasons/2010-11');
  const account={...blankWallet(),balance:80,gameSeq:1,paidGameSeq:1,players:{[key]:original}};
  for(let n=0;n<20;n++)walletEntry(account,'earlier-'+n,now-n,'match','경기 보상',1);
  try{
    await env.clearFirestore();
    const setup=admin.batch();
    setup.set(admin.doc('system/league'),{seasonId,deviceGames:true,browserUpgrades:true,catalogRelease});
    setup.set(admin.doc('seasons/s1'),{...newOnlineSeason(1,now),engine:'5',pending:1,roundFixtures:[fixture]});
    setup.set(admin.doc('seasons/s1/results/'+fixture.id),fixture);
    setup.set(admin.doc('clubs/'+uid),{owned});
    setup.set(registry,{cards:{[key]:card.tier},buckets:{[key.at(-1)]:'block1'}});
    setup.set(registry.collection('blocks').doc('block1'),{cards:{[key]:{tier:card.tier,attributes:card.attributes}}});
    setup.set(admin.doc('workshops/'+uid),{slots:['','','']});
    setup.set(admin.doc('workshops/'+uid+'/players/'+key),{started:null,stamps:{stamina:{first:AdminTimestamp.fromMillis(now-1000)}}});
    setup.set(admin.doc('economyRequests/'+uid),{status:'complete'});
    setup.set(admin.doc('matchBooks/'+uid),{seq:1,sid:seasonId,mid:fixture.id});
    setup.set(wallet,account);
    await setup.commit();
    assert.equal((await activateRandomUpgrades(admin)).cards,1);
    const migrated=(await wallet.get()).get('players')[key];
    assert.equal(migrated.level,1);
    assert.equal(migrated.remaining,22);
    assert.equal(migrated.legacyLevel,0);
    assert.equal(Object.values(migrated.upgradeGains).reduce((count,value)=>count+value,0),3);
    assert.equal((await activateRandomUpgrades(admin)).alreadyActive,true);
    const options={uid,seasonId,intent:{kind:'upgrade',auto:true,id:crypto.randomUUID(),key,amount:1,failures:0,confirmed:false,roll:0},
      cards,clock:Date.now,randomUpgrade:true};
    await assertFails(settleDeviceUpgrade(web,{...options,randomUpgrade:false}));
    const [first,repeated]=await Promise.all([settleDeviceUpgrade(web,options),settleDeviceUpgrade(web,options)]);
    assert.equal(first.receipt.skills.length,3);
    assert.deepEqual(first.receipt.skills,repeated.receipt.skills);
    const final=(await wallet.get()).data(),changed=final.players[key];
    assert.equal(final.balance,80);
    assert.equal(changed.level,2);
    for(const [skill,n] of Object.entries(changed.upgradeGains))
      assert.equal(n,(migrated.upgradeGains[skill]||0)+Number(first.receipt.skills.includes(skill)));
    const source=await admin.doc('matchBooks/'+uid+'/source/current').get();
    assert.deepEqual((await admin.doc('matchBooks/'+uid+'/versions/'+source.get('version')).get()).get('players')[key],changed);
    assert.equal((await activateRandomUpgrades(admin,{stepped:true})).cards,1);
    const adjusted=(await wallet.get()).get('players')[key];
    assert.equal(Object.values(adjusted.upgradeGains).reduce((sum,gain)=>sum+gain,0),7);
    for(const [skill,gain] of Object.entries(changed.upgradeGains))assert.ok(adjusted.upgradeGains[skill]>=gain);
    const current=await admin.doc('matchBooks/'+uid+'/source/current').get();
    assert.deepEqual((await admin.doc('matchBooks/'+uid+'/versions/'+current.get('version')).get()).get('players')[key],adjusted);
    assert.equal((await activateRandomUpgrades(admin,{stepped:true})).alreadyActive,true);
    await wallet.update({balance:200});
    const configured=level=>({...options,steppedUpgrade:true,intent:{...options.intent,amount:level,id:crypto.randomUUID()}});
    const stale=configured(2);
    await assertFails(settleDeviceUpgrade(web,{...stale,steppedUpgrade:false}));
    assert.equal((await wallet.get()).get('balance'),200);
    assert.equal((await settleDeviceUpgrade(web,stale)).receipt.skills.length,5);
    const live={profile:{owned},season:{engine:'5',pending:0},seq:1};
    const fast={...configured(3),live};
    const baseline=usageReport()['device-upgrades'].reads;
    const boosted=await settleDeviceUpgrade(web,fast);
    assert.equal(boosted.receipt.skills.length,6);
    assert.equal(usageReport()['device-upgrades'].reads-baseline,2);
    assert.equal((await settleDeviceUpgrade(web,fast)).receipt.id,boosted.receipt.id);
    const last=configured(4);
    const [highest,recovered]=await Promise.all([settleDeviceUpgrade(web,last),settleDeviceUpgrade(web,last)]);
    assert.equal(highest.receipt.skills.length,7);
    assert.deepEqual(recovered.receipt.skills,highest.receipt.skills);
    assert.equal((await wallet.get()).get('balance'),60);
    assert.equal(Object.values((await wallet.get()).get('players')[key].upgradeGains).reduce((sum,gain)=>sum+gain,0),25);
  }finally{await env.cleanup();await admin.terminate();await deleteApp(app);}
});

const lineup=defaultLineup(owned,cards);
const origin=Date.now()-100_000;
const teams=['alice','bob'].map(id=>({id,name:id,owner:id,lineup}));
const season={...makeSeason(1,teams,origin,origin),engine:'1'};
const fixture=season.fixtures[0];
const result=simulateMatch(season,fixture,lineup,lineup,cards);
const pack=[owned[0],owned[0],data.find(card=>!owned.includes(card.id)).id];

test('the browser completes a 66-card sale with checked amounts and resumes safely without a worker',async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-touchline-direct-sales',firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  try {
    await env.clearFirestore();
    const uid='seller', seasonId='s1';
    const groups=['2010-11','2013-14','2015-16','2017-18'].map(season=>
      dataset.cards.filter(card=>card.id.includes(season) && card.tier==='B').slice(0,17));
    const items=Array.from({length:66},(_,i)=>groups[i%4][Math.floor(i/4)].id);
    const registered=new Map(dataset.cards.map(card=>[card.id,card]));
    assert.equal(items.length,66);
    const kickoff=Date.now()-60000;
    const f={id:'r1m1',home:uid,away:'rival',round:1,kickoff};
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore(), batch=writeBatch(admin);
      batch.set(doc(admin,'system','league'),{seasonId,browserSales:true,starterIds:owned,catalogRelease:'cards-2017-18'});
      for(const group of groups)batch.set(doc(admin,'cardRegistries','cards-2017-18','seasons',group[0].id.split('-').slice(1,3).join('-')),
        {cards:Object.fromEntries(group.map(card=>[card.id,card.tier]))});
      batch.set(doc(admin,'clubs',uid),{owned:[...owned,...items],lineupHead:{ids:lineup.ids}});
      batch.set(doc(admin,'seasons',seasonId),{...newOnlineSeason(1,kickoff,kickoff),engine:'5',pending:1,roundFixtures:[f]});
      batch.set(doc(admin,'wallets',uid),{...blankWallet(),balance:30,bids:{'1':{amount:20,market:'test'}},
        players:{[items[0]]:{remaining:5,level:2,failures:0}}});
      batch.set(doc(admin,'workshops',uid,'players',items[0]),{started:null,stamps:{pace:{first:Timestamp.fromMillis(kickoff)}}});
      await batch.commit();
    });
    const db=env.authenticatedContext(uid).firestore(), tab=env.authenticatedContext(uid).firestore();
    const other=env.authenticatedContext('other').firestore();
    const wallet=doc(db,'wallets',uid), request=doc(db,'economyRequests',uid);
    const id=crypto.randomUUID();
    await assertSucceeds(setDoc(request,{id,kind:'sell',key:'',keys:items,amount:0,confirmed:false,market:'',
      at:serverTimestamp(),status:'pending',route:'direct',receipt:'',processed:0,awarded:0}));
    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'system/league'),{deviceGames:true}));
    const loaded=[];
    const options={uid,requestId:id,seasonId,cards:registered,clock:Date.now,deviceGames:true,loadSummaries:async ids=>loaded.push(ids)};
    assert.match((await settleDirectSale(db,options)).waiting,/경기 정산/);
    assert.equal(loaded.length,0);
    assert.equal((await getDoc(wallet)).data().balance,30);
    await assertFails(updateDoc(wallet,{balance:2000}));
    await assertFails(updateDoc(request,{processed:66,awarded:198,status:'complete'}));
    await assertFails(deleteDoc(doc(db,'workshops',uid,'players',items[0])));
    await assertFails(getDoc(doc(other,'economyRequests',uid)));
    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'seasons',seasonId),{pending:0}));
    await settleDirectSale(db,{...options,isCurrent:()=>loaded.length<=1});
    const firstReceipt=(await getDoc(doc(wallet,'ledger',id+'-0'))).data();
    assert.deepEqual(firstReceipt.sold[0],{id:items[0],price:3,level:2});
    await Promise.all([settleDirectSale(db,options),settleDirectSale(tab,options)]);
    const paid=(await getDoc(wallet)).data();
    assert.equal(paid.balance,228);
    assert.equal(paid.ledger[0].available,208);
    assert.deepEqual(paid.players,{});
    const finished=(await getDoc(request)).data();
    assert.equal(finished.status,'complete');
    assert.equal(finished.awarded,198);
    assert.equal(firstReceipt.sold.length,4);
    assert.ok(loaded.every(group=>group.length<=6));
    assert.equal((await getDocs(query(collection(wallet,'ledger'),limit(20)))).size,12);
    assert.deepEqual((await getDoc(doc(db,'clubs',uid))).data().owned,owned);
    assert.equal((await getDoc(doc(db,'workshops',uid,'players',items[0]))).exists(),false);
    await settleDirectSale(db,options);
    assert.equal((await getDoc(wallet)).data().balance,228);
  } finally { await env.cleanup(); }
});

test('the worker verifies browser match results and corrects a different score',async()=>{
  const projectId='demo-touchline-browser-match';
  const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  const previousHost=process.env.FIRESTORE_EMULATOR_HOST;
  process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8280';
  const app=initializeApp({projectId},projectId), admin=adminFirestore(app);
  try {
    await env.clearFirestore();
    const now=Date.now();
    const first={id:'r1m1',home:'alice',away:'bob',round:1,kickoff:now-6000};
    const s=admin.doc('seasons/s1');
    const active={...newOnlineSeason(1,first.kickoff,first.kickoff),engine:'5',fixtures:[first],roundFixtures:[first],
      byMatch:{[first.id]:first},pending:1};
    const cfg={seasonId:active.id,economySeason:1,economyOpenedAt:now,browserMatchCalculation:true,starterIds:owned};
    const batch=admin.batch();
    batch.set(admin.doc('system/league'),cfg);
    batch.set(s,active);
    for (const uid of ['alice','bob']) batch.set(admin.doc('clubs/'+uid),{name:uid,owned});
    await batch.commit();
    const alice=env.authenticatedContext('alice').firestore(), bob=env.authenticatedContext('bob').firestore();
    const candidate=doc(alice,'seasons','s1','matchCandidates',first.id);
    await assertFails(setDoc(candidate,{uid:'alice',payload:'{}',at:serverTimestamp()}));
    await setDoc(doc(alice,'seasons','s1','economyQueue',first.id),{uid:'alice',at:serverTimestamp()});
    assert.ok(await tickEconomy(admin,cfg)<Infinity);
    assert.equal((await s.collection('results').doc(first.id).get()).exists,false);
    const inputRef=doc(alice,'seasons','s1','matchInputs',first.id);
    const input=(await getDoc(inputRef)).data();
    await assertFails(updateDoc(inputRef,{deadline:Date.now()+60000}));
    const fullCards=new Map(dataset.cards.map(card=>[card.id,card]));
    const expected=runPreparedMatch(active,first,input,fullCards);
    await assertSucceeds(setDoc(candidate,{uid:'alice',payload:compactMatchResult(expected),at:serverTimestamp()}));
    await assertFails(updateDoc(doc(bob,'seasons','s1','matchCandidates',first.id),{payload:'{}'}));
    await tickEconomy(admin,cfg);
    const official=(await s.collection('results').doc(first.id).get()).data();
    assert.equal(official.calculation,'verified-browser');
    assert.equal(compactMatchResult(official),compactMatchResult(expected));
    assert.equal((await getDoc(inputRef)).exists(),false);
    const second={...first,id:'r2m1',round:2,kickoff:Date.now()-2000};
    const next={fixtures:[first,second],roundFixtures:[second],byMatch:{[first.id]:first,[second.id]:second},pending:1};
    await s.update(next);
    await setDoc(doc(bob,'seasons','s1','economyQueue',second.id),{uid:'bob',at:serverTimestamp()});
    await tickEconomy(admin,cfg);
    const nextInput=(await getDoc(doc(bob,'seasons','s1','matchInputs',second.id))).data();
    await setDoc(doc(bob,'seasons','s1','matchCandidates',second.id),{uid:'bob',payload:'{"homeGoals":33}',at:serverTimestamp()});
    await tickEconomy(admin,cfg);
    const checked=(await s.collection('results').doc(second.id).get()).data();
    assert.equal(checked.calculation,'worker');
    assert.equal(compactMatchResult(checked),compactMatchResult(runPreparedMatch({...active,...next},second,nextInput,fullCards)));
  } finally {
    await admin.terminate();
    await deleteApp(app);
    if (previousHost) process.env.FIRESTORE_EMULATOR_HOST=previousHost;
    else delete process.env.FIRESTORE_EMULATOR_HOST;
    await env.cleanup();
  }
});

test('the economy worker settles requested matches and sealed packs while wallets and bids stay private',async()=>{
  const projectId='demo-touchline-economy';
  const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  const previousHost=process.env.FIRESTORE_EMULATOR_HOST;
  process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8280';
  const app=initializeApp({projectId},projectId);
  const admin=adminFirestore(app);
  try {
    await env.clearFirestore();
    const now=Date.now(), kickoff=now-180000;
    const f={id:'r1m1',home:'alice',away:'bob',round:1,kickoff};
    const active={...newOnlineSeason(1,kickoff,kickoff),engine:'5',fixtures:[f],roundFixtures:[f],byMatch:{[f.id]:f},pending:1};
    const cfg={seasonId:active.id,economySeason:1,economyOpenedAt:now,starterIds:owned,
      keepers:owned.filter(id=>cards.get(id).position==='GK')};
    const seed=admin.batch();
    seed.set(admin.doc('system/league'),cfg);
    seed.set(admin.doc('seasons/s1'),active);
    for (const uid of ['alice','bob']) {
      seed.set(admin.doc('clubs/'+uid),{name:uid,invite:uid,owned,tickets:0,pastPacks:[],receiptIds:[],pendingPack:'',
        createdAt:AdminTimestamp.fromMillis(kickoff-1)});
      seed.set(admin.doc('wallets/'+uid),{...blankWallet(),balance:60});
    }
    await seed.commit();
    const alice=env.authenticatedContext('alice').firestore(), bob=env.authenticatedContext('bob').firestore();
    const inbox=doc(alice,'economyRequests','alice'), queue=doc(alice,'seasons','s1','economyQueue',f.id);
    const request={id:'e4592cb4-2bab-4445-8aec-6f30b2b7b4ca',kind:'pack',key:'',keys:[],amount:0,
      market:'',confirmed:false,status:'pending'};
    await assertFails(getDoc(doc(bob,'wallets','alice')));
    await assertFails(getDoc(doc(bob,'economyRequests','alice')));
    await assertFails(updateDoc(doc(alice,'wallets','alice'),{balance:500}));
    await assertFails(setDoc(inbox,{...request,at:serverTimestamp(),status:'complete'}));
    await assertSucceeds(setDoc(inbox,{...request,at:serverTimestamp()}));
    await assertFails(setDoc(inbox,{...request,at:serverTimestamp()}));
    await assertSucceeds(setDoc(queue,{uid:'alice',at:serverTimestamp()}));
    await tickEconomy(admin,cfg,now);
    const final=(await admin.doc('seasons/s1/results/r1m1').get()).data();
    assert.equal(final.engine,'5');
    const cardStatus=(await getDoc(doc(alice,'wallets','alice'))).data();
    assert.ok(cardStatus.balance>=30 && cardStatus.balance<=32);
    assert.equal(cardStatus.players[final.homeLineup.ids[0]].remaining,29);
    assert.equal((await getDoc(inbox)).data().status,'complete');
    const purchased='shop-'+request.id, sealed=doc(alice,'invites','alice','packs',purchased);
    await assertFails(getDoc(sealed));
    await assertSucceeds(updateDoc(doc(alice,'clubs','alice'),{pendingPack:purchased,tickets:0}));
    assert.equal((await assertSucceeds(getDoc(sealed))).data().cards.length,3);
    await tickEconomy(admin,cfg,now);
    assert.deepEqual((await getDoc(doc(alice,'wallets','alice'))).data(),cardStatus);
    const saleId=crypto.randomUUID(), sell=owned.find(id=>!final.homeLineup.ids.includes(id));
    await assertSucceeds(setDoc(inbox,{...request,id:saleId,kind:'sell',keys:[sell],at:serverTimestamp()}));
    await tickEconomy(admin,cfg,Date.now());
    const sale=doc(alice,'wallets','alice','ledger',saleId+'-0');
    assert.deepEqual((await assertSucceeds(getDoc(sale))).data().sold,[{id:sell,price:1,level:0}]);
    await assertFails(getDoc(doc(bob,'wallets','alice','ledger',saleId+'-0')));
    assert.ok(!(await getDoc(doc(alice,'clubs','alice'))).data().owned.includes(sell));
    const soldWallet=(await getDoc(doc(alice,'wallets','alice'))).data();
    assert.equal(soldWallet.ledger[0].hasSale,true);
    assert.equal(soldWallet.ledger[0].sold,undefined);
    await tickEconomy(admin,cfg,Date.now());
    assert.equal((await getDoc(doc(alice,'wallets','alice'))).data().balance,soldWallet.balance);
    const end=Date.now()+120000;
    const offer=data.find(card=>card.tier==='A' && !owned.includes(card.id));
    const market={id:'fa-test-round',number:1,opensAt:now-1000,closesAt:end,status:'open',
      items:[{id:'1',card:offer.id,min:40}]};
    await admin.doc('system/faMarket').set(market);
    for (const [db,uid,amount] of [[alice,'alice',63],[bob,'bob',47]]) {
      await admin.doc('wallets/'+uid).update({balance:100});
      await assertSucceeds(setDoc(doc(db,'economyRequests',uid),{...request,id:crypto.randomUUID(),kind:'bid',
        key:'1',amount,market:market.id,at:serverTimestamp()}));
    }
    await tickEconomy(admin,cfg,Date.now());
    assert.equal((await getDoc(doc(alice,'wallets','alice'))).data().bids['1'].amount,63);
    await assertFails(getDoc(doc(alice,'wallets','bob')));
    assert.equal((await getDoc(doc(alice,'system','faMarket'))).data().items[0].amount,undefined);
    await tickEconomy(admin,cfg,end+1);
    const closed=(await getDoc(doc(alice,'faHistory',market.id))).data();
    assert.equal(closed.items[0].winner,'alice');
    assert.equal(closed.items[0].amount,63);
    assert.ok((await getDoc(doc(alice,'clubs','alice'))).data().owned.includes(offer.id));
    assert.equal((await getDoc(doc(bob,'wallets','bob'))).data().balance,100);
    assert.deepEqual((await getDoc(doc(bob,'wallets','bob'))).data().bids,{});
  } finally {
    await admin.terminate();
    await deleteApp(app);
    if (previousHost) process.env.FIRESTORE_EMULATOR_HOST=previousHost;
    else delete process.env.FIRESTORE_EMULATOR_HOST;
    await env.cleanup();
  }
});

function publishOnline(db,change) {
  const batch=writeBatch(db);
  batch.update(doc(db,'seasons','s2'),change);
  for (const game of change.roundFixtures || []) batch.set(doc(db,'seasons','s2','fixtures',game.id),game);
  return batch.commit();
}

test('match and daily quiz rewards are available once and only to the eligible club',async()=>{
  const env=await initializeTestEnvironment({
    projectId:'demo-touchline-earned',
    firestore:{host:'127.0.0.1',port:8280,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')},
  });
  try {
    await env.clearFirestore();
    const now=Date.now(), day=quizDay(now), choice=quizQuestion(day,2)[2], quiz=quizRewardId(day,2);
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore(), batch=writeBatch(db);
      batch.set(doc(db,'system','league'),{seasonId:'s2',rewardsFrom:now-300000});
      batch.set(doc(db,'system','dailyQuiz'),{cycle:QUIZ_CYCLE,
        answers:Object.fromEntries(QUIZ_TOPICS.map((topic,i)=>[String(i),topic.questions.map(q=>q[2])]))});
      for (const uid of ['alice','bob','rival']) {
        batch.set(doc(db,'clubs',uid),{invite:uid,owned,tickets:0,pastPacks:[],receiptIds:[],pendingPack:''});
        for (const sequence of [1,2]) batch.set(doc(db,'invites',uid,'packs','earned-'+sequence),{kind:'earned',sequence,cards:pack});
      }
      const record=(id,home,away,kickoff)=>batch.set(doc(db,'seasons','s1','results',id),{home,away,kickoff});
      record('r1m1','alice','bob',now-180000);
      record('r2m1','alice','bob',now-1000);
      record('r3m1','alice','bob',now-600000);
      await batch.commit();
    });
    const alice=env.authenticatedContext('alice').firestore();
    const bob=env.authenticatedContext('bob').firestore();
    const club=doc(alice,'clubs','alice'), deck=doc(alice,'invites','alice','packs','earned-1');
    const first='m-s1-r1m1';
    await assertFails(getDoc(deck));
    await assertFails(getDoc(doc(alice,'system','dailyQuiz')));
    await assertFails(updateDoc(doc(env.authenticatedContext('rival').firestore(),'clubs','rival'),{pendingPack:'earned-1',pendingReward:first}));
    for (const id of ['m-s1-r2m1','m-s1-r3m1','m-s1-r4m1',quiz]) {
      await assertFails(updateDoc(club,{pendingPack:'earned-1',pendingReward:id}));
    }
    await assertSucceeds(updateDoc(club,{pendingPack:'earned-1',pendingReward:first}));
    await assertSucceeds(updateDoc(doc(bob,'clubs','bob'),{pendingPack:'earned-1',pendingReward:first}));
    assert.deepEqual((await assertSucceeds(getDoc(deck))).data().cards,pack);
    await assertFails(getDoc(doc(bob,'invites','alice','packs','earned-1')));
    const result=applyPack(owned,pack);
    const updates={pendingPack:'',owned:result.owned,tickets:result.duplicates};
    await assertFails(updateDoc(club,{...updates,receiptIds:['earned-1']}));
    await assertSucceeds(updateDoc(club,{...updates,receiptIds:[first],pendingReward:'',rewardOpened:1}));
    await assertFails(updateDoc(club,{pendingPack:'earned-2',pendingReward:first}));

    await assertFails(updateDoc(club,{lastQuiz:{day,topic:2,choice:(choice+1)%4},quizEarned:[quiz]}));
    await assertFails(updateDoc(club,{lastQuiz:{day:day-1,topic:2,choice},quizEarned:[quizRewardId(day-1,2)]}));
    await assertSucceeds(updateDoc(club,{lastQuiz:{day,topic:2,choice},quizEarned:[quiz]}));
    await assertFails(updateDoc(club,{lastQuiz:{day,topic:2,choice},quizEarned:[quiz,quiz]}));
    await assertSucceeds(updateDoc(club,{pendingPack:'earned-2',pendingReward:quiz}));
    const second=applyPack(result.owned,pack);
    await assertSucceeds(updateDoc(club,{pendingPack:'',pendingReward:'',rewardOpened:2,
      owned:second.owned,tickets:result.duplicates+second.duplicates,receiptIds:[first,quiz]}));
    await assertFails(updateDoc(club,{pendingPack:'earned-3',pendingReward:quiz}));
  } finally { await env.cleanup(); }
});

test('trainer, operator grant and disabled contract writes work through the Firebase rules',async()=>{
  const env=await initializeTestEnvironment({
    projectId:'demo-touchline-workshop',
    firestore:{host:'127.0.0.1',port:8280,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')},
  });
  try {
    await env.clearFirestore();
    const current=Date.now(), target=cards.get(owned[12]), skill='finishing';
    const deck=['S','A','B','C'].map(tier=>data.find(card=>card.tier===tier && !owned.includes(card.id)));
    const additionalIds=deck.map(card=>card.id);
    const user=env.authenticatedContext('coach').firestore();
    const operator=env.authenticatedContext('admin',{touchlineAdmin:true}).firestore();
    const settings={seasonId:'s3',trainingEffectiveAt:current-1,starterIds:owned,contractsEnabled:false};
    async function prepare(ready=false,contractsEnabled=false) {
      await env.withSecurityRulesDisabled(async ctx=>{
        const admin=ctx.firestore(), batch=writeBatch(admin);
        batch.set(doc(admin,'system','league'),{...settings,contractsEnabled,contractsEffectiveAt:current-100*DAY_MS});
        batch.set(doc(admin,'system','cardTiers'),{cards:Object.fromEntries([...owned,...additionalIds].map(id=>[id,cards.get(id).tier]))});
        batch.set(doc(admin,'system','roster'),{members:{coach:{name:'훈련 구단'},rival:{name:'상대 구단'}}});
        if (!ready) batch.set(doc(admin,'clubs','coach'),{owned:lineup.ids.concat(owned.filter(id=>!lineup.ids.includes(id))),lineupHead:{ids:lineup.ids},tickets:0});
        if (!ready) batch.set(doc(admin,'clubs','rival'),{owned,tickets:0});
        for (const player of [target,...deck]) batch.set(doc(admin,'catalog',player.id),
          {position:player.position,attributes:player.attributes,tier:player.tier});
        if (ready) batch.update(doc(admin,'workshops','coach','players',target.id),{started:Timestamp.fromMillis(current-11*DAY_MS)});
        await batch.commit();
      });
    }
    await prepare();
    const training=onlineWorkshop(user,()=> 'coach',Date.now,cards,()=>owned);
    await training.hireCoach('head');
    await training.hireCoach(target.position);
    await assertSucceeds(training.startTraining(target.id,skill));
    const pending=(await training.loadWorkshop()).players[target.id];
    assert.equal(pending.discount,25);
    await assert.rejects(training.claimTraining(target.id),/아직/);
    const cheating=writeBatch(user);
    cheating.update(doc(user,'workshops','coach'),{slots:['','','']});
    cheating.update(doc(user,'workshops','coach','players',target.id),{started:null,
      stamps:{[skill]:{first:serverTimestamp()}}});
    await assertFails(cheating.commit());
    await assertFails(updateDoc(doc(user,'workshops','coach','players',target.id),{started:null}));
    assert.equal(await training.cancelTraining(target.id,pending.started.toMillis()),true);
    assert.equal(await training.cancelTraining(target.id,pending.started.toMillis()),false);
    const cancelled=await training.loadWorkshop();
    assert.deepEqual(cancelled.slots,['','','']);
    assert.deepEqual(cancelled.players[target.id].stamps,{});
    await training.startTraining(target.id,skill);
    await assert.rejects(training.cancelTraining(target.id,pending.started.toMillis()),/훈련이 바뀌었습니다/);
    await prepare(true);
    const ready=(await training.loadWorkshop()).players[target.id];
    await assert.rejects(training.cancelTraining(target.id,ready.started.toMillis()),/훈련이 완료됐습니다/);
    await Promise.all([training.claimTraining(target.id),training.claimTraining(target.id)]);
    const finished=(await training.loadWorkshop()).players[target.id];
    assert.equal(finished.started,null);
    assert.deepEqual(Object.keys(finished.stamps[skill]),['first']);
    assert.deepEqual(await training.matchGrowth('coach',{ids:[target.id]},Date.now()+5000),{[target.id]:{[skill]:1}});

    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'system','league'),{trainingCoachesDisabled:true,matchTraining:true}));
    await assertFails(updateDoc(doc(user,'workshops','coach'),{coaches:['head',target.position,'GK']}));
    await assertFails(training.startTraining(target.id,skill));
    const standard=onlineWorkshop(user,()=> 'coach',Date.now,cards,()=>owned,()=>true,()=>0,undefined,()=>true);
    await assertSucceeds(standard.startTraining(target.id,skill));
    const standardEntry=(await standard.loadWorkshop()).players[target.id];
    assert.equal(standardEntry.discount,0);
    assert.equal(standardEntry.matchTarget,15);
    await standard.cancelTraining(target.id,standardEntry.started.toMillis());

    await assertFails(getDoc(doc(user,'cardGrants','release')));
    await assertSucceeds(getDoc(doc(operator,'system','roster')));
    const job={id:'ReleaseGrantJob00001',targets:['coach','rival'],operator:'admin',reason:'에뮬레이터 확인',quantity:10,announce:true};
    await assertFails(saveGrantJob(user,job));
    await assertFails(saveGrantJob(operator,{...job,targets:['missing']}));
    await assertFails(saveGrantJob(operator,{...job,quantity:0}));
    await assertFails(saveGrantJob(operator,{...job,quantity:MAX_GIFT_PACKS+1}));
    await assertSucceeds(saveGrantJob(operator,job));
    assert.deepEqual(await saveGrantJob(operator,{...job,targets:['coach'],quantity:1}),job);
    const viewer=env.authenticatedContext('nonrecipient').firestore();
    await assertFails(publishGrantNotice(operator,job));
    assert.deepEqual(await readGrantNotices(viewer,'nonrecipient'),[]);
    await assertFails(setDoc(doc(operator,'cardGrants','legacy'),{
      uid:'coach',card:additionalIds[0],reason:'검증',operator:'admin',at:serverTimestamp(),
    }));
    const old=(await getDoc(doc(user,'clubs','coach'))).data().owned;
    const coachClub=doc(user,'clubs','coach');
    const coachGift=doc(coachClub,'gifts',job.id);
    const rival=env.authenticatedContext('rival').firestore();
    const packingGift=doc(operator,'clubs','coach','gifts',job.id);
    await assertFails(updateDoc(doc(operator,'clubs','coach'),{owned:[...old,additionalIds[0]],lastGrant:'old'}));
    await assertSucceeds(setDoc(packingGift,{quantity:10,prepared:0,opened:0,remaining:0,pending:false,at:serverTimestamp()}));
    await assertFails(updateDoc(packingGift,{prepared:8}));
    await assertFails(updateDoc(coachGift,{pending:true}));
    assert.equal((await getDoc(coachGift)).data().remaining,0);
    const prepared=[];
    assert.equal(await sendGiftPacks(operator,job,'coach',deck,count=>prepared.push(count)),10);
    assert.deepEqual(prepared,[8,10]);
    assert.equal(await sendGiftPacks(operator,job,'coach',deck),10);
    await assertFails(publishGrantNotice(operator,job));
    assert.deepEqual(await Promise.all([
      sendGiftPacks(operator,job,'rival',deck),sendGiftPacks(operator,job,'rival',deck),
    ]),[10,10]);
    assert.equal((await getDoc(doc(operator,'clubs','rival','gifts',job.id))).data().remaining,10);
    assert.equal((await getDoc(coachGift)).data().remaining,10);
    assert.deepEqual((await getDoc(coachClub)).data().owned,old);
    const audit=(await getDoc(doc(operator,'cardGrants',job.id+'_coach'))).data();
    assert.equal(audit.kind,'pack');
    assert.equal(audit.quantity,10);
    assert.equal(audit.cards,undefined);
    const newCards=['2013-14','2014-15','2017-18'].flatMap(season=>['S','A','B','C'].map(tier=>
      dataset.cards.find(card=>card.season===season && card.tier===tier)));
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore(),batch=writeBatch(db);
      batch.update(doc(db,'system','league'),{catalogRelease:'cards-2017-18'});
      for(const season of new Set(newCards.map(card=>card.season)))batch.set(
        doc(db,'cardRegistries','cards-2017-18','seasons',season),
        {cards:Object.fromEntries(newCards.filter(card=>card.season===season).map(card=>[card.id,card.tier]))});
      await batch.commit();
    });
    const expandedJob={...job,id:'ExpandedGrantJob0001',catalogRelease:'cards-2017-18',targets:['coach'],announce:false};
    delete expandedJob.announce;
    await assertSucceeds(saveGrantJob(operator,expandedJob));
    assert.equal(await sendGiftPacks(operator,expandedJob,'coach',newCards),10);
    assert.equal((await getDoc(doc(coachClub,'gifts',expandedJob.id))).get('remaining'),10);
    await assertFails(publishGrantNotice(viewer,job));
    await assertFails(publishGrantNotice(operator,{...job,reason:'다른 문구'}));
    const otherOperator=env.authenticatedContext('operator2',{touchlineAdmin:true}).firestore();
    await assertFails(publishGrantNotice(otherOperator,job));
    await assertFails(publishGrantNotice(operator,{...job,targets:['nonrecipient']}));
    await Promise.all([publishGrantNotice(operator,job),publishGrantNotice(operator,job)]);
    assert.deepEqual(await readGrantNotices(viewer,'nonrecipient'),[]);
    await assertFails(getDoc(doc(viewer,'cardGrantNotices',job.id)));
    await assertFails(getDocs(query(collection(viewer,'cardGrantNotices'),limit(10))));
    await assertFails(readGrantNotices(viewer,'coach'));
    const news=await readGrantNotices(user,'coach');
    assert.equal(news.length,1);
    assert.equal(news[0].message,job.reason);
    assert.deepEqual(Object.keys(news[0]).sort(),['at','id','message']);
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),'cardGrantNotices',job.id)));
    await assertFails(getDocs(collection(viewer,'cardGrantNotices')));
    await assertFails(updateDoc(doc(operator,'cardGrantNotices',job.id),{message:'수정'}));
    await assertFails(acknowledgeGrantNotices(viewer,'coach',news[0]));
    await assertFails(setDoc(doc(viewer,'cardGrantNoticeReads','nonrecipient'),{notice:job.id,at:serverTimestamp()}));
    await assertFails(acknowledgeGrantNotices(viewer,'nonrecipient',news[0]));
    await assertSucceeds(acknowledgeGrantNotices(user,'coach',news[0]));
    const otherDevice=env.authenticatedContext('coach').firestore();
    assert.deepEqual(await readGrantNotices(otherDevice,'coach'),[]);
    assert.equal((await readGrantNotices(rival,'rival')).length,1);
    const followup={...job,id:'ReleaseGrantJob00002',targets:['coach'],quantity:1,reason:'두 번째 안내',catalogRelease:'cards-2017-18'};
    followup.details='줄바꿈\n세부 안내';
    await assertFails(saveGrantJob(operator,{...followup,details:'가'.repeat(2001)}));
    await saveGrantJob(operator,followup);
    assert.equal((await saveGrantJob(operator,{...followup,details:'변경'})).details,followup.details);
    await sendGiftPacks(operator,followup,'coach',newCards);
    await assertFails(publishGrantNotice(operator,{...followup,details:'변경'}));
    await publishGrantNotice(operator,followup);
    const next=(await readGrantNotices(otherDevice,'coach'))[0];
    assert.equal(next.message,followup.reason);
    assert.equal(next.details,followup.details);
    await acknowledgeGrantNotices(otherDevice,'coach',next);
    await assertFails(setDoc(doc(user,'cardGrantNoticeReads','coach'),{at:news[0].at,notice:job.id}));
    assert.deepEqual(await readGrantNotices(viewer,'nonrecipient'),[]);
    const full={...followup,id:'ReleaseGrantJob00003',targets:Array.from({length:10},(_,i)=>'club'+i)};
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore(),batch=writeBatch(admin);
      batch.set(doc(admin,'cardGrantJobs',full.id),{...full,kind:'pack'});
      for(const id of full.targets.slice(0,-1))batch.set(doc(admin,'cardGrants',full.id+'_'+id),{uid:id});
      await batch.commit();
    });
    await assertFails(publishGrantNotice(operator,full));
    await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'cardGrants',full.id+'_club9'),{uid:'club9'}));
    await assertSucceeds(publishGrantNotice(operator,full));
    await assertFails(getDoc(doc(coachGift,'packs','0')));
    await assertFails(getDoc(doc(rival,'clubs','coach','gifts',job.id)));
    await assertSucceeds(updateDoc(coachGift,{pending:true}));
    const sealed=(await getDoc(doc(coachGift,'packs','0'))).data().cards;
    assert.equal(sealed.length,3);
    await assertFails(getDoc(doc(coachGift,'packs','1')));
    await assertFails(getDoc(doc(rival,'clubs','coach','gifts',job.id,'packs','0')));
    await assertFails(updateDoc(coachGift,{pending:false,opened:1,remaining:9}));
    const opened=await Promise.allSettled([
      openGiftPack(user,'coach',job.id,0),openGiftPack(user,'coach',job.id,0),
    ]);
    assert(opened.some(result=>result.status==='fulfilled' && result.value.duplicates!==undefined));
    const expected=applyPack(old,sealed);
    assert.deepEqual((await getDoc(coachClub)).data().owned,expected.owned);
    assert.equal((await getDoc(coachClub)).data().tickets,expected.duplicates);
    assert.equal((await getDoc(coachGift)).data().remaining,9);
    await assertFails(getDoc(doc(coachGift,'packs','0')));
    assert.deepEqual(grantedCards({card:additionalIds[0]}),[additionalIds[0]]);
    assert.deepEqual(grantedCards({cards:additionalIds}),additionalIds);

    const materials=owned.filter(id=>!lineup.ids.includes(id) && id!==target.id).slice(0,2);
    const renew=async ()=>{
      const issuedAt=Date.now(), expires=issuedAt+30*DAY_MS;
      const ownedNow=(await getDoc(doc(user,'clubs','coach'))).data().owned;
      const batch=writeBatch(user);
      batch.update(doc(user,'clubs','coach'),{owned:ownedNow.filter(id=>!materials.includes(id)),
        contracts:{[target.id]:expires},lastRenewal:'exercise'});
      batch.set(doc(user,'contractRenewals','exercise'),{uid:'coach',card:target.id,materials,expires,issuedAt,at:serverTimestamp()});
      return batch.commit();
    };
    await assertFails(renew());
    await prepare(true,true);
    await assertSucceeds(renew());
    assert.equal((await getDoc(doc(user,'clubs','coach'))).data().owned.some(id=>materials.includes(id)),false);
  } finally {
    await env.cleanup();
  }
});

test('regular quotas, last-minute entrants and playoff winners are saved atomically',async()=>{
  const env=await initializeTestEnvironment({
    projectId:'demo-touchline-rules',
    firestore:{host:'127.0.0.1',port:8280,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')},
  });
  try {
    await env.clearFirestore();
    const kickoff=nextOnlineSlot(Date.now()-48*3600000);
    const lastKickoff=[1,2,3].reduce(at=>nextOnlineSlot(at),kickoff);
    const member=(name,at)=>({name,owner:name,at:Timestamp.fromMillis(at)});
    const members={alice:member('alice',kickoff-2000),bob:member('bob',kickoff-1000),carol:member('carol',lastKickoff)};
    let online={...newOnlineSeason(2,kickoff-1000,kickoff,2),lineupEffectiveAt:kickoff,carriedLineups:{},
      previousEngine:'1',engineEffectiveAt:Timestamp.fromMillis(kickoff)};
    const user=env.authenticatedContext('alice').firestore();
    const seasonPath=doc(user,'seasons','s2');
    const records={};
    const wide=defaultLineup(owned,cards,'5-4-1','다이렉트');
    const roles=Array(11).fill('기본').with(1,'오버래핑').with(5,'수비 대기');
    const custom=moveLineupSlot({...wide,roles,mentality:'공격적',instructions:{
      pressure:'전방',width:'넓게',tempo:'빠르게',transition:'대형 복귀',corner:'먼 골대',
    }},1,21);
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore();
      const batch=writeBatch(admin);
      batch.set(doc(admin,'system','league'),{seasonId:'s2',starterIds:owned,keepers:owned.filter(id=>cards.get(id).position==='GK')});
      batch.set(doc(admin,'system','roster'),{members});
      for (const id of Object.keys(members)) batch.set(doc(admin,'clubs',id),{owned});
      batch.set(doc(admin,'seasons','s2'),online);
      await batch.commit();
    });
    const submit=(id,value)=>setDoc(doc(user,'seasons','s2','lineups','alice','entries',id),{at:serverTimestamp(),lineup:value});
    for (const shape of Object.keys(FORMATIONS)) await assertSucceeds(submit(shape,defaultLineup(owned,cards,shape)));
    await assertSucceeds(submit('custom',custom));
    const {PRESETS,gridRoles}=await import('../src/grid.js');
    const free={...custom,grid:3,cells:[63,0,1,2,3,4,5,6,7,8,62],roles:Array(11).fill('기본')};
    await assertSucceeds(submit('free',free));
    for(const [i,c] of [63,1,3.5,64,'0',-1].entries())
      await assertFails(submit('badFree'+i,{...free,cells:free.cells.with(1,c)}));
    await assertFails(submit('keeperFree',{...free,cells:free.cells.with(0,60)}));
    await assertFails(submit('roleFree',{...free,roles:free.roles.with(1,'수비 커버')}));
    for(const [formation,cells] of Object.entries(PRESETS)){
      const g={...custom,formation,cells,grid:2,roles:cells.map(n=>gridRoles(n).at(-1))};
      await assertSucceeds(submit('new'+formation,g));
      await assertFails(submit('illegal'+formation,{...g,cells:cells.with(1,0)}));
    }
    await assertFails(submit('duplicate', {...custom,cells:custom.cells.with(2,custom.cells[1])}));
    await assertFails(submit('outside-range', {...custom,cells:custom.cells.with(1,7)}));
    await assertFails(submit('shifted-keeper', {...custom,cells:custom.cells.with(0,27)}));
    await assertFails(submit('bad-role', {...custom,roles:roles.with(3,'오버래핑')}));
    await assertFails(submit('bad-option', {...custom,instructions:{...custom.instructions,tempo:'최대'}}));
    for (let index=0;index<4;index++) {
      const change=planRegularRound(online,members);
      if (!index) await assertFails(publishOnline(user,{...change,counts:{...change.counts,alice:[3,0]}}));
      await assertSucceeds(publishOnline(user,change));
      online={...online,...change};
    }
    assert.equal(online.regularEnd,lastKickoff+120000);
    const played={alice:0,bob:0};
    async function settle(fixture) {
      const tab='tactical-rules-test';
      const lease=doc(user,'seasons','s2','leases',fixture.id);
      const leaseData={uid:'alice',tab,until:Date.now()+20000,engine:online.engine,lineupPolicy:2};
      if (fixture===online.fixtures[0]) {
        await assertFails(setDoc(lease,{...leaseData,engine:'1'}));
        await assertFails(setDoc(lease,{...leaseData,engine:'2'}));
        await assertFails(setDoc(lease,{...leaseData,lineupPolicy:0}));
      }
      await assertSucceeds(setDoc(lease,leaseData));
      const result=playoffResult(simulateMatch(online,fixture,custom,custom,cards),fixture);
      function publish(overrides={}) {
        const batch=writeBatch(user);
        batch.set(doc(user,'seasons','s2','results',fixture.id),{...result,tab,settledAt:serverTimestamp(),lineupPolicy:2,...overrides});
        batch.update(seasonPath,{pending:online.pending-1,lastSavedMatch:fixture.id});
        if (!fixture.playoff) for (const id of [fixture.home,fixture.away]) {
          batch.set(doc(user,'seasons','s2','table',id),{p:played[id]+1,lastMatch:fixture.id});
        }
        return batch.commit();
      }
      if (fixture===online.fixtures[0]) {
        await assertFails(publish({moves:'x'}));
        await assertFails(publish({moves:'1'.repeat(8193)}));
        await assertFails(publish({lineupPolicy:0}));
        await assertFails(publish({homeLineup:{...result.homeLineup,mentality:'기타'}}));
        await assertFails(publish({awayLineup:{...custom,roles:roles.with(0,'오버래핑')}}));
        await assertFails(publish({awayLineup:{...custom,cells:custom.cells.with(1,99)}}));
        await assertFails(publish({awayLineup:{...custom,instructions:{width:'최대'}}}));
        await assertFails(publish({moves:'26,16,0,9,123,234'}));
      }
      await assertSucceeds(publish());
      if (!fixture.playoff) for (const id of [fixture.home,fixture.away]) played[id]++;
      online={...online,pending:online.pending-1,lastSavedMatch:fixture.id};
      records[fixture.id]=result;
    }
    for (const fixture of online.fixtures) await settle(fixture);
    const eligible=Object.entries(members).map(([id,m])=>({id,name:m.name,joinedAt:m.at.toMillis()}));
    const semi=advancePlayoff(online,eligible,records,Date.now());
    assert.equal(semi.seeds.at(-1),'carol');
    assert.equal(semi.playoff,4);
    await assertSucceeds(publishOnline(user,semi));
    online={...online,...semi};
    await assertFails(updateDoc(seasonPath,{seeds:[...online.seeds].reverse()}));
    async function elapsedRound() {
      const actual=Date.now()-130000;
      const upcoming=new Set(online.roundFixtures.map(f=>f.id));
      const fixtures=online.fixtures.map(f=>upcoming.has(f.id) ? {...f,kickoff:actual} : f);
      const change={fixtures,roundFixtures:fixtures.filter(f=>upcoming.has(f.id)),
        byMatch:Object.fromEntries(fixtures.map(f=>[f.id,f])),nextAt:actual};
      await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'seasons','s2'),change));
      online={...online,...change};
    }
    await elapsedRound();
    await settle(online.roundFixtures[0]);
    const final=advancePlayoff(online,eligible,records,Date.now());
    assert.equal(final.playoff,2);
    await assertSucceeds(publishOnline(user,final));
    online={...online,...final};
    await elapsedRound();
    await settle(online.roundFixtures[0]);
    const finish=advancePlayoff(online,eligible,records,Date.now());
    await assertSucceeds(updateDoc(seasonPath,finish));
    assert.equal((await getDoc(seasonPath)).data().champion,finish.champion);
    assert.equal((await getDoc(doc(user,'seasons','s2','table','alice'))).data().p,4);
  } finally {
    await env.cleanup();
  }
});

for(const size of [8,9,10]) test('rules accept regular rounds and playoffs for '+size+' clubs',async()=>{
  const env=await initializeTestEnvironment({
    projectId:'demo-touchline-rules',
    firestore:{host:'127.0.0.1',port:8280,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')},
  });
  try {
    await env.clearFirestore();
    const kickoff=nextOnlineSlot(Date.now()-96*3600000);
    const ids=Array.from({length:size},(_,i)=>'team'+i);
    const draw=kickoff-1800000;
    const members=Object.fromEntries(ids.map(id=>[id,{name:id,owner:id,at:Timestamp.fromMillis(draw-1000)}]));
    let online={...newOnlineSeason(2,draw-1000,kickoff),openingDrawAt:draw};
    const user=env.authenticatedContext(ids[0]).firestore();
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore();
      const batch=writeBatch(admin);
      batch.set(doc(admin,'system','league'),{seasonId:'s2',starterIds:owned,keepers:[]});
      batch.set(doc(admin,'system','roster'),{members});
      batch.set(doc(admin,'clubs',ids[0]),{owned});
      batch.set(doc(admin,'seasons','s2'),online);
      await batch.commit();
    });
    while (!online.regularEnd) {
      const change=planRegularRound(online,members);
      if (!online.published) {
        const first=change.roundFixtures[0];
        await assertFails(publishOnline(user,{...change,pairCounts:{...change.pairCounts,
          [first.home]:{[first.away]:3}}}));
      }
      await assertSucceeds(publishOnline(user,change)).catch(error=>{
        throw new Error(size+'-team regular round '+change.published,{cause:error});
      });
      online={...online,...change};
    }
    assert.equal(online.requiredPlayed,size*(size-1));
    assert.equal(online.fixtures.length,size*(size-1));
    const teams=ids.map(id=>({id,name:id,joinedAt:kickoff-1000}));
    const results=Object.fromEntries(online.fixtures.map(f=>[f.id,simulateMatch(online,f,lineup,lineup,cards)]));
    online={...online,pending:0};
    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'seasons','s2'),{pending:0}));
    if(size>8){
      const playIn=advancePlayoff(online,teams,results,Date.now());
      assert.equal(playIn.roundFixtures.length,size-8);
      await assertSucceeds(publishOnline(user,playIn));
      online={...online,...playIn,pending:0,nextAt:Date.now()-130000};
      await env.withSecurityRulesDisabled(async ctx=>{
        const admin=ctx.firestore();
        const batch=writeBatch(admin);
        for(const f of online.roundFixtures){
          f.kickoff=online.nextAt;
          results[f.id]={home:f.home,away:f.away,homeGoals:0,awayGoals:1};
          batch.set(doc(admin,'seasons','s2','results',f.id),results[f.id]);
        }
        batch.set(doc(admin,'seasons','s2'),online);
        await batch.commit();
      });
    }
    const quarterfinal=advancePlayoff(online,teams,results,Date.now());
    await assertSucceeds(publishOnline(user,quarterfinal)).catch(error=>{throw new Error('Quarterfinal seeding',{cause:error});});
    assert.equal(quarterfinal.roundFixtures.length,4);
    const playedAt=Date.now()-130000;
    const quarterfinals=quarterfinal.roundFixtures.map(f=>({...f,kickoff:playedAt}));
    for (const game of quarterfinals) results[game.id]=playoffResult(simulateMatch(online,game,lineup,lineup,cards),game);
    const fixtures=online.fixtures.concat(quarterfinals);
    online={...online,...quarterfinal,pending:0,fixtures,roundFixtures:quarterfinals,nextAt:playedAt,
      byMatch:Object.fromEntries(fixtures.map(f=>[f.id,f]))};
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore();
      const batch=writeBatch(admin);
      batch.set(doc(admin,'seasons','s2'),online);
      for (const game of quarterfinals) batch.set(doc(admin,'seasons','s2','results',game.id),results[game.id]);
      await batch.commit();
    });
    const semifinal=advancePlayoff(online,teams,results,Date.now());
    await assertSucceeds(publishOnline(user,semifinal)).catch(error=>{throw new Error('Semifinal advancement',{cause:error});});
    assert.equal(semifinal.roundFixtures.length,2);
  } finally {
    await env.cleanup();
  }
});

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
    const nonMember=env.authenticatedContext('unregistered').firestore();
    const board = db => query(collection(db,'feedback'),orderBy('createdAt','desc'),limit(21));
    const feedback = doc(alice,'feedback','playtest');
    const opinion = {title:'라인업 화면',body:'후보를 선택하기 쉬웠습니다.\n개선 의견도 남길 수 있습니다.',
      authorId:'alice',clubName:'alice',ownerName:'alice',version:0,createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
    await assertFails(getDocs(board(guest)));
    await assertFails(getDocs(board(nonMember)));
    await assertFails(getDocs(collection(alice,'feedback')));
    await assertFails(setDoc(feedback,{...opinion,authorId:'bob'}));
    await assertFails(setDoc(feedback,{...opinion,clubName:'bob'}));
    await assertFails(setDoc(feedback,{...opinion,title:'x'.repeat(81)}));
    await assertSucceeds(setDoc(feedback,opinion));
    assert.equal((await assertSucceeds(getDocs(board(bob)))).docs[0].data().body,opinion.body);
    const otherPost=doc(bob,'feedback','playtest');
    await assertFails(updateDoc(otherPost,{body:'다른 구단 수정',version:1,updatedAt:serverTimestamp()}));
    await assertFails(deleteDoc(otherPost));
    await assertFails(updateDoc(feedback,{body:'작성자 위조',ownerName:'bob',version:1,updatedAt:serverTimestamp()}));
    await assertFails(updateDoc(feedback,{body:'낡은 버전',version:0,updatedAt:serverTimestamp()}));
    await assertSucceeds(updateDoc(feedback,{body:'작성자 수정',version:1,updatedAt:serverTimestamp()}));
    assert.equal((await assertSucceeds(getDoc(otherPost))).data().body,'작성자 수정');
    await assertSucceeds(deleteDoc(feedback));
    assert.equal((await assertSucceeds(getDocs(board(bob)))).empty,true);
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
    const ownLineups=collection(alice,'seasons','s1','lineups','alice','entries');
    await assertFails(setDoc(doc(ownLineups,'other-style'),{at:serverTimestamp(),lineup:{...lineup,tactic:'기타'}}));
    await assertFails(setDoc(doc(ownLineups,'other-mentality'),{at:serverTimestamp(),lineup:{...lineup,mentality:'기타'}}));
    await assertSucceeds(setDoc(doc(ownLineups,'coach'),{at:serverTimestamp(),lineup:{...lineup,tactic:'측면',mentality:'수비적'}}));
    await assertFails(setDoc(doc(ownLineups,'future'),{at:serverTimestamp(),lineup:{...lineup,instructions:{width:'넓게'}}}));
    await assertFails(setDoc(entry,{at:serverTimestamp(),lineup:{...lineup,tactic:'점유'}}));
    await assertFails(setDoc(doc(alice,'seasons','s1','lineups','bob','entries','another'),{at:serverTimestamp(),lineup}));
    const lease=doc(alice,'seasons','s1','leases',fixture.id);
    await assertFails(setDoc(doc(alice,'seasons','s1','leases',season.fixtures[1].id),{uid:'alice',tab:'a',until:Date.now()+24000}));
    await assertSucceeds(setDoc(lease,{uid:'alice',tab:'a',until:Date.now()+24000}));
    const upgrade={engine:'4',previousEngine:'1',engineEffectiveAt:new Timestamp(Math.floor(fixture.kickoff/1000),
      fixture.kickoff%1000*1_000_000+1000)};
    await assertFails(updateDoc(doc(alice,'seasons','s1'),upgrade));
    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'seasons','s1'),upgrade));
    await assertFails(setDoc(lease,{uid:'alice',tab:'a',until:Date.now()+23000,engine:'4'}));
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

test('rolling season only opens with two clubs and atomically freezes the eligible teams for each round',async()=>{
  const env=await initializeTestEnvironment({
    projectId:'demo-touchline-rounds',
    firestore:{host:'127.0.0.1',port:8280,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')},
  });
  const first=nextMatchSlot(Date.now()-2*86400000);
  const player=(id,at)=>({name:id,owner:id,at:Timestamp.fromMillis(at)});
  const members={a:player('a',first-200),b:player('b',first-100),c:player('c',first)};
  const season={id:'s1',number:1,rolling:true,engine:'1',firstKickoff:first,openedAt:first-100,openers:['a','b'],
    seed:first-100,nextAt:first,rounds:14,published:0,fixtures:[],rests:[],roundFixtures:[],byMatch:{}};
  try {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      const batch=writeBatch(db);
      batch.set(doc(db,'system','league'),{seasonId:'',starterIds:owned,keepers:data.filter(p=>p.position==='GK').map(p=>p.id)});
      for (const [uid,member] of Object.entries(members)) {
        batch.set(doc(db,'clubs',uid),{name:uid,owner:uid,owned,createdAt:member.at});
      }
      await batch.commit();
    });
    const a=env.authenticatedContext('a').firestore(), b=env.authenticatedContext('b').firestore(), c=env.authenticatedContext('c').firestore();
    const addr=db=>doc(db,'system','roster');
    const league=doc(a,'seasons','s1');
    await assertSucceeds(setDoc(addr(a),{members:{a:members.a}},{merge:true}));
    await assertFails(setDoc(league,season));
    await assertFails(setDoc(addr(b),{members:{b:{...members.b,at:members.a.at}}},{merge:true}));
    await assertSucceeds(setDoc(addr(b),{members:{b:members.b}},{merge:true}));
    await assertSucceeds(setDoc(league,season));
    await assertSucceeds(setDoc(addr(c),{members:{c:members.c}},{merge:true}));
    await assertSucceeds(setDoc(doc(c,'seasons','s1','lineups','c','entries','own'),{at:serverTimestamp(),lineup}));
    async function commitRound(current,plan,ok) {
      const update={published:current.published+1,nextAt:roundKickoff(first,current.published+1),
        fixtures:current.fixtures.concat(plan.fixtures),rests:current.rests.concat(plan.rest),roundFixtures:plan.fixtures,
        activeIds:plan.fixtures.flatMap(f=>[f.home,f.away]).concat(plan.rest?[plan.rest]:[]),
        byMatch:{...current.byMatch,...Object.fromEntries(plan.fixtures.map(f=>[f.id,f]))}};
      await (ok?assertSucceeds:assertFails)(updateDoc(league,update));
      return {...current,...update};
    }
    const r1=planOnlineRound(season,members);
    await commitRound(season,{...r1,fixtures:[{...r1.fixtures[0],away:'c'}]},false);
    await assertFails(updateDoc(league,{firstKickoff:first+3600000}));
    const one=await commitRound(season,r1,true);
    const r2=planOnlineRound(one,members);
    await commitRound(one,{...r2,rest:''},false);
    const two=await commitRound(one,r2,true);
    assert(r2.fixtures.some(f=>f.home==='c'||f.away==='c'));
    assert.equal((await getDoc(league)).data().fixtures.length,2);
    const fixture=r1.fixtures[0], publication=simulateMatch(season,fixture,lineup,lineup,cards);
    await assertSucceeds(setDoc(doc(a,'seasons','s1','leases',fixture.id),{uid:'a',tab:'slot-test',until:Date.now()+24000}));
    const results=writeBatch(a);
    results.set(doc(a,'seasons','s1','results',fixture.id),{...publication,tab:'slot-test',settledAt:serverTimestamp()});
    for (const id of [fixture.home,fixture.away]) results.set(doc(a,'seasons','s1','table',id),{p:1,lastMatch:fixture.id});
    await assertSucceeds(results.commit());
    const newcomers=Object.fromEntries(['d','e','f','g','h'].map(id=>[id,player(id,r2.fixtures[0].kickoff)]));
    await env.withSecurityRulesDisabled(ctx=>setDoc(addr(ctx.firestore()),{members:newcomers},{merge:true}));
    const r3=planOnlineRound(two,{...members,...newcomers});
    assert.equal(r3.fixtures.length,4);
    await commitRound(two,r3,true);
  } finally {
    await env.cleanup();
  }
});
