import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {assertFails,initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,updateDoc,writeBatch} from 'firebase/firestore';
import {createStarter,defaultLineup} from '../src/game.js';
import {newOnlineSeason} from '../src/league.js';
import {collectGameCredits,settleDeviceGame} from '../src/device-settlement.js';
import {archivedClub,archivedSeason,redeemSeasonAward,rollDeviceSeason} from '../src/device-season.js';
import {Timestamp} from 'firebase/firestore';
import {dataset} from '../src/catalog.js';
import {onlineWorkshop} from '../src/workshop-store.js';
import {matchTrainingStatus} from '../src/training.js';
import {seasonPrizes} from '../src/season-prizes.js';
import {matchSummary,resultStore} from '../src/match-sync.js';
import {playerLeaders} from '../src/player-leaders.js';

test('one device saves six matches, a new lease holder resumes and each club can collect only once',async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-touchline-device',firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  try{
    await env.clearFirestore();
    const db=env.authenticatedContext('a').firestore(), other=env.authenticatedContext('b').firestore();
    const now=Date.now(),start=now-36000000,starters=createStarter(dataset.cards);
    const cards=new Map(dataset.cards.map(c=>[c.id,c])),lineup=defaultLineup(starters,cards);
    const fixtures=Array.from({length:6},(_,i)=>({id:'r'+(i+1)+'m1',round:i+1,home:'a',away:'b',kickoff:start+i*3600000}));
    const active={...newOnlineSeason(1,start,start),engine:'5',pending:6,fixtures,byMatch:Object.fromEntries(fixtures.map(f=>[f.id,f]))};
    await env.withSecurityRulesDisabled(async ctx=>{
      const admin=ctx.firestore(),b=writeBatch(admin);
      for(const uid of ['a','b']){
        b.set(doc(admin,'clubs',uid),{owned:starters,name:uid});
        b.set(doc(admin,'matchBooks',uid,'versions','initial'),{at:Timestamp.fromMillis(start-1000),owned:starters,players:{},seq:0});
      }
      b.set(doc(admin,'system','league'),{deviceGames:true,seasonId:'s1',starterIds:starters});
      b.set(doc(admin,'seasons','s1'),active);await b.commit();
    });
    const params={active,now:Date.now,cards,starters,loadDetails:async()=>{},growth:async()=>({}),findLineup:async()=>lineup,observed:now};
    const run=(index,second=false)=>settleDeviceGame({...params,db:second?other:db,uid:second?'b':'a',tab:second?'two':'one',fixture:fixtures[index]});
    assert.ok(await run(0));assert.ok(await run(1));
    const lease=doc(db,'seasons/s1/deviceControl/lease');
    await updateDoc(lease,{uid:'a',tab:'one',mid:'r3m1',step:0,generation:3,until:Date.now()+5000});
    assert.equal(await run(2,true),false);
    await assertFails(updateDoc(doc(other,'seasons/s1/deviceControl/lease'),{until:0}));
    await assertFails(updateDoc(lease,{generation:4,until:Date.now()+5000}));
    const expires=(await getDoc(lease)).data().until;
    assert.ok(expires<=Date.now()+5000);
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,expires-Date.now())+80));
    for(let i=2;i<6;i++)assert.ok(await run(i,true));
    assert.ok(await run(4));
    const snapshot=(await getDoc(doc(db,'seasons/s1'))).data();
    assert.equal(snapshot.pending,0);assert.deepEqual(snapshot.scoreIds,fixtures.map(f=>f.id));
    const store=resultStore(db,'test','s1');
    await store.sync(snapshot);
    const full=await store.replay('r1m1'),summary=store.scores.r1m1;
    assert.ok(full.moves);assert.equal(summary.moves,undefined);
    assert.deepEqual(summary,matchSummary(full));
    assert.deepEqual(playerLeaders(active,{r1m1:summary},now),playerLeaders(active,{r1m1:{...full,stats:undefined}},now));
    await assertFails(updateDoc(doc(db,'seasons/s1/scores/r1m1'),{homeGoals:99}));
    await assertFails(updateDoc(doc(db,'seasons/s1'),{scoreIds:[]}));
    const waiting=await collectGameCredits(db,'a',()=>fixtures[0].kickoff+200,1);
    assert.equal(waiting.ready,fixtures[0].kickoff+120000);
    const liveWallet=(await getDoc(doc(db,'wallets/a'))).data();
    assert.equal(liveWallet.gameSeq,1);assert.equal(liveWallet.paidGameSeq||0,0);
    await collectGameCredits(db,'a',Date.now);
    await collectGameCredits(db,'a',Date.now);
    const w=(await getDoc(doc(db,'wallets/a'))).data();
    assert.equal(w.players[lineup.ids[0]].remaining,24);assert.equal(w.gameSeq,6);assert.equal(w.ledger.length,6);
    await assertFails(setDoc(doc(other,'wallets/a'),{balance:9999}));
    const done=Date.now()-180000,final={home:'a',away:'b',homeGoals:2,awayGoals:1,kickoff:done-120000,broadcastAt:done-120000,settledAt:Timestamp.fromMillis(done)};
    const cup={...active,pending:0,phase:'playoff',playoff:2,counts:{a:[3,3],b:[3,3]},seeds:['a','b'],byMatch:{...active.byMatch,p2m1:{...final,id:'p2m1'}}};
    await env.withSecurityRulesDisabled(async ctx=>{
      const adm=ctx.firestore(),batch=writeBatch(adm);
      batch.set(doc(adm,'seasons/s1'),cup);batch.set(doc(adm,'seasons/s1/results/p2m1'),final);
      batch.set(doc(adm,'system/league'),{deviceFirstSeason:1,deviceGames:true,seasonPrizesFrom:1,seasonId:'s1',titleCounts:{}});
      await batch.commit();
    });
    const teams=['a','b'].map(id=>({id,name:id,owner:id,joinedAt:start,lineup}));
    const roll={db,season:cup,final,teams,now:Date.now,carry:async()=>({}),prizes:{awards:{},support:''}};
    assert.equal(await rollDeviceSeason(roll),true);assert.equal(await rollDeviceSeason(roll),false);
    const next=(await getDoc(doc(db,'seasons/s2'))).data();
    assert.equal(next.firstKickoff%3600000,0);assert.equal((await getDoc(doc(db,'system/league'))).data().titleCounts.a,1);
    assert.deepEqual((await getDoc(doc(db,'seasons/s1'))).data().prizes,roll.prizes);
    assert.equal((await archivedClub(db,'a','s1',Date.now)).length,6);
    await archivedClub(db,'a','s1',Date.now);
    assert.equal((await getDoc(doc(db,'wallets/a'))).data().balance,w.balance+28);
  }finally{await env.cleanup();}
});

test('match training, season awards and support packs consume each official right once',async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-touchline-prizes',firestore:{host:'127.0.0.1',port:8280,
    rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  try{
    const user=env.authenticatedContext('a').firestore(), rival=env.authenticatedContext('b').firestore();
    const card=dataset.cards.find(item=>item.attributes?.passing<16 && item.attributes.speed<16);
    const roster=['a','b','c','d'], now=Date.now(), kickoff=now-500000;
    const fixtures=Array.from({length:6},(_,i)=>({id:'r'+(i+1)+'m1',home:'b',away:'a',kickoff:kickoff-i*1000}));
    const goals=Object.fromEntries(fixtures.map(f=>[f.id,{kickoff:f.kickoff,homeGoals:0,awayGoals:1,events:[
      {side:1,playerId:card.id,kind:'goal'},{side:1,playerId:card.id,kind:'goal'}]}]));
    const season={...newOnlineSeason(5,kickoff,kickoff),closedAt:now-1000,phase:'finished',founders:roster,seeds:['b','c','d','a'],fixtures};
    const prize=seasonPrizes(season,goals,now);
    assert.deepEqual(prize,{awards:{a:{[card.id]:['goals']}},support:'a'});
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore(),batch=writeBatch(db);
      batch.set(doc(db,'system','league'),{deviceGames:true,trainingEffectiveAt:1,matchTraining:true,seasonPrizesFrom:5,
        seasonId:'s6',rewardsFrom:1});
      for(const uid of roster){
        batch.set(doc(db,'clubs',uid),{owned:[card.id],invite:uid,pendingPack:'',receiptIds:[],tickets:0});
        batch.set(doc(db,'invites',uid),{ownerUid:uid});
        for(const n of [1,2]) batch.set(doc(db,'invites',uid,'packs','earned-'+n),{kind:'earned',sequence:n,cards:[card.id,card.id,card.id]});
      }
      batch.set(doc(db,'catalog',card.id),{attributes:card.attributes,position:card.position});
      batch.set(doc(db,'seasons','s5'),season);
      batch.set(doc(db,'seasons/s5/table/a'),{p:6});
      for(const [id,result] of Object.entries(goals)) batch.set(doc(db,'seasons','s5','results',id),result);
      await batch.commit();
    });
    const cards=new Map([[card.id,card]]);
    const workshop=onlineWorkshop(user,()=> 'a',Date.now,cards,()=>[card.id],()=>true);
    await workshop.startTraining(card.id,'passing');
    const ref=doc(user,'workshops','a','players',card.id);
    const newSession=(await getDoc(ref)).data();
    assert.equal(newSession.matchTarget,10);
    await assert.rejects(workshop.claimTraining(card.id),/훈련이 아직/);
    const started=now-1000000;
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore(),batch=writeBatch(db);
      batch.update(doc(db,'workshops','a','players',card.id),{started:Timestamp.fromMillis(started)});
      for(let i=1;i<=11;i++){
        const at=started+(i-1)*1000;
        batch.set(doc(db,'matchBooks','a','games',String(i)),{seq:i,sid:i<6?'s5':'s6',mid:'r'+i+'m1',kickoff:at,ready:at+120000,used:[]});
      }
      await batch.commit();
    });
    const loaded=await workshop.loadWorkshop(), progress=matchTrainingStatus(loaded.players[card.id],loaded.games[card.id],Date.now());
    assert.equal(progress.played,10);assert.equal(progress.first,2);
    await assertFails(updateDoc(ref,{started:null}));
    const otherTab=env.authenticatedContext('a').firestore();
    const anotherWorkshop=onlineWorkshop(otherTab,()=> 'a',Date.now,cards,()=>[card.id],()=>true);
    await Promise.all([workshop.claimTraining(card.id),anotherWorkshop.claimTraining(card.id)]);
    assert.ok((await getDoc(ref)).data().stamps.passing.first);
    await workshop.startTraining(card.id,'passing');
    assert.equal((await getDoc(ref)).data().matchTarget,15);
    await workshop.cancelTraining(card.id,(await getDoc(ref)).data().started.toMillis());
    const frozen=await archivedSeason(user,doc(user,'seasons','s5'),season,5,goals);
    assert.deepEqual(frozen.prizes,prize);
    await assertFails(updateDoc(doc(rival,'seasons','s5'),{prizes:{...prize,support:'b'}}));
    await assertFails(redeemSeasonAward(rival,'b','s5',card,'speed'));
    await Promise.all([redeemSeasonAward(user,'a','s5',card,'speed'),redeemSeasonAward(otherTab,'a','s5',card,'passing')]);
    const claimed=(await getDoc(doc(user,'awardClaims','a','cards','s5-'+card.id))).data();
    assert.ok(claimed);
    assert.equal(Object.values((await getDoc(ref)).data().awardCounts).reduce((a,b)=>a+b,0),1);
    await assertFails(updateDoc(doc(rival,'clubs','b'),{pendingPack:'earned-1',pendingReward:'b-s5-1'}));
    const club=doc(user,'clubs','a');
    await assertFails(updateDoc(club,{pendingPack:'earned-1',pendingReward:'b-s5-3'}));
    await updateDoc(club,{pendingPack:'earned-1',pendingReward:'b-s5-1'});
    await updateDoc(club,{receiptIds:['b-s5-1'],pendingPack:'',pendingReward:'',rewardOpened:1,tickets:3});
    await assertFails(updateDoc(club,{pendingPack:'earned-2',pendingReward:'b-s5-1'}));
    await updateDoc(club,{pendingPack:'earned-2',pendingReward:'b-s5-2'});
  }finally{await env.cleanup();}
});
