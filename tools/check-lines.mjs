import {matchMetrics} from '../src/match-metrics.js';
import {dataset} from '../src/catalog.js';
import {simulateMatch,randomFrom,defaultLineup} from '../src/game.js';
const n=Number(process.argv[2]||1000),version=Number(process.argv[3]||1);
const cards=new Map(dataset.cards.map(c=>[c.id,c])),sources=new Map();
function squad(score,formation,rng,tactic){
  const ids=[];
  for(const [pos,count] of Object.entries({GK:1,DF:5,MF:5,FW:3})){
    const key=pos+score;
    if(!sources.has(key))sources.set(key,dataset.cards.filter(c=>c.position===pos&&Math.abs(c.overall-score)<=1));
    const pool=sources.get(key);
    if(pool.length<count)throw Error(key);
    while(ids.filter(k=>cards.get(k).position===pos).length<count){
      const c=pool[Math.floor(rng()*pool.length)];
      if(!ids.includes(c.id))ids.push(c.id);
    }
  }
  return defaultLineup(ids,cards,formation,tactic);
}

const type=+process.argv[3],cells=[
[63,49,20,22,24,28,30,32,34,3,5],
[63,45,47,49,51,53,0,2,4,6,8],
[63,46,49,52,31,0,2,3,5,6,8],
[63,46,48,50,52,28,30,32,34,3,5]][type];
const out=[0,0],draw=[0,0],gd=[0,0],home=[0,0];
for(let i=+process.argv[4];i<n+(+process.argv[4]);i++){
 const seed=Math.floor(i/2),rng=randomFrom('lines'+seed),teams=[0,1].map(()=>({...squad(78,'4-4-2',rng,['균형','점유','다이렉트','역습'][seed%4]),grid:3,cells:[63,46,48,50,52,28,30,32,34,3,5]}));
 teams[0].cells=cells;if(i%2)teams.reverse();
 for(let j=0;j<2;j++){
 let m=simulateMatch({id:'practice-sandbox',practicePair:true,formMode:4,formRevision:2+j,seed,engine:'5',movementVersion:2,tacticalVersion:2,matchTimingAt:1,balanceVersion:2,positionVersion:2},{id:'r'+i+'m1',home:'h',away:'a',kickoff:1},...teams,cards);
 let d=(m.homeGoals-m.awayGoals)*(i%2?-1:1);out[j]+=Number(d>0);draw[j]+=Number(!d);gd[j]+=d;home[j]+=Number(m.homeGoals>m.awayGoals);
 }
}
console.log(JSON.stringify({type,n,out,draw,gd,home}));