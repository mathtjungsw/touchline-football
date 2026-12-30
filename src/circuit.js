import {randomFrom} from './game.js';
import {bracketRounds,matchWinner} from './league.js';

export const costs=[0,40,60,80,100,120,150,180,220,250];
export const caps=[0,1,2,4,6,9,12,16,20,25,30];
export function ticket(n){
  n=Math.min(50000,Math.max(0,n));
  const i=Math.floor(n/5000);
  return i===10?30:caps[i]+Math.floor((caps[i+1]-caps[i])*(n%5000)/5000);
}
export const stage=n=>({16:'예선',8:'8강',4:'4강',2:'결승'})[n];
export function draw(id,ids){
  const order=[...ids].sort(),rand=randomFrom([id,...order].join('|'));
  for(let i=order.length-1;i;i--){
    const j=Math.floor(rand()*(i+1));
    [order[i],order[j]]=[order[j],order[i]];
  }
  return order;
}
export function field(s){return s.circuit.order.length>=2?s.circuit.order:draw(s.id,s.founders);}
export function cupSlots(n){
  return n<2?[]:n===2?[1]:n<=4?[2,4]:n<=6?[2,5,7]:n<=8?[3,7,10]:[3,7,11,15];
}
export function rounds(s,now=Infinity){
  const results={};
  for(const [id,g] of Object.entries(s.gates||{}))if(id.startsWith('c')&&g.end<=now)
    results['p'+id.slice(1)]={home:g.w,away:'',homeGoals:1,awayGoals:0};
  return bracketRounds(field(s),results).map(r=>({...r,games:r.games.map(g=>({...g,id:'c'+g.id.slice(1)}))}));
}
export function cupDue(s){
  return s.circuit && cupSlots(field(s).length)[s.cupStep||0]===s.published;
}
export function fans(s,id,now=Infinity){
  let n=s.circuit?.fans[id]??50;
  for(const [mid,g] of Object.entries(s.gates||{})){
    if(g.end>now)continue;
    const f=s.byMatch[mid];
    if(g.w && [f.home,f.away].includes(id))n=Math.min(100,Math.max(0,n+(g.w===id?2:-1)));
    if(g.w===id && ['p2m1','c2m1'].includes(mid))n=Math.min(100,n+(mid==='p2m1'?4:3));
  }
  return Math.min(100,n+(s.seeds[0]===id?3:0));
}
export function circuit(old,ids,visits,results){
  const history={},pairs={},loyalty={},active=[],titles={...old.circuit?.titles};
  const champ=old.gates?.c2m1?.w;
  if(champ)titles[champ]=(titles[champ]||0)+1;
  for(const f of old.fixtures){
    const r=results[f.id],g=old.gates?.[f.id];
    if(f.cancelled||(!r&&!g))continue;
    const key=[f.home,f.away].sort().join('|'),p=history[key]??={score:0,count:0,at:0,final:false};
    const final=f.playoff===2;
    p.score+=1+((g?.gap??Math.abs(r.homeGoals-r.awayGoals))<=1?2:0)+(f.playoff?2:0)+(final?2:0);
    p.count++;p.final||=final;p.at=Math.max(p.at,f.kickoff);
  }
  const past=[history,...old.circuit?.past||[]].slice(0,3);
  for(const h of past)for(const [key,v] of Object.entries(h)){
    const p=pairs[key]??={score:0,count:0,at:0,final:false};
    p.score+=v.score;p.count+=v.count;p.final||=v.final;p.at=Math.max(p.at,v.at);
  }
  const rivals={};
  for(const [key,p] of Object.entries(pairs).sort(([a,x],[b,y])=>y.score-x.score||y.at-x.at||a.localeCompare(b))){
    const [a,b]=key.split('|');
    if(!ids.includes(a)||!ids.includes(b)||rivals[a]||rivals[b]||(!p.final&&p.count<2))continue;
    rivals[a]={id:b,...p};rivals[b]={id:a,...p};
  }
  for(const id of ids){
    const visited=visits[id]&&old.counts[id];
    if(visited)active.push(id);
    loyalty[id]=old.circuit?Math.min(100,fans(old,id)+(visited?2+Number(old.circuit.active.includes(id)):0)):50;
  }
  return {order:draw('s'+(old.number+1),ids),fans:loyalty,rivals,past,active,titles};
}
export function starList(lineups,cards){
  const [a,b]=lineups.map(ids=>new Set(ids.map(id=>cards.get(id)).filter(c=>['SS','S'].includes(c?.tier)&&c.overall>=90&&!c.id.startsWith('loan-')).map(c=>c.nameKo)));
  const pick=(x,y)=>[...x].sort((p,q)=>Number(y.has(p))-Number(y.has(q))).slice(0,3);
  const home=pick(a,b);
  return home.concat([...b].filter(n=>!home.includes(n)).slice(0,3));
}
export function attendance(s,f,stars,level){
  const form=id=>Object.entries(s.gates||{}).filter(([mid,g])=>g.end<=f.kickoff&&[s.byMatch[mid].home,s.byMatch[mid].away].includes(id))
    .sort((a,b)=>b[1].end-a[1].end).slice(0,3).reduce((v,[,g])=>v+(!g.w?1:g.w===id?2:0),0);
  const rival=s.circuit.rivals[f.home]?.id===f.away;
  const d=10000+form(f.home)*2500+fans(s,f.home,f.kickoff)*50+Math.min(10000,fans(s,f.away,f.kickoff)*50+form(f.away)*1000)
    +(f.playoff?5000:0)+(rival?5000:0)+stars.length*2000;
  const n=Math.min(d,level*5000);
  return {d,n,level,stars,rival,fee:ticket(n)};
}
export function prizes(s,id,now=Infinity){
  const rank=s.seeds.indexOf(id);
  function award(prefix,values){
    const final=s.gates?.[prefix+'2m1'];
    if(!final||final.end>now)return 0;
    if(final.w===id)return values[0];
    const lost=s.fixtures.find(f=>f.id.startsWith(prefix)&&[f.home,f.away].includes(id)&&s.gates[f.id]?.w!==id);
    return lost?values[Math.log2(lost.playoff)]:0;
  }
  return [rank<0?0:([40,30,25,20,15,15][rank]||10),award('c',[25,15,10,5,5]),award('p',[40,25,15,10,5])];
}
export function revenue(s,id,now=Infinity){
  let total=prizes(s,id,now).reduce((a,b)=>a+b,0);
  for(const [mid,g] of Object.entries(s.gates||{})){
    const f=s.byMatch[mid];
    if(!f.cup||g.end>now||![f.home,f.away].includes(id))continue;
    total+=(f.home===id?g.fee:0)+(g.w===id?2:0)+(f.cup?(g.w===id?12:10):0);
  }
  return total;
}
export function gateChange(s,f,m,cards,ground){
  if(!s.circuit)return {};
  const level=1+[...(ground?.times||[]),...(ground?.at?[ground.at]:[])].filter(t=>t.toMillis()<f.kickoff).length;
  const gate={...attendance(s,f,starList([m.homeLineup.ids,m.awayLineup.ids],cards),level),end:m.broadcastAt+120000,
    w:matchWinner(m)||'',gap:Math.abs(m.homeGoals-m.awayGoals)};
  const gates={...s.gates,[f.id]:gate};
  return {gates,...(f.cup||f.id==='p2m1'?{income:incomeMap({...s,gates})}:{})};
}
export function incomeMap(s){
  return Object.fromEntries([...new Set([...Object.keys(s.counts),...field(s)])].map(id=>[id,revenue(s,id)]));
}
