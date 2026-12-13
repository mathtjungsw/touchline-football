import {condition,SALE_PRICE,spendable,walletEntry,wearContracts} from './economy.js';

export const CONTRACT_CHUNK=10;
export const EXPIRY_CHUNK=4;

export function applyRecordedWear(wallet,row,owned) {
  const ids=row.contractIds||row.used;
  wearContracts(wallet,row.contractIds && owned ? ids.filter(id=>owned.has(id)) : ids,[]);
}

export function stageContractWear(wallet,row,owned) {
  if(!row.contractIds){applyRecordedWear(wallet,row);wallet.gameSeq=row.seq;return true;}
  const work=wallet.contractWork;
  const offset=work?.offset||0;
  const players={...(work?.players||wallet.players)};
  const limit=Math.min(offset+CONTRACT_CHUNK,row.contractIds.length);
  wearContracts({players},row.contractIds.slice(offset,limit).filter(id=>owned.has(id)),[]);
  if(limit===row.contractIds.length){
    wallet.players=players;
    if(work)delete wallet.contractWork;
    wallet.gameSeq=row.seq;
    return true;
  }
  wallet.contractWork={offset:limit,players};
  return false;
}

export function expiryCandidates(wallet,row) {
  return (row.contractIds||[]).filter(id=>condition(wallet,id).remaining===0);
}

export function expireCards(wallet,club,ids,tiers,row,now) {
  const keys=ids.filter(id=>club.owned.includes(id));
  if(!keys.length)return;
  const sold=keys.map(id=>({id,price:SALE_PRICE[tiers.get(id)?.tier],level:condition(wallet,id).level}));
  if(sold.some(card=>!card.price))throw Error('만료 선수의 등급을 확인하지 못했습니다.');
  const id='expiry-'+row.seq+'-'+keys[0];
  const entry=walletEntry(wallet,id,now,'expiry','계약 만료 자동 판매 '+keys.length+'장',sold.reduce((sum,card)=>sum+card.price,0));
  Object.assign(entry,{hasSale:true});
  wallet.ledger=wallet.ledger.slice(0,20);
  const expired=new Set(keys);
  club.owned=club.owned.filter(id=>!expired.has(id));
  if(club.favorites)club.favorites=club.favorites.filter(id=>!expired.has(id));
  for(const key of keys)delete wallet.players[key];
  return {...entry,available:spendable(wallet),keys,sold,seq:row.seq,sid:row.sid,mid:row.mid};
}
