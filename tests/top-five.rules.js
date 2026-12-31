import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,Timestamp,writeBatch} from 'firebase/firestore';
import {advancePlayoff,newOnlineSeason} from '../src/league.js';
import {rankedPlacements} from '../src/season-prizes.js';
test('season 15 preserves regular rankings and admits five clubs',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-touchline',firestore:{host:'127.0.0.1',port:8280,rules:readFileSync('firestore.live.rules','utf8')}});
 try{
  const now=Date.now(),at=now-3600000;
  const teams=Array.from({length:8},(_,i)=>({id:'team'+i,name:'club'+i,joinedAt:at-1}));
  const members=Object.fromEntries(teams.map(t=>[t.id,{name:t.name,at:Timestamp.fromMillis(at-1)}]));
  const db=env.authenticatedContext('team0').firestore(),results={};
  let s={...newOnlineSeason(15,at-1,at),regularEnd:at,founders:Object.keys(members),published:14};
  const publish=c=>{
    const b=writeBatch(db);
    b.update(doc(db,'seasons/s15'),c);
    for(const f of c.roundFixtures)b.set(doc(db,'seasons/s15/fixtures/'+f.id),f);
    return b.commit();
  };
  for(const n of [1,2,1]){
    await env.withSecurityRulesDisabled(async ctx=>{
      const a=ctx.firestore(),b=writeBatch(a);
      b.set(doc(a,'system/league'),{seasonId:'s15'});
      b.set(doc(a,'system/roster'),{members});
      b.set(doc(a,'clubs/team0'),{owned:[]});
      b.set(doc(a,'seasons/s15'),s);
      for(const [id,r] of Object.entries(results))b.set(doc(a,'seasons/s15/results/'+id),r);
      await b.commit();
    });
    const c=advancePlayoff(s,teams,results,Date.now());
    assert.equal(c.roundFixtures.length,n);
    assert.equal(c.seeds.length,8);
    if(!s.playoff)await assertFails(publish(advancePlayoff({...s,number:14},teams,results,Date.now())));
    await publish(c);
    s={...s,...c,nextAt:at,pending:0};
    for(const f of s.roundFixtures){
      f.kickoff=at;
      results[f.id]={home:f.home,away:f.away,homeGoals:0,awayGoals:1};
    }
  }
  s={...s,...advancePlayoff(s,teams,results,Date.now()),closedAt:now};
  assert.equal(rankedPlacements(s,'regular',1,now).length,8);
  assert.equal(rankedPlacements(s,'playoff',1,now).length,5);
 }finally{await env.cleanup();}
});
