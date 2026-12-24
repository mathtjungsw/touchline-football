import {matchReplacements} from './economy.js';
import {dataset} from './catalog.js';
import {improveCard} from './training.js';
import {TEMP_IDS} from './reserves.js';
import {collection,doc,limit,orderBy,query,serverTimestamp,Timestamp,where} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
const {getDocFromServer,getDocsFromServer,runTransaction,updateDoc}=measured('device-settlement');
import {blankWallet,condition,matchPoints,walletEntry} from './economy.js';
import {gameSide,matchReceipt} from './device-game.js';
import {applyRecordedWear,expiryCandidates,expireCards,EXPIRY_CHUNK,stageContractWear} from './squad-contracts.js';
import {regularResultUpdate} from './league.js';
import {duplicateSlots} from './player-identity.js';
import {lineupPolicy,fixtureCards} from './game.js';
import {runPreparedMatch} from './browser-match.js';
import {contributions} from './player-leaders.js';
import {readLocal,writeLocal} from './match-sync.js';
import {timedKickoff} from './match-time.js';
import {kitFor} from './club-kits.js';

const LEASE_MS=5000;
const book=(db,uid)=>doc(db,'matchBooks',uid);
const ledger=(db,uid,seq)=>doc(book(db,uid),'games',String(seq));
// Rules verify the projection against the post-commit wallet. Re-read once on a
// conflict without reserving a second pack or changing the selected cards.
export async function withProjectionWallet(hint,isCurrent,commit){
  try{return await commit(hint);}
  catch(error){
    if(!hint||error.code!=='permission-denied'||!isCurrent())throw error;
    return commit();
  }
}

export function writeMatchProjection(db,tx,uid,owned,wallet,renewalId) {
  const version=doc(collection(book(db,uid),'versions'));
  tx.set(doc(book(db,uid),'source','current'),{version:version.id,at:serverTimestamp(),...(renewalId?{renewal:renewalId}:{})});
  tx.set(version,{owned,players:wallet?.players||{},seq:wallet?.gameSeq||0,at:serverTimestamp(),...(renewalId?{renewal:renewalId}:{})});
  return version.id;
}

async function calculate(active,fixture,input,cards) {
  const season={id:active.id,seed:active.seed,engine:active.engine,movementVersion:active.movementVersion,cardChangeAt:active.cardChangeAt,
    positionVersion:active.positionVersion,balanceVersion:active.balanceVersion,matchTimingAt:active.matchTimingAt,tacticalVersion:active.tacticalVersion};
  if(active.number>=active.formFrom && !fixture.cup && !fixture.playoff){
    season.formRevision=active.formRevision;
    season.formMode=active.formRevision>=2?4:3;
    const pool=fixtureCards(cards,fixture.kickoff);
    season.formOveralls=[input.home,input.away].map(side=>side.lineup.ids.map(id=>
      improveCard(pool.get(id),side.abilities?.[id],dataset.overallWeights,dataset.overallProfileWeights,side.boosts?.[id])?.overall));
  }
  const keys=[...new Set([...input.home.lineup.ids,...input.away.lineup.ids])];
  if(typeof Worker==='undefined') return runPreparedMatch(season,fixture,input,cards);
  const worker=new Worker(new URL('device-worker.js',document.baseURI),{type:'module'});
  return new Promise((resolve,reject)=>{
    const stop=()=>{clearTimeout(timer);worker.terminate();};
    const timer=setTimeout(()=>{stop();reject(new Error('경기 계산을 다시 시도합니다.'));},15000);
    worker.onmessage=({data})=>{stop();if(data.error) reject(new Error(data.error));else resolve(data.match);};
    worker.onerror=()=>{stop();try{resolve(runPreparedMatch(season,fixture,input,cards));}catch(error){reject(error);}};
    worker.postMessage({season,fixture,input,cards:keys.map(id=>[id,cards.get(id)])});
  });
}

export async function settleDeviceGame({db,active,fixture,uid,tab,now,cards,starters,findLineup,loadDetails,growth,observed,randomUpgradeAt,onHeld=()=>{},owns=()=>true,cache,teamStyles}) {
  const root=doc(db,'seasons',active.id),ref=doc(root,'results',fixture.id), lock=doc(root,'deviceControl','lease');
  const lease=await runTransaction(db,async tx=>{
    if(!owns())return null;
    if((await tx.get(ref)).exists()) return 'saved';
    const old=(await tx.get(lock)).data();
    const at=Math.floor(now());
    if(old?.until>at && (old.tab!==tab || old.uid!==uid)){
      const finished=old.mid && old.mid!==fixture.id && (await tx.get(doc(root,'results',old.mid))).exists();
      if(!finished){onHeld(old.until);return null;}
    }
    if(old?.until>at && old.tab===tab && old.uid===uid && old.mid===fixture.id) return old;
    const value={uid,tab,mid:fixture.id,step:0,until:at+LEASE_MS,generation:(old?.generation||0)+1,
      ...(randomUpgradeAt && fixture.kickoff>=randomUpgradeAt?{upgradeFormat:2}:{}),
      ...(timedKickoff(active.matchTimingAt,fixture.kickoff)?{timingFormat:2}:{})};
    tx.set(lock,value);return value;
  });
  if(lease==='saved')return true;
  if(!lease)return false;
  const release=()=>void updateDoc(lock,{...lease,until:0}).catch(()=>{});
  const extend=async ()=>{
    const at=Math.floor(now());
    if(!owns() || lease.until<=at)throw Object.assign(new Error('정산 담당권이 만료됐습니다.'),{code:'turn-ended'});
    if(lease.until-at>1600 || lease.step>=2) return;
    const next={...lease,step:lease.step+1,until:at+LEASE_MS};
    await updateDoc(lock,next);
    Object.assign(lease,next);
  };
  try{
    const saved=await finishDeviceGame({db,active,fixture,tab,now,cards,starters,findLineup,loadDetails,growth,observed,root,ref,lock,lease,extend,cache,owns,teamStyles});
    if(!saved) release();
    return saved;
  }catch(error){
    if(error.code!=='resource-exhausted') release();
    if(error.code==='turn-ended')return false;
    throw error;
  }
}

import {gateChange} from './circuit.js';
async function finishDeviceGame({db,active,fixture,tab,now,cards,starters,findLineup,loadDetails,growth,observed,root,ref,lock,lease,extend,cache,owns,teamStyles}){
  const teams=[fixture.home,fixture.away];
  const prepared=await Promise.all(teams.map(async id=>{
    const sideKey=active.id+'/'+fixture.id+'/'+id;
    const cachedSeq=cache?.heads?.get(id);
    const [fixed,head]=await Promise.all([cache?.inputs.get(sideKey) || Promise.all([findLineup(id),
      getDocsFromServer(query(collection(book(db,id),'versions'),where('at','<',Timestamp.fromMillis(fixture.kickoff)),orderBy('at','desc'),limit(1)))])
      .then(([lineup,versions])=>{
        const row=versions.docs[0],fixed={lineup,version:row?.id||'starter',snapshot:row?.data()||{owned:starters,players:{},seq:0}};
        cache?.inputs.set(sideKey,fixed);return fixed;
      }),cachedSeq===undefined?getDocFromServer(book(db,id)):null]);
    const {lineup,snapshot,version}=fixed;
    const seq=cachedSeq??(head.data()?.seq||0);
    const key=cache && cache.scope+'/contracts/'+id, prior=key && readLocal(key);
    const reuse=prior?.version===version && prior.seq>=snapshot.seq && prior.seq<=seq;
    const start=reuse?prior.seq:snapshot.seq;
    const wallet={players:structuredClone(reuse?prior.players:snapshot.players)};
    if(seq>start){
      const rows=await getDocsFromServer(query(collection(book(db,id),'games'),where('seq','>',start),where('seq','<=',seq),orderBy('seq')));
      if(rows.size!==seq-start)throw new Error('출전 기록 동기화를 다시 시도합니다.');
      const owned=new Set(snapshot.owned);
      for(const row of rows.docs)applyRecordedWear(wallet,row.data(),owned);
      if(key)writeLocal(key,{version,seq,players:wallet.players});
    }
    const canUseLineup=!duplicateSlots(lineup.ids,cards).length&&lineup.ids.every(id=>snapshot.owned.includes(id) && condition(wallet,id).remaining>0);
    await loadDetails(canUseLineup?lineup.ids:[...snapshot.owned,...starters]);
    const side=gameSide(lineup,{owned:snapshot.owned,players:wallet.players},[],fixtureCards(cards,fixture.kickoff),active.balanceVersion===2?TEMP_IDS:starters,active.positionVersion||1);
    const ids=side.lineup.ids.join(',');
    if(fixed.ids!==ids){
      const eligible=side.lineup.ids.filter(key=>!key.startsWith('loan-'));
      fixed.abilities=eligible.length?await growth(id,{...side.lineup,ids:eligible}):{};
      fixed.ids=ids;
    }
    side.abilities=fixed.abilities;
    return {side,seq,version,contractIds:active.squadContractsAt && fixture.kickoff>=active.squadContractsAt?snapshot.owned:undefined};
  }));
  const input={home:prepared[0].side,away:prepared[1].side};
  await extend();
  await loadDetails([...input.home.lineup.ids,...input.away.lineup.ids]);
  if(!owns() || lease.until<=now())return false;
  const calculated=await calculate(active,fixture,input,cards);
  const kits=teamStyles && kitFor(teamStyles,fixture.home,fixture.away);
  if(kits)calculated.kits=kits;
  await extend();
  const committed=await runTransaction(db,async tx=>{
    const tabs=fixture.playoff || active.tableFormat===2?[]:teams.map(id=>doc(root,'table',id));
    const [saved,current,held,home,away,...table]=await Promise.all([tx.get(ref),tx.get(root),tx.get(lock),
      ...teams.map(id=>tx.get(book(db,id))),...tabs.map(t=>tx.get(t))]);
    if(saved.exists())return 'existing';
    const s=current.data(),l=held.data(),at=Math.floor(now());
    if(!owns() || s.closedAt || !s.byMatch[fixture.id] || l?.tab!==tab || l.generation!==lease.generation || l.until<=at)return false;
    if([home,away].some((b,i)=>(b.data()?.seq||0)!==prepared[i].seq))return false;
    const broadcastAt=observed<fixture.kickoff+120000 && at<fixture.kickoff+600000 ? Math.max(at,fixture.kickoff) : fixture.kickoff;
    const match={...calculated,ratingPolicy:2,...lineupPolicy(s,fixture.kickoff),tab,broadcastAt,settledAt:serverTimestamp(),device:1,
      generation:lease.generation,versions:prepared.map(p=>p.version),loans:matchReplacements(input.home,input.away),
      sequence:prepared.map(p=>p.seq+1)};
    const stats=contributions(match);
    const seats=s.circuit?(await tx.get(doc(db,'grounds',fixture.home))).data():null;
    const update=gateChange(s,fixture,match,cards,seats);
    tx.set(ref,{...match,stats,...(s.circuit?{gateFee:update.gates[fixture.id].fee}:{})});
    const {homeGoals,awayGoals,kicks}=match;
    tx.set(doc(root,'scores',fixture.id),{home:fixture.home,away:fixture.away,kickoff:fixture.kickoff,
      broadcastAt,homeGoals,awayGoals,...(kicks?{kicks}:{}),stats,
      ...(match.ratings?{tacticalVersion:2,ratings:match.ratings}:{}),settledAt:serverTimestamp()});
    if(!fixture.cup)teams.forEach((id,i)=>{
      const row=matchReceipt(match,id,prepared[i].seq+1,active.id,fixture.id,prepared[i].contractIds);
      tx.set(book(db,id),{seq:row.seq,sid:active.id,mid:fixture.id});
      tx.set(ledger(db,id,row.seq),row);
    });
    tabs.forEach((t,i)=>tx.set(t,{p:(table[i].data()?.p||0)+1,lastMatch:fixture.id}));
    tx.update(root,{...update,...regularResultUpdate(s,fixture),pending:s.pending-1,lastSavedMatch:fixture.id,scoreIds:[...(s.scoreIds||[]),fixture.id]});
    return true;
  });
  // Only the just-committed sequence may replace the preparatory server read.
  // The transaction above still compares both heads. Discard hints on conflict.
  if(cache?.heads)teams.forEach((id,i)=>{
    if(committed===true)cache.heads.set(id,prepared[i].seq+(fixture.cup?0:1));
    else cache.heads.delete(id);
  });
  return !!committed;
}

const creditIO=measured('contracts-and-rewards');
export async function collectGameCredits(db,uid,now,knownHead,cards) {
  const {getDocFromServer,runTransaction}=creditIO;
  const account=doc(db,'wallets',uid),head=knownHead??((await getDocFromServer(book(db,uid))).data()?.seq||0);
  if(!head)return;
  const checkpoint=w=>[w?.gameSeq||0,w?.paidGameSeq||0,w?.contractWork?.offset||0,w?.ledger?.[0]?.id||''].join('/');
  let recorded,wear;
  for(;;){
    let previous,carry;
    const done=await runTransaction(db,async tx=>{
      // Intermediate writes are checked against the server's current game row,
      // wallet and club in squadWearOnly. Never reuse a failed attempt.
      carry=undefined;
      const w=wear?{...wear.wallet}:(await tx.get(account)).data()||blankWallet();
      previous=checkpoint(w);
      const next=(w.paidGameSeq||0)+1;
      if(next>head)return true;
      // Game rows are written once with the official result. Reuse the same row between batches.
      const row=recorded?.seq===next?recorded:(await tx.get(ledger(db,uid,next))).data();
      if(!row)throw new Error('경기 출전 기록을 다시 확인해 주세요.');
      recorded=row;
      const needsWear=(w.gameSeq||0)<next;
      const clubRef=doc(db,'clubs',uid);
      const owned=needsWear && row.contractIds ? wear?.owned??new Set((await tx.get(clubRef)).data()?.owned) : undefined;
      if(needsWear && !stageContractWear(w,row,owned)){
        carry={wallet:w,owned};
        tx.set(account,w);return false;
      }
      if(row.ready>now()){
        if(needsWear)tx.set(account,w);
        return {ready:row.ready,seq:next};
      }
      if(needsWear && row.contractIds){tx.set(account,w);return false;}
      const expired=expiryCandidates(w,row);
      if(expired.length){
        const club=(await tx.get(clubRef)).data();
        const keys=expired.filter(id=>club.owned.includes(id)).slice(0,EXPIRY_CHUNK);
        if(keys.length){
          const workshop=doc(db,'workshops',uid);
          const [staff,...training]=await Promise.all([tx.get(workshop),...keys.map(key=>tx.get(doc(workshop,'players',key)))]);
          const receipt=expireCards(w,club,keys,cards,row,Math.floor(now()));
          const slots=staff.data()?.slots;
          if(slots?.some(id=>keys.includes(id)))tx.update(workshop,{slots:slots.map(id=>keys.includes(id)?'':id)});
          for(const player of training)if(player.exists()){
            const stamps=player.data().stamps||{};
            if(Object.keys(stamps).length)tx.set(doc(collection(book(db,uid),'departures'),receipt.id+'-'+player.id),{card:player.id,at:serverTimestamp(),stamps});
            tx.delete(player.ref);
          }
          tx.set(doc(account,'ledger',receipt.id),{...receipt,committed:serverTimestamp()});
          tx.set(account,w);
          tx.update(clubRef,{owned:club.owned,favorites:club.favorites||[],lastContractSale:receipt.id});
          writeMatchProjection(db,tx,uid,club.owned,w);
          return false;
        }
      }
      const match=(await tx.get(doc(db,'seasons',row.sid,'results',row.mid))).data();
      const id=row.sid+'-'+row.mid;
      const base=matchPoints(match,uid);
      const entry=walletEntry(w,id,Math.floor(now()),'match','경기 보상',base+(match.gateFee===undefined?0:(base===12?2:0)+(match.home===uid?match.gateFee:0)));
      w.paidGameSeq=next;w.ledger=w.ledger.slice(0,20);
      tx.set(account,w);tx.set(doc(account,'ledger',id),entry);
      return next>=head;
    }).catch(async error=>{
      carry=undefined;
      if(error.code!=='permission-denied' || previous===undefined)throw error;
      if(wear)return false;
      const latest=(await getDocFromServer(account)).data();
      if(checkpoint(latest)===previous)throw error;
      return false;
    });
    wear=carry;
    if(done)return done;
  }
}
