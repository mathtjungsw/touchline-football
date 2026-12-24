import {UPGRADE_CHANCE} from './economy.js';
import {collection,doc,serverTimestamp} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
const {getDocFromServer,runTransaction}=measured('device-upgrades');
import {applyEconomyRequest,blankWallet,condition} from './economy.js';
import {dataset} from './catalog.js';
import {writeMatchProjection} from './device-settlement.js';
import {growthAt} from './training.js';
import {completedHistory} from './workshop-store.js';

const rejected=message=>Object.assign(new Error(message),{upgradeRejected:true});

export function upgradeMessage(r){
  const outcome=r.outcome==='success'?'강화 성공 · '+(r.level+1)+'강':
    r.outcome==='destroyed'?'강화 실패 · 카드 소멸':'강화 실패 · 누적 '+(r.failures+1)+'회';
  const gains=r.skills?' · '+r.skills.map(key=>dataset.ratingLabelsKo[key]+' +1').join(', ')+
    ' · 종합 '+r.beforeOverall+' → '+r.afterOverall:'';
  return outcome+gains+' · '+(-r.delta)+'P 사용 · 잔액 '+r.available+'P';
}

export function settleDeviceUpgrade(db,{uid,seasonId,intent,cards,clock,randomUpgrade=false,steppedUpgrade=false,isCurrent=()=>true,live}){
  const wallet=doc(db,'wallets',uid),club=doc(db,'clubs',uid),root=doc(db,'seasons',seasonId);
  const book=doc(db,'matchBooks',uid),staff=doc(db,'workshops',uid);
  const receipt=doc(wallet,'ledger',intent.id),card=intent.key;
  return runTransaction(db,async tx=>{
    // A fresh UUID can only create a ledger entry once. Retries still read the receipt.
    const saved=live?null:await tx.get(receipt);
    if(saved?.exists())return {receipt:saved.data()};
    if(!isCurrent())throw rejected('구단이 변경됐습니다.');
    const [team,funds,season,head,workshop,job]=await Promise.all([
      live?null:tx.get(club),tx.get(wallet),live?null:tx.get(root),live?null:tx.get(book),
      live?null:tx.get(staff),live?null:tx.get(doc(db,'economyRequests',uid)),
    ]);
    const account=funds.data()||blankWallet(),profile=live?{...live.profile}:team.data(),active=live?.season??season.data();
    const now=Math.floor(clock());
    if(!profile || active?.engine!=='5' || active.closedAt)throw rejected('현재 시즌을 다시 확인해 주세요.');
    if(job?.data()?.status==='pending')return {waiting:'처리 중인 거래가 끝나면 같은 강화를 이어갑니다.'};
    const game=active.roundFixtures?.find(f=>!f.cancelled && f.kickoff<=now && (f.home===uid || f.away===uid));
    if(active.pending>0 && game && !(await tx.get(doc(root,'results',game.id))).exists())
      return {waiting:'경기 정산이 끝나면 같은 강화를 이어갑니다.'};
    if((live?.seq??head?.data()?.seq??0)>(account.gameSeq||0))return {waiting:'출전 기록을 반영한 뒤 강화를 이어갑니다.'};
    const before=condition(account,card);
    if(before.level!==intent.amount || before.failures!==intent.failures){
      if(live){
        const prior=await tx.get(receipt);
        if(prior.exists())return {receipt:prior.data()};
      }
      throw rejected('선수의 강화 상태가 바뀌었습니다. 다시 확인해 주세요.');
    }
    const historyRef=doc(staff,'players',card);
    // Failed attempts grant no skills. Only a successful roll needs training
    // history to select skills. Destruction reads the record below.
    let history=randomUpgrade && intent.roll*100<UPGRADE_CHANCE[before.level]?await tx.get(historyRef):null;
    let outcome,result;
    try {
      result=applyEconomyRequest({
        request:intent,club:profile,wallet:account,cards,now,
        random:()=>intent.roll,protectedIds:workshop?.data()?.slots||[],
        randomUpgrade,steppedUpgrade,growth:growthAt(completedHistory(history?.data()),now),
        weights:dataset.overallWeights,profileWeights:dataset.overallProfileWeights,
      });
      outcome=result.removed?.length?'destroyed':condition(account,card).level>before.level?'success':'failure';
    } catch(error){throw rejected(error.message);}
    if(outcome==='destroyed' && !history)history=await tx.get(historyRef);
    if(!isCurrent())throw rejected('구단이 변경됐습니다.');
    const summary={...account.ledger[0],label:'선수 카드 강화 도전'};
    const row={...summary,card,outcome,level:before.level,failures:before.failures,
      confirmed:intent.confirmed,committed:serverTimestamp(),
      ...(result.skills?{skills:result.skills,beforeOverall:result.beforeOverall,afterOverall:result.afterOverall,
        ...(steppedUpgrade && before.level>0?{gainFormat:2}:{})}:{})};
    tx.set(receipt,row);
    tx.update(wallet,{balance:account.balance,players:account.players,ledger:[summary,...account.ledger.slice(1,20)]});
    if(outcome!=='failure')writeMatchProjection(db,tx,uid,profile.owned,account);
    if(outcome==='destroyed'){
      tx.update(club,{owned:profile.owned});
      if(history?.exists()){
        const stamps=history.data().stamps||{};
        if(Object.keys(stamps).length)tx.set(doc(collection(book,'departures'),intent.id),{card,stamps,at:serverTimestamp()});
        tx.delete(history.ref);
      }
    }
    return {receipt:row};
  }).catch(async error=>{
    if(error.code!=='permission-denied')throw error;
    // Rules check ownership, training, pending transactions, match sequence and projection.
    // A stale hint cannot commit. Retry once with full reads and the same receipt and roll.
    if(live&&isCurrent())return settleDeviceUpgrade(db,{uid,seasonId,intent,cards,clock,randomUpgrade,steppedUpgrade,isCurrent});
    const saved=await getDocFromServer(receipt);
    if(saved.exists())return {receipt:saved.data()};
    throw Object.assign(rejected('이 강화는 서버에서 거절됐습니다. 저장된 결과가 없어 포인트를 차감하지 않았습니다. 선수 상태를 확인한 뒤 다시 시도해 주세요.'),{code:error.code});
  });
}
