import {settleOpenedCards} from './gift-packs.js';
import {doc,serverTimestamp} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
const {getDocFromServer,runTransaction}=measured('ranked-packs');
import {unpackCards} from './game.js';
import {packCredit} from './squad-rewards.js';
import {writeMatchProjection,withProjectionWallet} from './device-settlement.js';

export async function openRankedPack(db,{uid,id,draw,preferences,deviceGames,walletHint,isCurrent=()=>true}){
  const club=doc(db,'clubs',uid),receipt=doc(club,'seasonPacks',id);
  let selection;
  const redeemed=snap=>({cards:snap.get('cards'),alreadyRedeemed:true});
  try{
    return await withProjectionWallet(walletHint,isCurrent,hint=>runTransaction(db,async tx=>{
      const saved=await tx.get(receipt);
      if(saved.exists())return redeemed(saved);
      const profile=(await tx.get(club)).data();
      if(!profile || !isCurrent())throw Error('구단이 변경됐습니다.');
      if(profile.pendingPack)throw Error('열고 있는 팩을 먼저 확인해 주세요.');
      selection??=await draw();
      const {owned,duplicates,fresh}=unpackCards(profile.owned,selection);
      const prefs=hint&&preferences?await preferences(selection):null;
      const {kept,sale,wallet:funds}=await settleOpenedCards(db,tx,uid,id,profile,selection,owned,prefs,hint);
      const changed=deviceGames && kept.length!==profile.owned.length;
      const wallet=changed ? funds??(await tx.get(doc(db,'wallets',uid))).data() : null;
      if(!isCurrent())throw Error('구단이 변경됐습니다.');
      const version=changed?writeMatchProjection(db,tx,uid,kept,wallet):null;
      tx.set(receipt,{cards:selection,at:serverTimestamp()});
      const {fields,bonus}=packCredit(profile,selection,duplicates);
      tx.update(club,{owned:kept,...fields,lastRankedPack:id,receiptIds:[...profile.receiptIds,id]});
      return {cards:selection,duplicates,fresh,version,...(sale?{sale}:{}),...(bonus?{bonus}:{})};
    }));
  }catch(error){
    if(error.code==='permission-denied'){
      const saved=await getDocFromServer(receipt);
      if(saved.exists())return redeemed(saved);
    }
    throw error;
  }
}
