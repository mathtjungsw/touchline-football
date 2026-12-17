import {doc,serverTimestamp} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
import {blankWallet,walletEntry,spendable} from './economy.js';
import {costs,prizes,revenue} from './circuit.js';
const {getDocFromServer,runTransaction}=measured('ground');
const processed=new Map();
export async function receiveIncome(db,uid,s,now){
  const total=s.income?.[uid]||0,key=uid+'/'+s.id;
  if(!total||processed.get(key)>=total||revenue(s,uid,now())!==total)return;
  const account=doc(db,'wallets',uid),ref=doc(account,'stadium',s.id);
  await runTransaction(db,async tx=>{
    const previous=(await tx.get(ref)).data(),prior=previous?.sum||0;
    if(total<=prior)return;
    const w=(await tx.get(account)).data()||blankWallet();
    walletEntry(w,'income-'+s.id+'-'+total,Math.floor(now()),'stadium','시즌 '+s.number+' · 컵 경기·대회 상금',total-prior);
    const amounts=prizes(s,uid);
    w.ledger[0].breakdown=[...amounts,total-amounts.reduce((a,b)=>a+b,0)].map((n,i)=>n-((previous?.parts||[])[i]||0));
    w.ledger[0].sid=s.id;w.ledger=w.ledger.slice(0,20);
    tx.set(ref,{sum:total,parts:[...amounts,total-amounts.reduce((a,b)=>a+b,0)],at:serverTimestamp()});tx.set(account,w);
  }).catch(async error=>{
    if(((await getDocFromServer(ref)).data()?.sum||0)<total)throw error;
  });
  processed.set(key,total);
}
export async function groundInfo(db,uid){
  return (await getDocFromServer(doc(db,'grounds',uid))).data()||{level:1,times:[]};
}
export async function expand(db,uid,level,now){
  const account=doc(db,'wallets',uid),ref=doc(db,'grounds',uid);
  await runTransaction(db,async tx=>{
    const [a,b]=await Promise.all([tx.get(account),tx.get(ref)]);
    const w=a.data()||blankWallet(),g=b.data()||{level:1,times:[]};
    if(g.level!==level||!costs[level])throw Error('구장 단계를 다시 확인해 주세요.');
    if(spendable(w)<costs[level])throw Error('사용 가능한 포인트가 부족합니다.');
    walletEntry(w,'stand-'+(level+1),Math.floor(now()),'stand','경기장 '+(level+1)+'단계 증축',-costs[level]);
    w.ledger=w.ledger.slice(0,20);
    tx.set(account,w);tx.set(ref,{level:level+1,times:[...g.times,...(g.at?[g.at]:[])],at:serverTimestamp()});
  });
}
