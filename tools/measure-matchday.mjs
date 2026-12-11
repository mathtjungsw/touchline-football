// Isolated, seeded emulator replay. All writes go to the local demo project.
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc,writeBatch,Timestamp} from 'firebase/firestore';
import {dataset} from '../src/catalog.js';
import {drawStarterSquad} from '../src/starter-squad.js';
import {defaultLineup,randomFrom,simulateMatch,MATCH_SECONDS} from '../src/game.js';
import {newOnlineSeason} from '../src/league.js';
import {settleDeviceGame} from '../src/device-settlement.js';
import {tacticalActions} from '../src/tactical.js';

const random=randomFrom('matchday-2026-12-11'),teams=Array.from('abcdefg');
const pool=dataset.cards,cards=new Map(pool.map(c=>[c.id,c]));
const squads=Array.from({length:16},()=>drawStarterSquad(pool,random));
const lineups=squads.map(s=>defaultLineup(s,cards));
function engineSample(){
  for(const movementVersion of [1,2]){
    const sample={games:0,shots:0,goals:0,keeperReturns:0,quickRepeats:0,cross:0,switch:0};
    const tactics=['점유','다이렉트','측면','역습','균형'];
    for(let pair=0;pair<8;pair++)for(let seed=0;seed<10;seed++)for(let side=0;side<2;side++){
      const sideLineup=i=>({...lineups[2*pair+i],tactic:tactics[(pair+i)%tactics.length]});
      const result=simulateMatch({id:'s1',seed,engine:'5',movementVersion},{id:'r1',home:'a',away:'b',kickoff:1000},sideLineup(side),sideLineup(1-side),cards);
      sample.games++;sample.shots+=result.shots[0]+result.shots[1];sample.goals+=result.homeGoals+result.awayGoals;
      let previous=-10000;
      for(const action of tacticalActions(result,MATCH_SECONDS)){
        if(['cross','switch'].includes(action.kind))sample[action.kind]++;
        if(action.kind==='pass' && action.actor!==action.target && action.target%11===0){
          sample.keeperReturns++;if(action.at-previous<=145)sample.quickRepeats++;previous=action.at;
        }
      }
    }
    console.log('movement',movementVersion,JSON.stringify(sample));
  }
}
async function settleSample(env,format,run,rounds){
  await env.clearFirestore();
  const db=env.authenticatedContext('a').firestore(), start=Date.now()-(rounds+1)*3600000,fixtures=[];
  const rot=[...teams,''];
  for(let r=0;r<rounds;r++){
    for(let p=0;p<4;p++){
      const home=rot[p],away=rot[7-p];if(home && away)fixtures.push({id:'r'+(r+1)+'m'+(p+1),round:r+1,home,away,kickoff:start+r*3600000});
    }
    rot.splice(1,0,rot.pop());
  }
  const active={...newOnlineSeason(1,start,start),engine:'5',seed:run,fixtures,pending:fixtures.length,byMatch:Object.fromEntries(fixtures.map(f=>[f.id,f])),
    ...(format===2?{tableFormat:2,regularGames:{}}:{})};
  await env.withSecurityRulesDisabled(async ctx=>{
    const admin=ctx.firestore(),b=writeBatch(admin);
    for(const [i,id] of teams.entries()){
      b.set(doc(admin,'clubs',id),{owned:squads[i],name:id});
      b.set(doc(admin,'matchBooks',id,'versions','initial'),{at:Timestamp.fromMillis(start-1000),owned:squads[i],players:{},seq:0});
    }
    b.set(doc(admin,'system/league'),{deviceGames:true,seasonId:'s1',starterIds:squads[0]});b.set(doc(admin,'seasons/s1'),active);await b.commit();
  });
  const cache={scope:'trial',inputs:new Map()},records=new Map();
  globalThis.localStorage={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v)};
  const begin=performance.now();let first=0;
  for(const fixture of fixtures){
    const ok=await settleDeviceGame({active,fixture,db,uid:'a',tab:'bench',now:Date.now,cards,starters:squads[0],loadDetails:async()=>{},
      growth:async()=>({}),findLineup:async id=>lineups[teams.indexOf(id)],observed:Date.now(),cache});
    assert.ok(ok);if(!first)first=performance.now()-begin;
  }
  const total=performance.now()-begin;
  const state=(await getDoc(doc(db,'seasons/s1'))).data();
  assert.equal(state.pending,0);assert.equal(state.scoreIds.length,fixtures.length);
  if(format===2)assert.equal(Object.values(state.regularGames).reduce((n,r)=>n+r.p,0),fixtures.length*2);
  return {first,total,games:fixtures.length};
}
engineSample();
const env=await initializeTestEnvironment({projectId:'demo-touchline-measure',firestore:{host:'127.0.0.1',port:8280,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
try{
  const samples={1:[],2:[]};
  for(let run=0;run<20;run++)for(const format of run%2?[2,1]:[1,2])samples[format].push(await settleSample(env,format,run,1));
  for(const format of [1,2]){
    const summary={};
    for(const metric of ['first','total']){
      const times=samples[format].map(s=>s[metric]).sort((a,b)=>a-b);
      summary[metric]={median:Math.round((times[9]+times[10])/2),p95:Math.round(times[18])};
    }
    console.log('settlement',format,JSON.stringify(summary),'45 games',JSON.stringify(await settleSample(env,format,42,15)));
  }
}finally{await env.cleanup();}
