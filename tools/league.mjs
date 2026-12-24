import {allCards} from '../src/catalog.js';
import {maintainParticipants} from './attendance.mjs';
import {nextMembers,retainedLineups,tracking} from '../src/attendance.js';
import { randomBytes, randomFillSync } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  carriedLineup,createStarter,defaultLineup,FORMATION_ENGINE_VERSION,EXCHANGES_PER_POSITION,LEGACY_ODDS,ODDS,lineupPolicy,LIVE_MS,MILESTONES,packFor,
  POSITIONS,roundKickoff,seasonFinished,simulateMatch,validateLineup,
} from '../src/game.js';
import {addSeasonTitles,decemberPreparationAt,decemberResumeAt,matchWinner,needsDecemberUpgrade,newOnlineSeason,nextOnlineSlot,nextSeasonOpening,planRegularRound,playoffResult,regularGameResumeAt,regularSlot,roundDrawTime,seasonCompletedAt,seasonMembers,seasonTitleWinners} from '../src/league.js';
import {availableCards,cardSeasons,dataset,originalSeason} from '../src/catalog.js';
import {matchRewardIds} from '../src/earned-rewards.js';
import {activateRewards,prepareOutstandingGiftPacks,refillGiftStock,refillEarnedPacks,stageRewards} from './rewards.mjs';
import {enableDeviceGames} from './device-games.mjs';
import {drawStarterSquad} from '../src/starter-squad.js';
import {activateRandomUpgrades,configureBrowserUpgrades,finishPendingPacks,tickEconomy} from './economy.mjs';
import {activateCardRelease,stageCardRelease,stageSeasonRegistry} from './card-release.mjs';
import {publishKoreaRatings} from './korea-ratings.mjs';
import {stageRenewalPrices} from './renewal-prices.mjs';
import {finishMatchdayRollout,prepareDecemberSeason} from './matchday-rollout.mjs';
import {resetOpeningSquads} from './opening-reset.mjs';
import {activateFirstLoginPacks,prepareFirstLoginPacks} from './first-login-packs.mjs';

const [, , command, ...argv] = process.argv;
const args = Object.fromEntries(argv.map(arg => arg.slice(2).split(/=(.*)/s).slice(0,2)));
const emulator = argv.includes('--emulator');
const projectId = args.project || (emulator ? 'demo-touchline' : '');
if (!projectId || (emulator && !projectId.startsWith('demo-')) || (!emulator && projectId.startsWith('demo-'))) {
  throw new Error('프로젝트를 명시해 주세요. 예: npm run league -- init --emulator');
}
if (emulator) process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8280';
else if (process.env.FIRESTORE_EMULATOR_HOST) throw new Error('운영 프로젝트 지정과 에뮬레이터 설정을 함께 사용하지 마세요.');
const cards = new Map(allCards.map(card => [card.id,card]));
const originalCards = availableCards();
const app = initializeApp(emulator ? {projectId} : {projectId,credential:applicationDefault()});
const db = getFirestore(app);
const system = db.doc('system/league');
const random = () => randomFillSync(Buffer.alloc(4)).readUInt32LE()/4294967296;
function prepareSeasonPacks(batch,code,seasonId,format,deck,rewardsFrom,release) {
  const odds=release?ODDS:LEGACY_ODDS;
  const base='invites/'+code+'/packs/';
  for (const count of rewardsFrom ? [] : format>=2 ? [4] : MILESTONES) {
    batch.create(db.doc(base+'g-'+seasonId+'-'+count),{
      kind:'reward',seasonId,milestone:count,unlockAt:0,cards:packFor(deck,random,'',odds),
    });
  }
  for (const pos of POSITIONS) {
    for (let i=0;i<EXCHANGES_PER_POSITION;i++) batch.create(db.doc(base+'p-'+seasonId+'-'+pos+'-'+i),{
      kind:'position',seasonId,position:pos,cards:packFor(deck,random,pos,odds),
    });
  }
}

async function carrySubmissions(tx,people,fromNumber,knownSeason,cutoff=Infinity) {
  const snapshots=new Map(knownSeason ? [[knownSeason.number,Promise.resolve(knownSeason)]] : []);
  const getSeason=number=>{
    if (!snapshots.has(number)) snapshots.set(number,tx.get(db.doc('seasons/s'+number)).then(snap=>snap.data()));
    return snapshots.get(number);
  };
  const carries=await Promise.all(people.map(async doc=>{
    const uid=doc.id;
    const club=doc.data();
    for (let number=fromNumber;number>0;number--) {
      const season=await getSeason(number);
      if (!season) continue;
      if (season.closedAt && club.createdAt?.toMillis()>season.closedAt) break;
      const ref=db.collection('seasons').doc(season.id).collection('lineups').doc(uid).collection('entries');
      const eligible=Number.isFinite(cutoff) ? ref.where('at','<',Timestamp.fromMillis(cutoff)) : ref;
      const latest=(await tx.get(eligible.orderBy('at','desc').limit(1))).docs[0]?.data();
      const options=[{lineup:latest?.lineup,at:latest?.at?.toMillis()},carriedLineup(season,uid)];
      const saved=options.find(entry=>Number.isFinite(entry?.at) && validateLineup(entry.lineup,club.owned,cards));
      if (saved) return [uid,saved];
    }
    return null;
  }));
  return Object.fromEntries(carries.filter(Boolean));
}

async function init() {
  const initial = await system.get();
  const deck=availableCards(initial.data());
  let format;
  if (!initial.exists) {
    const batch = db.batch();
    const first=args['first-kickoff'] ? Date.parse(args['first-kickoff']) : undefined;
    if(first!==undefined && (!Number.isFinite(first) || first!==nextOnlineSlot(first-1) || first<=Date.now()))throw Error('미래의 경기 가능 정시를 지정해 주세요.');
    const season = newOnlineSeason(1,Date.now(),first);
    if (emulator || first!==undefined) season.engine='5';
    if(first!==undefined)season.lineupEffectiveAt=first;
    batch.create(system,{seasonId:season.id,starterIds:createStarter(originalCards),keepers:originalCards.filter(c=>c.position==='GK').map(c=>c.id),
      ...(season.engine==='5'?{economySeason:1,economyOpenedAt:season.openedAt}:{})});
    batch.create(db.doc('seasons/'+season.id),season);
    if(first!==undefined)batch.create(db.doc('system/roster'),{members:{}});
    await batch.commit();
    format=season.format;
  } else {
    format=(await db.doc('seasons/'+(initial.data().seasonId || 's1')).get()).data()?.format || 1;
  }
  const count = Number(args.seats||args.invites||8);
  if (!Number.isInteger(count) || count<1 || count>10) throw new Error('참가 자리 수는 1~10이어야 합니다.');
  const existing=(await db.collection('invites').count().get()).data().count;
  if (existing+count>10) throw new Error('이 리그에는 참가 자리를 최대 10개까지 만들 수 있습니다.');
  const batch = db.batch();
  const codes = Array.from({length:count},()=>emulator ? 'touchline-test-'+randomBytes(7).toString('hex') : randomBytes(16).toString('hex'));
  for (const code of codes) {
    batch.create(db.doc('invites/'+code),{ownerUid:'',startingIds:drawStarterSquad(deck,random),...(initial.get('choicePacksV2')?{chooseFifth:true}:{})});
    if(initial.get('signupPacks')!==false)batch.create(db.doc('invites/'+code+'/packs/welcome'),{kind:'welcome',cards:packFor(deck,random)});
    if(initial.get('firstLoginPackIds')?.length)prepareFirstLoginPacks(batch,db.doc('invites/'+code),deck,random,initial.get('choicePacksV2')===true);
    prepareSeasonPacks(batch,code,initial.data()?.seasonId || 's1',format,deck,initial.data()?.rewardsFrom,initial.get('catalogRelease'));
  }
  await batch.commit();
  if (initial.data()?.rewardsFrom) await refillEarnedPacks(db,system,initial.data(),random,true);
  console.log('등록할 수 있는 참가 자리 '+count+'개를 준비했습니다.');
}

async function prepareStarterSquads() {
  const count=await db.runTransaction(async tx=>{
    const [cfg,seats]=await Promise.all([tx.get(system),tx.get(db.collection('invites').where('ownerUid','==',''))]);
    const deck=availableCards(cfg.data()),unassigned=seats.docs.filter(row=>!row.get('startingIds'));
    for(const seat of unassigned)tx.update(seat.ref,{startingIds:drawStarterSquad(deck,random)});
    return unassigned.length;
  });
  console.log('신규 참가 자리 '+count+'개의 시작 선수단을 준비했습니다.');
}

async function pastTitleCounts(tx,number,now) {
  const past=await tx.get(db.collection('seasons').where('number','<',number));
  const winners=await Promise.all(past.docs.map(async record=>{
    const season=record.data();
    if (!season.closedAt || season.earlyClose) return [];
    if (season.format>=2) return seasonTitleWinners(season,{},now);
    const results=await tx.get(record.ref.collection('results'));
    return seasonTitleWinners(season,Object.fromEntries(results.docs.map(result=>[result.id,result.data()])),now);
  }));
  return addSeasonTitles({},winners.flat());
}

async function startSeason(expectedSeasonId) {
  const now = Date.now();
  const requestedKickoff = args['first-kickoff'] ? Date.parse(args['first-kickoff']) : nextOnlineSlot(now);
  if (!Number.isFinite(requestedKickoff) || requestedKickoff!==nextOnlineSlot(requestedKickoff-1)) {
    throw new Error('한국 시간 오전 8시부터 밤 10시까지의 정시를 지정해 주세요.');
  }
  const outcome = await db.runTransaction(async tx=>{
    const config=await tx.get(system);
    const current = config.data();
    if (!current) throw new Error('리그를 먼저 초기화해 주세요.');
    if (expectedSeasonId && current.seasonId!==expectedSeasonId) return null;
    const previousDoc = await tx.get(db.doc('seasons/'+(current.seasonId || 's1')));
    const previous = previousDoc.data();
    const [roster,clubList,inviteList] = await Promise.all([
      tx.get(db.doc('system/roster')),current.attendanceFrom ? null : tx.get(db.collection('clubs').orderBy('createdAt').limit(11)),tx.get(db.collection('invites')),
    ]);
    const ids=Object.keys(roster.data()?.members||{});
    const people = clubList?.docs ?? (ids.length?await tx.getAll(...ids.map(id=>db.doc('clubs/'+id))):[]);
    if (people.length>10) throw new Error('등록된 구단은 최대 10개입니다.');
    if (!expectedSeasonId && args['first-kickoff'] && previous?.format>=2 && !previous.closedAt && previous.firstKickoff===requestedKickoff) {
      if (argv.includes('--economy') && previous.engine!=='5') throw new Error('지정 시각으로 먼저 등록된 시즌의 엔진을 확인해 주세요.');
      return {season:previous,clubs:people.length,unchanged:true};
    }
    if (!expectedSeasonId && requestedKickoff<=now) throw new Error('개막 시각은 현재 시각 이후여야 합니다.');
    const previousResults = previous ? await tx.get(previousDoc.ref.collection('results')) : null;
    const results = Object.fromEntries((previousResults?.docs || []).map(doc=>[doc.id,doc.data()]));
    let openedAt=now;
    let firstKickoff=requestedKickoff;
    if (expectedSeasonId) {
      const completedAt=seasonCompletedAt(previous,results.p2m1);
      if (completedAt===null || completedAt>now || previous.fixtures.some(fixture=>!fixture.cancelled && !results[fixture.id])) return null;
      openedAt=completedAt;
      firstKickoff=nextSeasonOpening(previous,results.p2m1);
    }
    const finished = !!expectedSeasonId || !previous || seasonFinished(previous,results,now);
    if (!finished && !argv.includes('--close-current')) throw new Error('이전 시즌의 모든 경기가 종료되어야 합니다.');
    const started = (previous?.fixtures || []).filter(f=>!f.cancelled && f.kickoff<=now);
    if (previous?.engine==='5' && started.some(f=>!results[f.id])) throw new Error('개막 전 접속해 남은 경기 정산을 요청해 주세요.');
    if (started.some(f=>f.kickoff+LIVE_MS>now)) throw new Error('진행 중인 생중계가 끝난 뒤 다시 실행해 주세요.');
    const entries = (id,fixture)=>previousDoc.ref.collection('lineups').doc(id).collection('entries')
      .where('at','<',Timestamp.fromMillis(fixture.kickoff)).orderBy('at','desc').limit(1);
    const fallback = (id,kickoff)=>carriedLineup(previous,id,kickoff)?.lineup ||
      previous.teams?.find(team=>team.id===id)?.lineup || defaultLineup(roster.data()?.members?.[id]?.startingIds||current.starterIds,cards);
    const missing = await Promise.all(started.filter(f=>!results[f.id]).map(async fixture=>{
      const [home,away] = await Promise.all([tx.get(entries(fixture.home,fixture)),tx.get(entries(fixture.away,fixture))]);
      const match = playoffResult(simulateMatch(previous,fixture,home.docs[0]?.data().lineup || fallback(fixture.home,fixture.kickoff),
        away.docs[0]?.data().lineup || fallback(fixture.away,fixture.kickoff),cards),fixture);
      return [fixture.id,{...match,...lineupPolicy(previous,fixture.kickoff),settledAt:FieldValue.serverTimestamp(),tab:'season-close'}];
    }));
    const complete = {...results,...Object.fromEntries(missing)};
    const regularPlayed = new Map();
    for (const fixture of previous?.fixtures || []) {
      if (!fixture.playoff && complete[fixture.id]) {
        for (const id of [fixture.home,fixture.away]) regularPlayed.set(id,(regularPlayed.get(id)||0)+1);
      }
    }
    const season = {...newOnlineSeason(previous ? previous.number+1 : 1,openedAt,firstKickoff),
      lineupEffectiveAt:firstKickoff,carriedLineups:await carrySubmissions(tx,people,previous?.number || 0,previous,firstKickoff)};
    const economySeason=current.economySeason || (argv.includes('--economy') ? season.number : 0);
    if (economySeason && season.number>=economySeason) season.engine='5';
    if(current.deviceGames && season.engine==='5'){
      if(current.nextTableFormat!==1)Object.assign(season,{tableFormat:2,regularGames:{}});
      if(current.nextMovementVersion!==1)season.movementVersion=2;
      if(current.nextTacticalVersion===2)season.tacticalVersion=2;
    }
    const before=roster.data()?.members||{};
    const applyVisits=tracking(current,previous)&&finished;
    const kept=applyVisits?nextMembers(before,(await tx.get(db.doc('seasonVisits/'+previous.id))).data()||{},openedAt):before;
    if(current.attendanceFrom){
      season.carriedLineups=retainedLineups(season.carriedLineups,kept);
      if(previous)season.previousId=previous.id;
    }
    const archivedTitles=current.titleCounts || await pastTitleCounts(tx,previous?.number || 1,now);
    const titleCounts=addSeasonTitles({...archivedTitles},
      finished ? seasonTitleWinners(previous,complete,now) : []);
    if (previous) {
      const oldRoster=roster.data()?.members || {};
      const cutoff=finished && !(previous.format>=2) && previous.rolling ?
        roundKickoff(previous.firstKickoff,previous.rounds-1) : now+1;
      const admitted=previous.format>=2 ? new Set(seasonMembers(previous,oldRoster)) : null;
      const teams=previous.teams || people.filter(doc=>doc.data().createdAt.toMillis()<cutoff && (!admitted || admitted.has(doc.id))).map(doc=>{
        const club=doc.data();
        return {id:doc.id,name:club.name,owner:club.owner,joinedAt:club.createdAt.toMillis(),lineup:defaultLineup(club.owned,cards)};
      });
      const byeSlots=previous.byeSlots || (previous.rests || []).map((id,i)=>({id,round:i+1,kickoff:roundKickoff(previous.firstKickoff,i)}));
      for (const [id,match] of missing) tx.create(previousDoc.ref.collection('results').doc(id),match);
      const closedCounts={};
      for (const [id,count] of regularPlayed) {
        const lastMatch = previous.fixtures.findLast(f=>!f.playoff && complete[f.id] && (f.home===id || f.away===id)).id;
        if(previous.tableFormat===2)closedCounts[id]={p:count,lastMatch};
        else tx.set(previousDoc.ref.collection('table').doc(id),{p:count,lastMatch});
      }
      const fixtures = previous.fixtures.map(f=>complete[f.id] ? f : {...f,cancelled:true});
      tx.update(previousDoc.ref,{...(previous.tableFormat===2?{regularGames:closedCounts}:{}),teams,byeSlots,fixtures,closedAt:openedAt,earlyClose:!finished,
        ...(expectedSeasonId ? {phase:'finished',champion:matchWinner(results.p2m1)} : {})});
    }
    tx.create(db.doc('seasons/'+season.id),season);
    tx.update(system,{seasonId:season.id,titleCounts,
      ...(season.engine==='5' && !current.economyOpenedAt ? {economySeason,economyOpenedAt:firstKickoff} : {})});
    const enrolled = {};
    for (const doc of people) {
      const club = doc.data();
      const name = club.nextName||club.name, owner=club.nextOwner||club.owner;
      if(!applyVisits||kept[doc.id])enrolled[doc.id]={name,owner,at:before[doc.id]?.at||club.createdAt,...(club.startingIds?{startingIds:club.startingIds}:{})};
      const pastPacks = new Set(club.pastPacks);
      if (previous && !current.rewardsFrom) for (const count of (previous.format>=2 ? [4] : MILESTONES)) {
        const id = 'g-'+previous.id+'-'+count;
        if ((regularPlayed.get(doc.id)||0)>=count && !club.receiptIds.includes(id)) pastPacks.add(id);
      }
      for (const id of matchRewardIds(previous,complete,now,doc.id,current.rewardsFrom)) {
        if (!club.receiptIds.includes(id)) pastPacks.add(id);
      }
      tx.update(doc.ref,{name,owner,nextName:'',nextOwner:'',pastPacks:[...pastPacks]});
    }
    tx.set(roster.ref,{members:enrolled});
    const deck=availableCards(current);
    if(!current.deviceGames||!current.attendanceFrom)for (const invite of inviteList.docs) prepareSeasonPacks(tx,invite.id,season.id,season.format,deck,current.rewardsFrom,current.catalogRelease);
    return {season,clubs:Object.keys(enrolled).length,closed:previous?.id || '',settled:missing.length};
  });
  if (!outcome) {
    console.log('자동 개막 대상 시즌이 이미 바뀌었거나 아직 개막 조건을 충족하지 않았습니다.');
    return;
  }
  console.log(JSON.stringify({season:outcome.season.id,engine:outcome.season.engine,clubs:outcome.clubs,closed:outcome.closed,settled:outcome.settled,
    alreadyScheduled:!!outcome.unchanged,firstKickoff:new Date(outcome.season.firstKickoff).toISOString()}));
}

async function prepareDeviceExchanges(config) {
  if(!config.deviceGames)return;
  const number=Number(config.seasonId.slice(1));
  for(const n of [number,number+1]){
    // The cutover season already has its sealed position packs.
    if(n<=config.deviceFirstSeason)continue;
    const sid='s'+n,marker=db.doc('seasonPackStock/'+sid);
    if((await marker.get()).exists)continue;
    const seats=await db.collection('invites').select().get(),deck=availableCards(config);
    await db.runTransaction(async tx=>{
      if((await tx.get(marker)).exists)return;
      for(const seat of seats.docs)prepareSeasonPacks(tx,seat.id,sid,3,deck,true,config.catalogRelease);
      tx.create(marker,{prepared:FieldValue.serverTimestamp()});
    });
  }
}

async function autoStartSeason() {
  const config=await system.get();
  if(config.get('openingDrawSeason') && config.get('openingDrawSeason')===config.get('seasonId'))await publishOpeningDraw(config.data());
  await publishResumedRound(config.data());
  let rolled=false;
  try {
    await tickEconomy(db,config.data());
    rolled=await rollCompletedSeason(config.data());
  } finally {
    const current=rolled?(await system.get()).data():config.data();
    if(!current?.catalogMaintenance){
      const ready=[current.seasonId,current.deviceGames||false,current.attendanceFrom||0,current.deviceFirstSeason||0,current.catalogRelease||''].join('/');
      if(current.preparedTasks!==ready){
        if(current.deviceGames)await prepareDeviceExchanges(current);
        if(current.attendanceFrom)await maintainParticipants(db,current);
        await system.update({preparedTasks:ready});
      }
      if(current && !await finishMatchdayRollout(db,system,current,random)){
        if(current.rewardsFrom)await refillEarnedPacks(db,system,current,random)
          .catch(error=>console.warn('보상 팩 보충 실패:',error.message));
        if(current.catalogRelease)await refillGiftStock(db,current,random);
      }
    }
  }
}

async function publishResumedRound(config) {
  const now=Date.now();
  if(config.seasonId!=='s1' || now<decemberPreparationAt || now>=decemberResumeAt+24*3600000)return;
  const ref=db.doc('seasons/'+config.seasonId);
  const snapshot=(await ref.get()).data();
  if(!regularGameResumeAt(snapshot))return;
  if(needsDecemberUpgrade(snapshot))await prepareDecemberSeason(db,ref);
  if(now<decemberResumeAt)return;
  await db.runTransaction(async tx=>{
    const active=(await tx.get(ref)).data();
    if(!regularGameResumeAt(active) || active.closedAt || needsDecemberUpgrade(active))return;
    const members=(await tx.get(db.doc('system/roster'))).get('members')||{};
    const change=planRegularRound(active,members);
    if(!change)return;
    for(const fixture of change.roundFixtures)tx.create(ref.collection('fixtures').doc(fixture.id),fixture);
    tx.update(ref,change);
  },{maxAttempts:2});
}

async function publishOpeningDraw(config) {
  const ref=db.doc('seasons/'+config.seasonId);
  const trigger=config.openingDrawAt;
  if(!Number.isFinite(trigger) || trigger-Date.now()>600000)return;
  if(trigger>Date.now())await sleep(trigger-Date.now());
  await db.runTransaction(async tx=>{
    const season=(await tx.get(ref)).data();
    if(season?.openingDrawAt!==trigger || season.closedAt)return;
    if(!season.published){
      const members=(await tx.get(db.doc('system/roster'))).data()?.members||{};
      if(roundDrawTime(season,regularSlot(season,members))>Date.now())return;
      const change=planRegularRound(season,members);
      if(!change)return;
      for(const f of change.roundFixtures)tx.create(ref.collection('fixtures').doc(f.id),f);
      tx.update(ref,change);
    }
    tx.update(system,{openingDrawSeason:FieldValue.delete(),openingDrawAt:FieldValue.delete()});
  });
}

async function rollCompletedSeason(config,{waitForBroadcast=true,quiet=false}={}) {
  if(config?.deviceGames)return;
  const id=config?.seasonId;
  const previousRef=id ? db.doc('seasons/'+id) : null;
  const previous=previousRef && (await previousRef.get()).data();
  if (!previous?.byMatch?.p2m1 || previous.pending!==0 || !['playoff','finished'].includes(previous.phase)) {
    if (!quiet) console.log('개막을 준비할 시즌이 없습니다.');
    return;
  }
  const finalResult=(await previousRef.collection('results').doc('p2m1').get()).data();
  const completedAt=seasonCompletedAt(previous,finalResult);
  if (completedAt===null) return;
  if (completedAt>Date.now()) {
    if (!waitForBroadcast || completedAt>Date.now()+LIVE_MS) return;
    await sleep(Math.max(0,completedAt-Date.now()));
    await tickEconomy(db,config);
  }
  await startSeason(id);
  return true;
}

async function watchEconomy() {
  let config, activeId, seasonStops=[], queued=false, busy=false, retry, credit, market, stopped=false;
  function schedule(timer,at) {
    clearTimeout(timer);
    return Number.isFinite(at) ? setTimeout(wake,Math.max(0,at-Date.now())) : undefined;
  }
  function wake() {
    queued=true;
    if (!busy && !stopped) void drain();
  }
  async function drain() {
    busy=true;
    try {
      while (queued && !stopped) {
        queued=false;
        const current=config;
        const next=await tickEconomy(db,current);
        if (stopped || current!==config) continue;
        retry=schedule(retry,next);
        await rollCompletedSeason(current,{waitForBroadcast:false,quiet:true});
      }
    } catch (error) {
      console.warn('정산을 다시 시도합니다.',error.message);
      if (!stopped) retry=schedule(retry,Date.now()+10000);
    } finally {
      busy=false;
    }
  }
  const listenError=error=>console.warn('정산 변경을 구독하지 못했습니다.',error.message);
  const changed=snap=>{ if (snap.docChanges().some(change=>change.type==='added')) wake(); };
  const stopConfig=system.onSnapshot(snapshot=>{
    config=snapshot.data();
    if (activeId!==config?.seasonId) {
      seasonStops.forEach(stop=>stop());
      seasonStops=[];
      credit=schedule(credit,Infinity);
      activeId=config?.seasonId;
      if (activeId) {
        const current=db.doc('seasons/'+activeId);
        seasonStops.push(current.collection('economyQueue').onSnapshot(changed,listenError));
        seasonStops.push(current.collection('matchCandidates').onSnapshot(changed,listenError));
        seasonStops.push(current.collection('credits').orderBy('ready').limit(1).onSnapshot(snap=>{
          credit=schedule(credit,snap.docs[0]?.data().ready);
        },listenError));
      }
    }
    wake();
  },listenError);
  const stopRequests=db.collection('economyRequests').where('status','==','pending').onSnapshot(snap=>{
    if (snap.docChanges().some(change=>change.type==='added' && change.doc.data().route!=='direct')) wake();
  },listenError);
  const stopMarket=db.doc('system/faMarket').onSnapshot(snap=>{
    market=schedule(market,snap.data()?.closesAt);
  },listenError);
  console.log('접수된 경기와 거래를 확인하고 있습니다.');
  await new Promise(resolve=>{
    process.once('SIGINT',resolve);
    process.once('SIGTERM',resolve);
  });
  stopped=true;
  stopConfig();
  stopRequests();
  stopMarket();
  seasonStops.forEach(stop=>stop());
  [retry,credit,market].forEach(timer=>clearTimeout(timer));
}
async function updateOpponentSchedule() {
  const outcome=await db.runTransaction(async tx=>{
    const config=(await tx.get(system)).data();
    if (!config?.seasonId) throw new Error('현재 온라인 시즌을 찾을 수 없습니다.');
    const ref=db.doc('seasons/'+config.seasonId);
    const season=(await tx.get(ref)).data();
    if (season?.format===3) return {season,changed:false};
    if (season?.format!==2 || season.phase!=='regular' || season.closedAt ||
        season.published || season.pending || season.fixtures.length) {
      throw new Error('공식 대진이 확정되기 전인 시즌만 같은 시즌에서 편성 규칙을 바꿀 수 있습니다.');
    }
    const results=await tx.get(ref.collection('results').limit(1));
    if (!results.empty) throw new Error('공식 경기 결과가 있는 시즌입니다.');
    const change={format:3,pairCounts:{},requiredPlayed:0};
    tx.update(ref,change);
    return {season:{...season,...change},changed:true};
  });
  console.log(JSON.stringify({season:outcome.season.id,format:outcome.season.format,changed:outcome.changed,
    firstKickoff:new Date(outcome.season.firstKickoff).toISOString()}));
}

async function backfillLineups() {
  const result=await db.runTransaction(async tx=>{
    const id=(await tx.get(system)).data()?.seasonId || 's1';
    const path=db.doc('seasons/'+id);
    const season=(await tx.get(path)).data();
    if (!season || season.closedAt) throw new Error('라인업을 이월할 활성 시즌이 없습니다.');
    if (season.lineupEffectiveAt) return {id,effectiveAt:season.lineupEffectiveAt,total:Object.keys(season.carriedLineups || {}).length,changed:false};
    const people=(await tx.get(db.collection('clubs').orderBy('createdAt').limit(10))).docs;
    const carriedLineups=await carrySubmissions(tx,people,season.number-1);
    const lineupEffectiveAt=nextOnlineSlot(Date.now()+5000);
    tx.update(path,{carriedLineups,lineupEffectiveAt});
    return {id,effectiveAt:lineupEffectiveAt,total:Object.keys(carriedLineups).length,changed:true};
  });
  console.log(JSON.stringify({...result,effectiveAt:new Date(result.effectiveAt).toISOString()}));
}

async function activateMatchEngine() {
  const outcome=await db.runTransaction(async tx=>{
    const id=(await tx.get(system)).data()?.seasonId;
    if (!id) throw new Error('현재 온라인 시즌을 찾을 수 없습니다.');
    const ref=db.doc('seasons/'+id);
    const season=(await tx.get(ref)).data();
    if (!season || season.closedAt) throw new Error('새 경기 엔진을 적용할 활성 시즌이 없습니다.');
    if ([FORMATION_ENGINE_VERSION,'5'].includes(season.engine)) return {id,ref,changed:false};
    if (!['1','2','3'].includes(season.engine) || season.engineEffectiveAt) throw new Error('현재 시즌의 엔진 전환 이력을 확인해 주세요.');
    tx.update(ref,{engine:FORMATION_ENGINE_VERSION,previousEngine:season.engine,engineEffectiveAt:FieldValue.serverTimestamp()});
    return {id,ref,changed:true};
  });
  const season=(await outcome.ref.get()).data();
  console.log(JSON.stringify({season:outcome.id,engine:season.engine,previousEngine:season.previousEngine,
    changed:outcome.changed,effectiveAt:season.engineEffectiveAt?.toDate().toISOString()}));
}

const expansionPack='euro-2010-11';
const tiersRef=db.doc('system/cardTiers');
function selectedCardSeason() {
  const data=cardSeasons.find(season=>season.season===(args['card-season'] || originalSeason));
  if (!data || data.cards.length!==1960 || cards.size!==allCards.length) {
    throw new Error('카드 시즌 또는 5개 리그 카드 자료를 확인해 주세요.');
  }
  return data;
}
async function stageCardExpansion() {
  const data=selectedCardSeason();
  const current=(await system.get()).data();
  if (!current) throw new Error('기존 리그 설정이 없습니다.');
  await stageSeasonRegistry(db,data);
  const batch=db.batch();
  const known=(await tiersRef.get()).data()?.cards||{};
  const changed=data.cards.filter(c=>known[c.id]!==c.tier);
  if(changed.length)batch.set(tiersRef,{cards:Object.fromEntries(changed.map(c=>[c.id,c.tier]))},{merge:true});
  if (data.season===originalSeason) {
    const seats=await db.collection('invites').get();
    const expanded=data.cards.filter(c=>c.league!=='ENG-PL');
    const existing=await Promise.all(seats.docs.map(seat=>seat.ref.collection('packs').doc(expansionPack).get()));
    existing.filter(snap=>!snap.exists).forEach(snap=>batch.create(snap.ref,{kind:'expansion',cards:packFor(expanded,random)}));
  }
  await batch.commit();
  console.log(JSON.stringify({cards:data.cards.length,cardSeason:data.season,leagueSeason:current.seasonId}));
}

async function activateCardExpansion() {
  const now=Date.now();
  const data=selectedCardSeason();
  const trainingAt=await db.runTransaction(async tx=>{
    const current=(await tx.get(system)).data();
    if (!current?.seasonId) throw new Error('운영 중인 시즌을 찾지 못했습니다.');
    const ready=(await tx.get(tiersRef)).data()?.cards;
    const cardSeasons=[...new Set([originalSeason,...(current.cardSeasons || []),data.season])];
    const deck=availableCards({cardSeasons});
    if (deck.some(c=>ready?.[c.id]!==c.tier)) throw new Error('먼저 카드 자료를 등록하세요.');
    const trainingEffectiveAt=current.trainingEffectiveAt||now;
    const change={cardSeasons,keepers:deck.filter(c=>c.position==='GK').map(c=>c.id)};
    if (data.season===originalSeason) {
      if (current.contractsEnabled===true) throw new Error('현재 운영 계약 설정을 확인하세요.');
      Object.assign(change,{trainingEffectiveAt,expansionPack,contractsEnabled:false});
    }
    tx.update(system,change);
    return {leagueSeason:current.seasonId,cardSeasons};
  });
  console.log(JSON.stringify(trainingAt));
}

async function authorizeCardOperator() {
  if (!args['operator-email']) throw new Error('확인한 운영자 계정의 이메일을 명시하세요.');
  const auth=getAuth(app);
  const user=await auth.getUserByEmail(args['operator-email']);
  if (user.disabled || !user.emailVerified || !user.providerData.some(provider=>provider.providerId==='google.com')) {
    throw new Error('인증된 Google 운영자 계정을 찾지 못했습니다.');
  }
  await auth.setCustomUserClaims(user.uid,{...user.customClaims,touchlineAdmin:true});
  if ((await auth.getUser(user.uid)).customClaims?.touchlineAdmin!==true) throw new Error('운영 권한을 확인하지 못했습니다.');
  console.log('Verified Google operator card grant enabled.');
}

async function configureBrowserSales() {
  const enabled=!argv.includes('--disable');
  await db.runTransaction(async tx=>{
    const config=(await tx.get(system)).data();
    if (!config?.seasonId) throw new Error('운영 시즌을 확인해 주세요.');
    if (enabled) {
      const indexes=config.catalogRelease ? await Promise.all(config.cardSeasons.map(season=>
        tx.get(db.doc('cardRegistries/'+config.catalogRelease+'/seasons/'+season)))) : [await tx.get(db.doc('system/cardTiers'))];
      const tierMap=Object.assign({},...indexes.map(index=>index.get('cards')));
      if (availableCards(config).some(card=>tierMap[card.id]!==(!config.catalogRelease && card.legacyTier || card.tier))) {
        throw new Error('판매 검증에 필요한 서버 카드 등급을 먼저 맞춰 주세요.');
      }
    }
    tx.update(system,{browserSales:enabled});
  });
  console.log(enabled?'브라우저 일괄 판매를 적용했습니다.':'새 일괄 판매를 기존 정산 경로로 돌렸습니다.');
}

try {
  if (command==='init') await init();
  else if(command==='starter-draw')await prepareStarterSquads();
  else if(command==='stage-card-release')await stageCardRelease(db);
  else if(command==='korea-ratings')console.log(await publishKoreaRatings(db,args.mode));
  else if(command==='stage-renewal-prices')console.log({written:await stageRenewalPrices(db)});
  else if(command==='activate-card-release')console.log(await activateCardRelease(db,random));
  else if(command==='reset-opening-squads')console.log(await resetOpeningSquads(db,args.reset,random));
  else if(command==='activate-first-login-packs')console.log(await activateFirstLoginPacks(db,random));
  else if(command==='prepare-outstanding-gifts')console.log('기존 선물 팩 준비:',await prepareOutstandingGiftPacks(db,random));
  else if (command==='start') await startSeason();
  else if (command==='auto-start') await autoStartSeason();
  else if (command==='tick-economy') await tickEconomy(db,(await system.get()).data());
  else if (command==='watch-economy') await watchEconomy();
  else if (command==='browser-match-test' && emulator) await system.update({browserMatchCalculation:!argv.includes('--disable')});
  else if(command==='device-games'){
    if(argv.includes('--pause') || argv.includes('--resume')){
      const config=(await system.get()).data();
      if(!config?.deviceGames)throw Error('기기 정산 전환이 먼저 필요합니다.');
      if(argv.includes('--resume') && config.deviceGamesPaused)await tickEconomy(db,config);
      await system.update({deviceGamesPaused:argv.includes('--pause')});
    }else{
      console.log(await enableDeviceGames(db,tickEconomy));
      await prepareDeviceExchanges((await system.get()).data());
    }
  }
  else if(command==='manager-update') {
    const outcome=await db.runTransaction(async tx=>{
      const conf=(await tx.get(system)).data();
      if(!conf?.deviceGames) throw new Error('기기 정산이 활성화된 리그를 지정해 주세요.');
      const active=(await tx.get(db.doc('seasons/'+conf.seasonId))).data();
      if(!active || active.closedAt) throw new Error('현재 시즌을 다시 확인해 주세요.');
      const first=conf.seasonPrizesFrom||active.number;
      tx.update(system,{matchTraining:true,seasonPrizesFrom:first});
      return {season:active.id,matchTraining:true,seasonPrizesFrom:first};
    });
    console.log(JSON.stringify(outcome));
  }
  else if (command==='browser-sales') await configureBrowserSales();
  else if (command==='browser-upgrades') console.log({browserUpgrades:await configureBrowserUpgrades(db,!argv.includes('--disable'))});
  else if (command==='random-upgrades') console.log(await activateRandomUpgrades(db));
  else if (command==='stepped-upgrades') console.log(await activateRandomUpgrades(db,{stepped:true}));
  else if (command==='ranked-packs') {
    const rankedPacksFrom=await db.runTransaction(async tx=>{
      const settings=(await tx.get(system)).data();
      if(settings?.rankedPacksFrom)return settings.rankedPacksFrom;
      if(!settings?.deviceGames || !settings.seasonId)throw Error('기기 정산이 활성화된 리그를 지정해 주세요.');
      const season=(await tx.get(db.doc('seasons/'+settings.seasonId))).data();
      if(!season?.number)throw Error('현재 시즌을 확인해 주세요.');
      const first=season.number+Number(season.phase!=='regular' || !!season.closedAt || !!season.seeds?.length);
      tx.update(system,{rankedPacksFrom:first});
      return first;
    });
    console.log({rankedPacksFrom});
  }
  else if (command==='match-timing') {
    const matchTimingAt=await db.runTransaction(async tx=>{
      const snapshot=await tx.get(system),settings=snapshot.data();
      if(settings?.matchTimingAt)return settings.matchTimingAt;
      if(!settings?.deviceGames || settings.deviceGamesPaused)throw new Error('기기 경기 정산이 켜진 리그를 지정해 주세요.');
      const kickoff=nextOnlineSlot(snapshot.readTime.toMillis());
      tx.update(system,{matchTimingAt:kickoff});
      return kickoff;
    });
    console.log({matchTimingAt,newMatchKickoff:new Date(matchTimingAt).toISOString()});
  }
  else if (command==='squad-contracts') {
    const squadContractsAt=await db.runTransaction(async tx=>{
      const snapshot=await tx.get(system),settings=snapshot.data();
      if(settings?.squadContractsAt)return settings.squadContractsAt;
      if(!settings?.deviceGames || settings.deviceGamesPaused)throw Error('기기 정산이 켜진 리그를 지정해 주세요.');
      const kickoff=nextOnlineSlot(snapshot.readTime.toMillis());
      tx.update(system,{squadContractsAt:kickoff});
      return kickoff;
    });
    console.log({squadContractsAt,kickoff:new Date(squadContractsAt).toISOString()});
  }
  else if (command==='browser-packs') {
    const config=(await system.get()).data();
    if (!argv.includes('--disable')) {
      await finishPendingPacks(db,config);
    }
    await system.update({browserPacks:!argv.includes('--disable')});
  }
  else if (command==='activate-economy') {
    await db.runTransaction(async tx=>{
      const cfg=(await tx.get(system)).data();
      if (!cfg?.seasonId) throw new Error('먼저 운영 시즌을 초기화해 주세요.');
      if (!cfg.economySeason) tx.update(system,{economySeason:Number(cfg.seasonId.slice(1))+1});
    });
  }
  else if (command==='carry-lineups') await backfillLineups();
  else if (command==='activate-engine') await activateMatchEngine();
  else if (command==='stage-card-expansion') await stageCardExpansion();
  else if (command==='activate-card-expansion') await activateCardExpansion();
  else if (command==='stage-rewards') await stageRewards(db,system,random);
  else if (command==='activate-rewards') await activateRewards(db,system);
  else if (command==='authorize-card-operator') await authorizeCardOperator();
  else if (command==='per-opponent') await updateOpponentSchedule();
  else throw new Error('지원되는 리그 작업을 지정해 주세요.');
} finally {
  await db.terminate();
}
