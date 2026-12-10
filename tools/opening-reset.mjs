import {FieldValue} from 'firebase-admin/firestore';
import {availableCards,catalogRelease} from '../src/catalog.js';
import {defaultLineup,packFor} from '../src/game.js';
import {drawStarterSquad} from '../src/starter-squad.js';
import {versionFor} from './device-games.mjs';

export function resetOpeningSquads(db,resetId,random) {
  if(!/^[a-z0-9-]{3,50}$/.test(resetId||''))throw Error('초기화 작업 ID를 --reset으로 지정해 주세요.');
  const system=db.doc('system/league'), roster=db.doc('system/roster');
  const operation=db.doc('operations/opening-reset-'+resetId);
  return db.runTransaction(async tx=>{
    const [current,done]=await tx.getAll(system,operation);
    if(done.exists)return done.data().summary;
    const config=current.data();
    if(!config?.packsPaused || config.catalogRelease!==catalogRelease || config.seasonId!=='s1'){
      throw Error('카드팩이 중지된 새 서버의 시즌 1에서 실행해 주세요.');
    }
    const season=db.doc('seasons/'+config.seasonId);
    const [opening,registered]=await tx.getAll(season,roster);
    if(opening.get('closedAt') || opening.get('published')!==0 || opening.get('fixtures')?.length!==0 ||
      !(opening.get('openingDrawAt')>Date.now())){
      throw Error('개막 대진이 확정되기 전에만 시작 선수단을 초기화할 수 있습니다.');
    }
    const [clubs,seats,...adminHistory]=await Promise.all([
      'clubs','invites','cardGrants','cardGrantJobs','cardGrantNotices','cardGrantNoticeReads','contractRenewals',
    ].map(path=>tx.get(db.collection(path))));
    const members={...registered.get('members')};
    const invites=new Map(seats.docs.map(row=>[row.id,row]));
    if(clubs.size>8 || Object.keys(members).length!==clubs.size ||
      clubs.docs.some(c=>!members[c.id] || invites.get(c.get('invite'))?.get('ownerUid')!==c.id)){
      throw Error('참가 구단과 등록 정보가 일치하는지 확인해 주세요.');
    }
    const deck=availableCards(config), cards=new Map(deck.map(card=>[card.id,card]));
    const remove=new Map(adminHistory.flatMap(rows=>rows.docs.map(row=>[row.ref.path,row.ref])));
    const prepare=[];
    let ownedCards=0, openedPacks=0, unopenedPacks=0;
    const mark=ref=>remove.set(ref.path,ref);
    for(const seat of seats.docs){
      mark(seat.ref.collection('packs').doc('welcome'));
      if(config.expansionPack)mark(seat.ref.collection('packs').doc(config.expansionPack));
    }
    const states=await Promise.all(clubs.docs.map(async club=>{
      const uid=club.id, book=db.doc('matchBooks/'+uid), wallet=db.doc('wallets/'+uid),
        workshop=db.doc('workshops/'+uid), request=db.doc('economyRequests/'+uid);
      const entries=season.collection('lineups').doc(uid).collection('entries');
      const [roots,histories,gifts]=await Promise.all([
        tx.getAll(book,wallet,workshop,request),
        Promise.all([entries,book.collection('versions'),book.collection('departures'),book.collection('games'),
          wallet.collection('ledger'),workshop.collection('players'),db.collection('awardClaims/'+uid+'/cards')].map(col=>tx.get(col))),
        tx.get(club.ref.collection('gifts')),
      ]);
      if(histories[3].size || (roots[0].get('seq')||0)>0)throw Error('이미 열린 경기 기록이 있습니다.');
      const giftPacks=await Promise.all(gifts.docs.map(gift=>tx.get(gift.ref.collection('packs'))));
      return {club,entries,roots,histories,gifts,giftPacks};
    }));
    for(const {club,roots,histories,gifts,giftPacks} of states){
      const {owned,receiptIds=[],pastPacks=[],quizEarned=[],rewardOpened=0,pendingPack='',pendingReward=''}=club.data();
      const used=new Set(receiptIds);
      ownedCards+=owned.length;
      openedPacks+=receiptIds.length+gifts.docs.reduce((n,gift)=>n+(gift.get('opened')||0),0);
      const outstanding=new Set([...pastPacks,...quizEarned,pendingReward||pendingPack].filter(id=>id&&!used.has(id)));
      unopenedPacks+=outstanding.size+gifts.docs.reduce((n,gift)=>n+(gift.get('remaining')||0),0);
      for(const group of [...histories,gifts,...giftPacks])for(const row of group.docs)mark(row.ref);
      for(const root of roots)if(root.exists)mark(root.ref);

      const invite=invites.get(club.get('invite'));
      const packs=invite.ref.collection('packs');
      // Prepare new contents for pack slots that a club previously opened or revealed.
      const exposedEarned=Math.max(rewardOpened,/^earned-\d+$/.test(pendingPack)?Number(pendingPack.slice(7)):0);
      for(let i=1;i<=exposedEarned;i++)prepare.push([packs.doc('earned-'+i),{kind:'earned',sequence:i,cards:packFor(deck,random)}]);
      for(const id of new Set([...receiptIds,...outstanding,pendingPack])){
        const position=new RegExp('^p-'+config.seasonId+'-(GK|DF|MF|FW)-[0-9]+$').exec(id)?.[1];
        if(position)prepare.push([packs.doc(id),{kind:'position',seasonId:config.seasonId,position,cards:packFor(deck,random,position)}]);
        if(config.firstLoginPackIds?.includes(id))prepare.push([packs.doc(id),{kind:'first-login',cards:packFor(deck,random)}]);
        if(/^shop-(?:stock-\d+|[a-f0-9-]{36})$/.test(id))mark(packs.doc(id));
      }
      const remaining=invite.get('shopRemaining')||0, sold=invite.get('shopSold')||0;
      for(let i=remaining+1;i<=12;i++)prepare.push([packs.doc('shop-stock-'+(sold+i)),{kind:'points',cards:packFor(deck,random)}]);
    }
    if(remove.size+prepare.length+states.length*5+3>500)throw Error('초기화할 기록이 한 번에 처리할 수 있는 범위를 넘었습니다.');
    for(const ref of remove.values())tx.delete(ref);
    for(const [ref,value] of prepare)tx.set(ref,value);
    for(const {club,entries} of states){
      const uid=club.id;
      const startingIds=drawStarterSquad(deck,random), lineup=defaultLineup(startingIds,cards);
      const {name,owner,nextName='',nextOwner='',invite,createdAt}=club.data();
      const entry=entries.doc();
      tx.create(entry,{lineup,at:FieldValue.serverTimestamp()});
      tx.set(club.ref,{name,owner,nextName,nextOwner,invite,createdAt,startingIds,owned:startingIds,
        tickets:0,receiptIds:[],pastPacks:[],pendingPack:'',squadResetId:resetId,
        lineupHead:{season:config.seasonId,entry:entry.id,ids:lineup.ids}});
      tx.update(invites.get(invite).ref,{startingIds,shopRemaining:12});
      members[uid]={...members[uid],startingIds};
      versionFor(tx,db,uid,startingIds,null);
    }
    const summary={clubs:clubs.size,ownedCards,openedPacks,unopenedPacks};
    tx.set(roster,{members});
    tx.update(system,{packsPaused:false,signupPacks:false,trainingCoachesDisabled:true,rewardsFrom:Date.now()});
    tx.create(operation,{at:FieldValue.serverTimestamp(),summary});
    return summary;
  });
}
