import {doc,getDocFromServer,runTransaction,updateDoc} from 'firebase/firestore';
import {applyPack} from './game.js';
import {packCredit} from './squad-rewards.js';

import {writeMatchProjection} from './device-settlement.js';

export async function openGiftPack(db,uid,job,index,isCurrent=()=>true,deviceGames=false,hint) {
  const club=doc(db,'clubs',uid), gift=doc(club,'gifts',job);
  let sealed=doc(gift,'packs',String(index));
  const alreadyRedeemed=()=>{ throw new Error('이미 개봉한 선물 팩입니다.'); };
  if(!isCurrent())throw Error('구단이 변경되었습니다.');
  // The rules permit only pending to change. Echoing the observed counters makes
  // a stale reservation fail without first downloading the same gift again.
  let direct=hint?.id===job && !hint.stockVersion && hint.opened===index && hint.remaining>0;
  if(direct && !hint.pending){
    try{await updateDoc(gift,{pending:true,opened:index,remaining:hint.remaining});}
    catch(error){
      if(error.code!=='permission-denied')throw error;
      direct=false;
    }
  }
  const reserved=direct || await runTransaction(db,async tx=>{
    const data=(await tx.get(gift)).data();
    if (!isCurrent()) throw new Error('구단이 변경되었습니다.');
    if (!data || data.opened!==index || data.remaining<1) alreadyRedeemed();
    if(!data.stockVersion){
      if(!data.pending)tx.update(gift,{pending:true});
      return true;
    }
    const ref=doc(club,'giftStock',data.stockVersion);
    const stock=(await tx.get(ref)).data();
    if(!stock){
      tx.set(ref,{used:0,through:0,pendingJob:'',refill:true});
      return false;
    }
    if(stock.pendingJob && stock.pendingJob!==job)throw Error('이어서 열기 표시가 있는 선물 팩을 먼저 열어 주세요.');
    const sequence=data.pending?data.sequence:stock.used+1;
    if(sequence>stock.through){
      if(!stock.refill)tx.update(ref,{refill:true});
      return false;
    }
    if(!data.pending){
      tx.update(ref,{used:sequence,pendingJob:job,refill:stock.refill || stock.through-sequence<=4});
      tx.update(gift,{sequence,pending:true});
    }
    sealed=doc(ref,'packs',String(sequence));
    return true;
  });
  if(!reserved)throw Error('선물 팩 재고를 준비하고 있습니다. 수량은 보관되며 다음 보충 후 열 수 있습니다.');
  try {
    return await runTransaction(db,async tx=>{
      const [giftSnap,profileSnap,sealedSnap]=await Promise.all([direct?null:tx.get(gift),tx.get(club),tx.get(sealed)]);
      const data=direct?{...hint,pending:true}:giftSnap.data(), profile=profileSnap.data();
      const deck=sealedSnap.data();
      if (!deck) throw new Error('팩 내용을 불러오지 못했습니다. 개봉을 다시 눌러 주세요.');
      if (!isCurrent()) throw new Error('구단이 변경되었습니다.');
      if (data?.opened>index) return {cards:deck.cards,alreadyRedeemed:true};
      if (!data?.pending || data.opened!==index || data.remaining<1) alreadyRedeemed();
      const {owned,duplicates}=applyPack(profile.owned,deck.cards);
      if(deviceGames && owned.length!==profile.owned.length) writeMatchProjection(db,tx,uid,owned,(await tx.get(doc(db,'wallets',uid))).data());
      const {fields,bonus}=packCredit(profile,deck.cards,duplicates);
      tx.update(club,{owned,...fields,lastGift:{job,index}});
      if(data.stockVersion)tx.update(doc(club,'giftStock',data.stockVersion),{pendingJob:''});
      tx.update(gift,{pending:false,opened:index+1,remaining:data.remaining-1});
      return {cards:deck.cards,duplicates,...(bonus?{bonus}:{})};
    });
  } catch (error) {
    if (error.code==='permission-denied' && (await getDocFromServer(gift)).data()?.opened>index) alreadyRedeemed();
    throw error;
  }
}
