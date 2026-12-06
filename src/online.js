import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence, connectAuthEmulator, getAuth, GoogleAuthProvider, onAuthStateChanged,
  setPersistence, signInAnonymously, signInWithPopup, signOut,
} from 'firebase/auth';
import {
  addDoc, collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer,
  getFirestore, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc,
  Timestamp, updateDoc, where,
} from 'firebase/firestore';
import { applyPack, simulateMatch, validateLineup } from './game.js';
import { emulatorProject, firebaseConfig } from './firebase-settings.js';

const ACK_LIMIT = 12_000;
const LEASE_MS = 24_000;
const TIME_VALID_MS = 600_000;
const page = globalThis.location;
const search = new URLSearchParams(page?.search);
const isLocalHost = ['localhost','127.0.0.1'].includes(page?.hostname);
const emulator = isLocalHost && search.get('online')==='emulator';
const practice = !page || page.protocol==='file:' || isLocalHost || search.get('practice')==='1';
export const onlineEnabled = Boolean(emulator || (firebaseConfig && !practice));

function timeout(promise) {
  let timer;
  const deadline = new Promise((_,reject) => {
    timer = setTimeout(() => reject(new Error('연결 응답을 기다리는 중입니다. 잠시 뒤 다시 시도해 주세요.')),ACK_LIMIT);
  });
  return Promise.race([promise,deadline]).finally(() => clearTimeout(timer));
}

export function createOnlineStore(dataset) {
  const web = emulator ? {projectId:emulatorProject,apiKey:'touchline-emulator-key',authDomain:emulatorProject+'.firebaseapp.com'} : firebaseConfig;
  const app = initializeApp(web);
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (emulator) {
    connectAuthEmulator(auth,'http://127.0.0.1:9299',{disableWarnings:true});
    connectFirestoreEmulator(db,'127.0.0.1',8280);
  }
  const cards = new Map(dataset.map(p => [p.id,p]));
  const configRef = doc(db,'system','league');
  const clubRef = () => doc(db,'clubs',auth.currentUser.uid);
  const tab = crypto.randomUUID();
  let profile, config, season, submitted, listener, subscriptions = [], seasonSubscriptions = [];
  let boundSeasonId = '';
  let resultMap = {}, error = '', loading = true, syncAt = -Infinity, baseTime = Date.now(), baseTick = performance.now();
  let clockReady = false, clockWork;
  const now = () => baseTime + performance.now() - baseTick;
  const entries = (seasonId,uid) => collection(db,'seasons',seasonId,'lineups',uid,'entries');
  const activeUid = () => auth.currentUser?.uid;
  const ref = (id,area,key) => doc(db,'seasons',id,area,key);

  function publish() {
    listener?.({
      club:profile,season,results:resultMap,submitted,loading,error,
      needsLogin:!activeUid() && !loading, waiting:!!profile && (!season || !season.teams.some(team=>team.id===activeUid())),
      archives:season ? Array.from({length:season.number-1},(_,i)=>({id:'s'+(season.number-i-1),number:season.number-i-1})) : [],
    });
  }
  function failed(err) {
    error = err.code==='permission-denied' ? '이 구단이나 리그를 볼 권한이 없습니다.' : '서버에서 리그 정보를 불러오지 못했습니다.';
    loading = false;
    publish();
  }
  function unsubscribeSeason() {
    seasonSubscriptions.forEach(stop=>stop());
    seasonSubscriptions = [];
    boundSeasonId = '';
    season = undefined;
    resultMap = {};
    submitted = undefined;
  }
  function bindSeason(id) {
    unsubscribeSeason();
    if (!id) return;
    boundSeasonId = id;
    seasonSubscriptions.push(onSnapshot(doc(db,'seasons',id),snap=>{
      season = snap.data();
      publish();
    },failed));
    seasonSubscriptions.push(onSnapshot(collection(db,'seasons',id,'results'),snap=>{
      const next = {...resultMap};
      for (const change of snap.docChanges()) {
        if (change.type==='removed') delete next[change.doc.id];
        else next[change.doc.id] = change.doc.data();
      }
      resultMap = next;
      publish();
    },failed));
    seasonSubscriptions.push(onSnapshot(query(entries(id,activeUid()),orderBy('at','desc'),limit(1)),snap=>{
      submitted = snap.docs[0]?.data()?.lineup;
      publish();
    },failed));
  }
  function syncSeasonSubscription() {
    const id = profile ? config?.seasonId || '' : '';
    if (id!==boundSeasonId) bindSeason(id);
  }
  async function syncClock() {
    if (clockWork) return clockWork;
    clockWork = (async () => {
      const start = performance.now();
      const clockRef = doc(db,'clock',activeUid());
      await timeout(setDoc(clockRef,{at:serverTimestamp()}));
      const snap = await timeout(getDocFromServer(clockRef));
      const timestamp = snap.data()?.at;
      if (!timestamp) throw new Error('서버 시각을 확인할 수 없습니다.');
      baseTime = timestamp.toMillis();
      baseTick = (start + performance.now())/2;
      syncAt = performance.now();
      clockReady = true;
    })().finally(() => { clockWork = undefined; });
    return clockWork;
  }
  function bindUser(user) {
    subscriptions.forEach(stop=>stop());
    subscriptions = [];
    unsubscribeSeason();
    profile = config = undefined;
    clockReady = false;
    syncAt = -Infinity;
    error = '';
    loading = !!user;
    publish();
    if (!user) return;
    let ownRead = false;
    let configRead = false;
    const ready = () => { loading = !(ownRead && configRead); publish(); };
    subscriptions.push(onSnapshot(clubRef(),snap=>{
      profile = snap.data();
      syncSeasonSubscription();
      ownRead = true;
      ready();
    },failed));
    subscriptions.push(onSnapshot(configRef,snap=>{
      config = snap.data();
      syncSeasonSubscription();
      if (!config) error = '아직 서버에 리그 설정이 없습니다.';
      configRead = true;
      ready();
    },failed));
    syncClock().catch(()=>{});
  }
  async function findLineup(seasonId,team,cutoff) {
    const latest = query(entries(seasonId,team.id),where('at','<',Timestamp.fromMillis(cutoff)),orderBy('at','desc'),limit(1));
    const snap = await getDocsFromServer(latest);
    return snap.docs[0]?.data()?.lineup || team.lineup;
  }
  async function settleGame(active,fixture) {
    const id = active.id;
    const resultRef = ref(id,'results',fixture.id);
    const leaseRef = ref(id,'leases',fixture.id);
    const claimed = await runTransaction(db,async tx=>{
      const [result,lease] = await Promise.all([tx.get(resultRef),tx.get(leaseRef)]);
      if (result.exists()) return false;
      const holder = lease.data();
      if (holder && holder.until>now() && holder.tab!==tab) return false;
      tx.set(leaseRef,{uid:activeUid(),tab,until:Math.floor(now()+LEASE_MS)});
      return true;
    });
    if (!claimed) return false;
    const [home,away] = await Promise.all([fixture.home,fixture.away].map(teamId=>findLineup(id,active.teams.find(team=>team.id===teamId),fixture.kickoff)));
    const match = simulateMatch(active,fixture,home,away,cards);
    return runTransaction(db,async tx=>{
      const tableRefs = [ref(id,'table',fixture.home),ref(id,'table',fixture.away)];
      const [old,lease,...table] = await Promise.all([tx.get(resultRef),tx.get(leaseRef),...tableRefs.map(r=>tx.get(r))]);
      if (old.exists()) return true;
      const held = lease.data();
      if (!held || held.tab!==tab || held.until<=now()) return false;
      tx.set(resultRef,{...match,settledAt:serverTimestamp(),tab});
      tableRefs.forEach((record,index)=>tx.update(record,{p:table[index].data().p+1,lastMatch:fixture.id}));
      return true;
    });
  }
  async function revealPack(id) {
    const profileRef = clubRef();
    const path = doc(db,'invites',profile.invite,'packs',id);
    const initial = await getDocFromServer(profileRef);
    if (initial.data().receiptIds.includes(id)) throw new Error('이미 개봉한 팩입니다.');
    if (initial.data().pendingPack!==id) {
      const positional = id.startsWith('p-');
      await runTransaction(db,async tx=>{
        const snap = (await tx.get(profileRef)).data();
        if (snap.pendingPack===id) return;
        if (snap.pendingPack || snap.receiptIds.includes(id)) throw new Error('열고 있는 팩을 먼저 확인해 주세요.');
        tx.update(profileRef,{pendingPack:id,tickets:snap.tickets-(positional ? 4 : 0)});
      });
    }
    const pack = (await getDocFromServer(path)).data();
    if (!pack) throw new Error('팩 내용을 불러오지 못했습니다. 개봉을 다시 눌러 주세요.');
    return runTransaction(db,async tx=>{
      const snap = (await tx.get(profileRef)).data();
      if (snap.receiptIds.includes(id)) return {cards:pack.cards,duplicates:0};
      if (snap.pendingPack!==id) throw new Error('팩 개봉 상태가 바뀌었습니다.');
      const {owned,duplicates} = applyPack(snap.owned,pack.cards);
      tx.update(profileRef,{owned,tickets:snap.tickets+duplicates,pendingPack:'',receiptIds:[...snap.receiptIds,id]});
      return {cards:pack.cards,duplicates};
    });
  }
  return {
    online:true,get uid() { return activeUid(); },now,clock:now,
    async login() {
      await setPersistence(auth,browserLocalPersistence);
      if (emulator) await signInAnonymously(auth);
      else await signInWithPopup(auth,new GoogleAuthProvider());
    },
    logout:() => signOut(auth),
    start(onChange) {
      listener = onChange;
      publish();
      onAuthStateChanged(auth,bindUser,failed);
    },
    async register({name,owner}) {
      if (!config) throw new Error('리그 설정을 불러오지 못했습니다.');
      const uid = activeUid();
      const profileRef = clubRef();
      const available = query(collection(db,'invites'),where('ownerUid','==',''),limit(1));
      for (let attempt=0;attempt<8;attempt++) {
        const options = await timeout(getDocsFromServer(available));
        const candidate = options.docs[0];
        if (!candidate) {
          if ((await timeout(getDocFromServer(profileRef))).exists()) return;
          throw new Error('현재 리그의 참가 자리가 모두 찼습니다.');
        }
        try {
          const registered = await timeout(runTransaction(db,async tx=>{
            const [existing,seat] = await Promise.all([tx.get(profileRef),tx.get(candidate.ref)]);
            if (existing.exists()) return true;
            if (!seat.exists() || seat.data().ownerUid!=='') return false;
            tx.update(candidate.ref,{ownerUid:uid});
            tx.set(profileRef,{
              name,owner,nextName:'',nextOwner:'',invite:candidate.id,owned:config.starterIds,tickets:0,
              receiptIds:[],pastPacks:[],pendingPack:'',createdAt:serverTimestamp(),
            });
            return true;
          }));
          if (registered) return;
        } catch (error) {
          if (error.code!=='permission-denied' && error.code!=='aborted') throw error;
          const latest = await timeout(getDocFromServer(candidate.ref));
          if (latest.exists() && latest.data().ownerUid==='') throw error;
        }
      }
      throw new Error('참가 자리를 확인하고 있습니다. 잠시 뒤 다시 시도해 주세요.');
    },
    async changeNames({name,owner}) {
      await timeout(updateDoc(clubRef(),{nextName:name,nextOwner:owner}));
    },
    async saveLineup(lineup) {
      if (!season?.teams.some(team=>team.id===activeUid())) {
        throw new Error('이번 시즌에 참가한 구단만 라인업을 제출할 수 있습니다.');
      }
      if (!validateLineup(lineup,profile.owned,cards)) throw new Error('선발 선수를 확인해 주세요.');
      await timeout(addDoc(entries(season.id,activeUid()),{at:serverTimestamp(),lineup}));
    },
    async settle(onProgress) {
      if (!season || !profile) return;
      const active = season;
      const due = active.fixtures.filter(f=>!resultMap[f.id] && f.kickoff<=now());
      if (!due.length) return;
      if (!clockReady || performance.now()-syncAt>TIME_VALID_MS) await syncClock();
      onProgress(0,due.length);
      let finished = 0;
      for (const fixture of due) {
        if (active.id!==season?.id) break;
        if (fixture.kickoff>now()) continue;
        if (await timeout(settleGame(active,fixture))) finished++;
        else if (resultMap[fixture.id]) finished++;
        else break;
        onProgress(finished,due.length);
      }
      return finished===due.length ? null : {waiting:true,total:due.length,finished};
    },
    async openPack(id) {
      return timeout(revealPack(id));
    },
    async archive(id) {
      const [old,results] = await Promise.all([
        getDocFromServer(doc(db,'seasons',id)),
        getDocsFromServer(collection(db,'seasons',id,'results')),
      ]);
      return {season:old.data(),results:Object.fromEntries(results.docs.map(result=>[result.id,result.data()]))};
    },
  };
}
