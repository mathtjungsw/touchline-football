import {isEarnedReward} from './earned-rewards.js';

// A source may disappear after another device commits it. Never substitute another reward.
export function packQueue(club,packs,earned,gifts){
  const jobs=[],pending=club.pendingReward||club.pendingPack;
  const ids=new Set([...packs.filter(p=>!p.position).map(p=>p.id),...earned.matches,...earned.quizzes,...earned.support]);
  let left=(club.earnedThrough??(club.rewardStockLow?0:Infinity))-(club.rewardOpened||0);
  if(pending){
    if(!ids.has(pending))return [];
    jobs.push({id:pending,n:1,resume:true});
    ids.delete(pending);
    if(isEarnedReward(pending))left--;
  }
  for(const id of ids){
    if(club.receiptIds?.includes(id)||isEarnedReward(id)&&left--<=0)continue;
    jobs.push({id,n:1});
  }
  for(const g of gifts||[]){
    if(g.picks||!g.remaining)continue;
    for(let i=g.opened,end=i+g.remaining;i<end;){
      const resume=i===g.opened&&g.pending;
      const n=resume?(g.batch===5?5:1):(!g.stockVersion&&end-i>=5?5:1);
      if(i+n>end)break;
      const row={id:g.id,index:i,n,gift:true,resume:!!resume};
      if(resume&&!pending)jobs.unshift(row);else jobs.push(row);
      i+=n;
    }
  }
  return jobs;
}
export const totalPacks=jobs=>jobs.reduce((n,j)=>n+j.n,0);
export const jobKey=j=>JSON.stringify([j.gift||false,j.id,j.index??-1]);
export function addPack(run,pack){
  if(pack.alreadyRedeemed)return;
  const sold=new Set(pack.sale?.keys.slice(0,pack.sale.processed)||[]);
  run.points+=pack.sale?.awarded||0;
  run.bonus+=Number(!!pack.bonus);
  run.sold+=sold.size;
  run.duplicates+=pack.duplicates||0;
  run.ids.push(...pack.cards);
  run.kept.push(...pack.cards.filter((id,i)=>pack.fresh?.[i]!==false&&!sold.has(id)));
}
