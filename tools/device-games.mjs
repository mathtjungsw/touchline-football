import {allCards} from '../src/catalog.js';
import {FieldValue} from 'firebase-admin/firestore';
import {blankWallet,matchPoints,walletEntry} from '../src/economy.js';
import {applyRecordedWear,expiryCandidates,expireCards,EXPIRY_CHUNK} from '../src/squad-contracts.js';
import {dataset} from '../src/catalog.js';

const cards=new Map(allCards.map(card=>[card.id,card]));

export function versionFor(tx,db,uid,owned,wallet) {
  const root=db.collection('matchBooks').doc(uid),version=root.collection('versions').doc();
  tx.set(root.collection('source').doc('current'),{version:version.id,at:FieldValue.serverTimestamp()});
  tx.set(version,{owned,players:wallet?.players||{},
    seq:wallet?.gameSeq||0,at:FieldValue.serverTimestamp()});
}

// Admin economy jobs use the same sequential receipts as the owning browser.
export async function catchUpWallet(db,uid,now) {
  const root=db.doc('matchBooks/'+uid),wallet=db.doc('wallets/'+uid);
  for(;;){
    const done=await db.runTransaction(async tx=>{
      const [head,snap]=await Promise.all([tx.get(root),tx.get(wallet)]);
      const w=snap.data()||blankWallet(),seq=(w.paidGameSeq||0)+1;
      if(seq>(head.data()?.seq||0))return true;
      const row=(await tx.get(root.collection('games').doc(String(seq)))).data();
      if(!row)return true;
      const clubRef=db.doc('clubs/'+uid);
      const club=row.contractIds?(await tx.get(clubRef)).data():null;
      if((w.gameSeq||0)<seq){
        applyRecordedWear(w,row,club?new Set(club.owned):undefined);
        delete w.contractWork;
        w.gameSeq=seq;
      }
      if(row.ready>now){if(snap.data()?.gameSeq!==w.gameSeq)tx.set(wallet,w);return true;}
      const keys=expiryCandidates(w,row).filter(key=>club?.owned.includes(key)).slice(0,EXPIRY_CHUNK);
      if(keys.length){
        const workshop=db.doc('workshops/'+uid);
        const [staff,...training]=await tx.getAll(workshop,...keys.map(key=>workshop.collection('players').doc(key)));
        const sale=expireCards(w,club,keys,cards,row,now);
        for(const player of training)if(player.exists){
          const stamps=player.data().stamps||{};
          if(Object.keys(stamps).length)tx.create(root.collection('departures').doc(sale.id+'-'+player.id),{card:player.id,at:FieldValue.serverTimestamp(),stamps});
          tx.delete(player.ref);
        }
        if(staff.data()?.slots.some(id=>keys.includes(id)))tx.update(workshop,{slots:staff.data().slots.map(id=>keys.includes(id)?'':id)});
        tx.update(clubRef,{owned:club.owned,favorites:club.favorites||[],lastContractSale:sale.id});
        tx.set(wallet,w);
        tx.create(wallet.collection('ledger').doc(sale.id),{...sale,committed:FieldValue.serverTimestamp()});
        versionFor(tx,db,uid,club.owned,w);
        return false;
      }
      const m=(await tx.get(db.doc('seasons/'+row.sid+'/results/'+row.mid))).data();
      const entry=walletEntry(w,row.sid+'-'+row.mid,now,'match','경기 보상',matchPoints(m,uid));
      w.paidGameSeq=seq;w.ledger=w.ledger.slice(0,20);tx.set(wallet,w);tx.create(wallet.collection('ledger').doc(entry.id),entry);
      return seq===head.data().seq;
    });
    if(done)return;
  }
}

export async function enableDeviceGames(db,tick){
  const cfg=db.doc('system/league'),config=(await cfg.get()).data();
  if(config.deviceGames)return {enabled:true,already:true};
  const season=db.doc('seasons/'+config.seasonId);
  const roster=db.doc('system/roster');
  const start=(await season.get()).data(),seen=Date.now();
  if(start.engine!=='5'||start.closedAt)throw Error('활성 시즌 엔진을 확인하세요.');
  const due=start.fixtures.filter(f=>!f.cancelled && f.kickoff<=seen);
  for(const game of due){
    const job=season.collection('economyQueue').doc(game.id),result=season.collection('results').doc(game.id);
    await db.runTransaction(async tx=>{
      const [j,r]=await Promise.all([tx.get(job),tx.get(result)]);
      if(!r.exists && !j.exists)tx.create(job,{uid:'migration',at:FieldValue.serverTimestamp()});
    });
  }
  await tick(db,config);
  return db.runTransaction(async tx=>{
    const [system,active,registered]=await Promise.all([tx.get(cfg),tx.get(season),tx.get(roster)]);
    if(system.data().deviceGames)return {enabled:true,already:true};
    if(system.data().seasonId!==season.id)throw Error('시즌이 전환됐습니다. 다시 실행하세요.');
    const remaining=active.data().fixtures.filter(f=>!f.cancelled && f.kickoff<=Date.now());
    const completed=await Promise.all(remaining.map(f=>tx.get(season.collection('results').doc(f.id))));
    if(completed.some(s=>!s.exists))throw Error('전환 전 대진을 먼저 확정해야 합니다.');
    const people=Object.keys(registered.data()?.members||{});
    const teams=await Promise.all(people.map(async uid=>{
      const [club,wallet]=await Promise.all([tx.get(db.doc('clubs/'+uid)),tx.get(db.doc('wallets/'+uid))]);
      return {uid,club:club.data(),wallet:wallet.data()};
    }));
    const members={...registered.data()?.members};
    for(const {uid,club,wallet} of teams){
      versionFor(tx,db,uid,club.owned,wallet);
      if(club.nextName || club.nextOwner)members[uid]={...members[uid],effectiveSeason:active.data().number+1,nextName:club.nextName||club.name,nextOwner:club.nextOwner||club.owner};
    }
    tx.update(roster,{members});
    tx.update(cfg,{deviceGames:true,deviceFirstSeason:active.data().number,deviceCutover:FieldValue.serverTimestamp()});
    return {enabled:true,season:season.id,clubs:teams.length,previousResults:completed.length};
  });
}
