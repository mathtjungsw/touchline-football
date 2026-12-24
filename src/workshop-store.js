import {collection,doc,documentId,Timestamp,limit,orderBy,query,serverTimestamp,where} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
const {getDocFromServer,getDocsFromServer,runTransaction}=measured('workshop-store');
import {addGrowthStamp,COACH_NAMES,discountFor,emptyWorkshop,growthAt,matchTrainingStatus,trainingEnds,trainingTarget} from './training.js';
import {readLocal,writeLocal} from './match-sync.js';

export function onlineWorkshop(db,uid,clock,cards,owned,byGames=()=>false,bookSeq=()=>undefined,scope,coachesDisabled=()=>false) {
  const gamesSince=async (owner,session)=>{
    if(!session?.matchTarget || !session.started) return [];
    const start=session.started.toMillis(),target=session.matchTarget,head=bookSeq();
    const key=scope && scope()+'/training/'+owner+'/'+session.slot;
    const saved=key && readLocal(key);
    const prior=saved?.start===start && saved.target===target && Array.isArray(saved.games) ? saved : null;
    const games=prior?.games||[];
    if(games.length>=target || (prior && head!==undefined && head===prior.head))return games;
    const after=games.at(-1)?.kickoff||start;
    const rows=query(collection(db,'matchBooks',owner,'games'),where('kickoff','>',after),orderBy('kickoff'),limit(target-games.length));
    const more=(await getDocsFromServer(rows)).docs.map(row=>{
      const {seq,kickoff,ready}=row.data();return {seq,kickoff,ready};
    });
    const next=games.concat(more);
    if(key)writeLocal(key,{start,target,head,games:next});
    return next;
  };
  const workspace=id=>doc(db,'workshops',id);
  const players=id=>collection(workspace(id),'players');
  const player=(id,card)=>doc(players(id),card);
  const setting=async ()=> (await getDocFromServer(workspace(uid()))).data()||emptyWorkshop();
  // A short-lived cache only for the owner's UI. Official matches always use
  // authoritative, cutoff-filtered training history below.
  const activeLoads=new Map();
  async function profilesFor(owner,details,key){
    const version=details.changedAt?.toMillis?.();
    const identity=JSON.stringify([version,details.slots]),ids=new Set(owned());
    const cached=key && readLocal(key);
    if(version && cached?.identity===identity && Date.now()>=cached.at && Date.now()-cached.at<180000){
      try{
        const prior=JSON.parse(cached.json,(_,v)=>v && Number.isInteger(v.seconds) && Number.isInteger(v.nanoseconds)?
          new Timestamp(v.seconds,v.nanoseconds):v);
        // New, untrained cards need no read. A sold card may have returned
        // through the transfer market, so never reuse a departed profile.
        const added=[...ids].filter(id=>!cached.ids.includes(id));
        const keep=Object.fromEntries(Object.entries(prior).filter(([id])=>ids.has(id)));
        for(let i=0;i<added.length;i+=30){
          const rows=await getDocsFromServer(query(players(owner),where(documentId(),'in',added.slice(i,i+30))));
          for(const row of rows.docs)keep[row.id]=row.data();
        }
        if(uid()===owner)writeLocal(key,{...cached,ids:[...ids],json:JSON.stringify(keep)});
        return keep;
      }catch(error){if(error.code)throw error;}
    }
    const records=(await getDocsFromServer(players(owner))).docs;
    const profiles=Object.fromEntries(records.map(row=>[row.id,row.data()]));
    if(version && key && uid()===owner)writeLocal(key,{at:Date.now(),identity,ids:[...ids],json:JSON.stringify(profiles)});
    return profiles;
  }
  async function progress(details) {
    const owner=uid();
    const games=await Promise.all(details.slots.filter(id=>details.players[id]?.matchTarget).map(async id=>[id,await gamesSince(owner,details.players[id])]));
    return {...details,games:Object.fromEntries(games)};
  }
  return {
    progress,
    async loadWorkshop() {
      const owner=uid(),key=scope && scope()+'/training-profiles';
      const token=key||owner;
      if(activeLoads.has(token))return activeLoads.get(token);
      const task=(async()=>{
        const details=await setting();
        const profiles=await profilesFor(owner,details,key);
        if(uid()!==owner)throw Error('구단이 변경되었습니다.');
        return progress({...details,players:profiles});
      })();
      activeLoads.set(token,task);
      try{return await task;}finally{activeLoads.delete(token);}
    },
    async hireCoach(role) {
      if(coachesDisabled())throw Error('코치 영입이 종료되었습니다.');
      if (!Object.hasOwn(COACH_NAMES,role)) throw new Error('코치 직책을 확인하세요.');
      const path=workspace(uid());
      await runTransaction(db,async tx=>{
        const details=(await tx.get(path)).data()||emptyWorkshop();
        if (!details.coaches.includes(role)) tx.set(path,{...details,coaches:[...details.coaches,role]});
      });
    },
    async startTraining(cardId,skill) {
      const card=cards.get(cardId);
      if (!card || !owned().includes(cardId) || !Object.hasOwn(card.attributes,skill)) {
        throw new Error('보유 선수와 훈련 항목을 확인하세요.');
      }
      const owner=uid();
      const path=workspace(owner), playerPath=player(owner,cardId);
      await runTransaction(db,async tx=>{
        const [staff,previous]=await Promise.all([tx.get(path),tx.get(playerPath)]);
        const details=staff.data()||emptyWorkshop();
        const profile=previous.data(), slot=details.slots.indexOf('');
        if (profile?.started) throw new Error('이미 이 선수가 훈련 중입니다.');
        if (slot<0) throw new Error('동시에 세 명까지 훈련할 수 있습니다.');
        const stamps=profile?.stamps||{};
        const count=Object.keys(stamps[skill]||{}).length;
        if (count>=3 || card.attributes[skill]+count>=20) throw new Error('이 능력치는 성장 상한에 도달했습니다.');
        const slots=[...details.slots];
        slots[slot]=cardId;
        tx.set(path,{...details,slots,changedAt:serverTimestamp()});
        const discount=coachesDisabled()?0:discountFor(details.coaches,card.position);
        const awards=profile?.awardCounts ? {awardCounts:profile.awardCounts} : {};
        const matches=byGames() ? {matchTarget:trainingTarget(profile,skill,discount)} : {};
        tx.set(playerPath,{started:serverTimestamp(),slot,skill,discount,stamps,...awards,...matches});
      });
    },
    async claimTraining(cardId) {
      const owner=uid();
      const path=workspace(owner), playerPath=player(owner,cardId);
      const session=(await getDocFromServer(playerPath)).data();
      if(!session?.started) return;
      const games=await gamesSince(owner,session);
      await runTransaction(db,async tx=>{
        const [staff,previous]=await Promise.all([tx.get(path),tx.get(playerPath)]);
        const details=staff.data(), profile=previous.data();
        if (!profile?.started) return;
        if (!profile.started.isEqual(session.started)) throw new Error('훈련이 바뀌었습니다. 정보를 다시 확인해 주세요.');
        const status=profile.matchTarget ? matchTrainingStatus(profile,games,clock()) : {ready:clock()>=trainingEnds(profile)};
        if (!status.ready) throw new Error('훈련이 아직 끝나지 않았습니다.');
        const {slot,skill}=profile;
        const slots=[...details.slots];
        slots[slot]='';
        tx.set(path,{...details,slots,changedAt:serverTimestamp()});
        tx.update(playerPath,{started:null,stamps:addGrowthStamp(profile,skill,serverTimestamp()),
          ...(profile.matchTarget ? {gameProof:status.first} : {})});
      }).catch(async error=>{
        if(error.code!=='permission-denied') throw error;
        const latest=(await getDocFromServer(playerPath)).data();
        const priorCount=Object.keys(session.stamps[session.skill]||{}).length;
        if(!latest || latest.started || Object.keys(latest.stamps[session.skill]||{}).length<=priorCount) throw error;
      });
    },
    async cancelTraining(cardId,started) {
      const owner=uid();
      const path=workspace(owner), playerPath=player(owner,cardId);
      const initial=(await getDocFromServer(playerPath)).data();
      const games=await gamesSince(owner,initial);
      const verify=profile=>{
        if (!profile?.started) return false;
        if (profile.started.toMillis()!==started) throw new Error('훈련이 바뀌었습니다. 훈련 정보를 다시 확인해 주세요.');
        if (profile.matchTarget ? matchTrainingStatus(profile,games,clock()).ready : clock()>=trainingEnds(profile)) throw new Error('훈련이 완료됐습니다. 향상 받기를 눌러 주세요.');
        return true;
      };
      return runTransaction(db,async tx=>{
        const [staff,previous]=await Promise.all([tx.get(path),tx.get(playerPath)]);
        const details=staff.data(), profile=previous.data();
        if (!verify(profile)) return false;
        if (details?.slots[profile.slot]!==cardId) throw new Error('훈련 자리를 확인하지 못했습니다.');
        const slots=[...details.slots];
        slots[profile.slot]='';
        tx.update(path,{slots,changedAt:serverTimestamp()});
        tx.update(playerPath,{started:null});
        return true;
      }).catch(async error=>{
        if (error.code!=='permission-denied') throw error;
        const latest=(await getDocFromServer(playerPath)).data();
        if (!verify(latest)) return false;
        throw error;
      });
    },
    async matchGrowth(id,lineup,cutoff,includeRetired=false) {
      const [snapshot,departures]=await Promise.all([
        getDocsFromServer(query(players(id),where(documentId(),'in',lineup.ids))),
        includeRetired ? getDocsFromServer(query(collection(db,'matchBooks',id,'departures'),where('at','>=',Timestamp.fromMillis(cutoff)),orderBy('at','desc'))) : null
      ]);
      const profiles=new Map(snapshot.docs.map(row=>[row.id,row.data()]));
      for(const doc of departures?.docs||[]){
        const value=doc.data();
        if(lineup.ids.includes(value.card))profiles.set(value.card,value);
      }
      return Object.fromEntries([...profiles].flatMap(([id,profile])=>{
        const boosts=growthAt(completedHistory(profile),cutoff);
        return Object.keys(boosts).length?[[id,boosts]]:[];
      }));
    },
  };
}

export function completedHistory(profile) {
  return Object.fromEntries(Object.entries(profile?.stamps||{}).map(([skill,times])=>[skill,Object.values(times)]));
}
