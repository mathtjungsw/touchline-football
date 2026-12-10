import {collection,doc,documentId,Timestamp,orderBy,getDocFromServer,getDocsFromServer,query,runTransaction,serverTimestamp,where} from 'firebase/firestore';
import {COACH_NAMES,discountFor,emptyWorkshop,growthAt,trainingEnds} from './training.js';

export function onlineWorkshop(db,uid,clock,cards,owned) {
  const workspace=id=>doc(db,'workshops',id);
  const players=id=>collection(workspace(id),'players');
  const player=(id,card)=>doc(players(id),card);
  const setting=async ()=> (await getDocFromServer(workspace(uid()))).data()||emptyWorkshop();
  const recent=async ()=>(await getDocsFromServer(players(uid()))).docs;
  return {
    async loadWorkshop() {
      const [details,records]=await Promise.all([setting(),recent()]);
      return {...details,players:Object.fromEntries(records.map(row=>[row.id,row.data()]))};
    },
    async hireCoach(role) {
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
        tx.set(path,{...details,slots});
        tx.set(playerPath,{started:serverTimestamp(),slot,skill,discount:discountFor(details.coaches,card.position),stamps});
      });
    },
    async claimTraining(cardId) {
      const owner=uid();
      const path=workspace(owner), playerPath=player(owner,cardId);
      await runTransaction(db,async tx=>{
        const [staff,previous]=await Promise.all([tx.get(path),tx.get(playerPath)]);
        const details=staff.data(), profile=previous.data();
        if (!profile?.started) return;
        if (clock()<trainingEnds(profile)) throw new Error('훈련이 아직 끝나지 않았습니다.');
        const {slot,skill,stamps}=profile;
        const stampField=['first','second','third'][Object.keys(stamps[skill]||{}).length];
        const slots=[...details.slots];
        slots[slot]='';
        tx.set(path,{...details,slots});
        tx.set(playerPath,{...profile,started:null,
          stamps:{...stamps,[skill]:{...stamps[skill],[stampField]:serverTimestamp()}}});
      }).catch(async error=>{
        // A simultaneous claimant can commit before the second request reaches the rules.
        if (error.code!=='permission-denied') throw error;
        const latest=(await getDocFromServer(playerPath)).data();
        if (!latest || latest.started || !Object.keys(latest.stamps||{}).length) throw error;
      });
    },
    async cancelTraining(cardId,started) {
      const owner=uid();
      const path=workspace(owner), playerPath=player(owner,cardId);
      const verify=profile=>{
        if (!profile?.started) return false;
        if (profile.started.toMillis()!==started) throw new Error('훈련이 바뀌었습니다. 훈련 정보를 다시 확인해 주세요.');
        if (clock()>=trainingEnds(profile)) throw new Error('훈련이 완료됐습니다. 향상 받기를 눌러 주세요.');
        return true;
      };
      return runTransaction(db,async tx=>{
        const [staff,previous]=await Promise.all([tx.get(path),tx.get(playerPath)]);
        const details=staff.data(), profile=previous.data();
        if (!verify(profile)) return false;
        if (details?.slots[profile.slot]!==cardId) throw new Error('훈련 자리를 확인하지 못했습니다.');
        const slots=[...details.slots];
        slots[profile.slot]='';
        tx.update(path,{slots});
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
