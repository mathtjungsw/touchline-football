import {doc,getDocFromServer,runTransaction} from 'firebase/firestore';
import {addSeasonTitles,matchWinner,newOnlineSeason,nextSeasonOpening,seasonCompletedAt} from './league.js';
import {blankWallet,seasonPoints,walletEntry} from './economy.js';

export async function rollDeviceSeason({db,season,final,teams,carry,now}) {
  const opens=nextSeasonOpening(season,final),end=seasonCompletedAt(season,final);
  if(opens===null || end>now()) return false;
  const roster=teams.map(({id,name,owner,joinedAt,lineup})=>({id,name,owner,joinedAt,lineup}));
  const next={...newOnlineSeason(season.number+1,end,opens),engine:'5',lineupEffectiveAt:opens,
    carriedLineups:await carry(),previousId:season.id};
  const cfg=doc(db,'system','league'),old=doc(db,'seasons',season.id),path=doc(db,'seasons',next.id);
  return runTransaction(db,async tx=>{
    const [config,current,game,existing]=await Promise.all([tx.get(cfg),tx.get(old),tx.get(doc(old,'results','p2m1')),tx.get(path)]);
    if(config.data().seasonId!==season.id || existing.exists())return false;
    if(seasonCompletedAt(current.data(),game.data())!==end || end>now())return false;
    const champion=matchWinner(game.data());
    tx.update(old,{phase:'finished',closedAt:end,teams:roster,champion});
    tx.set(path,next);
    tx.update(cfg,{seasonId:next.id,titleCounts:addSeasonTitles({...config.data().titleCounts},[champion])});
    return true;
  });
}

export async function archivedClub(db,uid,sid,now){
  const root=doc(db,'seasons',sid),account=doc(db,'wallets',uid);
  const s=(await getDocFromServer(root)).data();
  if(!s?.closedAt || !s.fixtures.some(f=>!f.cancelled && (f.home===uid || f.away===uid)))return [];
  const ids=s.fixtures.filter(f=>!f.cancelled && (f.home===uid || f.away===uid)).map(f=>'m-'+sid+'-'+f.id);
  await runTransaction(db,async tx=>{
    const receipt=doc(account,'ledger',sid);
    if((await tx.get(receipt)).exists())return;
    const [wallet,final]=await Promise.all([tx.get(account),tx.get(doc(root,'results','p2m1'))]);
    const w=wallet.data()||blankWallet();
    const entry=walletEntry(w,sid,Math.floor(now()),'season','시즌 마감 보상',seasonPoints(s,final.data(),uid));
    w.ledger=w.ledger.slice(0,20);tx.set(account,w);tx.set(receipt,entry);
  });
  return ids;
}
