import {duplicateSlots} from './player-identity.js';
import {detailedAutoLineup,LIVE_MS,packFor,randomFrom} from './game.js';
import {matchWinner} from './league.js';
import {cardEnhancement,improveCard,upgradedAttributes} from './training.js';

export const CONTRACT_START=30;
export const CONTRACT_STEP=10;
export const PACK_PRICE=40;
export const SALE_PRICE={C:1,B:3,A:6,S:12,SS:36};
export const FAILURE_LIMIT={C:2,B:3,A:4,S:5,SS:5};
export const UPGRADE_COST=[12,20,30,45,65];
export const upgradePrice=(tier,level)=>UPGRADE_COST[level]*(tier==='SS'?3:1);
export const UPGRADE_CHANCE=[85,65,45,25,10];
export const UPGRADE_SKILLS=[3,4,5,6,7];
export const SALE_LIMIT=6000;
export const SALE_BATCH=100;
export const MARKET_LENGTH=48*60*60*1000;
export const starterCondition={remaining:CONTRACT_START,level:0,failures:0};
const renewalBase={C:4,B:7,A:13,S:23,SS:59};
export const blankWallet=()=>({balance:0,bids:{},players:{},ledger:[]});
export const condition=(wallet,id)=>wallet?.players?.[id] || starterCondition;
export const heldPoints=wallet=>Object.values(wallet?.bids || {}).reduce((sum,bid)=>sum+bid.amount,0);
export const spendable=wallet=>(wallet?.balance || 0)-heldPoints(wallet);
export const contractBaseCost=card=>renewalBase[card.tier]+(card.scouting?.trait?5:0);
export const contractCost=card=>contractBaseCost(card)+(card.overall>=90?8:card.overall>=80?5:card.overall>=70?2:0);

export function nextPrice(last){
  return Math.floor((last*6+2)/5);
}
export function renewalSums(base){
  const sums=[0];
  for(let price=base;Number.isSafeInteger(sums.at(-1)+price);price=nextPrice(price))
    sums.push(sums.at(-1)+price);
  return sums;
}
export function contractQuote(base,state={},rounds=1){
  const start=state.renewalCount??0,renewalBasePrice=base===72?72:start?state.renewalBasePrice:base;
  let last=state.lastRenewalPrice??0,amount=0;
  const prices=[];
  if(!Number.isSafeInteger(rounds)||rounds<1||!Number.isSafeInteger(start)||start<0||
    !Number.isSafeInteger(renewalBasePrice)||renewalBasePrice<4||
    (start>0&&(!Number.isSafeInteger(last)||last<4)))throw Error('계약 정보를 다시 확인해 주세요.');
  const intro=base===72 && state.ssAt===start && state.ssPrice>0;
  if(base===72 && start && state.renewalBasePrice!==72){last=72;for(let i=1;i<start;i++)last=nextPrice(last);}
  for(let i=0;i<rounds;i++){
    last=start+i?nextPrice(last):base;
    const paid=intro && !i?state.ssPrice:last;
    amount+=paid;
    if(!Number.isSafeInteger(amount)||!Number.isSafeInteger(last*6+2))throw Error('연장 비용이 너무 큽니다. 횟수를 줄여 주세요.');
    prices.push(paid);
  }
  return {amount,prices,next:nextPrice(last),terms:{renewalBasePrice,renewalCount:start+rounds,lastRenewalPrice:last}};
}
export function nextContractCost(card,state){
  if(card.tier==="SS")return contractQuote(72,state).amount;
  return state?.renewalCount?nextPrice(state.lastRenewalPrice):contractCost(card);
}

export function renewalGames(remaining,rounds=1){
  const extra=CONTRACT_STEP*rounds;
  if(!Number.isSafeInteger(rounds)||rounds<1||!Number.isSafeInteger(remaining)||remaining<0||!Number.isSafeInteger(remaining+extra))
    throw Error('연장 경기 수를 확인해 주세요.');
  return extra;
}

export function walletEntry(wallet,id,at,kind,label,delta,displayDelta=delta) {
  wallet.balance+=delta;
  const entry={id,at,kind,label,delta:displayDelta,available:spendable(wallet)};
  wallet.ledger.unshift(entry);
  wallet.ledger=wallet.ledger.slice(0,80);
  return entry;
}

export function chooseUpgradeSkills(attributes,seed,limit=UPGRADE_SKILLS[0]){
  const pool=Object.keys(attributes).filter(skill=>attributes[skill]<20);
  const draw=randomFrom(seed+'/upgrade-skills');
  const selected=[];
  while(selected.length<limit && pool.length){
    const [skill]=pool.splice(Math.floor(draw()*pool.length),1);
    selected.push(skill);
  }
  return selected;
}

export function accumulateUpgradeGains(previous,skills){
  const gains={...previous};
  for(const skill of skills)gains[skill]=(gains[skill]||0)+1;
  return gains;
}

export function rebalanceUpgrade(card,previous,growth,seed){
  if(!previous.level || previous.upgradeGains)return previous;
  const current={...previous,legacyLevel:0,upgradeGains:{}};
  for(let step=1;step<=previous.level;step++){
    const {attributes}=upgradedAttributes(card,growth,cardEnhancement(current));
    const skills=chooseUpgradeSkills(attributes,seed+'/'+step);
    current.upgradeGains=accumulateUpgradeGains(current.upgradeGains,skills);
  }
  return current;
}

export function missingUpgradeGains(state){
  if(state.legacyLevel)return 0;
  const target=UPGRADE_SKILLS.slice(0,state.level).reduce((total,count)=>total+count,0);
  const current=Object.values(state.upgradeGains||{}).reduce((total,count)=>total+count,0);
  return Math.max(0,target-current);
}

export function topUpUpgrade(card,previous,growth,seed){
  const original=rebalanceUpgrade(card,previous,growth,seed);
  let missing=missingUpgradeGains(original);
  if(!missing)return original;
  let current=original;
  for(let batch=1;missing>0;batch++){
    const {attributes}=upgradedAttributes(card,growth,cardEnhancement(current));
    const eligible=Object.fromEntries(Object.entries(attributes)
      .filter(([skill])=>(current.upgradeGains[skill]||0)<current.level));
    const skills=chooseUpgradeSkills(eligible,seed+'/stepped/'+batch,missing);
    if(!skills.length)break;
    current={...current,upgradeGains:accumulateUpgradeGains(current.upgradeGains,skills)};
    missing-=skills.length;
  }
  return current;
}

export function matchPoints(result,uid) {
  const winner=matchWinner(result);
  return winner ? (winner===uid ? 12 : 10) : 11;
}

export function seasonPoints(season,result,uid) {
  const rank=(season.seeds||[]).indexOf(uid);
  const winner=result && matchWinner(result);
  return 20+(rank>=0 && rank<3 ? 3-rank : 0)+
    (winner===uid ? 5 : result && (result.home===uid || result.away===uid) ? 3 : 0);
}

export function matchReplacements(home,away){
  const data={home:home.loans,away:away.loans};
  if(home.duplicates?.length||away.duplicates?.length)data.duplicates={home:home.duplicates||[],away:away.duplicates||[]};
  return data;
}
export function contractLineupFor(lineup,owned,cards,wallet,starterIds) {
  const active=owned.filter(id=>condition(wallet,id).remaining>0);
  const keep=new Set(lineup.ids.filter(id=>active.includes(id)));
  let current=detailedAutoLineup(lineup,active,cards,keep);
  if (current.ids.includes(null)) {
    current=detailedAutoLineup(current,[...active,...starterIds],cards,new Set(current.ids.filter(Boolean)));
  }
  if (current.ids.some(id=>!id)) throw new Error('대체 선수까지 포함해 선발을 구성할 수 없습니다.');
  const duplicates=[...new Set(duplicateSlots(lineup.ids,cards).flat())].filter(i=>current.ids[i]!==lineup.ids[i]);
  return {lineup:current,loans:current.ids.filter(id=>!active.includes(id)),duplicates};
}

export function wearContracts(wallet,ids,loans) {
  for (const id of ids) {
    if (!loans.includes(id)) {
      const state=condition(wallet,id);
      wallet.players[id]={...state,remaining:Math.max(0,state.remaining-1)};
    }
  }
}

export function madeMarket(deck,opensAt,seededRandom,number=1,special=false) {
  const a=deck.filter(c=>c.tier==='A');
  const take=queue=>queue.splice(Math.floor(seededRandom()*queue.length),1)[0];
  const first=take(a);
  const second=special && number%4===0 ? (take(deck.filter(c=>c.tier==='S')) || take(a)) : take(a);
  if (!first || !second) return null;
  return {id:'fa-'+opensAt,number,opensAt,closesAt:opensAt+MARKET_LENGTH,status:'open',items:[first,second].map((card,index)=>
    ({id:String(index+1),card:card.id,min:card.tier==='S'?65:40}))};
}

export function settleMarket(market,teams,cards,random,at) {
  const winners=new Set();
  return market.items.map(item=>{
    const candidates=teams.filter(({uid,club,wallet})=>{
      const bid=wallet.bids[item.id];
      return bid?.market===market.id && !winners.has(uid) && !club.owned.includes(item.card);
    }).sort((a,b)=>b.wallet.bids[item.id].amount-a.wallet.bids[item.id].amount || a.uid.localeCompare(b.uid));
    const highest=candidates[0]?.wallet.bids[item.id].amount;
    const ties=candidates.filter(team=>team.wallet.bids[item.id].amount===highest);
    const winner=ties.length ? ties[Math.floor(random()*ties.length)] : null;
    if (winner) {
      winners.add(winner.uid);
      winner.club.owned.push(item.card);
      delete winner.wallet.players[item.card];
    }
    for (const team of teams) {
      const bid=team.wallet.bids[item.id];
      if (bid?.market!==market.id) continue;
      delete team.wallet.bids[item.id];
      const win=team===winner;
      walletEntry(team.wallet,market.id+'-'+item.id,at,win?'win':'refund',
        cards.get(item.card).nameKo+(win?' FA 낙찰':' FA 입찰 환불'),win?-bid.amount:0,win?-bid.amount:bid.amount);
    }
    return {...item,uid:winner?.uid||'',winner:winner?.club.name||'',amount:winner?highest:0};
  });
}

export function applyEconomyRequest({request,club,wallet,cards,deck,market,now,random,protectedIds,growth,weights,profileWeights,packOdds,randomUpgrade=false,steppedUpgrade=false}) {
  if (!request || typeof request.kind!=='string') throw new Error('거래 요청을 확인해 주세요.');
  const {kind,key,id,amount}=request;
  const charge=(price,label)=>{
    if (spendable(wallet)<price) throw new Error('사용 가능한 구단 포인트가 부족합니다.');
    walletEntry(wallet,id,now,kind,label,-price);
  };
  if (kind==='pack') {
    const packId='shop-'+id;
    charge(PACK_PRICE,'일반 카드팩 1개 구매');
    club.pastPacks=[...(club.pastPacks||[]),packId];
    return {message:'미개봉 팩 1개를 받았습니다.',packId,pack:packFor(deck,random,'',packOdds)};
  }
  if (kind==='bid' || kind==='cancelBid') {
    const item=market?.id===request.market && market.items.find(row=>row.id===key);
    const requested=request.at ?? now;
    if (!item || market.status!=='open' || requested<market.opensAt || requested>=market.closesAt) throw new Error('입찰 기간이 끝났습니다.');
    const prior=wallet.bids[key];
    if (kind==='cancelBid') {
      if (prior?.market!==market.id) throw new Error('취소할 입찰이 없습니다.');
      delete wallet.bids[key];
    } else {
      if (club.owned.includes(item.card)) throw new Error('이미 소유한 카드입니다.');
      if (!Number.isSafeInteger(amount) || amount<item.min || amount>spendable(wallet)+(prior?.amount||0)) {
        throw new Error('최저 입찰가와 사용 가능한 포인트를 확인해 주세요.');
      }
      wallet.bids[key]={market:market.id,amount};
    }
    walletEntry(wallet,id,now,kind,cards.get(item.card).nameKo+(kind==='bid'?' 비공개 입찰':' 입찰 취소'),0,
      (prior?.amount||0)-(kind==='bid'?amount:0));
    return {message:kind==='bid'?'입찰을 저장했습니다.':'입찰을 취소했습니다.'};
  }
  if (kind==='sell') {
    const ids=[...new Set(request.keys||[])];
    if (!ids.length || ids.length>SALE_BATCH || ids.length!==request.keys?.length ||
      ids.some(card=>!club.owned.includes(card) || !cards.has(card) || protectedIds.includes(card))) {
      throw new Error('판매할 수 있는 보유 카드만 선택해 주세요.');
    }
    const value=ids.reduce((sum,card)=>sum+SALE_PRICE[cards.get(card).tier],0);
    const sold=new Set(ids);
    club.owned=club.owned.filter(card=>!sold.has(card));
    const entry=walletEntry(wallet,id,now,kind,'선수 카드 '+ids.length+'장 판매',value);
    entry.sold=ids.map(id=>({id,price:SALE_PRICE[cards.get(id).tier],level:condition(wallet,id).level}));
    ids.forEach(card=>delete wallet.players[card]);
    return {message:ids.length+'장을 판매해 '+value+'P를 받았습니다.',removed:ids};
  }
  const card=cards.get(key);
  if (!card || !club.owned.includes(key)) throw new Error('보유 선수를 선택해 주세요.');
  const state=condition(wallet,key);
  if (kind==='renew') {
    if (request.remaining!==undefined && request.remaining!==state.remaining) throw new Error('남은 계약이 바뀌었습니다. 다시 확인해 주세요.');
    const games=renewalGames(state.remaining,request.rounds);
    const improved=improveCard(card,growth,weights,profileWeights,cardEnhancement(state));
    const {amount:price,terms}=contractQuote(contractCost(improved),state,request.rounds);
    if(request.start!==undefined && request.start!==(state.renewalCount??0))throw Error('연장 회차가 바뀌었습니다. 다시 확인해 주세요.');
    if(!Number.isSafeInteger(price))throw Error("연장 비용을 확인해 주세요.");
    if (request.amount!==undefined && request.amount!==price) throw new Error('연장 비용이 바뀌었습니다. 다시 확인해 주세요.');
    charge(price,card.nameKo+' 계약 '+games+'경기 연장');
    wallet.players[key]={...state,...terms,remaining:state.remaining+games};
    return {message:'계약을 '+games+'경기 연장했습니다.',attributes:improved.attributes};
  }
  if (kind==='upgrade') {
    if(request.auto&&(request.confirmed!==false||request.failures!==state.failures||
        state.failures>=Math.min(4,FAILURE_LIMIT[card.tier]-1)||state.remaining<=0||club.faListings?.[key]))
      throw Error('선수 상태와 자동 강화 중단 기준을 확인해 주세요.');
    if (state.level>=UPGRADE_COST.length) throw new Error('최대 강화 단계입니다.');
    if (protectedIds.includes(key)) throw new Error('선발 또는 훈련에서 제외한 뒤 강화해 주세요.');
    const destroyedNext=state.failures+1>=FAILURE_LIMIT[card.tier];
    if (request.amount!==state.level || request.confirmed!==destroyedNext) throw new Error('강화 단계와 소멸 위험을 다시 확인해 주세요.');
    const before=randomUpgrade?improveCard(card,growth,weights,profileWeights,cardEnhancement(state)):null;
    const skills=before?chooseUpgradeSkills(before.attributes,id,UPGRADE_SKILLS[steppedUpgrade?state.level:0]):[];
    if(randomUpgrade && !skills.length)throw Error('모든 능력치가 상한에 도달했습니다.');
    const success=random()*100<UPGRADE_CHANCE[state.level];
    charge(upgradePrice(card.tier,state.level),card.nameKo+' '+(state.level+1)+'강 도전');
    const updated={...state,level:state.level+Number(success),failures:state.failures+Number(!success)};
    if (updated.failures>=FAILURE_LIMIT[card.tier]) {
      delete wallet.players[key];
      club.owned=club.owned.filter(cardId=>cardId!==key);
      return {message:'강화 실패 한도에 도달해 '+card.nameKo+' 카드가 소멸했습니다.',removed:[key]};
    }
    if(success && randomUpgrade){
      const upgradeGains=accumulateUpgradeGains(state.upgradeGains,skills);
      const enhanced={...updated,legacyLevel:state.legacyLevel??state.level,upgradeGains};
      wallet.players[key]=enhanced;
      const after=improveCard(card,growth,weights,profileWeights,cardEnhancement(enhanced));
      return {message:'강화 성공 · '+enhanced.level+'강',skills,beforeOverall:before.overall,afterOverall:after.overall};
    }
    wallet.players[key]=updated;
    return {message:success?'강화 성공 · '+updated.level+'강':'강화 실패 · 누적 '+updated.failures+'회'};
  }
  throw new Error('지원하는 거래를 선택해 주세요.');
}

export const eligibleForPoints=(fixture,now)=>now>=fixture.kickoff+LIVE_MS;
