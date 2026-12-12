import {availableCards} from '../src/catalog.js';
import {packFor} from '../src/game.js';

export const firstLoginPackIds=Array.from({length:5},(_,index)=>'first-login-'+(index+1));

export function prepareFirstLoginPacks(tx,seat,deck,random,choice=false) {
  if(choice)for(const position of ['GK','DF','MF','FW']){
    tx.create(seat.collection('packs').doc('welcome-pick-'+position),{kind:'first-choice',cards:packFor(deck,random,position)});
  }
  for(const id of choice?firstLoginPackIds.slice(0,4):firstLoginPackIds){
    tx.create(seat.collection('packs').doc(id),{kind:'first-login',cards:packFor(deck,random)});
  }
}

export function activateFirstLoginPacks(db,random) {
  const system=db.doc('system/league');
  return db.runTransaction(async tx=>{
    const [settings,seats]=await Promise.all([tx.get(system),tx.get(db.collection('invites').select('ownerUid'))]);
    const config=settings.data();
    if(!config?.catalogRelease || seats.empty)throw Error('선수 카드와 참가 자리를 먼저 준비해 주세요.');
    const existing=seats.docs.filter(seat=>seat.get('ownerUid')).length;
    if(config.firstLoginPackIds?.length)return {existing,alreadyActive:true};
    const deck=availableCards(config);
    for(const seat of seats.docs)prepareFirstLoginPacks(tx,seat.ref,deck,random);
    tx.update(system,{firstLoginPackIds});
    return {existing,packsPerClub:firstLoginPackIds.length};
  });
}
