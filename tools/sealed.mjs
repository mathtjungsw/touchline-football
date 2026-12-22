import {FieldValue} from 'firebase-admin/firestore';
import {faDay,faClose,sealedFrom} from '../src/fa.js';
import {versionFor} from './device-games.mjs';

export async function settleDue(db,now){
  const today=faDay(now),last=now>=faClose(today)?today:today-1;
  if(last<sealedFrom)return;
  const cursor=db.doc('system/faSettled');
  const first=((await cursor.get()).data()?.day??sealedFrom-1)+1;
  for(let day=first;day<=last;day++){
    const ref=db.doc('faDays/'+day);
    await db.runTransaction(async tx=>{
      const r=(await tx.get(ref)).data();
      if(!r||r.closes>now)throw Error('FA schedule unavailable '+day);
      if(r.closed){
        // Devices pay the winner immediately. Clear any remaining offline holds.
        if(r.winner){
          const ids=new Set((await tx.get(ref.collection('sealedBids'))).docs.map(d=>d.id));
          const leader=(await tx.get(db.doc('faLeaders/'+day))).data();
          if(leader?.uid)ids.add(leader.uid);
          ids.delete(r.winner);
          const wallets=ids.size?await tx.getAll(...Array.from(ids,u=>db.doc('wallets/'+u))):[];
          for(const wallet of wallets){
            if(wallet.data()?.bids?.['1']?.day!==day)continue;
            tx.update(wallet.ref,{'bids.1':FieldValue.delete()});
            tx.update(db.doc('clubs/'+wallet.id),{faNote:{at:FieldValue.serverTimestamp(),card:r.card,message:'FA 미낙찰 · 보류 해제'}});
          }
        }
        tx.set(cursor,{day});return;
      }
      const bids=(await tx.get(ref.collection('sealedBids'))).docs.map(d=>({...d.data(),uid:d.id}));
      if(r.high){
        const leader=(await tx.get(db.doc('faLeaders/'+day))).data();
        if(leader?.token!==r.token)throw Error('Public bid mismatch');
        if(!bids.some(b=>b.uid===leader.uid))bids.push({uid:leader.uid,amount:r.high,token:r.token,at:{seconds:0,nanoseconds:0}});
      }
      bids.sort((a,b)=>b.amount-a.amount||a.at.seconds-b.at.seconds||a.at.nanoseconds-b.at.nanoseconds||a.uid.localeCompare(b.uid));
      const stamp=FieldValue.serverTimestamp();
      const docs=bids.length?await tx.getAll(...bids.flatMap(b=>[db.doc('wallets/'+b.uid),db.doc('clubs/'+b.uid)])):[];
      let result='유찰';
      bids.forEach((b,i)=>{
        const wallet=docs[i*2],club=docs[i*2+1],w=wallet.data(),c=club.data(),h=w.bids['1'];
        if(h?.day!==day||h.token!==b.token||h.amount!==b.amount||h.card!==r.card||w.balance<b.amount)throw Error('FA hold mismatch '+day);
        const win=i===0&&!c.owned.includes(r.card);
        tx.update(wallet.ref,{'bids.1':FieldValue.delete(),balance:w.balance-(win?b.amount:0)});
        const message=win?'FA 낙찰 · '+b.amount+'P':i===0?'중복 보유 · 유찰 및 보류 해제':'FA 미낙찰 · 보류 해제';
        const owned=win?[...c.owned,r.card]:c.owned;
        tx.update(club.ref,{owned,faNote:{at:stamp,card:r.card,message}});
        if(win){result=c.name;versionFor(tx,db,b.uid,owned,w);}
      });
      tx.update(ref,{closed:stamp,result,high:bids[0]?.amount||0,leaderName:result,token:''});
      tx.set(cursor,{day});
    });
  }
}
