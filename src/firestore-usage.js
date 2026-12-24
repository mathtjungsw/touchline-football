import * as sdk from 'firebase/firestore';

// Local observations only. Rule reads, SDK retries and billing are not inferred.
const times=new Map();
const counters=new Map(),fallback=new Map(),probes=new Map();
export function usageReport(){
  return Object.fromEntries([...counters].map(([k,v])=>{
    const samples=[...(times.get(k)||[])].sort((a,b)=>a-b);
    const quantile=q=>samples[Math.ceil(q*samples.length)-1]??0;
    return [k,{...v,samples:samples.length,p50ms:quantile(.5),p95ms:quantile(.95)}];
  }));
}
if(typeof window!=='undefined')window.touchlineUsage=usageReport;
export const limited=e=>e?.code==='resource-exhausted'||/quota exceeded/i.test(e?.message||'');
const paused=()=>Object.assign(Error('서버 한도 확인 대기 중입니다. 잠시 후 다시 시도해 주세요.'),{code:'resource-exhausted'});
export function nextPause(old,now){
  if(old?.until>now && old.until-now<=300000)return old;
  const delay=!old||now-old.until>600000?30000:old.delay<120000?120000:300000;
  return {delay,until:now+delay};
}
function keyOf(db){return 'touchline:quota:'+db.app.options.projectId;}
function status(key){
  try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return fallback.get(key);}
}
function save(key,value){
  fallback.set(key,value);
  try{localStorage.setItem(key,JSON.stringify(value));}catch{}
  window.dispatchEvent(new CustomEvent('touchline-quota',{detail:key}));
}
export function watchRecovery(db,resume){
  const key=keyOf(db);
  let timer;
  const recheck=()=>{
    clearTimeout(timer);
    const state=status(key);
    if(!state || document.hidden || !Number.isFinite(state.until))return;
    timer=setTimeout(()=>{
      if(!document.hidden)gate(db).catch(()=>{if(status(key))recheck();});
    },Math.max(500,state.until-Date.now()+200));
  };
  const changed=e=>{
    if((e.key||e.detail)!==key)return;
    if(!status(key))resume();
    recheck();
  };
  window.addEventListener('storage',changed);
  window.addEventListener('touchline-quota',changed);
  document.addEventListener('visibilitychange',recheck);
  recheck();
}
function record(db,e){
  if(!limited(e)||typeof window==='undefined')return;
  const key=keyOf(db);
  const old=status(key),next=nextPause(old,Date.now());
  if(next!==old)save(key,next);
}
async function gate(db){
  if(typeof window==='undefined')return;
  const key=keyOf(db),s=status(key);
  if(!s)return;
  if(!Number.isFinite(s.until) || s.until-Date.now()>300000){save(key,null);return;}
  if(s.until>Date.now())throw paused();
  if(!probes.has(key)){
    const check=async()=>{
      const current=status(key);
      if(!current)return;
      if(current.until>Date.now())throw paused();
      try{await sdk.getDocFromServer(sdk.doc(db,'system','league'));save(key,null);}
      catch(e){if(limited(e))record(db,e);else if(e?.code==='unavailable'||e?.code==='deadline-exceeded')save(key,nextPause(current,Date.now()));else save(key,null);throw e;}
    };
    const probe=navigator.locks?.request?navigator.locks.request(key,check):check();
    probes.set(key,probe.finally(()=>probes.delete(key)));
  }
  return probes.get(key);
}
export function measured(area){
  const stats={reads:0,queries:0,returned:0,writes:0,transactions:0,retries:0,starts:0,updates:0,errors:0,elapsedMs:0};
  counters.set(area,stats);
  const durations=[];times.set(area,durations);
  const request=async(db,fn)=>{
    await gate(db);
    const start=performance.now();
    try{return await fn();}
    catch(e){record(db,e);stats.errors++;throw e;}
    finally{
      const duration=Math.round(performance.now()-start);
      stats.elapsedMs+=duration;durations.push(duration);
      if(durations.length>200)durations.shift();
    }
  };
  return {
    getDocFromServer:ref=>request(ref.firestore,()=>{stats.reads++;return sdk.getDocFromServer(ref);}),
    getDocsFromServer:q=>request(q.firestore,async()=>{
      stats.queries++;const snap=await sdk.getDocsFromServer(q);stats.returned+=snap.size;return snap;
    }),
    setDoc:(ref,...args)=>request(ref.firestore,()=>{stats.writes++;return sdk.setDoc(ref,...args);}),
    updateDoc:(ref,...args)=>request(ref.firestore,()=>{stats.writes++;return sdk.updateDoc(ref,...args);}),
    runTransaction:(db,fn,...options)=>request(db,()=>{
      stats.transactions++;
      let attempts=0;
      return sdk.runTransaction(db,tx=>{
        if(attempts++)stats.retries++;
        const tracked={get:r=>{stats.reads++;return tx.get(r);}};
        for(const name of ['set','update','delete'])tracked[name]=(...args)=>{stats.writes++;tx[name](...args);return tracked;};
        return fn(tracked);
      },...options);
    }),
    onSnapshot(ref,...args){
      const db=ref.firestore;
      const error=args.pop(),next=args.pop();
      let stop,closed=false,timer;
      const fail=e=>{
        if(closed)return;
        record(db,e);stats.errors++;
        if(limited(e)||e?.code==='unavailable'||e?.code==='deadline-exceeded'){
          const delay=Math.max(1000,(status(keyOf(db))?.until||Date.now()+30000)-Date.now());
          timer=setTimeout(start,delay+100);
        }
        error?.(e);
      };
      function start(){
        gate(db).then(()=>{
          if(closed)return;
          stats.starts++;
          stop=sdk.onSnapshot(ref,...args,snap=>{
            if(!snap.metadata.fromCache)stats.updates+=snap.docChanges?snap.docChanges().length:1;
            next(snap);
          },fail);
        },fail);
      }
      start();
      return ()=>{closed=true;clearTimeout(timer);stop?.();};
    },
  };
}
