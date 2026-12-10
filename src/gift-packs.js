import {doc,getDocFromServer,runTransaction} from 'firebase/firestore';
import {applyPack} from './game.js';

import {writeMatchProjection} from './device-settlement.js';

export async function openGiftPack(db,uid,job,index,isCurrent=()=>true,deviceGames=false) {
  const club=doc(db,'clubs',uid), gift=doc(club,'gifts',job);
  const sealed=doc(gift,'packs',String(index));
  const alreadyRedeemed=()=>{ throw new Error('이미 개봉한 선물 팩입니다.'); };
  await runTransaction(db,async tx=>{
    const data=(await tx.get(gift)).data();
    if (!isCurrent()) throw new Error('구단이 변경되었습니다.');
    if (!data || data.opened!==index || data.remaining<1) alreadyRedeemed();
    if (!data.pending) tx.update(gift,{pending:true});
  });
  try {
    const deck=(await getDocFromServer(sealed)).data();
    if (!deck) throw new Error('팩 내용을 불러오지 못했습니다. 개봉을 다시 눌러 주세요.');
    return await runTransaction(db,async tx=>{
      const [giftSnap,profileSnap]=await Promise.all([tx.get(gift),tx.get(club)]);
      const data=giftSnap.data(), profile=profileSnap.data();
      if (!isCurrent()) throw new Error('구단이 변경되었습니다.');
      if (data?.opened>index) return {cards:deck.cards,alreadyRedeemed:true};
      if (!data?.pending || data.opened!==index || data.remaining<1) alreadyRedeemed();
      const {owned,duplicates}=applyPack(profile.owned,deck.cards);
      if(deviceGames && owned.length!==profile.owned.length) writeMatchProjection(db,tx,uid,owned,(await tx.get(doc(db,'wallets',uid))).data());
      tx.update(club,{owned,tickets:profile.tickets+duplicates,lastGift:{job,index}});
      tx.update(gift,{pending:false,opened:index+1,remaining:data.remaining-1});
      return {cards:deck.cards,duplicates};
    });
  } catch (error) {
    if (error.code==='permission-denied' && (await getDocFromServer(gift)).data()?.opened>index) alreadyRedeemed();
    throw error;
  }
}
