import {FieldValue} from 'firebase-admin/firestore';
import {availableCards,cardSeasons,catalogRelease,expandedCardSeasons} from '../src/catalog.js';
import {packFor,POSITIONS} from '../src/game.js';
import {drawStarterSquad} from '../src/starter-squad.js';

const registry=db=>db.collection('cardRegistries').doc(catalogRelease);
const system=db=>db.doc('system/league');

export async function stageCardRelease(db) {
  const release=registry(db);
  for(const data of cardSeasons){
    const index=release.collection('seasons').doc(data.season);
    if((await index.get()).exists)continue;
    if(data.season>'2012-13'){
      for(let offset=0;offset<data.cards.length;offset+=350){
        const batch=db.batch();
        for(const card of data.cards.slice(offset,offset+350)){
          batch.set(db.doc('catalog/'+card.id),{tier:card.tier,position:card.position,attributes:card.attributes});
        }
        await batch.commit();
      }
    }
    await index.set({cards:Object.fromEntries(data.cards.map(card=>[card.id,card.tier]))});
    console.log(data.season, data.cards.length);
  }
  await release.set({seasons:expandedCardSeasons,cards:cardSeasons.reduce((n,s)=>n+s.cards.length,0)},{merge:true});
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
