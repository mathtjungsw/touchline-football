import {doc} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
import {condition,walletEntry} from './economy.js';
import {writeMatchProjection} from './device-settlement.js';
const {runTransaction}=measured('year-gifts');

export function redeemYearGift(db,uid,kind,key,expected,current){
  const ref=doc(db,'wallets',uid);
  return runTransaction(db,async tx=>{
    const w=(await tx.get(ref)).data(),gift=w?.year26;
    const count=kind==='lotto'?gift?.lotto?.length:gift?.[kind];
    if(!current()||!['lotto','renew','reset'].includes(kind)||!count||count!==expected)
      throw Error('선물 수량이 변경됐습니다. 다시 확인해 주세요.');
    if(kind==='lotto'){
      const [amount,...lotto]=gift.lotto;
      walletEntry(w,'year26-'+count,Date.now(),'lottery','연말 복권',amount);
      tx.update(ref,{year26:{...gift,lotto},balance:w.balance,ledger:w.ledger.slice(0,20)});
      return amount;
    }
    const club=(await tx.get(doc(db,'clubs',uid))).data(),player=condition(w,key);
    if(!current()||!club.owned.includes(key)||club.faListings?.[key]||player.remaining<=0||w.contractWork)
      throw Error('지금 이 선수에게 사용할 수 없습니다.');
    if(kind==='reset'&&!player.failures)throw Error('초기화할 실패 기록이 없습니다.');
    const next=kind==='reset'?{...player,failures:0}:{...player,remaining:player.remaining+30};
    w.players={...w.players,[key]:next};
    tx.update(ref,{players:w.players,year26:{...gift,target:key,[kind]:count-1}});
    writeMatchProjection(db,tx,uid,club.owned,w);
    return next;
  });
}
