// Only detailed games opened on this device carry the growth breakdown.
export function playerTrends(results,match,metrics){
  const key='tl:grades:'+match.home+'/'+match.away+'/'+match.kickoff;
  const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'{}')}catch{return {}}};
  const local={};
  for(const row of metrics.rows){
    const {side,id}=row;
    const update=match.enhancements?.[side]?.[id]||0;
    const sum=obj=>Object.values(obj||{}).reduce((a,b)=>a+b,0);
    const growth=sum(match.growth?.[side]?.[id]),level=typeof update==='number'?update:update.legacyLevel||0;
    local[row.index]={growth,level,gains:sum(update.upgradeGains),actions:row.passes+row.recoveries+row.targets+row.goals+row.saves};
  }
  try{localStorage.setItem(key,JSON.stringify(local))}catch{}
  const history=Object.values(results).filter(m=>m.ratings&&m.kickoff<match.kickoff).sort((a,b)=>a.kickoff-b.kickoff).concat(match);
  const rows=new Map();
  for(const m of history){
    if(!m.ratings)continue;
    const log=m===match?local:read('tl:grades:'+m.home+'/'+m.away+'/'+m.kickoff);
    m.ratings.ids.forEach((id,i)=>{
      if(m.ratings.loans?.includes(i))return;
      const k=(i<11?m.home:m.away)+'/'+id;
      if(!rows.has(k))rows.set(k,[]);
      rows.get(k).push({grade:m.ratings.scores[i]/10,...log[i]});
    });
  }
  const avg=list=>(list.reduce((a,b)=>a+b.grade,0)/list.length).toFixed(2)+' ('+list.length+'경기)';
  const detail=list=>avg(list)+' · 주요 행동 '+list.reduce((a,b)=>a+b.actions,0)+'회';
  return row=>{
    const all=rows.get((row.side?match.away:match.home)+'/'+row.id);
    if(!all||match.ratings?.loans?.includes(row.index))return '';
    let label='시즌 '+avg(all)+' · 최근 '+avg(all.slice(-5));
    const i=all.findLastIndex((entry,i)=>i>0 && entry.actions!=null && all[i-1].actions!=null &&
      ['growth','level','gains'].some(k=>entry[k]>all[i-1][k]));
    if(i>0){
      const before=all.slice(Math.max(0,i-5),i).filter(r=>r.actions!=null);
      const after=all.slice(i,i+5).filter(r=>r.actions!=null);
      label+=' · 성장 전 '+detail(before)+' → 후 '+detail(after);
    }
    return label;
  };
}
