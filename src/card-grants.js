import {doc,runTransaction,serverTimestamp} from 'firebase/firestore';

function drawGrantCards(deck,owned,quantity) {
  const alreadyOwned=new Set(owned);
  const eligible=deck.filter(id=>!alreadyOwned.has(id));
  const count=Math.min(quantity,eligible.length);
  const value=new Uint32Array(1);
  for (let i=0;i<count;i++) {
    const remaining=eligible.length-i;
    const limit=0x1_0000_0000-0x1_0000_0000%remaining;
    do { crypto.getRandomValues(value); } while (value[0]>=limit);
    const randomIndex=i+value[0]%remaining;
    [eligible[i],eligible[randomIndex]]=[eligible[randomIndex],eligible[i]];
  }
  return eligible.slice(0,count);
}

export function grantedCards(receipt) {
  return receipt.cards ?? (receipt.card?[receipt.card]:[]);
}

export function saveGrantJob(db,job) {
  const path=doc(db,'cardGrantJobs',job.id);
  return runTransaction(db,async tx=>{
    const prior=await tx.get(path);
    if (prior.exists()) {
      const saved=prior.data();
      if (saved.operator!==job.operator) throw new Error('이 지급 요청의 운영자 계정을 확인해 주세요.');
      return {id:job.id,operator:saved.operator,targets:saved.targets,reason:saved.reason,quantity:saved.quantity??1};
    }
    const quantity=job.quantity??1;
    tx.set(path,{operator:job.operator,targets:job.targets,reason:job.reason,quantity,at:serverTimestamp()});
    return {...job,quantity};
  });
}

export async function grantRandomCards(db,job,uid,deck) {
  const receipt=doc(db,'cardGrants',job.id+'_'+uid), club=doc(db,'clubs',uid);
  try {
    return await runTransaction(db,async tx=>{
      const [prior,profile]=await Promise.all([tx.get(receipt),tx.get(club)]);
      if (prior.exists()) return grantedCards(prior.data());
      if (!profile.exists()) throw new Error('대상 구단을 찾지 못했습니다.');
      const owned=profile.data().owned;
      const cards=drawGrantCards(deck,owned,job.quantity??1);
      if (cards.length) tx.update(club,{owned:[...owned,...cards],lastGrant:receipt.id});
      tx.set(receipt,{job:job.id,uid,cards,reason:job.reason,operator:job.operator,at:serverTimestamp()});
      return cards;
    });
  } catch (error) {
    if (error.code!=='permission-denied') throw error;
    return runTransaction(db,async tx=>{
      const prior=await tx.get(receipt);
      if (prior.exists()) return grantedCards(prior.data());
      throw error;
    });
  }
}
