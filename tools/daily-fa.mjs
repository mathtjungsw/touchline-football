import {settleDue} from './sealed.mjs';
import {randomInt} from 'node:crypto';
import {FieldValue} from 'firebase-admin/firestore';
import {availableCards} from '../src/catalog.js';
import {sealedFrom,calendar,faDay,faOpen,faClose} from '../src/fa.js';
import {versionFor} from './device-games.mjs';

export async function launchFA(db,now=Date.now()){
  const first=faDay(now),config=db.doc('system/league');
  const settings=(await config.get()).data();
  if(settings.dailyFA)return settings.dailyFA;
  if(!settings.deviceGames || settings.catalogRelease!=='cards-2017-18')throw Error('리그 설정 확인 필요');
  if(now<faOpen(first)||now>=faClose(first))throw Error('경매 개장 시간 확인 필요');
  const draw=calendar(availableCards(settings),first,365,()=>randomInt(4294967296)/4294967296);
  const dailyFA={first,last:first+draw.length-1};
  await db.runTransaction(async tx=>{
    const [current,roster,legacy]=await tx.getAll(config,db.doc('system/roster'),db.doc('system/faMarket'));
    if(current.data().dailyFA)return;
    const ids=Object.keys(roster.get('members'));
    const rows=await tx.getAll(...ids.flatMap(u=>[db.doc('wallets/'+u),db.doc('economyRequests/'+u)]));
    for(let i=0;i<rows.length;i+=2){
      const req=rows[i+1].data();
      if(Object.keys(rows[i].data()?.bids||{}).length ||
        req?.status==='pending'&&['bid','cancelBid'].includes(req.kind))throw Error('기존 입찰 확인 필요');
    }
    if(legacy.exists){
      tx.create(db.doc('faHistory/'+legacy.get('id')),{...legacy.data(),status:'closed',settledAt:now,closesAt:now,
        items:legacy.get('items').map(i=>({...i,winner:'',amount:0,uid:''}))});
      tx.delete(legacy.ref);
    }
    for(const r of draw)tx.create(db.doc('faDays/'+r.day),r);
    tx.update(config,{dailyFA});
  });
  return dailyFA;
}

// Backstop for winners who are offline at closing. The browser and scheduled
// runner compete for the same immutable high bid and close receipt.
export async function finalizeDailyFA(db,config,now){
  const today=faDay(now),day=now>=faClose(today)?today:today-1;
  if(day>=sealedFrom){
    if(Number(process.env.TL_SETTLED_DAY)===day)return;
    return settleDue(db,now);
  }
  if(day<config.dailyFA.first)return;
  const ref=db.doc('faDays/'+day);
  await db.runTransaction(async tx=>{
    const snap=await tx.get(ref),r=snap.data();
    if(!r||r.closed||now<r.closes)return;
    const closed=FieldValue.serverTimestamp();
    if(!r.high){tx.update(ref,{result:'유찰',closed});return;}
    const u=(await tx.get(db.doc('faLeaders/'+day))).get('uid');
    const [club,account]=await tx.getAll(db.doc('clubs/'+u),db.doc('wallets/'+u));
    const w=account.data(),c=club.data();
    if(w.bids['1']?.token!==r.token || w.bids['1'].amount!==r.high)throw Error('경매 보류액 확인 필요');
    const win=!c.owned.includes(r.card);
    tx.update(ref,{result:win?c.name:'유찰',closed});
    tx.update(account.ref,{balance:w.balance-(win?r.high:0),bids:{}});
    tx.update(club.ref,{owned:win?[...c.owned,r.card]:c.owned,faNote:{at:closed,card:r.card,message:win?'FA 낙찰 · '+r.high+'P':'중복 보유 · 유찰 및 보류 해제'}});
    if(win)versionFor(tx,db,u,[...c.owned,r.card],w);
  });
}
