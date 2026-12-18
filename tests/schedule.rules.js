import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,writeBatch,setDoc,Timestamp} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
import {newOnlineSeason,planRegularRound} from '../src/league.js';
const env=await initializeTestEnvironment({projectId:'demo-recovery',firestore:{host:'127.0.0.1',port:8399,rules:readFileSync('firestore.live.rules','utf8')}});
try{
await env.clearFirestore();
for(const n of [8,9,10]){
const ids=Array.from({length:n},(_,i)=>'club'+i),start=Date.UTC(2026,11,1,3),members=Object.fromEntries(ids.map(id=>[id,{at:Timestamp.fromMillis(start-50000)}]));
const s={...newOnlineSeason(6,start-3000,start),engine:'5',tableFormat:2,regularGames:{},circuit:{order:ids},movementVersion:2,tacticalVersion:2};
const db=env.authenticatedContext(ids[0]).firestore();
for(let i=0;i<3;i++){
await env.withSecurityRulesDisabled(async c=>{
const a=c.firestore(),b=writeBatch(a);
b.set(doc(a,'system/league'),{seasonId:'s6',deviceGames:true});b.set(doc(a,'system/roster'),{members});b.set(doc(a,'clubs',ids[0]),{name:'A'});b.set(doc(a,'seasons/s6'),s);await b.commit();
});
const change=planRegularRound(s,members),batch=writeBatch(db);


for(const f of change.roundFixtures)batch.set(doc(db,'seasons/s6/fixtures/'+f.id),f);
batch.update(doc(db,'seasons/s6'),change);console.log(n,i);await batch.commit();
Object.assign(s,change,{pending:0});
}
await env.clearFirestore();
}
}finally{await env.cleanup()}
