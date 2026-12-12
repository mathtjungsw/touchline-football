import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
import {simulateMatch,defaultLineup,detailedAutoLineup,ENGINE_VERSION,validateLineup} from '../src/game.js';
import {tacticalActions} from '../src/tactical.js';

const setups=['균형','점유','다이렉트','역습','측면'].map(tactic=>({tactic,...(tactic==='측면'?{instructions:{width:'넓게'}}:{})}));
const season={id:'comparison',engine:ENGINE_VERSION,movementVersion:2,matchTimingAt:10000};
const fixture={id:'fixture',kickoff:20000,home:'a',away:'b'};
const add=(obj,data)=>{for(const [k,v] of Object.entries(data))obj[k]=(obj[k]||0)+v;};
function run({lineups,cards,tacticalVersion,opp,reps,i}){
  const report={};
  for(let j=0;j<reps;j++){
    const away=j%2;
    for(const setup of setups){
      const us={...lineups[i],...setup},them={...lineups[(i+3)%8],...opp};
      const sides=away?[them,us]:[us,them];
      const r=simulateMatch({...season,seed:10000+i*100+j,tacticalVersion},fixture,...sides,cards);
      const goals=away?r.awayGoals:r.homeGoals,against=away?r.homeGoals:r.awayGoals;
      const data={p:away?100-r.homePossession:r.homePossession,shots:r.shots[away],opposing:r.shots[1-away],
        goals,against,win:+(goals>against),draw:+(goals===against),loss:+(goals<against),
        pass:0,cross:0,switch:0,through:0,lost:0};
      for(const a of tacticalActions(r,Infinity)){
        if(+(a.actor>=11)!==away)continue;
        if(['pass','through','switch','cross'].includes(a.kind))data[a.kind]++;
        if(a.kind==='intercept')data.lost++;
      }
      add(report[setup.tactic]??={},data);
    }
  }
  return report;
}
if(isMainThread){
  const {dataset,cardSeasons}=await import('../src/catalog.js');
  const all=new Map(dataset.cards.map(c=>[c.id,c]));
  const lineups=cardSeasons.map((group,i)=>{
    const formation=['4-3-3','4-4-2','4-2-3-1','3-5-2'][i%4];
    const ids=group.cards.slice(0,100).map(c=>c.id);
    const line=detailedAutoLineup(defaultLineup(ids,all,formation),ids,all);
    if(!validateLineup(line,ids,all))throw Error('invalid lineup');
    return line;
  });
  const cards=new Map(lineups.flatMap(s=>s.ids.map(id=>[id,all.get(id)])));
  const reps=Number(process.argv[2])||50;
  const pool=Array.from({length:4},()=>new Worker(new URL(import.meta.url),{workerData:{lineups,cards,reps}}));
  for(const version of [1,2]){
    for(const opp of version===1?setups.slice(0,1):setups){
      const sum={};let i=0;
      await Promise.all(pool.map(thread=>new Promise((resolve,reject)=>{
        function next(){
          if(i>=lineups.length){resolve();return;}
          thread.once('message',report=>{
            for(const [name,totals] of Object.entries(report))add(sum[name]??={},totals);
            next();
          });
          thread.postMessage({i:i++,opp,tacticalVersion:version});
        }
        thread.once('error',reject);next();
      })));
      console.log('전술 버전',version,'상대',opp.tactic,'표본',reps*lineups.length);
      console.table(Object.fromEntries(Object.entries(sum).map(([k,v])=>[k,
        Object.fromEntries(Object.entries(v).map(([key,n])=>[key,+(n/(reps*lineups.length)).toFixed(3)]))])));
    }
  }
  await Promise.all(pool.map(worker=>worker.terminate()));
}else parentPort.on('message',data=>parentPort.postMessage(run({...workerData,...data})));
