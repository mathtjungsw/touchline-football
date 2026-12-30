import {walletEntry,SALE_PRICE} from './economy.js';
import {doc} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
const {getDocFromServer,runTransaction,updateDoc}=measured('gift-packs');
import {cards as catalog} from './card-data.js';
import {unpackCards} from './game.js';
import {packCredit} from './squad-rewards.js';

import {writeMatchProjection,withProjectionWallet} from './device-settlement.js';

// Three-card packs: Firestore compares the partition with the sealed cards
// and catalog tiers. If the wallet does not yet exist, keep the legacy path.
export async function settleOpenedCards(db,tx,uid,id,profile,draw,owned,prefs,wallet){
  const base={kept:owned,wallet};
  if(!prefs?.tiers||(!prefs.B&&!prefs.C))return base;
  const prior=new Set([...profile.owned,...(profile.favorites||[]),...Object.keys(profile.faListings||{}),...(prefs.blocked||[])]);
  const keys=Array.from(new Set(draw)).filter(k=>!prior.has(k)&&['B','C'].includes(prefs.tiers.get(k))&&prefs[prefs.tiers.get(k)]);
  if(!keys.length)return base;
  const ref=doc(db,'wallets',uid),account=(await tx.get(ref)).data();
  if(!account||keys.some(k=>account.players?.[k]))return base;
  const awarded=keys.reduce((sum,k)=>sum+SALE_PRICE[prefs.tiers.get(k)],0);
  const row=walletEntry(account,'draw-'+id,Date.now(),'drawSale','카드팩 자동 판매 '+keys.length+'장',awarded);
  row.keys=keys;
  tx.update(ref,{balance:account.balance,ledger:account.ledger.slice(0,20)});
  return {kept:owned.filter(k=>!keys.includes(k)),wallet:account,
    sale:{id:row.id,keys,processed:keys.length,awarded,status:'complete'}};
}

export function claimChristmas(db,uid,job,pick,current=()=>true){
  const club=doc(db,'clubs',uid),gift=doc(club,'gifts',job);
  return runTransaction(db,async tx=>{
    const [box,team,funds]=await Promise.all([tx.get(gift),tx.get(club),tx.get(doc(db,'wallets',uid))]);
    const data=box.data(),profile=team.data();
    if(!current())throw Error('구단이 변경되었습니다.');
    if(data?.remaining!==1||data.opened!==0||!data.picks?.includes(pick))throw Error('이미 선택했거나 받을 수 없는 카드입니다.');
    if(profile.owned.includes(pick))throw Error('이미 보유한 카드입니다. 다른 선수를 선택해 주세요.');
    const owned=[...profile.owned,pick];
    const {fields}=packCredit(profile,[pick],0,false);
    writeMatchProjection(db,tx,uid,owned,funds.data());
    tx.update(club,{owned,...fields,lastGift:{job,index:0,pick}});
    tx.update(gift,{opened:1,remaining:0,pending:false});
    return {cards:[pick],fresh:[true],duplicates:0,christmas:true};
  });
}

// Carry the committed counters forward even if the inventory listener lags.
export async function openQueuedGift(db,uid,id,index,count,cursor,hint,live,open){
  const read=async()=>{
    const snap=await getDocFromServer(doc(db,'clubs',uid,'gifts',id));
    return snap.exists()?{...snap.data(),id}:null;
  };
  let row=cursor.nextGift?.id===id?cursor.nextGift:hint;
  if(!row||row.opened!==index)row=await read();
  for(let attempt=0; ;attempt++){
    if(!live())throw Error('구단이 변경되었습니다.');
    if(row?.opened>=index+count){
      cursor.nextGift=row;
      return {alreadyRedeemed:true,cards:[]};
    }
    if(row?.opened!==index||row.remaining<count||row.picks||
       (row.pending&&(row.batch===5?5:1)!==count))
      throw Error('보관함이 변경됐습니다. 남은 팩을 확인해 주세요.');
    try{
      const result=await open(row);
      cursor.nextGift=result.nextGift;
      return result;
    }catch(error){
      if(attempt||!live()||!['unavailable','aborted','deadline-exceeded','permission-denied'].includes(error.code)
        &&error.message!=='이미 개봉한 선물 팩입니다.')throw error;
      row=await read();
    }
  }
}

export async function openGiftPack(db,uid,job,index,isCurrent=()=>true,deviceGames=false,hint,count=1,remember=()=>{},walletHint,prefs) {
  const club=doc(db,'clubs',uid), gift=doc(club,'gifts',job);
  let sealed=doc(gift,'packs',String(index));
  const alreadyRedeemed=()=>{ throw new Error('이미 개봉한 선물 팩입니다.'); };
  if(!isCurrent())throw Error('구단이 변경되었습니다.');
  // The rules permit only pending to change. Echoing the observed counters makes
  // a stale reservation fail without first downloading the same gift again.
  const batch=hint?.pending?hint.batch===5:count===5;
  if(batch && (!hint || hint.stockVersion || hint.remaining<5 || hint.opened!==index || hint.id!==job))alreadyRedeemed();
  let direct=hint?.id===job && !hint.stockVersion && hint.opened===index && hint.remaining>0;
  if(direct && !hint.pending){
    try{await updateDoc(gift,{pending:true,...(batch?{batch:5}:{}),opened:index,remaining:hint.remaining});}
    catch(error){
      if(batch || error.code!=='permission-denied')throw error;
      direct=false;
    }
  }
  const reserved=direct || await runTransaction(db,async tx=>{
    const data=(await tx.get(gift)).data();
    if (!isCurrent()) throw new Error('구단이 변경되었습니다.');
    if (!data || data.opened!==index || data.remaining<1) alreadyRedeemed();
    if(data.batch===5)throw Error('예약된 5개 팩을 이어서 열어 주세요.');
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
  const redeem=wallet=>runTransaction(db,async tx=>{
      const n=batch?5:1;
      const [giftSnap,profileSnap,...sealedSnaps]=await Promise.all([direct?null:tx.get(gift),tx.get(club),
        ...Array.from({length:n},(_,i)=>tx.get(i?doc(gift,'packs',String(index+i)):sealed))]);
      const data=direct?{...hint,pending:true}:giftSnap.data(), profile=profileSnap.data();
      const deck=sealedSnaps.every(s=>s.exists()&&Array.isArray(s.data().cards)&&s.data().cards.length===3)?{cards:sealedSnaps.flatMap(s=>s.data().cards)}:null;
      if (!deck) throw new Error('선물 팩 자료를 확인할 수 없습니다. 다른 선물을 선택하거나 이 팩을 다시 확인해 주세요.');
      if (!isCurrent()) throw new Error('구단이 변경되었습니다.');
      if (data?.opened>index) return {cards:deck.cards,alreadyRedeemed:true};
      if (!data?.pending || data.opened!==index || data.remaining<1) alreadyRedeemed();
      const {owned,duplicates,fresh}=unpackCards(profile.owned,deck.cards);
      const lastGift={job,index};
      let sale,kept=owned;
      // Only server-prepared sealed packs carry authoritative tier lists.
      if(deviceGames && direct && (prefs?.B||prefs?.C) && sealedSnaps.every(s=>Array.isArray(s.data().B)&&Array.isArray(s.data().C))){
        const prior=new Set([...profile.owned,...(profile.favorites||[]),...Object.keys(profile.faListings||{}),...(prefs.blocked||[])]);
        const eligible=t=>prefs[t]?Array.from(new Set(sealedSnaps.flatMap(s=>s.data()[t]))).filter(id=>!prior.has(id)&&(catalog.get(id)?.tier||catalog.get(id)?.extraTier)===t):[];
        const B=eligible('B'),C=eligible('C'),keys=B.concat(C);
        if(keys.length){
          const ref=doc(db,'wallets',uid),account=(await tx.get(ref)).data();
          if(account && keys.every(k=>!account.players?.[k])){
            const id='gift-'+job+'-'+index,awarded=B.length*SALE_PRICE.B+C.length*SALE_PRICE.C;
            sale={id,keys,processed:keys.length,awarded,status:'complete'};
            kept=owned.filter(k=>!keys.includes(k));
            Object.assign(lastGift,{B,C});
            walletEntry(account,id,Date.now(),'packSale','카드팩 자동 판매 '+keys.length+'장',awarded);
            tx.update(ref,{balance:account.balance,ledger:account.ledger.slice(0,20)});
            wallet=account;
          }
        }
      }
      const version=deviceGames && kept.length!==profile.owned.length && writeMatchProjection(db,tx,uid,kept,wallet??(await tx.get(doc(db,'wallets',uid))).data());
      const {fields,bonus}=packCredit(profile,deck.cards,duplicates,true,n);
      tx.update(club,{owned:kept,...fields,lastGift});
      if(data.stockVersion)tx.update(doc(club,'giftStock',data.stockVersion),{pendingJob:''});
      tx.update(gift,{pending:false,...(batch?{batch:1}:{}),opened:index+n,remaining:data.remaining-n});
      const result={cards:deck.cards,duplicates,fresh,version,...(sale?{sale}:{}),...(bonus?{bonus}:{})};
      // A provisional local copy is only displayed after the club receipt matches.
      if(batch)remember({job,index,...result});
      return {...result,nextGift:{id:job,opened:index+n,remaining:data.remaining-n,pending:false,
        ...(data.stockVersion?{stockVersion:data.stockVersion}:{})}};
    });
  try {
    return await withProjectionWallet(walletHint,isCurrent,redeem);
  } catch (error) {
    if (error.code==='permission-denied' && (await getDocFromServer(gift)).data()?.opened>index) alreadyRedeemed();
    throw error;
  }
}
