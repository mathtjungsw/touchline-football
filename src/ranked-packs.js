import {doc,serverTimestamp} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
const {getDocFromServer,runTransaction}=measured('ranked-packs');
import {applyPack} from './game.js';
import {packCredit} from './squad-rewards.js';
import {writeMatchProjection} from './device-settlement.js';

export async function openRankedPack(db,{uid,id,draw,deviceGames,isCurrent=()=>true}){
  const club=doc(db,'clubs',uid),receipt=doc(club,'seasonPacks',id);
  let selection;
  const redeemed=snap=>({cards:snap.get('cards'),alreadyRedeemed:true});
  try{
    return await runTransaction(db,async tx=>{
      const saved=await tx.get(receipt);
      if(saved.exists())return redeemed(saved);
      const profile=(await tx.get(club)).data();
      if(!profile || !isCurrent())throw Error('구단이 변경됐습니다.');
      if(profile.pendingPack)throw Error('열고 있는 팩을 먼저 확인해 주세요.');
      selection??=await draw();
      const {owned,duplicates}=applyPack(profile.owned,selection);
      const wallet=deviceGames && owned.length!==profile.owned.length ? await tx.get(doc(db,'wallets',uid)) : null;
      if(!isCurrent())throw Error('구단이 변경됐습니다.');
      if(wallet)writeMatchProjection(db,tx,uid,owned,wallet.data());
      tx.set(receipt,{cards:selection,at:serverTimestamp()});
      const {fields,bonus}=packCredit(profile,selection,duplicates);
      tx.update(club,{owned,...fields,lastRankedPack:id,receiptIds:[...profile.receiptIds,id]});
      return {cards:selection,duplicates,...(bonus?{bonus}:{})};
    });
  }catch(error){
    if(error.code==='permission-denied'){
      const saved=await getDocFromServer(receipt);
      if(saved.exists())return redeemed(saved);
    }
    throw error;
  }
}
