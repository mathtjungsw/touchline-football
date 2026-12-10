import {doc,getDocFromServer,runTransaction,serverTimestamp} from 'firebase/firestore';
import {PACK_PRICE,spendable,walletEntry} from './economy.js';

export const pointPackId=sequence=>'shop-stock-'+sequence;

function declined(message) {
  return Object.assign(new Error(message),{purchaseDeclined:true});
}

export async function buyPointPack(db,uid,id,clock=Date.now) {
  const wallet=doc(db,'wallets',uid), club=doc(db,'clubs',uid);
  const receipt=doc(wallet,'ledger',id);
  const commit=()=>runTransaction(db,async tx=>{
    const saved=await tx.get(receipt);
    if (saved.exists()) return saved.data().pack;
    const [profile,account,inbox]=await Promise.all([tx.get(club),tx.get(wallet),tx.get(doc(db,'economyRequests',uid))]);
    if (inbox.data()?.status==='pending') throw declined('먼저 접수한 거래를 처리하고 있습니다.');
    const funds=account.data();
    if (spendable(funds)<PACK_PRICE) throw declined('사용 가능한 포인트가 부족합니다.');
    const seat=doc(db,'invites',profile.data().invite);
    const stock=(await tx.get(seat)).data();
    if (!(stock?.shopRemaining>0)) throw declined('팩 준비 중입니다. 포인트는 그대로입니다.');
    const sequence=stock.shopSold+1, pack=pointPackId(sequence);
    const row=walletEntry(funds,id,Math.floor(clock()),'pack','일반 카드팩 1개 구매',-PACK_PRICE);
    tx.update(wallet,{balance:funds.balance,ledger:funds.ledger.slice(0,20)});
    tx.set(receipt,{...row,pack,committed:serverTimestamp()});
    tx.update(seat,{shopSold:sequence,shopRemaining:stock.shopRemaining-1});
    tx.update(club,{lastShopId:id,pastPacks:[...profile.data().pastPacks,pack]});
    return pack;
  });
  try {return await commit();}
  catch (error) {
    if (error.code!=='permission-denied') throw error;
    const saved=await getDocFromServer(receipt);
    if (saved.exists()) return saved.data().pack;
    // A different purchase may have taken this stock position during validation.
    return commit();
  }
}
