import {dataset} from '../src/catalog.js';
import {defaultLineup,simulateMatch,randomFrom} from '../src/game.js';
import {TRANSITION_AT} from '../src/tactical.js';
const cards=new Map(dataset.cards.map(p=>[p.id,p]));
const styles=['균형','점유','측면','다이렉트','역습'],formations=['4-4-2','4-3-3','4-2-3-1','3-5-2','5-3-2'];
const variants=['수비적','균형','공격적'].flatMap(mentality=>['대형 복귀','공격 성향 따름','즉시 압박'].map(transition=>({mentality,instructions:{transition}})));
const results=variants.map(()=>({w:0,n:0,f:0,a:0,shots:0}));
const n=Number(process.argv[2]||25);
for(let i=0;i<n;i++){
  const rng=randomFrom('squad'+i), pool=[];
  for(const pos of ['GK','DF','MF','FW']){
    const list=dataset.cards.filter(p=>p.position===pos&&p.overall>=73&&p.overall<=81);
    for(let j=0;j<6;j++)pool.push(list.splice(Math.floor(rng()*list.length),1)[0].id);
  }
  const lineup=defaultLineup(pool,cards,formations[i%5],styles[(Math.floor(i/5)+i)%5]);
  if(lineup.ids.some(x=>!x))throw Error('team');
  const teams=variants.map(t=>({...lineup,...t}));
  const fixture={id:'m',home:'h',away:'a',kickoff:TRANSITION_AT-(process.argv[3]==='old'?1:0)};
  const season={seed:'mirror'+i,id:'mirror',engine:'5',movementVersion:2,tacticalVersion:2,positionVersion:2,balanceVersion:2,matchTimingAt:1};
  for(let h=0;h<9;h++)for(let a=0;a<9;a++)if(h!==a){
    season.seed='mirror'+i+'-'+Math.min(h,a)+'-'+Math.max(h,a);
    const m=simulateMatch(season,fixture,teams[h],teams[a],cards);
    for(const [j,g,against,shots] of [[h,m.homeGoals,m.awayGoals,m.shots[0]],[a,m.awayGoals,m.homeGoals,m.shots[1]]]){
      const t=results[j];t.n++;t.f+=g;t.a+=against;t.w+=Number(g>against);t.shots+=shots;
    }
  }
}
console.log(n*72,results.map(t=>[t.w,t.n,...[t.w*100,t.f,t.a,t.shots].map(v=>+(v/t.n).toFixed(2))]));
