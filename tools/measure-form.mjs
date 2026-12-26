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
const shapes=['4-4-2','4-3-3','4-2-3-1','3-5-2','5-3-2'],styles=['균형','점유','다이렉트','측면','역습'];
for(const [top,bottom] of [[78,78],[80,75],[81,71],[82,67],[84,64]].slice(+process.argv[5],+process.argv[5]+1)){
  for(let mode=Number(process.argv[6]||0);mode<Number(process.argv[7]||4);mode++){let big=0,close=0,w=0,d=0,gf=0,ga=0,shots=0,saves=0,zero=0,diff=0;
  for(let i=Number(process.argv[8]||0);i<n+Number(process.argv[8]||0);i++){
    const seed=Math.floor(i/2),rng=randomFrom('balance-'+seed);
    const teams=[top,bottom].map((score,j)=>squad(score,shapes[(seed+j*2)%5],rng,styles[(Math.floor(seed/5)+j*seed)%5]));
    const mean=l=>l.ids.reduce((s,id)=>s+cards.get(id).overall,0)/11;
    diff+=mean(teams[0])-mean(teams[1]);
    if(i%2)teams.reverse();
    const m=simulateMatch({id:'practice-sandbox',practicePair:true,formMode:mode,seed,engine:'5',movementVersion:2,tacticalVersion:2,matchTimingAt:1,balanceVersion:version,positionVersion:Number(process.argv[4]||1)},{id:'r'+i+'m1',home:'h',away:'a',kickoff:1},...teams,cards);
    const [a,b]=i%2?[m.awayGoals,m.homeGoals]:[m.homeGoals,m.awayGoals];
    big+=top===bottom?Math.abs(a-b)>=3:a-b>=3;close+=Math.abs(a-b)<=1;saves+=matchMetrics(m).rows.reduce((total,r)=>total+r.saves,0);w+=a>b;d+=a===b;gf+=a;ga+=b;shots+=m.shots[0]+m.shots[1];zero+=a+b===0;
  }
  console.log(JSON.stringify({mode,big,close,n,gap:+(diff/n).toFixed(1),w,d,l:n-w-d,gf,ga,shots,saves,zero}));}
}
