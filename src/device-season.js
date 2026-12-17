import {circuit} from './circuit.js';
import {receiveIncome} from './ground.js';
import {nextMembers,retainedLineups,tracking} from './attendance.js';
import {collection,doc,serverTimestamp} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
const {getDocFromServer,getDocsFromServer,runTransaction}=measured('device-season');
import {addSeasonTitles,matchWinner,newOnlineSeason,nextSeasonOpening,seasonCompletedAt} from './league.js';
import {blankWallet,condition,seasonPoints,walletEntry} from './economy.js';

import {rankedPackIds,seasonPrizes,supportPackIds} from './season-prizes.js';
import {addGrowthStamp} from './training.js';

export async function rollDeviceSeason({db,season,results={},final,teams,carry,now,prizes,tableFormat=2,movementVersion=2,tacticalVersion}) {
  const opens=nextSeasonOpening(season,final),end=seasonCompletedAt(season,final);
  if(opens===null || end>now()) return false;
  const roster=teams.map(({id,name,owner,joinedAt,lineup})=>({id,name,owner,joinedAt,lineup}));
  const next={...newOnlineSeason(season.number+1,end,opens),engine:'5',...(movementVersion===2?{movementVersion}:{}),...(tableFormat===2?{tableFormat,regularGames:{}}:{}),lineupEffectiveAt:opens,
    ...(tacticalVersion===2?{tacticalVersion}:{}),carriedLineups:await carry(),previousId:season.id};
  const cfg=doc(db,'system','league'),old=doc(db,'seasons',season.id),path=doc(db,'seasons',next.id);
  return runTransaction(db,async tx=>{
    const [config,current,game,existing]=await Promise.all([tx.get(cfg),tx.get(old),tx.get(doc(old,'results','p2m1')),tx.get(path)]);
    if(config.data().seasonId!==season.id || existing.exists())return false;
    if(seasonCompletedAt(current.data(),game.data())!==end || end>now())return false;
    if(tracking(config.data(),current.data())){
      const roster=doc(db,'system','roster');
      const [registered,visited]=await Promise.all([tx.get(roster),tx.get(doc(db,'seasonVisits',season.id))]);
      const before=registered.data().members;
      const kept=nextMembers(before,visited.data()||{},end);
      if(next.number>=config.data().cupFrom)next.circuit=circuit(current.data(),Object.keys(kept),visited.data()||{},results);
      next.carriedLineups=retainedLineups(next.carriedLineups,kept);
      if(Object.keys(kept).length!==Object.keys(before).length)tx.set(roster,{members:kept});
    }
    const champion=matchWinner(game.data());
    tx.update(old,{phase:'finished',closedAt:end,teams:roster,champion,...(prizes ? {prizes} : {})});
    tx.set(path,next);
    tx.update(cfg,{seasonId:next.id,titleCounts:addSeasonTitles({...config.data().titleCounts},[champion])});
    return true;
  });
}

export async function archivedSeason(db,ref,season,prizesFrom,results,rankedPacksFrom=0){
  if(!prizesFrom || season.number<prizesFrom || !season.closedAt || season.earlyClose || season.prizes) return season;
  const source=results||Object.fromEntries((await getDocsFromServer(collection(ref,'results'))).docs.map(r=>[r.id,r.data()]));
  if(season.fixtures.some(f=>!f.cancelled && !source[f.id])) return season;
  return runTransaction(db,async tx=>{
    const current=(await tx.get(ref)).data();
    if(current.prizes) return current;
    const prizes=seasonPrizes(current,source,current.closedAt,rankedPacksFrom);
    tx.update(ref,{prizes});
    return {...current,prizes};
  });
}

export async function redeemSeasonAward(db,uid,sid,card,skill){
  const profile=doc(db,'workshops',uid,'players',card.id);
  const receipt=doc(db,'awardClaims',uid,'cards',sid+'-'+card.id);
  const wallet=doc(db,'wallets',uid);
  return runTransaction(db,async tx=>{
    const [used,record,w]=await Promise.all([tx.get(receipt),tx.get(profile),tx.get(wallet)]);
    if(used.exists()) return;
    const state=record.data()||{started:null,stamps:{}};
    const count=Object.keys(state.stamps[skill]||{}).length;
    if(!Object.hasOwn(card.attributes||{},skill) || count>=3 || card.attributes[skill]+count+condition(w.data()||blankWallet(),card.id).level>=20){
      throw new Error('성장할 수 있는 능력치를 선택해 주세요.');
    }
    if(state.started && state.skill===skill) throw new Error('같은 능력치의 훈련을 먼저 마쳐 주세요.');
    const awardCounts=state.awardCounts||{};
    const now=serverTimestamp();
    tx.set(profile,{...state,stamps:addGrowthStamp(state,skill,now),awardCounts:{...awardCounts,[skill]:(awardCounts[skill]||0)+1},
      lastAward:{sid,skill}});
    tx.set(receipt,{sid,card:card.id,skill,at:now});
  }).catch(async error=>{
    if(error.code!=='permission-denied' || !(await getDocFromServer(receipt)).exists()) throw error;
  });
}

export async function archivedClub(db,uid,sid,now,prizesFrom=0,report=()=>{},rankedPacksFrom=0){
  const root=doc(db,'seasons',sid),account=doc(db,'wallets',uid);
  let s=(await getDocFromServer(root)).data();
  if(!s?.closedAt)return [];
  const ranked=rankedPackIds(s,uid,rankedPacksFrom,now());
  if(!s.fixtures.some(f=>!f.cancelled && (f.home===uid || f.away===uid)))return ranked;
  const ids=s.fixtures.filter(f=>!f.cancelled && (f.home===uid || f.away===uid)).map(f=>'m-'+sid+'-'+f.id);
  if(s.circuit)await receiveIncome(db,uid,s,now);
  else await runTransaction(db,async tx=>{
    const receipt=doc(account,'ledger',sid);
    if((await tx.get(receipt)).exists())return;
    const [wallet,final]=await Promise.all([tx.get(account),tx.get(doc(root,'results','p2m1'))]);
    const w=wallet.data()||blankWallet();
    const entry=walletEntry(w,sid,Math.floor(now()),'season','시즌 마감 보상',seasonPoints(s,final.data(),uid));
    w.ledger=w.ledger.slice(0,20);tx.set(account,w);tx.set(receipt,entry);
  });
  s=await archivedSeason(db,root,s,prizesFrom,undefined,rankedPacksFrom);
  const support=s.prizes?.support===uid, awards=s.prizes?.awards?.[uid]||{};
  if(support || Object.keys(awards).length) report({sid,number:s.number,awards,support});
  return ids.concat(ranked,support?supportPackIds(sid):[]);
}
