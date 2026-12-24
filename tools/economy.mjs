import {allCards} from '../src/catalog.js';
import {gameSide} from '../src/device-game.js';
import {MatchCards,TEMP_IDS} from '../src/reserves.js';
import {finalizeDailyFA} from './daily-fa.mjs';
import {versionFor,catchUpWallet} from './device-games.mjs';
import {randomBytes} from 'node:crypto';
import {FieldValue,Timestamp} from 'firebase-admin/firestore';
import {availableCards,dataset} from '../src/catalog.js';
import {acquiredProgress} from '../src/club-collection.js';
import {carriedLineup,defaultLineup,fixtureEngine,LEGACY_ODDS,lineupPolicy,LIVE_MS,ODDS,POSITION_ENGINE_VERSION,randomFrom} from '../src/game.js';
import {growthAt} from '../src/training.js';
import {fixtureCards} from '../src/game.js';
import {compactMatchResult,runPreparedMatch} from '../src/browser-match.js';
import {applyEconomyRequest,blankWallet,condition,matchReplacements,madeMarket,matchPoints,missingUpgradeGains,PACK_PRICE,rebalanceUpgrade,SALE_BATCH,SALE_LIMIT,SALE_PRICE,seasonPoints,settleMarket,topUpUpgrade,walletEntry,wearContracts} from '../src/economy.js';

import {regularResultUpdate} from '../src/league.js';

const cards=new MatchCards(allCards.map(card=>[card.id,card]));

const oldCards=new Map(allCards.map(card=>[card.id,card.legacyTier ?
  {...card,tier:card.legacyTier,scouting:{...card.scouting,trait:card.legacyTrait}} : card]));
const initialRandom=()=>randomBytes(16).toString('hex');
const projectWallet=(db,uid)=>db.doc('wallets/'+uid);
const clubRef=(db,uid)=>db.doc('clubs/'+uid);
const staffRef=(db,uid)=>db.doc('workshops/'+uid);
const playerRef=(db,uid,id)=>staffRef(db,uid).collection('players').doc(id);
const scoreRef=(season,id)=>season.collection('results').doc(id);
const millis=value=>value?.toMillis?.() ?? value;
const growth=(snap,cutoff)=>growthAt(Object.fromEntries(Object.entries(snap.data()?.stamps||{})
  .map(([skill,times])=>[skill,Object.values(times)])),cutoff);

function saveWallet(tx,snapshot,wallet) {
  const known=new Set(snapshot.data()?.ledger?.map(entry=>entry.id));
  for (const entry of wallet.ledger) {
    if (!known.has(entry.id)) tx.set(snapshot.ref.collection('ledger').doc(entry.id),entry);
  }
  tx.set(snapshot.ref,{...wallet,ledger:wallet.ledger.slice(0,20)
    .map(({sold,...entry})=>sold ? {...entry,hasSale:true} : entry)});
}

async function officialMatch(db,seasonRef,job,config,now) {
  return db.runTransaction(async tx=>{
    const season=(await tx.get(seasonRef)).data();
    const mode=(await tx.get(db.doc('system/league'))).data();
    if(mode?.deviceGames && !mode.deviceGamesPaused)return;
    const fixture=season?.byMatch?.[job.id];
    if (!fixture || fixture.kickoff>now || season.closedAt || fixtureEngine(season,fixture.kickoff)!==POSITION_ENGINE_VERSION) return;
    const resultRef=scoreRef(seasonRef,fixture.id);
    if ((await tx.get(resultRef)).exists) { tx.delete(job.ref); return; }
    if (season.fixtures.some(game=>!game.cancelled && game.kickoff<fixture.kickoff &&
      season.roundFixtures?.some(pending=>pending.id===game.id))) return;
    const inputRef=seasonRef.collection('matchInputs').doc(fixture.id);
    const candidateRef=seasonRef.collection('matchCandidates').doc(fixture.id);
    const wantBrowser=config.browserMatchCalculation===true;
    const pinned=wantBrowser ? (await tx.get(inputRef)).data() : undefined;
    const candidate=pinned ? (await tx.get(candidateRef)).data() : undefined;
    if (pinned && !candidate && pinned.deadline>now) return pinned.deadline;
    const separateCounts=!fixture.playoff && season.tableFormat!==2;
    const ids=[fixture.home,fixture.away];
    const side=await Promise.all(ids.map(async (uid,i)=>{
      const stat=seasonRef.collection('table').doc(uid);
      if (pinned) {
        const [wallet,table]=await Promise.all([tx.get(projectWallet(db,uid)),separateCounts?tx.get(stat):null]);
        return {...(i===0?pinned.home:pinned.away),account:wallet.data()||blankWallet(),wallet,table,stat};
      }
      const entries=seasonRef.collection('lineups').doc(uid).collection('entries')
        .where('at','<',Timestamp.fromMillis(fixture.kickoff)).orderBy('at','desc').limit(1);
      const [submitted,profile,wallet,table]=await Promise.all([tx.get(entries),tx.get(clubRef(db,uid)),
        tx.get(projectWallet(db,uid)),separateCounts?tx.get(stat):null]);
      const owned=profile.data().owned;
      const list=submitted.docs[0]?.data().lineup || carriedLineup(season,uid,fixture.kickoff)?.lineup ||
        defaultLineup(profile.data().startingIds||config.starterIds,cards);
      const account=wallet.data()||blankWallet();
      const {lineup,loans,duplicates}=gameSide(list,{owned,players:account.players},[],fixtureCards(cards,fixture.kickoff),fixture.kickoff>=config.balanceAt?TEMP_IDS:config.starterIds,season.positionVersion||1);
      const profiles=lineup.ids.filter(id=>!loans.includes(id)).map(id=>playerRef(db,uid,id));
      const staff=profiles.length && config.trainingEffectiveAt && config.trainingEffectiveAt<=fixture.kickoff ?
        await tx.getAll(...profiles) : [];
      const abilities=Object.fromEntries(staff.flatMap(snap=>{
        const value=growth(snap,fixture.kickoff);
        return Object.keys(value).length?[[snap.id,value]]:[];
      }));
      const boosts=Object.fromEntries(lineup.ids.filter(id=>!loans.includes(id) && condition(account,id).level)
        .map(id=>[id,condition(account,id).level]));
      return {lineup,loans,duplicates,account,abilities,boosts,wallet,table,stat,owned};
    }));
    const matchInput=({lineup,abilities,boosts,loans})=>({lineup,abilities,boosts,loans});
    const input=pinned || {home:matchInput(side[0]),away:matchInput(side[1]),deadline:now+10000};
    if (wantBrowser && !pinned) {
      tx.create(inputRef,input);
      return input.deadline;
    }
    const match=runPreparedMatch({...season,positionVersion:fixture.kickoff>=mode?.positionsAt?2:1,balanceVersion:fixture.kickoff>=mode?.balanceAt?2:1,matchTimingAt:mode?.matchTimingAt},fixture,input,cards);
    const verified=candidate && candidate.payload===compactMatchResult(match);
    const onTime=millis(job.data().at)<fixture.kickoff+LIVE_MS;
    const broadcastAt=onTime && now<fixture.kickoff+10*60*1000 ? Math.max(now,fixture.kickoff) : fixture.kickoff;
    tx.create(resultRef,{...match,...lineupPolicy(season,fixture.kickoff),
      broadcastAt,loans:matchReplacements(...side),settledAt:FieldValue.serverTimestamp(),tab:'economy-worker',
      ...(wantBrowser?{calculation:verified?'verified-browser':'worker'}:{})});
    side.forEach(team=>{
      wearContracts(team.account,team.lineup.ids,team.loans);
      saveWallet(tx,team.wallet,team.account);
      if(mode?.deviceGames && team.owned)versionFor(tx,db,team.wallet.id,team.owned,team.account);
      if (team.table) tx.set(team.stat,{p:(team.table.data()?.p||0)+1,lastMatch:fixture.id});
    });
    tx.create(seasonRef.collection('credits').doc(fixture.id),{ready:broadcastAt+LIVE_MS});
    tx.update(seasonRef,{...regularResultUpdate(season,fixture),pending:season.pending-1,lastSavedMatch:fixture.id});
    if (pinned) tx.delete(inputRef);
    if (candidate) tx.delete(candidateRef);
    tx.delete(job.ref);
  });
}

async function creditMatch(db,seasonRef,credit,now) {
  await db.runTransaction(async tx=>{
    const [pending,result]=await Promise.all([tx.get(credit.ref),tx.get(scoreRef(seasonRef,credit.id))]);
    if (!pending.exists || pending.data().ready>now || !result.exists) return;
    const game=result.data();
    const wallets=await Promise.all([game.home,game.away].map(uid=>tx.get(projectWallet(db,uid))));
    for (const entry of wallets) {
      const wallet=entry.data()||blankWallet();
      walletEntry(wallet,seasonRef.id+'-'+credit.id,now,'match','경기 보상',matchPoints(game,entry.id));
      saveWallet(tx,entry,wallet);
    }
    tx.delete(credit.ref);
  });
}

async function finalCredits(db,seasonRef,now) {
  await db.runTransaction(async tx=>{
    const mark=seasonRef.collection('credits').doc('season');
    const [record,final,paid]=await Promise.all([tx.get(seasonRef),tx.get(scoreRef(seasonRef,'p2m1')),tx.get(mark)]);
    const season=record.data(), match=final.data();
    if (paid.exists || !match || now<(match.broadcastAt||match.kickoff)+LIVE_MS) return;
    const results=await tx.get(seasonRef.collection('results'));
    const eligible=new Set(results.docs.flatMap(result=>[result.data().home,result.data().away]));
    if (!eligible.size) return;
    const wallets=await tx.getAll(...[...eligible].map(uid=>projectWallet(db,uid)));
    for (const entry of wallets) {
      const wallet=entry.data()||blankWallet();
      walletEntry(wallet,season.id,now,'season','시즌 마감 보상',seasonPoints(season,match,entry.id));
      saveWallet(tx,entry,wallet);
    }
    tx.create(mark,{paidAt:now});
  });
}

async function playerRequest(db,job,seasonRef,config,now,expected) {
  const marketRef=db.doc('system/faMarket');
  const uid=job.id;
  const seed=initialRandom();
  return db.runTransaction(async tx=>{
    const [entry,club,wallet,staff,market,seasonDoc]=await Promise.all([
      tx.get(job.ref),tx.get(clubRef(db,uid)),tx.get(projectWallet(db,uid)),tx.get(staffRef(db,uid)),
      tx.get(marketRef),tx.get(seasonRef),
    ]);
    const request=entry.data(), season=seasonDoc.data();
    if(expected && (request?.id!==expected.id || request.kind!==expected.kind))return;
    if (request?.status!=='pending' || request.route==='direct' || !club.exists ||
        season?.engine!==POSITION_ENGINE_VERSION || season.closedAt) return;
    const receipt=db.doc('economyReceipts/'+uid+'_'+request.id);
    const prior=await tx.get(receipt);
    if (prior.exists) { tx.update(job.ref,prior.data()); return; }
    if (request.kind==='pack') {
      const pack='shop-'+request.id;
      const [charged,sealed]=await Promise.all([tx.get(wallet.ref.collection('ledger').doc(request.id)),
        tx.get(db.doc('invites/'+club.data().invite+'/packs/'+pack))]);
      if (charged.exists || sealed.exists || club.data().pastPacks?.includes(pack)) {
        if (!(charged.get('delta')===-PACK_PRICE && sealed.exists && club.data().pastPacks?.includes(pack))) {
          throw new Error('기존 팩의 영수증과 지급 기록을 대조해야 합니다.');
        }
        const outcome={status:'complete',message:'미개봉 팩 1개를 받았습니다.'};
        tx.create(receipt,outcome);
        tx.update(job.ref,outcome);
        return;
      }
      if((await tx.get(db.doc('system/league'))).get('packsPaused')===true){
        const outcome={status:'rejected',message:'카드팩 구매가 일시 중지되었습니다.'};
        tx.create(receipt,outcome);tx.update(job.ref,outcome);return;
      }
    }
    const cardTrade=['renew','upgrade','sell'].includes(request.kind);
    if (cardTrade && season.pending>0 && season.roundFixtures?.some(f=>f.kickoff<=now && (f.home===uid || f.away===uid))) {
      for (const fixture of season.roundFixtures.filter(f=>f.kickoff<=now && (f.home===uid || f.away===uid))) {
        if (!(await tx.get(scoreRef(seasonRef,fixture.id))).exists) return;
      }
    }
    const account=wallet.data()||blankWallet();
    if(config.deviceGames && ((await tx.get(db.doc('matchBooks/'+uid))).data()?.seq||0)>(account.gameSeq||0))return;
    const original=club.data(), profile={...original,owned:[...original.owned]};
    const protectedIds=[...(staff.data()?.slots||[]),
      ...(request.kind==='sell' ? original.lineupHead?.ids || carriedLineup(season,uid)?.lineup.ids || [] : [])];
    const randomUpgrade=request.kind==='upgrade' && !!config.randomUpgradeAt;
    const training=request.kind==='renew' || randomUpgrade ? await tx.get(playerRef(db,uid,request.key)) : null;
    const sold=request.processed||0;
    const bulk=request.kind==='sell';
    const batch=bulk ? request.keys.slice(sold,sold+SALE_BATCH) : [];
    const tracked=config.deviceGames ? (bulk ? batch : request.kind==='upgrade' ? [request.key] : []) : [];
    const histories=tracked.length ? await tx.getAll(...tracked.map(id=>playerRef(db,uid,id))) : [];
    let result;
    try {
      if (bulk && !sold) {
        const eligible=new Set(original.owned.filter(id=>!protectedIds.includes(id) && cards.has(id)));
        if (!request.keys.length || request.keys.length>SALE_LIMIT || request.keys.some(id=>!eligible.has(id))) {
          throw new Error('판매할 수 있는 보유 카드만 선택해 주세요.');
        }
      }
      const action=bulk ? {...request,id:request.id+'-'+sold,keys:batch} : request;
      result=applyEconomyRequest({request:{...action,at:millis(request.at)},club:profile,wallet:account,cards:config.catalogRelease?cards:oldCards,
        deck:availableCards(config),market:market.data(),now,random:randomFrom(seed),protectedIds,
        packOdds:config.catalogRelease?ODDS:LEGACY_ODDS,
        growth:training?growth(training,now):{},weights:dataset.overallWeights,profileWeights:dataset.overallProfileWeights,randomUpgrade,
        steppedUpgrade:!!config.steppedUpgradesAt});
    } catch (error) {
      const outcome=sold
        ? {status:'partial',message:sold+'장은 판매했습니다. 남은 '+(request.keys.length-sold)+'장은 보류됐습니다. '+error.message}
        : {status:'rejected',message:error.message};
      tx.create(receipt,outcome);
      tx.update(job.ref,outcome);
      return;
    }
    saveWallet(tx,wallet,account);
    if(config.deviceGames && ['renew','upgrade','sell'].includes(request.kind))versionFor(tx,db,uid,profile.owned,account);
    if (profile.owned.length!==original.owned.length) tx.update(club.ref,{owned:profile.owned});
    if (result.packId) {
      tx.create(db.doc('invites/'+original.invite+'/packs/'+result.packId),{kind:'points',cards:result.pack});
      tx.update(club.ref,{pastPacks:profile.pastPacks});
    }
    for(const snap of histories){
      if(result.removed?.includes(snap.id) && Object.keys(snap.data()?.stamps||{}).length){
        tx.create(db.collection('matchBooks').doc(uid).collection('departures').doc(),{card:snap.id,stamps:snap.data().stamps,at:FieldValue.serverTimestamp()});
      }
    }
    for (const id of result.removed||[]) tx.delete(playerRef(db,uid,id));
    const processed=sold+batch.length;
    if (bulk && processed<request.keys.length) {
      tx.update(job.ref,{processed,message:processed+' / '+request.keys.length+'장 판매 완료'});
      return true;
    }
    const outcome={status:'complete',message:bulk?processed+'장을 판매해 '+
      request.keys.reduce((total,id)=>total+SALE_PRICE[cards.get(id).tier],0)+'P를 받았습니다.':result.message+
      (result.skills?' · '+result.skills.map(skill=>dataset.ratingLabelsKo[skill]+' +1').join(', ')+' · 종합 '+result.beforeOverall+' → '+result.afterOverall:'')};
    tx.create(receipt,outcome);
    tx.update(job.ref,outcome);
  });
}

async function marketTick(db,config,active,now) {
  const marketRef=db.doc('system/faMarket'), seasonStart=config.economyOpenedAt||active.firstKickoff;
  const seed=initialRandom();
  await db.runTransaction(async tx=>{
    const snap=await tx.get(marketRef);
    const market=snap.data();
    if((await tx.get(db.doc('system/league'))).get('dailyFA'))return;
    if (!market) {
      const opensAt=seasonStart+48*60*60*1000;
      if (now<opensAt) return;
      const next=madeMarket(availableCards(config),now,randomFrom(seed));
      if (next) tx.create(marketRef,next);
      return;
    }
    if (market.closesAt>now) return;
    const pending=(await tx.get(db.collection('economyRequests').where('status','==','pending'))).docs;
    if (pending.some(row=>['bid','cancelBid'].includes(row.data().kind) && row.data().market===market.id &&
      millis(row.data().at)<market.closesAt)) return;
    const registered=(await tx.get(db.collection('clubs').limit(10))).docs;
    const teams=await Promise.all(registered.map(async doc=>{
      const wallet=await tx.get(projectWallet(db,doc.id));
      const state=wallet.data()||blankWallet();
      return {uid:doc.id,club:doc.data(),wallet:state,snapshot:wallet,clubRef:doc.ref,hadBid:Object.keys(state.bids).length>0,owned:doc.data().owned.length};
    }));
    if(config.deviceGames){
      const heads=await Promise.all(teams.map(team=>tx.get(db.doc('matchBooks/'+team.uid))));
      if(teams.some((team,i)=>(heads[i].data()?.seq||0)>(team.wallet.gameSeq||0)))return;
    }
    const items=settleMarket(market,teams,cards,randomFrom(seed),now);
    for (const team of teams) {
      if (team.hadBid) saveWallet(tx,team.snapshot,team.wallet);
      if (team.club.owned.length!==team.owned) {
        tx.update(team.clubRef,{owned:team.club.owned,progress:acquiredProgress(team.club)});
        if(config.deviceGames)versionFor(tx,db,team.uid,team.club.owned,team.wallet);
      }
    }
    tx.create(db.doc('faHistory/'+market.id),{...market,items,status:'closed',settledAt:now});
    const next=madeMarket(availableCards(config),now,randomFrom(seed),(market.number||1)+1,config.economySTier===true);
    if (next) tx.set(marketRef,next);
    else tx.delete(marketRef);
  });
}

export async function finishPendingPacks(db,config) {
  const jobs=await db.collection('economyRequests').where('status','==','pending').get();
  for (const job of jobs.docs.filter(row=>row.get('kind')==='pack')) {
    await playerRequest(db,job,db.doc('seasons/'+config.seasonId),config,Date.now(),{id:job.get('id'),kind:'pack'});
  }
}

export async function configureBrowserUpgrades(db,enabled){
  const settings=db.doc('system/league'),pending=db.collection('economyRequests').where('status','==','pending');
  const config=(await settings.get()).data();
  if(enabled){
    if(!config?.deviceGames || !config.seasonId)throw Error('기기 정산이 활성화된 리그를 지정해 주세요.');
    const season=db.doc('seasons/'+config.seasonId);
    for(const job of (await pending.get()).docs.filter(row=>row.get('kind')==='upgrade')){
      const now=Date.now();
      await catchUpWallet(db,job.id,now);
      await playerRequest(db,job,season,config,now,{id:job.get('id'),kind:'upgrade'});
    }
  }
  return db.runTransaction(async tx=>{
    const current=(await tx.get(settings)).data();
    if(enabled && (current?.seasonId!==config.seasonId || !current.deviceGames ||
        (await tx.get(pending)).docs.some(job=>job.get('kind')==='upgrade')))
      throw Error('기존 강화 요청이 끝난 뒤 다시 적용해 주세요.');
    if(current.browserUpgrades!==enabled)tx.update(settings,{browserUpgrades:enabled});
    return enabled;
  });
}

export async function activateRandomUpgrades(db,{stepped=false}={}){
  const settings=db.doc('system/league');
  const flag=stepped?'steppedUpgradesAt':'randomUpgradeAt';
  return db.runTransaction(async tx=>{
    const config=(await tx.get(settings)).data();
    if(config?.[flag])return {at:config[flag],alreadyActive:true};
    if(!config?.deviceGames || !config.browserUpgrades)throw Error('기기 강화가 활성화된 리그를 지정해 주세요.');
    if(stepped && !config.randomUpgradeAt)throw Error('랜덤 강화가 활성화된 리그를 지정해 주세요.');
    const wallets=(await tx.get(db.collection('wallets').select('players','gameSeq'))).docs;
    const adjusted=[];
    const now=Date.now(),adjust=stepped?topUpUpgrade:rebalanceUpgrade;
    for(const wallet of wallets){
      const players=wallet.get('players')||{};
      const targets=Object.keys(players).filter(id=>{
        const player=players[id];
        return player.level>0 && (!player.upgradeGains || stepped && missingUpgradeGains(player)>0);
      });
      if(!targets.length)continue;
      const uid=wallet.id,club=await tx.get(clubRef(db,uid));
      const eligible=targets.filter(id=>club.get('owned')?.includes(id));
      if(!eligible.length)continue;
      const histories=await tx.getAll(...eligible.map(id=>playerRef(db,uid,id)));
      let count=0;
      for(const [index,id] of eligible.entries()){
        const card=cards.get(id);
        if(!card?.attributes)throw Error('기존 강화 카드의 능력치를 확인해 주세요.');
        const previous=players[id];
        players[id]=adjust(card,previous,growth(histories[index],now),uid+'/'+id);
        if(players[id]!==previous)count++;
      }
      if(count)adjusted.push({wallet,owned:club.get('owned'),players,count});
    }
    const at=Date.now();
    for(const {wallet,owned,players} of adjusted){
      tx.update(wallet.ref,{players});
      versionFor(tx,db,wallet.id,owned,{players,gameSeq:wallet.get('gameSeq')||0});
    }
    tx.update(settings,{[flag]:at});
    return {at,clubs:adjusted.length,cards:adjusted.reduce((count,row)=>count+row.count,0)};
  });
}

export async function tickEconomy(db,config,now=Date.now()) {
  if (!config?.economySeason || !config.seasonId) return;
  const seasonRef=db.doc('seasons/'+config.seasonId);
  const season=(await seasonRef.get()).data();
  if (season?.engine!==POSITION_ENGINE_VERSION || season.closedAt) return;
  let marketDue=true;
  if(config.dailyFA){marketDue=false;await finalizeDailyFA(db,config,now);}
  else if(config.deviceGames){
    const market=(await db.doc('system/faMarket').get()).data();
    marketDue=market ? market.closesAt<=now : now>=(config.economyOpenedAt||season.firstKickoff)+48*3600000;
    if(market?.closesAt<=now){
      const participants=(await db.doc('system/roster').get()).data()?.members||{};
      for(const uid of Object.keys(participants))await catchUpWallet(db,uid,now);
    }
  }
  const jobs=config.deviceGames && !config.deviceGamesPaused ? [] : (await seasonRef.collection('economyQueue').get()).docs;
  jobs.sort((a,b)=>(season.byMatch[a.id]?.kickoff||0)-(season.byMatch[b.id]?.kickoff||0) || a.id.localeCompare(b.id));
  let retryAt=Infinity;
  for(const job of jobs){
    const f=season.byMatch[job.id];
    if(config.deviceGames && f)await Promise.all([f.home,f.away].map(uid=>catchUpWallet(db,uid,now)));
    retryAt=Math.min(retryAt,await officialMatch(db,seasonRef,job,config,now)||Infinity);
  }
  const credits=(await seasonRef.collection('credits').where('ready','<=',now).get()).docs;
  for (const credit of credits) await creditMatch(db,seasonRef,credit,now);
  if (!config.deviceGames && season.byMatch?.p2m1?.kickoff+LIVE_MS<=now) await finalCredits(db,seasonRef,now);
  const requests=(await db.collection('economyRequests').where('status','==','pending').get()).docs;
  requests.sort((a,b)=>millis(a.data().at)-millis(b.data().at));
  for (const job of requests) {
    if(config.deviceGames)await catchUpWallet(db,job.id,now);
    for (let batch=0;batch<8;batch++) if (!await playerRequest(db,job,seasonRef,config,now)) break;
  }
  if(marketDue && !config.dailyFA)await marketTick(db,config,season,now);
  return retryAt;
}
