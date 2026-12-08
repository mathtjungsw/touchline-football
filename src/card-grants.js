import {doc,runTransaction,serverTimestamp} from 'firebase/firestore';

export function drawGrantCard(deck,owned) {
  const alreadyOwned=new Set(owned);
  const eligible=deck.filter(id=>!alreadyOwned.has(id));
  if (!eligible.length) return '';
  const limit=0x1_0000_0000-0x1_0000_0000%eligible.length;
  const value=new Uint32Array(1);
  do { crypto.getRandomValues(value); } while (value[0]>=limit);
  return eligible[value[0]%eligible.length];
}

export function saveGrantJob(db,job) {
  const path=doc(db,'cardGrantJobs',job.id);
  return runTransaction(db,async tx=>{
    const prior=await tx.get(path);
    if (prior.exists()) {
      const saved=prior.data();
      if (saved.operator!==job.operator) throw new Error('이 지급 요청의 운영자 계정을 확인해 주세요.');
      return {id:job.id,operator:saved.operator,targets:saved.targets,reason:saved.reason};
    }
    tx.set(path,{operator:job.operator,targets:job.targets,reason:job.reason,at:serverTimestamp()});
    return job;
  });
}

export async function grantRandomCard(db,job,uid,deck) {
  const receipt=doc(db,'cardGrants',job.id+'_'+uid), club=doc(db,'clubs',uid);
  try {
    return await runTransaction(db,async tx=>{
      const [prior,profile]=await Promise.all([tx.get(receipt),tx.get(club)]);
      if (prior.exists()) return prior.data().card;
      if (!profile.exists()) throw new Error('대상 구단을 찾지 못했습니다.');
      const owned=profile.data().owned;
      const card=drawGrantCard(deck,owned);
      if (card) tx.update(club,{owned:[...owned,card],lastGrant:receipt.id});
      tx.set(receipt,{job:job.id,uid,card,reason:job.reason,operator:job.operator,at:serverTimestamp()});
      return card;
    });
  } catch (error) {
    if (error.code!=='permission-denied') throw error;
    return runTransaction(db,async tx=>{
      const prior=await tx.get(receipt);
      if (prior.exists()) return prior.data().card;
      throw error;
    });
  }
}
