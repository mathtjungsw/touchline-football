import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {assertFails,initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,writeBatch} from 'firebase/firestore';
import {createStarter,defaultLineup} from '../src/game.js';
import {newOnlineSeason} from '../src/league.js';
import {collectGameCredits,settleDeviceGame} from '../src/device-settlement.js';
import {archivedClub,rollDeviceSeason} from '../src/device-season.js';
import {Timestamp} from 'firebase/firestore';
import {dataset} from '../src/catalog.js';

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
      for(const uid of ['a','b'])b.set(doc(admin,'clubs',uid),{owned:starters,name:uid});
      b.set(doc(admin,'system','league'),{deviceGames:true,seasonId:'s1',starterIds:starters});
      b.set(doc(admin,'seasons','s1'),active);await b.commit();
    });
    const params={active,now:Date.now,cards,starters,loadDetails:async()=>{},growth:async()=>({}),findLineup:async()=>lineup,observed:now};
    const run=(index,second=false)=>settleDeviceGame({...params,db:second?other:db,uid:second?'b':'a',tab:second?'two':'one',fixture:fixtures[index]});
    assert.ok(await run(0));assert.ok(await run(1));assert.equal(await run(2,true),false);
    await env.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),'seasons/s1/deviceControl/lease'),{uid:'a',tab:'one',generation:2,until:0});});
    for(let i=2;i<6;i++)assert.ok(await run(i,true));
    assert.ok(await run(4));
    assert.equal((await getDoc(doc(db,'seasons/s1'))).data().pending,0);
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
      batch.set(doc(adm,'system/league'),{deviceFirstSeason:1,deviceGames:true,seasonId:'s1',titleCounts:{}});
      await batch.commit();
    });
    const teams=['a','b'].map(id=>({id,name:id,owner:id,joinedAt:start,lineup}));
    const roll={db,season:cup,final,teams,now:Date.now,carry:async()=>({})};
    assert.equal(await rollDeviceSeason(roll),true);assert.equal(await rollDeviceSeason(roll),false);
    const next=(await getDoc(doc(db,'seasons/s2'))).data();
    assert.equal(next.firstKickoff%3600000,0);assert.equal((await getDoc(doc(db,'system/league'))).data().titleCounts.a,1);
    assert.equal((await archivedClub(db,'a','s1',Date.now)).length,6);
    await archivedClub(db,'a','s1',Date.now);
    assert.equal((await getDoc(doc(db,'wallets/a'))).data().balance,w.balance+28);
  }finally{await env.cleanup();}
});
