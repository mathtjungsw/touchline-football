import {doc,serverTimestamp} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
const {getDocFromServer,runTransaction}=measured('point-packs');
import {PACK_PRICE,spendable,walletEntry} from './economy.js';

function declined(message) {
  return Object.assign(new Error(message),{purchaseDeclined:true});
}

export async function buyPointPack(db,uid,id,{draw,clock=Date.now,fresh=false}) {
  const wallet=doc(db,'wallets',uid), club=doc(db,'clubs',uid);
  const receipt=doc(wallet,'ledger',id);
  const pack='shop-'+id;
  let selected;
  const commit=(skipReceipt=false)=>runTransaction(db,async tx=>{
    const saved=skipReceipt?null:await tx.get(receipt);
    if (saved?.exists()) return saved.data().pack;
    const [profile,account,inbox]=await Promise.all([tx.get(club),tx.get(wallet),tx.get(doc(db,'economyRequests',uid))]);
    if (inbox.data()?.status==='pending') throw declined('먼저 접수한 거래를 처리하고 있습니다.');
    const funds=account.data();
    if (spendable(funds)<PACK_PRICE) throw declined('사용 가능한 포인트가 부족합니다.');
    const owner=profile.data();
    selected??=await draw();
    const sealed=doc(db,'invites',owner.invite,'packs',pack);
    const row=walletEntry(funds,id,Math.floor(clock()),'pack','일반 카드팩 1개 구매',-PACK_PRICE);
    tx.update(wallet,{balance:funds.balance,ledger:funds.ledger.slice(0,20)});
    tx.set(receipt,{...row,pack,committed:serverTimestamp()});
    tx.set(sealed,{kind:'points',cards:selected});
    tx.update(club,{lastShopId:id,pastPacks:[...owner.pastPacks,pack]});
    return pack;
  });
  try {return await commit(fresh);}
  catch (error) {
    if (error.code!=='permission-denied') throw error;
    const saved=await getDocFromServer(receipt);
    if (saved.exists()) return saved.data().pack;
    // A concurrent retry may have finished between reading the receipt and checking the batch.
    return commit();
  }
}
