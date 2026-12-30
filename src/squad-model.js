import {condition,nextContractCost,contractLineupFor,chooseUpgradeSkills,UPGRADE_SKILLS,spendable} from './economy.js';
import {detailPosition,positionScore} from './player-positions.js';
import {FORMATIONS,lineupSlots} from './formation.js';
import {lineupStrength} from './lineup-strength.js';

export function starterContracts(lineup,owned,wallet) {
  const rows=[],seen=new Set();
  if(Array.isArray(lineup?.ids) && Object.hasOwn(FORMATIONS,lineup.formation)){
    const slots=lineupSlots(lineup);
    slots.forEach((slot,index)=>{
      const id=lineup.ids[index];
      if(!id || !owned.has(id) || seen.has(id))return;
      seen.add(id);
      rows.push({id,position:detailPosition(slot),remaining:condition(wallet,id).remaining,renewalCount:condition(wallet,id).renewalCount??0,index});
    });
  }
  rows.sort((a,b)=>a.remaining-b.remaining || a.index-b.index);
  return {rows,ids:seen,expired:rows.filter(row=>row.remaining===0).length,
    urgent:rows.filter(row=>row.remaining>0 && row.remaining<=3).length};
}

export function budgetFor(lineup,owned,wallet,cardFor) {
  const active=new Set(owned);
  const targets=[...new Set(lineup?.ids||[])].filter(id=>active.has(id)&&condition(wallet,id).remaining<=3)
    .map(id=>({id,remaining:condition(wallet,id).remaining,cost:nextContractCost(cardFor(id),condition(wallet,id))})).sort((a,b)=>a.remaining-b.remaining);
  const cost=targets.reduce((sum,r)=>sum+r.cost,0),available=spendable(wallet);
  return {targets,cost,available,expired:targets.filter(r=>!r.remaining).length,free:available-cost};
}

export function replacementPlan(lineup,owned,wallet,cards,starterIds,cardFor,horizon=0) {
  if(!lineup?.ids?.length)return [];
  const snapshot={players:{...wallet.players}};
  for(const id of lineup.ids){
    const player=condition(wallet,id);
    if(player.remaining<=horizon)snapshot.players[id]={...player,remaining:0};
  }
  const {lineup:after,loans}=contractLineupFor(lineup,owned,cards,snapshot,starterIds);
  const before=lineupStrength(lineup,cardFor).total;
  const future=id=>loans.includes(id)?cards.get(id):cardFor(id);
  const next=lineupStrength(after,future).total;
  return lineupSlots(lineup).flatMap((slot,i)=>{
    const id=lineup.ids[i],sub=after.ids[i];
    if(sub===id&&!loans.includes(id))return [];
    return [{id,sub,position:detailPosition(slot),loan:loans.includes(sub),before,next,
      change:positionScore(future(sub),slot)-positionScore(cardFor(id),slot)}];
  });
}

// Independently sample potential outcomes. The roll used to settle an actual upgrade is never read here.
export function upgradeRange(card,original,weights,level,stepped=true) {
  if(!card?.attributes||!original?.attributes||!weights)return null;
  const limit=UPGRADE_SKILLS[stepped?level:0];
  if(!limit)return null;
  const count=Math.min(limit,Object.values(card.attributes).filter(n=>n<20).length);
  if(!count)return null;
  const keys=Object.entries(weights),sum=keys.reduce((acc,[,weight])=>acc+weight,0);
  const rating=values=>Math.round(5*keys.reduce((acc,[key,value])=>acc+values[key]*value,0)/sum);
  const start=rating(original.attributes);
  let low=100,high=0;
  for(let i=0;i<100;i++){
    const proposed={...card.attributes};
    for(const key of chooseUpgradeSkills(proposed,'preview/'+card.id+'/'+level+'/'+i,limit))proposed[key]++;
    const overall=Math.min(100,original.overall+rating(proposed)-start);
    low=Math.min(low,overall);high=Math.max(high,overall);
  }
  return {count,low,high};
}

export function marketPrices(card,history,cards) {
  const recent=history.slice(0,6).filter(market=>market.status==='closed').flatMap(market=>market.items);
  function stats(items){
    const prices=items.filter(item=>item.uid&&item.amount>0).map(item=>item.amount).sort((a,b)=>a-b);
    const n=prices.length;
    return {count:n,unsold:items.length-n,min:prices[0],max:prices.at(-1),median:n?(prices[Math.floor((n-1)/2)]+prices[Math.floor(n/2)])/2:undefined};
  }
  const same=stats(recent.filter(item=>item.card===card.id));
  const similar=same.count<3?stats(recent.filter(item=>{
    const other=cards.get(item.card);
    return item.card!==card.id&&other?.tier===card.tier&&other.position===card.position;
  })):null;
  return {same,similar};
}

export function marketFit(lineup,card,cardFor){
  if(!lineup?.ids)return;
  return lineupSlots(lineup).map((slot,i)=>{
    if((slot.pos==='GK')!==(card.position==='GK'))return null;
    const current=cardFor(lineup.ids[i]);
    const score=positionScore(card,slot);
    if(!current||score==null)return null;
    return {position:detailPosition(slot),current:current.nameKo,score,change:score-positionScore(current,slot)};
  }).filter(Boolean).sort((a,b)=>b.score-a.score||b.change-a.change)[0];
}

export function saleProtection(starters,training,favorites) {
  const locked=new Map((favorites||[]).map(id=>[id,'즐겨찾기']));
  for(const id of starters||[])locked.set(id,'선발');
  for(const id of training||[])locked.set(id,'훈련 중');
  return locked;
}
export function matchesSaleGrade(tier,group) {
  if (!group || group==='all') return true;
  if (group==='BC') return tier==='B' || tier==='C';
  return tier===group;
}
export function bulkEligible(card,wallet,protectedCards,group='all') {
  return !['SS','S'].includes(card.tier)&&!protectedCards.has(card.id)&&!condition(wallet,card.id).level&&
    matchesSaleGrade(card.tier,group);
}
export function upgradeName(row) {
  if(!row?.outcome)return '';
  if(row.outcome==='success')return row.level+'강 → '+(row.level+1)+'강 성공';
  if(row.outcome==='destroyed')return row.level+'강 · 카드 소멸';
  return row.level+'강 유지 · 누적 실패 '+(row.failures+1)+'회';
}
