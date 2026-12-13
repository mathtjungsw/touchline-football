import {doc,getDocFromServer,runTransaction,serverTimestamp} from 'firebase/firestore';
import {applyEconomyRequest,condition,CONTRACT_STEP,spendable} from './economy.js';
import {dataset} from './catalog.js';
import {writeMatchProjection} from './device-settlement.js';
import {completedHistory} from './workshop-store.js';
import {growthAt} from './training.js';

export const renewalRejected=message=>Object.assign(new Error(message),{renewalRejected:true});

export const walletHasRenewal=(wallet,id)=>wallet?.ledger?.some(row=>row.kind==='renew' && row.id===id)===true;

export function previewRenewal(wallet,intent,owned) {
  if(!wallet || !intent || !owned?.includes(intent.key) || walletHasRenewal(wallet,intent.id))return wallet;
  const card=condition(wallet,intent.key);
  if(card.remaining!==intent.remaining || !Number.isInteger(intent.amount) || intent.amount<=0 ||
      card.remaining<0 || card.remaining>CONTRACT_STEP || spendable(wallet)<intent.amount)return wallet;
  return {...wallet,balance:wallet.balance-intent.amount,
    players:{...wallet.players,[intent.key]:{...card,remaining:card.remaining+CONTRACT_STEP}}};
}

export function settleDeviceRenewal(db,{uid,seasonId,intent,cards,clock,isCurrent=()=>true}) {
  const walletRef=doc(db,'wallets',uid),clubRef=doc(db,'clubs',uid),seasonRef=doc(db,'seasons',seasonId);
  const receipt=doc(walletRef,'ledger',intent.id);
  const {key:card}=intent;
  return runTransaction(db,async tx=>{
    const saved=await tx.get(receipt);
    if(saved.exists())return {receipt:saved.data()};
    if(!isCurrent())throw renewalRejected('구단 또는 시즌이 바뀌었습니다. 계약을 다시 확인해 주세요.');
    const [club,wallet,season,head,job,training]=await Promise.all([
      tx.get(clubRef),tx.get(walletRef),tx.get(seasonRef),
      tx.get(doc(db,'matchBooks',uid)),tx.get(doc(db,'economyRequests',uid)),
      tx.get(doc(db,'workshops',uid,'players',card)),
    ]);
    const profile=club.data(),account=wallet.data(),active=season.data();
    if(!profile || !active || active.closedAt || active.engine!=='5')throw renewalRejected('현재 시즌을 다시 확인해 주세요.');
    if((profile.squadResetId || '')!==intent.reset)throw renewalRejected('선수단이 바뀌었습니다. 계약을 다시 확인해 주세요.');
    if(job.data()?.status==='pending')return {waiting:'처리 중인 거래가 끝나면 계약 연장을 저장합니다.'};
    if((head.data()?.seq||0)>(account?.gameSeq||0))return {waiting:'경기 출전 기록을 반영한 뒤 계약 연장을 저장합니다.'};
    const now=Math.floor(clock());
    const game=active.roundFixtures?.find(f=>!f.cancelled && f.kickoff<=now && (f.home===uid || f.away===uid));
    if(active.pending>0 && game && !(await tx.get(doc(seasonRef,'results',game.id))).exists())
      return {waiting:'경기 저장이 끝나면 계약 연장을 저장합니다.'};
    if(!account)throw renewalRejected('사용 가능한 구단 포인트가 부족합니다.');
    const before=condition(account,card).remaining;
    if(before===0 && account.gameSeq){
      const played=(await tx.get(doc(db,'matchBooks',uid,'games',String(account.gameSeq)))).data();
      if(played?.contractIds?.includes(card))throw renewalRejected('계약이 만료돼 자동 판매 대상입니다. 연장 포인트는 차감하지 않았습니다.');
    }
    let attributes;
    try{
      ({attributes}=applyEconomyRequest({request:intent,club:profile,wallet:account,cards,now,
        growth:growthAt(completedHistory(training.data())),weights:dataset.overallWeights,profileWeights:dataset.overallProfileWeights}));
    }catch(error){throw renewalRejected(error.message);}
    if(!isCurrent())throw renewalRejected('구단 또는 시즌이 바뀌었습니다. 계약을 다시 확인해 주세요.');
    const summary={...account.ledger[0],label:'선수 계약 10경기 연장'};
    const base=cards.get(card);
    const weights=dataset.overallProfileWeights[base.profile]||dataset.overallWeights[base.position];
    const parts=[0,0,0];
    Object.entries(weights).forEach(([key,weight],i)=>{parts[Math.floor(i/3)]+=attributes[key]*weight;});
    const row={...summary,card,before,remaining:condition(account,card).remaining,parts,committed:serverTimestamp()};
    tx.set(receipt,row);
    tx.update(walletRef,{balance:account.balance,players:account.players,ledger:[summary,...account.ledger.slice(1,20)]});
    writeMatchProjection(db,tx,uid,profile.owned,account,intent.id);
    return {receipt:row};
  }).catch(async error=>{
    if(error.code!=='permission-denied')throw error;
    const saved=await getDocFromServer(receipt);
    if(saved.exists())return {receipt:saved.data()};
    throw error;
  });
}
