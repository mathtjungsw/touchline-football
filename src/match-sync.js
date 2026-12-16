import {collection,doc,documentId,getDocFromCache,query,where} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
const {getDocFromServer,getDocsFromServer}=measured('match-sync');
import {contributions} from './player-leaders.js';

export function matchSummary(match) {
  const {home,away,kickoff,broadcastAt=kickoff,homeGoals,awayGoals,kicks}=match;
  return {home,away,kickoff,broadcastAt,homeGoals,awayGoals,...(kicks?{kicks}:{}),
    ...(match.tacticalVersion===2 && match.ratings?{tacticalVersion:2,ratings:match.ratings}:{}),
    settledMs:match.settledAt?.toMillis?.()||match.settledMs||0,stats:contributions(match)};
}

// Storage is optional. A fresh device reconstructs the same view from official records.
export function readLocal(key) {
  try { return JSON.parse(globalThis.localStorage?.getItem(key)||'null'); } catch { return null; }
}
export function writeLocal(key,value) {
  try { globalThis.localStorage?.setItem(key,JSON.stringify(value)); } catch {}
}

export function resultStore(db,scope,sid) {
  const root=doc(db,'seasons',sid), key=scope+'/scores/'+sid;
  const scores=readLocal(key)||{}, replays=new Map(), fetching=new Map();
  let chain=Promise.resolve();
  async function fetchRows(area,ids,consume) {
    for(let at=0;at<ids.length;at+=30) {
      const rows=await getDocsFromServer(query(collection(root,area),where(documentId(),'in',ids.slice(at,at+30))));
      for(const row of rows.docs) consume(row.id,row.data());
    }
  }
  function remember(id,data) { scores[id]=matchSummary(data); }
  async function load(season) {
    Object.assign(scores,readLocal(key));
    const ids=(season.fixtures||[]).filter(f=>!f.cancelled).map(f=>f.id);
    const modern=new Set(season.scoreIds||[]);
    const missing=ids.filter(id=>!scores[id] || (season.tacticalVersion===2 && modern.has(id) && !scores[id].ratings));
    if(!missing.length)return;
    const indexed=missing.filter(id=>modern.has(id));
    if(indexed.length)await fetchRows('scores',indexed,remember);
    const older=missing.filter(id=>!modern.has(id));
    const expected=Number.isInteger(season.pending) ? ids.length-season.pending : Infinity;
    const known=ids.reduce((n,id)=>n+Number(!!scores[id]),0);
    if(older.length && known<expected)await fetchRows('results',older,(id,data)=>{
      remember(id,data);replays.set(id,data);
    });
    if(indexed.some(id=>!scores[id]))throw new Error('확정 경기 요약을 불러오지 못했습니다.');
    if(Number.isFinite(expected) && ids.filter(id=>scores[id]).length<expected)throw new Error('저장된 경기 목록을 다시 확인합니다.');
    if(missing.some(id=>scores[id]))writeLocal(key,{...readLocal(key),...scores});
  }
  return {scores,sync(season){
    chain=chain.catch(()=>{}).then(()=>load(season));
    return chain;
  },async replay(id) {
    if(replays.has(id))return replays.get(id);
    if(!fetching.has(id)){
      const ref=doc(root,'results',id);
      const work=(async()=>{
        let snap;
        try{snap=await getDocFromCache(ref);}catch{}
        if(!snap?.exists()||snap.metadata.hasPendingWrites)snap=await getDocFromServer(ref);
        if(!snap.exists())throw new Error('경기 기록을 불러오지 못했습니다.');
        const result=snap.data();replays.set(id,result);return result;
      })().finally(()=>fetching.delete(id));
      fetching.set(id,work);
    }
    return fetching.get(id);
  }};
}

// The web lock covers only the local election. A suspended tab cannot hold the game indefinitely.
export async function withLocalTurn(key,tab,work,onBusy) {
  if(!globalThis.navigator?.locks || !globalThis.localStorage)return work(()=>true);
  const ttl=4800;
  let progress;
  const claim=()=>navigator.locks.request(key,()=>{
    const owner=readLocal(key);
    if(owner && owner.tab!==tab && owner.until>Date.now() && owner.until<=Date.now()+ttl+1000)return owner;
    writeLocal(key,{tab,until:Date.now()+ttl,progress});return null;
  });
  const owner=await claim();
  if(owner)return onBusy(owner.until-Date.now(),owner.progress);
  const owns=()=>{const owner=readLocal(key);return !owner || owner.tab===tab && owner.until>Date.now();};
  const timer=setInterval(()=>{if(owns())void claim().catch(()=>{});},1200);
  try{return await work(owns,(done,total)=>{progress={done,total};});}finally{
    clearInterval(timer);
    await navigator.locks.request(key,()=>{if(readLocal(key)?.tab===tab)writeLocal(key,null);});
  }
}
