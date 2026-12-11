import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {packFor,LEGACY_ODDS,ODDS,LIVE_MS,MILESTONES} from '../src/game.js';
import {availableCards} from '../src/catalog.js';
import {QUIZ_CYCLE,QUIZ_TOPICS,quizDay} from '../src/daily-quiz.js';
import {rewardDeckId} from '../src/earned-rewards.js';

const STOCK=12;
const LOW_STOCK=4;
const LEGACY_GIFT_VERSION='cards-2017-18';
const odds=config=>config.catalogRelease?ODDS:LEGACY_ODDS;
const drawDeck=config=>{
  const deck=availableCards(config);
  return config.catalogRelease?deck:deck.map(card=>card.legacyTier?{...card,tier:card.legacyTier}:card);
};

export async function refillPointPacks(db,config,random,initial=false) {
  const seats=db.collection('invites');
  const snapshot=await (initial ? seats.where('ownerUid','!=','') : seats.where('shopRemaining','<=',4)).select('shopRemaining','ownerUid').get();
  const deck=drawDeck(config);
  for (const {ref} of snapshot.docs.filter(s=>s.get('ownerUid'))) {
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
  if (!force && !config.rewardsFrom) return;
  const sweep=force || config.rewardStockDay!==day;
  const clubs=db.collection('clubs');
  const profiles=await (sweep?clubs:clubs.where('rewardStockLow','==',true)).select('invite').get();
  let deck;
  for(const profile of profiles.docs){
    const ref=db.doc('invites/'+profile.get('invite'));
    await db.runTransaction(async tx=>{
      const [club,seat]=await Promise.all([tx.get(profile.ref),tx.get(ref)]);
      if(!club.exists || seat.get('ownerUid')!==profile.id)return;
      const used=club.get('rewardOpened')||0,through=seat.get('rewardThrough')||0;
      const target=through-used<=LOW_STOCK?used+STOCK:through;
      for(let sequence=through+1;sequence<=target;sequence++){
        deck??=drawDeck(config);
        tx.create(ref.collection('packs').doc(rewardDeckId(sequence)),{kind:'earned',sequence,cards:packFor(deck,random,'',odds(config))});
      }
      if(target!==through)tx.update(ref,{rewardThrough:target});
      if(club.get('earnedThrough')!==target || club.get('rewardStockLow')!==false)
        tx.update(profile.ref,{rewardStockLow:false,earnedThrough:target});
    });
  }
  if(config.rewardStockDay!==day)await system.update({rewardStockDay:day});
}

async function legacyGiftDraw(random){
  const recipe=JSON.parse(gunzipSync(await readFile(new URL('../data/gift-pool-cards-2017-18.json.gz',import.meta.url))));
  const deck=Object.entries(recipe.tiers).flatMap(([tier,ids])=>ids.map(id=>({tier,id})));
  return ()=>packFor(deck,random,'',recipe.odds);
}

function writeGiftStock(tx,ref,cursor,through,draw){
  for(let i=cursor.through+1;i<=through;i++){
    tx.create(ref.collection('packs').doc(String(i)),{cards:draw()});
  }
  tx.set(ref,{...cursor,through,refill:false});
}

export async function refillGiftStock(db,config,random){
  const requests=await db.collectionGroup('giftStock').where('refill','==',true).limit(32).get();
  let draw;
  for(const request of requests.docs){
    if(request.id!==LEGACY_GIFT_VERSION)continue;
    draw??=await legacyGiftDraw(random);
    await db.runTransaction(async tx=>{
      const cursor=(await tx.get(request.ref)).data();
      if(!cursor?.refill)return;
      const through=Math.max(cursor.through,cursor.used+STOCK);
      writeGiftStock(tx,request.ref,cursor,through,draw);
    });
  }
}

export async function prepareOutstandingGiftPacks(db,random){
  const draw=await legacyGiftDraw(random);
  const clubs=await db.collection('clubs').select().get();
  let added=0;
  for(const {ref:club} of clubs.docs){
    const stock=club.collection('giftStock').doc(LEGACY_GIFT_VERSION);
    const gifts=club.collection('gifts').where('remaining','>',0).select('stockVersion','remaining','pending');
    let prepared;
    do{
      prepared=await db.runTransaction(async tx=>{
        const [list,previous]=await Promise.all([tx.get(gifts),tx.get(stock)]);
        const cursor=previous.data()??{used:0,pendingJob:'',through:0,refill:false};
        const unreserved=list.docs.reduce((count,gift)=>{
          if(gift.get('stockVersion')!==LEGACY_GIFT_VERSION)return count;
          // A pending pack already has a sealed card draw and occupies one used slot.
          return count+gift.get('remaining')-(gift.id===cursor.pendingJob && gift.get('pending') ? 1:0);
        },0);
        const missing=cursor.used+unreserved-cursor.through;
        if(missing<=0)return 0;
        const prepared=Math.min(400,missing);
        writeGiftStock(tx,stock,cursor,cursor.through+prepared,draw);
        return prepared;
      });
      added+=prepared;
    }while(prepared===400);
  }
  return added;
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
