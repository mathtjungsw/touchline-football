import {createHash} from 'node:crypto';
import {FieldValue} from 'firebase-admin/firestore';
import {availableCards,cardSeasons,catalogRelease,expandedCardSeasons} from '../src/catalog.js';
import {packFor,POSITIONS} from '../src/game.js';
import {drawStarterSquad} from '../src/starter-squad.js';

const registry=db=>db.collection('cardRegistries').doc(catalogRelease);
const system=db=>db.doc('system/league');

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function catalogBuckets(data){
  const groups=new Map();
  for(const {id,tier,position,attributes} of [...data.cards].sort((a,b)=>a.id.localeCompare(b.id,'en'))){
    const key=id.slice(-1);
    if(!groups.has(key))groups.set(key,{});
    groups.get(key)[id]={tier,position,attributes};
  }
  return [...groups].map(([key,cards])=>{
    if(Buffer.byteLength(JSON.stringify(cards))>700000)throw Error('선수 검증 묶음 크기를 확인해 주세요.');
    return {key,cards,hash:digest(cards)};
  });
}
export async function stageSeasonRegistry(db,data){
  const index=registry(db).collection('seasons').doc(data.season);
  const groups=catalogBuckets(data);
  const buckets=Object.fromEntries(groups.map(g=>[g.key,g.hash]));
  const hash=digest(buckets);
  const initialHash=(await index.get()).get('hash');
  if(initialHash===hash)return 0;
  const paths=groups.map(g=>index.collection('blocks').doc(g.hash));
  const found=await db.getAll(...paths,{fieldMask:['hash']});
  if(found.some((doc,i)=>doc.exists && doc.get('hash')!==groups[i].hash))throw Error('선수 묶음 검증값이 일치하지 않습니다.');
  const missing=groups.filter((g,i)=>!found[i].exists);
  console.log(data.season+' · 준비할 묶음 '+missing.length+' / '+groups.length);
  let writes=0;
  for(const group of missing){
    try{await index.collection('blocks').doc(group.hash).create({cards:group.cards,hash:group.hash});writes++;}
    catch(error){if(error.code!==6 && error.code!=='already-exists')throw error;}
  }
  // Keep the small tier index available to older, already issued packs.
  const cards=Object.fromEntries(data.cards.map(c=>[c.id,c.tier]));
  return writes+await db.runTransaction(async tx=>{
    const current=(await tx.get(index)).get('hash');
    if(current===hash)return 0;
    if(current!==initialHash)throw Error('다른 등록 작업이 같은 시즌을 수정했습니다. 최신 자료로 다시 실행해 주세요.');
    tx.set(index,{hash,buckets,cards,count:data.cards.length});return 1;
  });
}
export async function stageCardRelease(db) {
  let writes=0;
  for(const data of cardSeasons)writes+=await stageSeasonRegistry(db,data);
  const release=registry(db),count=cardSeasons.reduce((n,s)=>n+s.cards.length,0);
  writes+=await db.runTransaction(async tx=>{
    const prior=(await tx.get(release)).data();
    if(prior?.format===2 && prior.cards===count && JSON.stringify(prior.seasons)===JSON.stringify(expandedCardSeasons))return 0;
    tx.set(release,{seasons:expandedCardSeasons,cards:count,format:2},{merge:true});return 1;
  });
  console.log('선수 등록 완료 · 저장 '+writes+'건');
  return writes;
}

export async function activateCardRelease(db,random) {
  const release=registry(db), settings=system(db);
  const config=(await settings.get()).data();
  if(config.catalogRelease===catalogRelease)return {alreadyActive:true};
  if(!config.packsPaused)throw Error('운영자가 카드팩을 일시 중지한 상태에서 재고를 이관해 주세요.');
  const ready=(await release.get()).data();
  const deck=availableCards({cardSeasons:expandedCardSeasons});
  if(ready?.cards!==deck.length)throw Error('새 선수 검증 자료를 먼저 준비해 주세요.');
  const tiers=new Map(deck.map(card=>[card.id,card.tier]));
  for(const group of ['',...POSITIONS]){
    for(const tier of ['S','A','B','C'])if(!deck.some(card=>card.tier===tier && (!group || card.position===group))){
      throw Error('추첨 후보가 없습니다. '+group+tier);
    }
  }
  await settings.update({catalogMaintenance:true});
  let restocked=0;
  const seats=await db.collection('invites').select().get();
  for(const seat of seats.docs){
    restocked+=await db.runTransaction(async tx=>{
      const current=(await tx.get(seat.ref)).data();
      if(current.catalogStock===catalogRelease)return 0;
      const profile=current.ownerUid ? (await tx.get(db.doc('clubs/'+current.ownerUid))).data() : null;
      const pending=profile?.pendingPack, used=new Set([...(profile?.receiptIds||[]),...(profile?.pastPacks||[])]);
      const opened=profile?.rewardOpened||0, sold=current.shopSold||0;
      const packs=await tx.get(seat.ref.collection('packs').where('kind','in',['position','earned','points','reward','first-login']));
      let count=0;
      for(const pack of packs.docs){
        if(pack.id===pending || used.has(pack.id))continue;
        const {kind,position,sequence}=pack.data();
        if(kind==='earned' && sequence<=opened)continue;
        if(kind==='points' && (!/^shop-stock-\d+$/.test(pack.id) || Number(pack.id.slice(11))<=sold))continue;
        tx.update(pack.ref,{cards:packFor(deck,random,position||'')});
        count++;
      }
      const invite={catalogStock:catalogRelease};
      if(!current.ownerUid && (!current.startingIds || current.startingIds.some(id=>tiers.get(id)!=='C'))){
        invite.startingIds=drawStarterSquad(deck,random);
      }
      tx.update(seat.ref,invite);
      return count;
    });
  }
  await db.runTransaction(async tx=>{
    const current=(await tx.get(settings)).data();
    if(current.catalogRelease===catalogRelease)return;
    if(!current.packsPaused)throw Error('이관 중 카드팩 운영 상태가 바뀌었습니다.');
    const season=db.doc('seasons/'+current.seasonId);
    await tx.get(season);
    const cardChangeAt=Date.now();
    tx.update(season,{cardChangeAt});
    tx.update(settings,{catalogRelease,catalogMaintenance:FieldValue.delete(),cardSeasons:expandedCardSeasons,
      keepers:deck.filter(card=>card.position==='GK').map(card=>card.id)});
  });
  return {cards:deck.length,restocked};
}
