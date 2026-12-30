export const DAY=86400000,HOUR=3600000;
export const faDay=now=>Math.floor((now+9*HOUR)/DAY);
export const faOpen=day=>day*DAY-HOUR;
const afternoonFrom=faDay(Date.UTC(2026,11,18));
export const faClose=day=>faOpen(day)+(day>=afternoonFrom?7:14)*HOUR;
export function auctionHours(round){
  const time=ms=>new Date(ms+9*HOUR).toISOString().slice(11,16);
  return time(round.opens)+'~'+time(round.closes);
}
export const faPrice=rating=>65+15*(rating-85);
export const faPerson=c=>c.sourceQid||c.nameKo;
const roles=[['ST','CF'],['LM','RM','LW','RW'],['CM','CAM'],['CB','CDM'],['LB','RB','LWB','RWB'],['GK']];
export const faWeekday=day=>(day+3)%7; // epoch Thursday, Monday first
export const faRole=c=>roles.findIndex(group=>group.includes(c.positions?.split(/[,|]/)[0]||c.position));
export function calendar(deck,first,count,random,prior=[]){
  const choices=deck.filter(c=>c.tier==='S'&&c.overall>=85);
  const byRole=roles.map((_,i)=>choices.filter(c=>faRole(c)===i));
  const scarce=byRole.map(pool=>new Set(pool.map(faPerson)));
  const recent=prior.slice(-14),out=[];
  for(let day=first;day<first+count;day++){
    const groups=[new Map(),new Map(),new Map()];
    const weekday=faWeekday(day);
    const candidates=byRole[weekday]?.length?byRole[weekday]:choices;
    // Keep enough distinct players for the next two draws of each scarce role.
    const reserved=new Set();
    for(const [i,ids] of scarce.entries()){
      if(i===weekday || ids.size>4)continue;
      // A fourth player can appear on alternate Sundays, outside the 14-day window.
      if(weekday===6 && ids.size===4 && !ids.has(recent.at(-7)))continue;
      for(const id of ids)reserved.add(id);
    }
    for(const c of candidates){
      const key=faPerson(c);
      if(recent.includes(key)||reserved.has(key))continue;
      const pool=groups[c.overall>=90?2:c.overall>=87?1:0];
      if(!pool.has(key))pool.set(key,[]);
      pool.get(key).push(c);
    }
    // Promotions can leave fewer than three distinct S players at a position.
    if(!groups.some(g=>g.size)){
      const ranked=[...candidates].sort((a,b)=>recent.lastIndexOf(faPerson(a))-recent.lastIndexOf(faPerson(b)));
      const fallback=ranked[0];
      if(fallback)groups[0].set(faPerson(fallback),[fallback]);
    }
    const weights=groups.map((g,i)=>g.size?[60,30,10][i]:0);
    const total=weights.reduce((a,b)=>a+b);
    if(!total)throw Error('경매 후보 부족');
    let n=random()*total;
    const pool=groups[weights.findIndex(w=>(n-=w)<0)];
    const pick=arr=>arr[Math.floor(random()*arr.length)];
    const c=pick(pick([...pool.values()]));
    recent.push(faPerson(c));if(recent.length>14)recent.shift();
    const opens=faOpen(day);
    out.push({day,opens,show:opens-DAY,closes:faClose(day),card:c.id,rating:c.overall,min:faPrice(c.overall),high:0,token:''});
  }
  return out;
}
export const deviceFAFrom=20810; // 2026-12-23 KST
export const sealedFrom=20808; // 2026-12-21 KST
export const privatePhase=(r,t)=>r?.day>=sealedFrom && t>=r.closes-1800000 && t<r.closes;
export const validHold=(r,h)=>h?.day===r.day && (h.sealed||h.token===r.token);
export const floorBid=(r,h)=>Math.max(r.min,r.high+1,validHold(r,h)?h.amount+1:0);
export function bidCheck(round,now,amount,available,owned,seen,hold){
  if(!round||now<round.opens||now>=round.closes)throw Error(round?'입찰 시간은 '+auctionHours(round)+'입니다. 마감 정각부터 입찰할 수 없습니다.':'경매 일정을 확인해 주세요.');
  if(owned)throw Error('이미 보유한 시즌 카드입니다.');
  if(privatePhase(round,now)){
    const min=floorBid(round,hold);
    if(!Number.isSafeInteger(amount)||amount<min)throw Error(min+'P 이상으로 입찰해 주세요.');
    if(amount>available)throw Error('사용 가능 포인트가 부족합니다.');
    return;
  }
  if(round.high!==seen)throw Error('최고가가 바뀌었습니다. '+(round.high+1)+'P부터 다시 확인해 주세요.');
  if(!Number.isSafeInteger(amount)||amount<Math.max(round.min,round.high+1))throw Error('현재 최고가보다 높은 정수 금액을 입력하세요.');
  if(amount>available)throw Error('사용 가능 포인트가 부족합니다.');
}
export const left=(sale,seq)=>Math.max(0,sale.player.remaining-Math.max(0,seq-sale.seq));
export const activeOffer=(s,now)=>s.status==='open' && s.until>now;
export const heldCard=(club,id)=>!!club?.faListings?.[id];
export const lockedList=club=>Object.keys(club?.faListings||{});
export const visibleSquad=club=>!club?.faListings?club:{...club,owned:club.owned.filter(k=>!heldCard(club,k))};
export const dailyHold=w=>w?.bids?.['1']?.day?w.bids['1']:null;
