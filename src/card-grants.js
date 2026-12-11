import {doc,getDocFromServer,runTransaction,serverTimestamp} from 'firebase/firestore';
import {LEGACY_ODDS,ODDS,packFor} from './game.js';

export const MAX_GIFT_PACKS=1960;
const CHUNK=8;
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/0x1_0000_0000;

export function grantedCards(receipt) {
  return receipt.cards ?? (receipt.card?[receipt.card]:[]);
}

export function saveGrantJob(db,job) {
  const path=doc(db,'cardGrantJobs',job.id);
  return runTransaction(db,async tx=>{
    const prior=await tx.get(path);
    if (prior.exists()) {
      const saved=prior.data();
      if (saved.operator!==job.operator || saved.kind!=='pack') throw new Error('이 카드팩 지급 요청을 확인해 주세요.');
      return {id:job.id,operator:saved.operator,targets:saved.targets,reason:saved.reason,quantity:saved.quantity??1,
        ...(saved.catalogRelease ? {catalogRelease:saved.catalogRelease} : {}),
        ...(saved.announce ? {announce:true} : {})};
    }
    tx.set(path,{operator:job.operator,targets:job.targets,reason:job.reason,quantity:job.quantity,kind:'pack',at:serverTimestamp(),
      ...(job.catalogRelease ? {catalogRelease:job.catalogRelease} : {}),
      ...(job.announce ? {announce:true} : {})});
    return job;
  });
}

export async function sendGiftPacks(db,job,uid,deck,onProgress=()=>{}) {
  const receipt=doc(db,'cardGrants',job.id+'_'+uid), club=doc(db,'clubs',uid);
  const gift=doc(club,'gifts',job.id);
  const {quantity}=job;
  const odds=job.catalogRelease?ODDS:LEGACY_ODDS;
  let chunk=job.catalogRelease?3:CHUNK;
  const sealed=new Map();
  async function batchProgress(previous,write) {
    try { return await runTransaction(db,write); }
    catch (error) {
      if (error.code==='permission-denied') {
        const current=(await getDocFromServer(gift)).data()?.prepared;
        if (current>previous) return current;
      }
      throw error;
    }
  }
  let prepared=await batchProgress(-1,async tx=>{
    const prior=await tx.get(gift);
    if (prior.exists()) return prior.data().prepared;
    tx.set(gift,{quantity,prepared:0,opened:0,remaining:0,pending:false,at:serverTimestamp()});
    return 0;
  });
  while (prepared<quantity) {
    const writePacks=()=>batchProgress(prepared,async tx=>{
      const data=(await tx.get(gift)).data();
      const end=Math.min(data.prepared+chunk,quantity);
      if (data.prepared>=end) return end;
      for (let index=data.prepared;index<end;index++) {
        if(!sealed.has(index))sealed.set(index,packFor(deck,random,'',odds));
        tx.set(doc(gift,'packs',String(index)),{index,cards:sealed.get(index)});
      }
      tx.update(gift,{prepared:end,remaining:end===quantity?quantity:0});
      if (end===quantity) tx.set(receipt,{job:job.id,uid,quantity,kind:'pack',reason:job.reason,operator:job.operator,at:serverTimestamp()});
      return end;
    });
    try {
      prepared=await writePacks();
    } catch (error) {
      if(!job.catalogRelease || chunk===1 || error.code!=='permission-denied')throw error;
      // Packs drawn across many seasons can reach the rules' document access limit.
      chunk=1;
      prepared=await writePacks();
    }
    onProgress(prepared,quantity);
  }
  return quantity;
}
