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
export function calendar(deck,first,count,random,prior=[]){
  const choices=deck.filter(c=>c.tier==='S'&&c.overall>=85);
  const recent=prior.slice(-14),out=[];
  for(let day=first;day<first+count;day++){
    const groups=[new Map(),new Map(),new Map()];
    for(const c of choices){
      const key=faPerson(c);
      if(recent.includes(key))continue;
      const pool=groups[c.overall>=90?2:c.overall>=87?1:0];
      if(!pool.has(key))pool.set(key,[]);
      pool.get(key).push(c);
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
export function bidCheck(round,now,amount,available,owned,seen){
  if(!round||now<round.opens||now>=round.closes)throw Error(round?'입찰 시간은 '+auctionHours(round)+'입니다. 마감 정각부터 입찰할 수 없습니다.':'경매 일정을 확인해 주세요.');
  if(owned)throw Error('이미 보유한 시즌 카드입니다.');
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
