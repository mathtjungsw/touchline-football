import {packFor,LEGACY_ODDS,ODDS,LIVE_MS,MILESTONES} from '../src/game.js';
import {availableCards} from '../src/catalog.js';
import {QUIZ_CYCLE,QUIZ_TOPICS,quizDay} from '../src/daily-quiz.js';
import {rewardDeckId} from '../src/earned-rewards.js';

const STOCK=128;
const LOW_STOCK=64;
const odds=config=>config.catalogRelease?ODDS:LEGACY_ODDS;
const drawDeck=config=>{
  const deck=availableCards(config);
  return config.catalogRelease?deck:deck.map(card=>card.legacyTier?{...card,tier:card.legacyTier}:card);
};

export async function refillPointPacks(db,config,random,initial=false) {
  const seats=db.collection('invites');
  const snapshot=await (initial ? seats : seats.where('shopRemaining','<=',4)).select('shopRemaining').get();
  const deck=drawDeck(config);
  for (const {ref} of snapshot.docs) {
    await db.runTransaction(async tx=>{
      const seat=(await tx.get(ref)).data();
      const remaining=seat.shopRemaining??0, sold=seat.shopSold??0;
      if (remaining>4) return;
      for (let i=remaining+1;i<=12;i++) {
        tx.create(ref.collection('packs').doc('shop-stock-'+(sold+i)),{kind:'points',cards:packFor(deck,random,'',odds(config))});
      }
      tx.update(ref,{shopRemaining:12,shopSold:sold});
    });
  }
}

export async function refillEarnedPacks(db,system,config,random,force=false) {
  const day=quizDay(Date.now());
  if (!force && (!config.rewardsFrom || config.rewardStockDay===day)) return;
  const deck=drawDeck(config);
  const invites=await db.collection('invites').get();
  for (const invite of invites.docs) {
    await db.runTransaction(async tx=>{
      const seat=(await tx.get(invite.ref)).data();
      const profile=seat.ownerUid ? (await tx.get(db.doc('clubs/'+seat.ownerUid))).data() : null;
      const used=profile?.rewardOpened || 0;
      const through=seat.rewardThrough || 0;
      if (through-used>=LOW_STOCK) return;
      const target=used+STOCK;
      for (let sequence=through+1;sequence<=target;sequence++) {
        tx.create(invite.ref.collection('packs').doc(rewardDeckId(sequence)),{kind:'earned',sequence,cards:packFor(deck,random,'',odds(config))});
      }
      tx.update(invite.ref,{rewardThrough:target});
    });
  }
  await system.update({rewardStockDay:day});
}

export async function stageRewards(db,system,random) {
  const config=(await system.get()).data();
  if (!config?.seasonId) throw new Error('운영 중인 시즌을 찾지 못했습니다.');
  if (!QUIZ_TOPICS.every(topic=>topic.questions.length===QUIZ_CYCLE)) throw new Error('분야별 퀴즈 수를 일치시켜 주세요.');
  const answers=Object.fromEntries(QUIZ_TOPICS.map((topic,index)=>[String(index),topic.questions.map(question=>question[2])]));
  await db.doc('system/dailyQuiz').set({cycle:QUIZ_CYCLE,answers});
  await refillEarnedPacks(db,system,config,random,true);
  console.log('경기와 일일 퀴즈의 보상 팩을 준비했습니다.');
}

export async function activateRewards(db,system) {
  const time=await db.runTransaction(async tx=>{
    const config=(await tx.get(system)).data();
    if (!config?.seasonId) throw new Error('운영 중인 시즌을 찾지 못했습니다.');
    if (config.rewardsFrom) return config.rewardsFrom;
    if (!config.rewardStockDay || !(await tx.get(db.doc('system/dailyQuiz'))).exists) {
      throw new Error('보상 팩과 일일 퀴즈를 먼저 등록해 주세요.');
    }
    const path=db.doc('seasons/'+config.seasonId);
    const [active,records,clubs]=await Promise.all([
      tx.get(path),tx.get(path.collection('results')),tx.get(db.collection('clubs')),
    ]);
    const season=active.data();
    if (!season) throw new Error('운영 중인 시즌을 찾지 못했습니다.');
    const before=Date.now();
    const settled=new Set(records.docs.map(record=>record.id));
    const played=new Map();
    for (const fixture of season.fixtures) {
      if (!fixture.playoff && !fixture.cancelled && settled.has(fixture.id) && fixture.kickoff+LIVE_MS<before) {
        for (const uid of [fixture.home,fixture.away]) played.set(uid,(played.get(uid)||0)+1);
      }
    }
    for (const club of clubs.docs) {
      const data=club.data(), past=new Set(data.pastPacks);
      const milestones=season.format>=2?[4]:MILESTONES;
      for (const count of milestones) {
        const id='g-'+season.id+'-'+count;
        if ((played.get(club.id)||0)>=count && !data.receiptIds.includes(id)) past.add(id);
      }
      if (past.size>data.pastPacks.length) tx.update(club.ref,{pastPacks:[...past]});
    }
    tx.update(system,{rewardsFrom:before});
    return before;
  });
  console.log(JSON.stringify({rewardsFrom:new Date(time).toISOString()}));
}
