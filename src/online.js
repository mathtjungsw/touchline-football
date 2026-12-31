import {groundInfo,expand,receiveIncome} from './ground.js';
import {tracking} from './attendance.js';
import {faClient,transactFA} from './fa-store.js';
import {visibleSquad} from './fa.js';
import {mergeProgress,acquiredProgress} from './club-collection.js';
import {cardEnhancement} from './training.js';
import {packCredit,CHOICES} from './squad-rewards.js';
import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence, browserPopupRedirectResolver, indexedDBLocalPersistence, connectAuthEmulator, initializeAuth, GoogleAuthProvider, onAuthStateChanged,
  setPersistence, signInAnonymously, signInWithPopup, signOut,
} from 'firebase/auth';
import {addDoc,collection,connectFirestoreEmulator,doc,documentId,initializeFirestore,persistentLocalCache,persistentMultipleTabManager,limit,orderBy,query,serverTimestamp,startAfter,Timestamp,where} from 'firebase/firestore';
import {measured,watchRecovery} from './firestore-usage.js';
const {getDocFromServer,getDocsFromServer,onSnapshot,runTransaction,setDoc,updateDoc}=measured('online');
import {
  unpackCards,carriedLineup,defaultLineup,expandedEngine,fixtureEngine,LEGACY_ENGINE_VERSION,lineupPolicy,matchState,nextMatchSlot,ONLINE_ROUNDS,planOnlineRound,POSITION_ENGINE_VERSION,roundKickoff,simulateMatch,validateLineup,packFor,ODDS,LEGACY_ODDS,
} from './game.js';
import {LEGACY_FORMATIONS} from './formation.js';
import {decemberPreparationAt,decemberUpgrade,needsDecemberUpgrade,regularResultUpdate,nextSeasonOpening,seasonCompletedAt,advancePlayoff,phaseDue,planRegularRound,previewRegularSchedule,playoffResult,regularGameResumeAt,regularSlot,roundDrawTime,seasonMembers} from './league.js';
import { emulatorProject, firebaseConfig } from './firebase-settings.js';
import {catalogRelease} from './catalog.js';
import {loadPackPool,syncEditions} from './card-data.js';
import {onlineWorkshop} from './workshop-store.js';
import {contractEnd,contractLineup,quoteRenewal} from './contracts.js';
import {redeemYearGift} from './year-gifts.js';
import {openGiftPack,openQueuedGift,settleOpenedCards,claimChristmas} from './gift-packs.js';
import {earnedStockWaiting,isEarnedReward,rewardDeckId} from './earned-rewards.js';
import {acknowledgeGrantNotices,readGrantNotices} from './card-grant-notices.js';
import {quizDay,quizQuestion,quizRewardId} from './daily-quiz.js';
import {blankWallet,condition,CONTRACT_STEP} from './economy.js';
import {saleOrder,settleDirectSale} from './direct-sales.js';
import {archivedClub,archivedSeason,redeemSeasonAward,rollDeviceSeason} from './device-season.js';
import {isRankedPack,rankedPackIds,seasonPrizes} from './season-prizes.js';
import {openRankedPack} from './ranked-packs.js';
import {collectGameCredits,settleDeviceGame,writeMatchProjection,withProjectionWallet} from './device-settlement.js';
import {buyPointPack} from './point-packs.js';
import {settleDeviceUpgrade,upgradeMessage} from './device-upgrades.js';
import {previewRenewal,renewalRejected,settleDeviceRenewal,walletHasRenewal} from './device-renewals.js';
import {confirmUpgrade} from './upgrade-recovery.js';
import {compactMatchResult,runPreparedMatch} from './browser-match.js';
import {readLocal,writeLocal,resultStore,withLocalTurn} from './match-sync.js';

const ACK_LIMIT = 12_000;
const PACK_OPEN_LIMIT = 30_000;
const LEASE_MS = 24_000;
const TIME_VALID_MS = 600_000;
const page = globalThis.location;
const search = new URLSearchParams(page?.search);
const isLocalHost = ['localhost','127.0.0.1'].includes(page?.hostname);
const emulator = isLocalHost && search.get('online')==='emulator';
const practice = !page || page.protocol==='file:' || isLocalHost || search.get('practice')==='1';
export const onlineEnabled = Boolean(emulator || (firebaseConfig && !practice));

function timeout(promise,wait=ACK_LIMIT) {
  let timer;
  const deadline = new Promise((_,reject) => {
    timer = setTimeout(() => reject(new Error('연결 응답을 기다리는 중입니다. 잠시 뒤 다시 시도해 주세요.')),wait);
  });
  return Promise.race([promise,deadline]).finally(() => clearTimeout(timer));
}

export function createOnlineStore(cards,loadDetails=async()=>{},loadSummaries=loadDetails) {
  const web = emulator ? {projectId:emulatorProject,apiKey:'touchline-emulator-key',authDomain:emulatorProject+'.firebaseapp.com'} : firebaseConfig;
  const app = initializeApp(web);
  const auth = initializeAuth(app,{persistence:[browserLocalPersistence,indexedDBLocalPersistence],
    popupRedirectResolver:browserPopupRedirectResolver});
  const db = initializeFirestore(app,globalThis.indexedDB ? {localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})} : {});
  if (emulator) {
    connectAuthEmulator(auth,'http://127.0.0.1:9299',{disableWarnings:true});
    connectFirestoreEmulator(db,'127.0.0.1',8280);
  }
  const configRef = doc(db,'system','league');
  const rosterRef = doc(db,'system','roster');
  const clubRef = () => doc(db,'clubs',auth.currentUser.uid);
  const tab = crypto.randomUUID();
  let profile, config, season, submitted, listener, subscriptions = [], seasonSubscriptions = [];
  let boundSeasonId = '', teamStyles={}, cachedProfile=false;
  const seasonCache=new Map();
  let members = {}, rosterStop, enrollment, rosterReady = false;
  let gifts=[],view='start',marketStop,giftStop,giftTimer;
  // Only reuse server-confirmed listeners. A missing or changing season takes the full path.
  function tradeState(uid,sid){
    if(uid!==activeUid()||!profile||cachedProfile||!walletReady||!bookReady||!seasonConfirmed||
       season?.id!==sid||config?.seasonId!==sid||!config.deviceGames||season.closedAt||
       economyRequest?.status==='pending'||bookSeq>(economyWallet?.gameSeq||0))return;
    return {season,seq:bookSeq,profile,wallet:economyWallet};
  }
  let suspended=false,suspendTimer;
  const analysis=new Map();
  document.addEventListener('visibilitychange',()=>{
    clearTimeout(suspendTimer);
    if(document.hidden){
      suspendTimer=setTimeout(()=>{
        if(!document.hidden)return;
        suspended=true;watchDetails();syncFA();
      },60000);
    }else{
      suspended=false;watchDetails();syncFA();
    }
  });
  function watchDetails(){
    const uid=activeUid();
    const market=uid && profile && !config?.dailyFA && config?.economySeason && (view==='economy' || Object.keys(economyWallet?.bids||{}).length || economyRequest?.kind==='bid' && economyRequest.status==='pending');
    const inventory=!suspended && uid && profile && view==='packs';
    if(!market){marketStop?.();marketStop=undefined;}
    else if(!marketStop)marketStop=onSnapshot(doc(db,'system','faMarket'),snap=>{
      if(activeUid()!==uid)return;economyMarket=snap.data();publish();
    },failed);
    if(inventory||!uid||!profile){clearTimeout(giftTimer);giftTimer=undefined;}
    if(!uid||!profile){giftStop?.();giftStop=undefined;}
    else if(!inventory){
      if(giftStop&&!giftTimer)giftTimer=setTimeout(()=>{giftStop?.();giftStop=giftTimer=undefined;},20000);
    }
    else if(!giftStop)giftStop=onSnapshot(query(collection(db,'clubs',uid,'gifts'),where('remaining','>',0)),snap=>{
      if(activeUid()!==uid)return;
      gifts=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>Number(b.pending)-Number(a.pending) ||
        (a.at?.toMillis()||0)-(b.at?.toMillis()||0) || a.id.localeCompare(b.id));publish();
    },failed);
  }
  let economyWallet, economyMarket, economyRequest, economyBound=false;
  let directWork,creditWork,bookStop,bookSeq=0,bookReady=false,creditRetry=0;
  const scope=()=> 'touchline:v2/'+web.projectId+'/'+activeUid();
  const historyScope=()=>scope()+(profile?.squadResetId?'/'+profile.squadResetId:'');
  const renewalKey=()=>historyScope()+'/renewal';
  const renewals=new Map(),renewalTraining=new Map();
  async function renewalInputs(uid,intent,live){
    if(!live||intent.total<2)return live;
    const now=performance.now(),token=historyScope();
    const cached=renewalTraining.get(intent.id);
    if(cached?.scope===token&&cached.until>now){
      renewalTraining.delete(intent.id);
      return {...live,training:cached.data};
    }
    if(!intent.rest?.length)return live;
    const group=[intent,...intent.rest].slice(0,10);
    const snap=await getDocsFromServer(query(collection(db,'workshops',uid,'players'),
      where(documentId(),'in',group.map(item=>item.key))));
    const profiles=new Map(snap.docs.map(d=>[d.id,d.data()]));
    renewalTraining.clear();
    for(const item of group.slice(1))renewalTraining.set(item.id,{scope:token,until:now+15000,data:profiles.get(item.key)});
    return {...live,training:profiles.get(intent.key)};
  }
  let renewalTimer,renewalFailures=0,renewalPausedUntil=0,renewalMessage='';
  function pendingRenewalText(item){
    return item.total>1?'계약 연장 '+(item.done?.length||0)+' / '+item.total+'명 · 서버 확인 중':
      '계약 '+item.remaining+' → '+(item.remaining+CONTRACT_STEP*(item.rounds??1))+'경기 · 서버 확인 중';
  }
  function queueRenewal(action) {
    const key=renewalKey();
    if(readLocal(key))throw Error('선수단에서 진행 중인 연장 결과를 먼저 확인해 주세요.');
    const items=action.items||[action];
    if(!items.length||new Set(items.map(x=>x.key)).size!==items.length)throw Error('연장할 선수를 확인해 주세요.');
    const [first,...rest]=items.map(item=>({...item,kind:'renew',reset:profile?.squadResetId||'',seasonId:season.id,id:crypto.randomUUID()}));
    const intent={...first,rest,total:items.length,done:[],paid:0};
    if(previewRenewal(economyWallet,intent,profile?.owned)===economyWallet)
      throw Error('선수의 남은 계약과 사용 가능한 포인트를 다시 확인해 주세요.');
    writeLocal(key,intent);
    if(readLocal(key)?.id!==intent.id)throw Error('연장 요청을 이 기기에 보관할 수 없습니다. 저장 공간을 확인해 주세요.');
    renewalMessage='';
    renewalFailures=0;
    publish();
    void resumeRenewal(true);
    return pendingRenewalText(intent);
  }
  function resumeRenewal(immediate=false) {
    const uid=activeUid(),seasonId=season?.id,reset=profile?.squadResetId||'',key=renewalKey();
    if(!uid || !profile || !seasonId || !config?.browserRenewals || !config.deviceGames)return;
    const intent=readLocal(key);
    if(immediate)renewalFailures=0;
    if(!intent || (!immediate && (performance.now()<renewalPausedUntil || globalThis.document?.hidden)))return;
    if(renewals.has(uid))return renewals.get(uid);
    if(globalThis.navigator?.onLine===false){
      renewalMessage='오프라인 · 연결되면 계약 연장을 저장합니다.';
      publish();
      return;
    }
    clearTimeout(renewalTimer);
    renewalPausedUntil=0;
    const isCurrent=()=>activeUid()===uid && profile && season?.id===seasonId && (profile.squadResetId||'')===reset &&
      readLocal(key)?.id===intent.id;
    const defer=(message,error)=>{
      if(!isCurrent())return;
      const limited=error?.code==='resource-exhausted'||/quota exceeded/i.test(error?.message||'');
      if(renewalFailures>=4){
        renewalPausedUntil=Infinity;
        renewalMessage='계약 저장 대기 · 연결을 확인하고 연장 결과 확인을 눌러 주세요.';
        return;
      }
      const delays=limited?[30000,120000,300000]:[5000,15000,60000];
      const delay=delays[Math.min(renewalFailures++,delays.length-1)];
      renewalMessage=limited?'서버 요청 제한 · 같은 연장 요청을 기다리고 있습니다.':message;
      renewalPausedUntil=performance.now()+delay;
      renewalTimer=setTimeout(()=>{if(isCurrent())void resumeRenewal();},delay+50);
    };
    let advance=false;
    const clear=(message,failed=false)=>{
      if(!isCurrent())return;
      writeLocal(key,null);
      renewalFailures=0;
      const names=ids=>ids.map(id=>cards.get(id)?.nameKo||id).join(', ');
      renewalMessage=failed&&intent.total>1?message+' · 완료 '+(names(intent.done)||'없음')+' ('+intent.paid+'P) · 미처리 '+names([intent.key,...intent.rest.map(x=>x.key)]):message;
    };
    const syncWallet=async()=>{
      const previous=economyWallet;
      const fresh=await timeout(getDocFromServer(doc(db,'wallets',uid)));
      if(isCurrent() && economyWallet===previous)economyWallet=fresh.data();
    };
    const finish=async receipt=>{
      if(isCurrent() && !walletHasRenewal(economyWallet,intent.id))await syncWallet();
      if(!isCurrent())return;
      const done=[...(intent.done||[]),intent.key],paid=(intent.paid||0)-receipt.delta;
      if(intent.rest?.length){
        const [next,...rest]=intent.rest;
        writeLocal(key,{...next,rest,total:intent.total,done,paid});
        if(readLocal(key)?.id!==next.id)throw Error('연장 진행 상태를 저장하지 못했습니다.');
        renewalFailures=0;
        advance=true;
        return;
      }
      clear((done.length>1?done.length+'명 계약 연장 완료':'계약 연장 완료 · '+receipt.before+' → '+receipt.remaining+'경기')+' · '+paid+'P 사용');
    };
    const task=(async()=>{
      try {
        if(intent.seasonId&&intent.seasonId!==seasonId){
          const saved=await timeout(getDocFromServer(doc(db,'wallets',uid,'ledger',intent.id)));
          if(saved.exists())await finish(saved.data());
          else clear('시즌이 바뀌어 연장을 중단했습니다.',true);
          return;
        }
        if(intent.reset!==reset)throw renewalRejected('선수단이 바뀌어 기존 연장 요청을 종료했습니다.');
        await loadDetails([intent.key]);
        if(!isCurrent())throw renewalRejected('구단 또는 시즌이 바뀌었습니다. 계약을 다시 확인해 주세요.');
        if(!clockReady || performance.now()-syncAt>TIME_VALID_MS)await syncClock();
        if(!bookReady || bookSeq>(economyWallet?.gameSeq||0))await timeout(credits(true));
        const live=await renewalInputs(uid,intent,tradeState(uid,seasonId));
        if(!isCurrent())return;
        const commit=settleDeviceRenewal(db,{uid,seasonId,intent,cards,clock:now,isCurrent,live});
        const result=await confirmUpgrade(commit,async()=>{
          const saved=await timeout(getDocFromServer(doc(db,'wallets',uid,'ledger',intent.id)));
          return saved.data();
        },{isCurrent,canCheck:()=>globalThis.navigator?.onLine!==false,delays:[6500,2500]});
        if(result.receipt){
          await finish(result.receipt);
        }else{
          defer(result.uncertain?'서버 확인 중 · 같은 계약 연장 요청을 다시 확인합니다.':result.waiting);
        }
      }catch(error){
        if(!isCurrent())return;
        if(error.renewalRejected){
          await syncWallet().catch(()=>{});
          clear('연장 미반영 · '+error.message,true);
          return;
        }
        if(error.code==='permission-denied'){
          const saved=await timeout(getDocFromServer(doc(db,'wallets',uid,'ledger',intent.id))).catch(()=>null);
          if(saved?.exists()){
            try{await finish(saved.data());}catch(syncError){defer('연장 저장 완료 · 잔여 계약을 동기화하고 있습니다.',syncError);}
            return;
          }
          if(saved){
            await syncWallet().catch(()=>{});
            clear('연장을 저장하지 못했습니다. 잔액과 남은 계약을 확인해 주세요.',true);
            return;
          }
        }
        defer('서버 연결이 돌아오면 같은 연장 요청을 다시 확인합니다.',error);
      }
    })();
    renewals.set(uid,task);
    renewalMessage='';
    task.finally(()=>{
      if(renewals.get(uid)===task)renewals.delete(uid);
      if(activeUid()===uid){
        publish();
        if(advance || (season?.id && season.id!==seasonId))void resumeRenewal(advance);
      }
    }).catch(()=>{});
    publish();
    return task;
  }
  globalThis.addEventListener?.('online',()=>void resumeRenewal(true));
  globalThis.document?.addEventListener('visibilitychange',()=>{if(!document.hidden)void resumeRenewal();});
  globalThis.addEventListener?.('storage',event=>{
    if(event.key===renewalKey())publish();
  });
  const gamesRunning=new Map(),inputs=new Map(),records=new Map();
  let heads=new Map(),headScope='';
  const recordFor=id=>{
    const key=historyScope()+'/'+id;
    if(!records.has(key))records.set(key,resultStore(db,historyScope(),id));
    return records.get(key);
  };
  let seasonConfirmed=false,resultsReady=false,syncGeneration=0,syncTimer,syncFailures=0;
  const noticed=new Map();
  let group,heldUntil=0;
  let incomeBusy=false,incomeRetry=0;
  function credits(force=false) {
    if(season?.circuit && profile && activeUid() && !incomeBusy && performance.now()>incomeRetry){
      incomeBusy=true;incomeRetry=performance.now()+4000;
      void receiveIncome(db,activeUid(),season,now).catch(e=>{incomeRetry=performance.now()+30000;failed(e);}).finally(()=>{incomeBusy=false;});
    }
    const uid=activeUid();
    if(!uid || !profile || !config?.deviceGames)return;
    if(creditWork)return creditWork;
    // Published match book and wallet already agree. Never skip at a due
    // kickoff or while either listener is serving cached data.
    if(force && bookReady && walletReady && seasonConfirmed && resultsReady &&
      (economyWallet?.paidGameSeq||0)>=bookSeq && !economyWallet?.contractWork &&
      !season?.fixtures?.some(f=>!f.cancelled && (f.home===uid||f.away===uid) && f.kickoff<=now() && !resultMap[f.id]))return;
    if(!force && (!bookReady || !bookSeq || (economyWallet?.paidGameSeq||0)>=bookSeq || performance.now()<creditRetry))return;
    const key=scope()+'/next-credit',waiting=readLocal(key);
    if(waiting && waiting.ready>now() && bookReady && waiting.head===bookSeq && (economyWallet?.gameSeq||0)>=waiting.seq)return;
    if(!creditWork) {
      creditRetry=performance.now()+7000;
      const head=bookSeq;
      const collect=async()=>{
        const next=await collectGameCredits(db,uid,now,force || !bookReady ? undefined : head,cards);
        writeLocal(key,next?.ready?{...next,head}:null);
      };
      const work=force ? collect() : withLocalTurn(key+'/owner',tab,collect,()=>{});
      creditWork=work;
      work.finally(()=>{if(creditWork===work)creditWork=undefined;}).catch(()=>{});
    }
    return creditWork;
  }
  const purchases=new Map();
  let packStatus='';
  const purchaseKey=uid=>'touchline:point-pack:'+web.projectId+':'+uid;
  function purchase(create=false) {
    if(config?.packsPaused)return create ? Promise.reject(new Error('카드팩 구매가 일시 중지되었습니다.')) : undefined;
    const uid=activeUid();
    if (!uid || !profile || !season) return;
    if (purchases.has(uid)) return purchases.get(uid);
    const key=purchaseKey(uid);
    let id=localStorage.getItem(key);
    if (!id && !create) return;
    if (globalThis.navigator?.onLine===false) {
      packStatus=id?'연결 후 같은 구매를 다시 확인합니다.':'인터넷에 연결한 뒤 구매해 주세요.';
      publish();
      return Promise.reject(new Error(packStatus));
    }
    const fresh=!id;
    if (!id) { id=crypto.randomUUID(); localStorage.setItem(key,id); }
    const work=(async()=>{
      try {
        if(!clockReady || performance.now()-syncAt>TIME_VALID_MS)await syncClock();
        const settings=config;
        const odds=settings.catalogRelease?ODDS:LEGACY_ODDS;
        const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/0x1_0000_0000;
        const pack=await buyPointPack(db,uid,id,{
          clock:now,fresh,
          draw:async()=>{
            const pool=await loadPackPool(settings);
            if(activeUid()!==uid)throw Error('구단이 변경됐습니다.');
            return packFor(pool,random,'',odds);
          },
        });
        if (localStorage.getItem(key)===id) localStorage.removeItem(key);
        if (uid===activeUid()) packStatus='미개봉 팩 1개를 받았습니다.';
        return pack;
      } catch (error) {
        if (error.purchaseDeclined || error.code==='permission-denied') {
          // A concurrent retry can already have committed this purchase.
          if (error.code==='permission-denied') {
            const saved=await getDocFromServer(doc(db,'wallets',uid,'ledger',id));
            if (saved.exists()) {
              if (localStorage.getItem(key)===id) localStorage.removeItem(key);
              if (uid===activeUid()) packStatus='미개봉 팩 1개를 받았습니다.';
              return saved.data().pack;
            }
          }
          if (localStorage.getItem(key)===id) localStorage.removeItem(key);
        }
        if (uid===activeUid()) packStatus=error.purchaseDeclined ? error.message :
          error.code==='permission-denied'?'구매를 확정하지 못했습니다. 다시 확인해 주세요.':'연결 후 같은 구매를 다시 확인합니다.';
        throw error;
      } finally {
        purchases.delete(uid);
        if (uid===activeUid()) publish();
      }
    })();
    purchases.set(uid,work);
    packStatus='구매 확인 중';
    publish();
    return work;
  }
  function recoverPurchase() {
    if (config?.browserPacks && season && profile) purchase()?.catch(()=>{});
  }
  globalThis.addEventListener?.('online',recoverPurchase);
  let upgradeWork,upgradeStatus='',upgradeRetry,upgradeReceipt,upgradePause;
  const upgradeKey=()=>scope()+'/upgrade';
  function upgrade(action,manual=false) {
    const uid=activeUid(),seasonId=season?.id;
    if(!uid || !profile || !seasonId || !config?.browserUpgrades || !config.deviceGames)return;
    const key=upgradeKey();
    let intent=readLocal(key);
    if(action?.auto&&(intent||upgradeWork?.uid===uid||globalThis.navigator?.onLine===false))throw Error('연결 상태와 이전 강화 결과를 확인해 주세요.');
    if(action && intent && intent.key!==action.key)throw Error('처리 중인 강화를 먼저 확인해 주세요.');
    if(upgradeWork?.uid===uid)return upgradeWork.promise;
    if(!intent && !action)return;
    if(!manual && intent && upgradePause?.id===intent.id && performance.now()<upgradePause.until)return;
    if(!action && globalThis.document?.hidden)return;
    const restoring=!!intent;
    const reset=profile.squadResetId||'';
    if(!intent){
      intent={...action,reset,id:crypto.randomUUID(),roll:crypto.getRandomValues(new Uint32Array(1))[0]/0x1_0000_0000};
      writeLocal(key,intent);
      if(readLocal(key)?.id!==intent.id)throw Error('강화 복구 정보를 저장할 수 없습니다. 기기 저장 공간을 확인해 주세요.');
    }
    if(globalThis.navigator?.onLine===false){
      upgradeStatus='연결 후 같은 강화를 다시 확인합니다.';
      publish();
      return Promise.resolve(upgradeStatus);
    }
    clearTimeout(upgradeRetry);
    const task={uid};
    const randomUpgrade=!!config.randomUpgradeAt;
    const steppedUpgrade=!!config.steppedUpgradesAt;
    const isCurrent=()=>activeUid()===uid && season?.id===seasonId && upgradeWork===task && (profile?.squadResetId||'')===reset;
    const clear=()=>{if(readLocal(key)?.id===intent.id)writeLocal(key,null);upgradePause=undefined;};
    const readReceipt=async()=>{
      const saved=await timeout(getDocFromServer(doc(db,'wallets',uid,'ledger',intent.id)));
      return saved.exists()?saved.data():null;
    };
    upgradeWork=task;
    upgradeStatus=restoring?'같은 강화 요청의 저장 결과 확인 중':'강화 처리 중';
    const slow=setTimeout(()=>{if(isCurrent()){upgradeStatus='저장 응답이 늦어지고 있습니다. 같은 요청을 확인하고 있어요.';publish();}},3000);
    task.promise=(async()=>{
      let receipt;
      try{
        // A confirmed receipt takes precedence over credits, player availability and season changes.
        if(restoring)receipt=await readReceipt();
        if(restoring&&intent.auto&&!receipt&&isCurrent()){
          clear();
          upgradeStatus='자동 강화가 중지됐습니다. 저장된 새 결과가 없어 추가 시도하지 않았습니다.';
          return upgradeStatus;
        }
        if(!isCurrent())return;
        if(!receipt){
          if((intent.reset||'')!==reset)throw Object.assign(Error('이전 선수단의 강화 요청입니다. 현재 선수를 다시 확인해 주세요.'),{upgradeRejected:true});
          if(!clockReady || performance.now()-syncAt>TIME_VALID_MS)await syncClock();
          await credits(true);
          await (randomUpgrade?loadDetails:loadSummaries)([intent.key]);
          if(!isCurrent())return;
          const commit=settleDeviceUpgrade(db,{uid,seasonId,intent,cards,clock:now,randomUpgrade,steppedUpgrade,isCurrent,live:!restoring&&!intent.confirmed?tradeState(uid,seasonId):undefined});
          const result=await confirmUpgrade(commit,readReceipt,{
            isCurrent,canCheck:()=>!globalThis.document?.hidden && globalThis.navigator?.onLine!==false,
            onWaiting:()=>{if(isCurrent()){upgradeStatus='저장된 강화 결과를 확인 중입니다.';publish();}}
          });
          if(!isCurrent())return;
          receipt=result.receipt;
          if(!receipt){
            if(intent.auto&&!result.uncertain){
              clear();upgradeStatus='거래 또는 경기 정산 중이라 자동 강화를 중지했습니다.';
              return upgradeStatus;
            }
            upgradeStatus=result.waiting;
            upgradePause={id:intent.id,until:performance.now()+(result.uncertain?30000:4000)};
            if(!result.uncertain)upgradeRetry=setTimeout(()=>{if(readLocal(key)?.id===intent.id)recoverUpgrade();},6000);
            else void commit.then(done=>{
              if(done.receipt && uid===activeUid() && readLocal(key)?.id===intent.id && !upgradeWork){
                clear();upgradeReceipt=done.receipt;upgradeStatus=upgradeMessage(done.receipt);publish();
              }
            },()=>{});
          }
        }
        if(receipt&&isCurrent()){
          clear();
          upgradeReceipt=receipt;
          upgradeStatus=(cards.get(receipt.card)?.nameKo||'선수')+' · '+upgradeMessage(receipt);
        }
      }catch(error){
        if(!isCurrent())return;
        if(error.upgradeRejected){clear();upgradeStatus=error.message;}
        else{
          const limited=error.code==='resource-exhausted'||/quota exceeded/i.test(error.message||'');
          const failures=upgradePause?.id===intent.id?(upgradePause.failures||0):0;
          const delay=limited?[30000,120000,300000][Math.min(2,failures)]:30000;
          upgradePause={id:intent.id,failures:failures+1,until:performance.now()+delay};
          upgradeStatus=limited?'서버 요청 제한으로 강화 결과 확인 대기 중입니다.':
            '결과 확인 대기 · 같은 요청 확인을 누르면 저장 결과를 확인합니다.';
          if(limited)upgradeRetry=setTimeout(()=>{if(readLocal(key)?.id===intent.id)recoverUpgrade();},delay+100);
          console.warn('강화 결과 확인 대기',error.code||error.message);
        }
      }finally{
        clearTimeout(slow);
        if(upgradeWork===task){
          upgradeWork=undefined;
          if(activeUid()===uid&&season?.id&&season.id!==seasonId)queueMicrotask(recoverUpgrade);
        }
        if(activeUid()===uid)publish();
      }
      if(activeUid()!==uid)return;
      return receipt?{...receipt,message:upgradeStatus}:upgradeStatus;
    })();
    publish();
    return task.promise;
  }
  const recoverUpgrade=()=>void upgrade();
  const manualUpgrade=()=>void upgrade(undefined,true);
  globalThis.addEventListener?.('online',manualUpgrade);
  globalThis.document?.addEventListener('visibilitychange',()=>{if(!document.hidden)manualUpgrade();});
  const queued=new Set();
  const candidates=new Set();
  let matchInputs={}, matchInputStop;
  let resultMap = {}, error = '', loading = true, syncAt = -Infinity, baseTime = Date.now(), baseTick = performance.now();
  let clockReady = false, clockWork, walletReady=false, walletLoaded=false;
  const quotaMessage='서버 한도 확인 대기 중입니다. 연결되면 진행 중인 작업을 다시 확인합니다.';
  const now = () => baseTime + performance.now() - baseTick;
  const entries = (seasonId,uid) => collection(db,'seasons',seasonId,'lineups',uid,'entries');
  const activeUid = () => auth.currentUser?.uid;
  const fa=faClient(db,activeUid,now,publish,()=>{},historyScope);
  const archived=()=>config?.attendanceFrom && profile && rosterReady && !members[activeUid()];
  const syncFA=()=>void fa.refresh(config,archived()?null:profile,economyWallet,suspended?'hidden':view,bookSeq);
  let visitComplete='',visitPending='',retryVisit=0;
  const visitKey=()=>scope()+'/attendance/'+activeId();
  function recordVisit(){
    const uid=activeUid(),sid=activeId(),key=visitKey();
    if(!uid||!members[uid]||!profile||loading||cachedProfile||document.hidden||!tracking(config,season)||season.id!==sid||
       visitComplete===key||visitPending===key||Date.now()<retryVisit)return;
    const end=seasonCompletedAt(season,resultMap.p2m1);
    if(end!==null&&end<=now())return;
    const done=()=>{if(key===visitKey()){visitComplete=key;publish();}};
    if(readLocal(key)===true){done();return;}
    visitPending=key;
    const ref=doc(db,'seasonVisits',sid);
    runTransaction(db,async tx=>{
      const seen=await tx.get(ref);
      if(seen.data()?.[uid])return true;
      if(document.hidden||key!==visitKey())return false;
      tx.set(ref,{[uid]:serverTimestamp()},{merge:true});
      return true;
    }).then(ok=>{if(ok){writeLocal(key,true);done();}}).catch(()=>{
      if(key!==visitKey())return;
      retryVisit=Date.now()+30000;setTimeout(recordVisit,31000);
    }).finally(()=>{if(visitPending===key)visitPending='';});
  }
  document.addEventListener('visibilitychange',recordVisit);
  window.addEventListener('online',recordVisit);
  setInterval(()=>{if(!document.hidden && config?.dailyFA && profile)syncFA();},3000);
  const workshop=onlineWorkshop(db,activeUid,now,cards,()=>profile?.owned||[],()=>config?.matchTraining===true,
    ()=>bookReady?bookSeq:undefined,()=>scope()+'/roster/'+(profile?.squadResetId||''),()=>config?.trainingCoachesDisabled===true);
  let saleRetry,saleStatus='';
  function clearSaleRetry(){
    clearTimeout(saleRetry?.timer);
    saleRetry=undefined;
    saleStatus='';
  }
  function resumeDirectSale(request=economyRequest,immediate=false) {
    const uid=activeUid(), seasonId=season?.id;
    if (request?.route!=='direct' || request.status!=='pending' || !profile || !config || !uid || !seasonId) return;
    if (directWork?.id===request.id) return;
    if(saleRetry?.id!==request.id){
      clearSaleRetry();
      saleRetry={id:request.id,failures:0};
    }
    const retry=saleRetry;
    if(retry.timer && !immediate)return;
    clearTimeout(retry.timer);
    retry.timer=undefined;
    const work={id:request.id};
    const isCurrent=()=>directWork===work && saleRetry===retry && uid===activeUid() && seasonId===season?.id;
    directWork=work;
    saleStatus='';
    function defer(message,delay){
      if(!isCurrent())return;
      saleStatus=message;
      retry.timer=setTimeout(()=>{
        retry.timer=undefined;
        if(saleRetry===retry)resumeDirectSale();
      },delay);
    }
    void (async()=>{
      if(globalThis.navigator?.onLine===false){
        defer('인터넷에 연결되면 같은 판매를 이어갑니다.',30000);
        return;
      }
      if (!clockReady || performance.now()-syncAt>TIME_VALID_MS) await syncClock();
      if(!bookReady || (economyWallet?.gameSeq||0)<bookSeq)await credits(true);
      const result=await settleDirectSale(db,{uid,requestId:request.id,seasonId,cards,clock:now,loadSummaries,
        deviceGames:config?.deviceGames,isCurrent,
        confirmed:seasonConfirmed&&bookReady&&!cachedProfile&&!retry.failures?{season,request,seq:bookSeq}:null});
      if(result?.waiting)defer(result.waiting,7000);
      else if(!result)defer('판매 접수 상태를 다시 확인합니다.',4000);
    })().catch(error=>{
      if(!isCurrent())return;
      console.warn('일괄 판매 확인 실패',error.code||error.message);
      const limited=error.code==='resource-exhausted' || /quota exceeded/i.test(error.message||'');
      const delay=limited?[30000,120000,300000][Math.min(2,retry.failures++)]:Math.min(30000,2000*2**Math.min(retry.failures++,4));
      defer(limited?'서버 요청 제한으로 판매 대기 중입니다.':
        '판매 저장을 다시 확인하고 있습니다.',delay);
    }).finally(()=>{
      if(directWork===work){
        directWork=undefined;
        if(uid===activeUid()){
          publish();
          if(season?.id&&season.id!==seasonId)queueMicrotask(()=>resumeDirectSale(economyRequest,true));
        }
      }
    });
    publish();
  }
  globalThis.addEventListener?.('online',()=>resumeDirectSale(economyRequest,true));
  let archiveLookup='',archivePacks=[],archivePrizes=[],nameSeason=0;
  async function refreshArchives(uid,id,number) {
    if(!config.deviceGames || !config.deviceFirstSeason || !number)return;
    const prizesFrom=config.seasonPrizesFrom||0, rankedFrom=config.rankedPacksFrom||0;
    const key=[uid,id,prizesFrom,rankedFrom].join('/');
    if(archiveLookup===key) return;
    archiveLookup=key;
    const found=[],prizes=[];
    try {
      for(let n=config.deviceFirstSeason;n<number;n++){
        const cacheKey='touchline:archived-rewards:'+web.projectId+':'+uid+':s'+n+':'+prizesFrom+
          (rankedFrom && n>=rankedFrom?':ranked':'');
        let saved;
        try{saved=JSON.parse(localStorage.getItem(cacheKey));}catch{}
        if(!Array.isArray(saved?.ids)){
          saved={};
          saved.ids=await archivedClub(db,uid,'s'+n,now,prizesFrom,prize=>{saved.prize=prize;},rankedFrom);
          try{localStorage.setItem(cacheKey,JSON.stringify(saved));}catch{}
        }
        if(saved.prize) prizes.push(saved.prize);
        found.push(...saved.ids);
      }
      if(key===archiveLookup){archivePacks=found;archivePrizes=prizes;publish();}
    }catch(e){if(key===archiveLookup)archiveLookup='';failed(e);}
  }
  const canRoll=()=>config?.deviceGames && seasonCompletedAt(season,resultMap.p2m1)!==null &&
    seasonCompletedAt(season,resultMap.p2m1)<=now();
  const contracts=()=>emulator && config?.contractsEnabled===true ? config.contractsEffectiveAt : 0;
  const ref = (id,area,key) => doc(db,'seasons',id,area,key);
  const activeId = () => config?.seasonId || 's1';
  const canOpen = () => config && !config.seasonId && Object.keys(members).length>=2;
  const scheduleDue = () => {
    if (!season) return canOpen();
    if(canRoll())return true;
    if (season.closedAt) return false;
    if (now()>=decemberPreparationAt && needsDecemberUpgrade(season)) return true;
    if(season.circuit && season.pending)return false;
    if (season.format>=2) return (season.phase==='regular' && !season.regularEnd && roundDrawTime(season,regularSlot(season,members))<=now()) ||
      (phaseDue(season,now()) && season.fixtures.every(game=>game.cancelled || matchState(game,resultMap[game.id],now())==='past'));
    return season.rolling && season.published<season.rounds && season.nextAt<=now();
  };
  const namesFor=p=>p?.effectiveSeason && season?.number>=p.effectiveSeason ? {name:p.nextName,owner:p.nextOwner} : {name:p?.name,owner:p?.owner};
  const teamsFor = (roster,cutoff = Infinity) => Object.entries(roster)
    .filter(([,p])=>p.at.toMillis()<cutoff)
    .map(([id,p])=>({id,...namesFor(p),joinedAt:p.at.toMillis(),lineup:defaultLineup(p.startingIds||config.starterIds,cards)}));
  const currentTeams = (active,roster)=>{
    const admitted = new Set(seasonMembers(active,roster));
    return teamsFor(roster).filter(team=>admitted.has(team.id));
  };
  let plannedSeason, plannedRoster, plannedSchedule;

  function viewSeason() {
    if (!season?.rolling) return season;
    if (!rosterReady || !config) return null;
    if (season.format>=2) {
      if (season!==plannedSeason || members!==plannedRoster) {
        plannedSeason=season;
        plannedRoster=members;
        plannedSchedule=previewRegularSchedule(season,members);
      }
      const teams=currentTeams(season,members);
      const admitted=new Set(teams.map(team=>team.id));
      const waitingTeams=Object.entries(members).filter(([id])=>!admitted.has(id))
        .map(([id,member])=>({id,name:namesFor(member).name}));
      const resumeAt=regularGameResumeAt(season);
      const next=plannedSchedule?.next;
      return {...season,teams,waitingTeams,resumeAt,nextAt:next?.roundFixtures[0].kickoff || resumeAt || season.nextAt,
        fixtures:next?.fixtures || season.fixtures,byeSlots:next?.byeSlots || season.byeSlots,
        schedulePreview:plannedSchedule && {fixtures:plannedSchedule.fixtures,byeSlots:plannedSchedule.byeSlots}};
    }
    const teams = teamsFor(members,roundKickoff(season.firstKickoff,season.rounds-1));
    const next = season.published<season.rounds ? planOnlineRound(season,members) : null;
    const rests = season.rests.map((id,i)=>({id,round:i+1,kickoff:roundKickoff(season.firstKickoff,i)}));
    if (next) rests.push({id:next.rest,round:season.published+1,kickoff:season.nextAt});
    return {...season,teams,fixtures:season.fixtures.concat(next?.fixtures||[]),byeSlots:rests};
  }

  async function applyName(uid) {
    await runTransaction(db,async tx=>{
      const [r,c,s]=await Promise.all([tx.get(rosterRef),tx.get(clubRef()),tx.get(doc(db,'seasons',activeId()))]);
      const entry=r.data()?.members?.[uid];
      if(!entry?.effectiveSeason || s.data()?.number<entry.effectiveSeason || !c.exists())return;
      const next={name:entry.nextName,owner:entry.nextOwner};
      tx.update(clubRef(),{...next,nextName:'',nextOwner:''});
      tx.update(rosterRef,{['members.'+uid]:{...next,at:entry.at,...(entry.startingIds?{startingIds:entry.startingIds}:{})}});
    });
  }
  function publish() {
    if(config?.attendanceFrom)queueMicrotask(recordVisit);
    if(config?.dailyFA)queueMicrotask(syncFA);
    const entry=members[activeUid()];
    if(profile && config?.deviceGames && entry?.effectiveSeason && season?.number>=entry.effectiveSeason && nameSeason!==season.number){
      nameSeason=season.number;void applyName(activeUid()).catch(e=>{nameSeason=0;failed(e);});
    }
    const display = viewSeason();
    const inherited=carriedLineup(season,activeUid());
    const visibleSubmission=profile?.squadResetId && submitted?.entry!==profile.lineupHead?.entry ? null : submitted;
    const selected=visibleSubmission || inherited;
    const rankedPacksFrom=config?.rankedPacksFrom||0;
    const pastPacks=profile && [...new Set([...(profile.pastPacks||[]),...archivePacks,
      ...rankedPackIds(season,activeUid(),rankedPacksFrom,now())])];
    const renewal=profile && config?.browserRenewals ? readLocal(renewalKey()) : null;
    const visibleWallet=previewRenewal(economyWallet,renewal,profile?.owned);
    const inactive=archived(),checking=config?.attendanceFrom&&profile&&!rosterReady;
    listener?.({
      inactive:inactive?{name:profile.name,free:Math.max(0,10-Object.keys(members).length)}:null,
      attendance:config?.attendanceFrom?(visitComplete===visitKey()?'이번 시즌 접속 확인 완료 · 다음 시즌 참가 유지':'접속 기록 확인 중'):'',
      teamStyles, cachedProfile, dataScope:scope(), fa:config?.dailyFA ? {...fa.view}:null,club:!inactive&&!checking&&profile && {...visibleSquad(profile),...(entry?.effectiveSeason && entry.effectiveSeason<=season?.number?namesFor(entry):{}),pastPacks},season:display,results:resultMap,gifts,submitted:selected?.lineup,submittedAt:selected?.at,
      inherited:!!inherited && !visibleSubmission,loading:!!(loading||checking),error,schedulePending:!!scheduleDue(),
      trainingEnabled:!!config?.trainingEffectiveAt,matchTraining:config?.matchTraining===true,trainingGameSeq:bookSeq,
      trainingCoachesDisabled:config?.trainingCoachesDisabled===true,
      seasonPrizesFrom:config?.seasonPrizesFrom||0,rankedPacksFrom,archivePrizes,contractsAt:contracts(),expansionPack:config?.expansionPack,
      squadContractsAt:config?.squadContractsAt||0,
      rewardsFrom:config?.rewardsFrom || 0,
      packsPaused:config?.packsPaused===true,signupPacks:config?.signupPacks!==false,cardRelease:config?.catalogRelease===catalogRelease,
      firstLoginPackIds:config?.firstLoginPackIds||[],
      titleCounts:config?.titleCounts || {},
      economy:season?.engine===POSITION_ENGINE_VERSION ? {walletLoaded,wallet:visibleWallet||blankWallet(),market:economyMarket,request:economyRequest,
        packStatus,purchasing:purchases.has(activeUid()),upgradeStatus,upgradeReceipt,saleStatus,selling:!!directWork,
        pendingWear:bookReady&&bookSeq>(economyWallet?.gameSeq||0),starterIds:config?.starterIds||[],
        renewalPending:!!renewal,renewing:renewals.has(activeUid()),renewalCard:renewal?.key,renewalCards:renewal?[renewal.key,...(renewal.rest||[]).map(x=>x.key)]:[],
        renewalStatus:renewalMessage || (renewal?pendingRenewalText(renewal):''),
        randomUpgrade:!!config?.randomUpgradeAt,
        steppedUpgrade:!!config?.steppedUpgradesAt,
        upgradePending:!!config?.browserUpgrades && !!readLocal(upgradeKey()),upgrading:upgradeWork?.uid===activeUid() && !!upgradeWork} : null,
      needsLogin:!activeUid() && !loading, waiting:!!profile && !display?.teams?.some(team=>team.id===activeUid()),
      archives:season ? Array.from({length:season.number-1},(_,i)=>({id:'s'+(season.number-i-1),number:season.number-i-1})) : [],
    });
  }
  function failed(err) {
    error = err.code==='resource-exhausted' || /quota exceeded/i.test(err.message||'') ? quotaMessage :
      navigator.onLine===false?'연결이 끊겼습니다. 마지막으로 확인한 자료를 표시합니다.':
      err.code==='permission-denied' ? '이 구단이나 리그를 볼 권한이 없습니다.' : '서버에서 리그 정보를 불러오지 못했습니다.';
    loading = false;
    publish();
  }
  function unsubscribeSeason() {
    clearTimeout(syncTimer);syncGeneration++;seasonConfirmed=false;resultsReady=false;syncFailures=0;
    inputs.clear();
    seasonSubscriptions.forEach(stop=>stop());
    seasonSubscriptions = [];
    matchInputStop?.();
    matchInputStop=undefined;
    matchInputs={};
    candidates.clear();
    boundSeasonId = '';
    group=undefined;heldUntil=0;noticed.clear();
    season = undefined;
    resultMap = {};
    submitted = undefined;
  }
  function syncScores(id,active) {
    const generation=++syncGeneration,store=recordFor(id);
    clearTimeout(syncTimer);
    const confirmed=(active.fixtures||[]).filter(f=>!f.cancelled).length-active.pending;
    resultsReady=Number.isFinite(confirmed) && Object.keys(store.scores).length>=confirmed;
    resultMap={...store.scores};
    store.sync(active).then(()=>{
      if(generation!==syncGeneration)return;
      resultMap={...store.scores};resultsReady=true;syncFailures=0;
      publish();resumeDirectSale();
    },err=>{
      if(generation!==syncGeneration)return;
      resultsReady=false;
      const delay=Math.min(300000,(err.code==='resource-exhausted'?60000:2500)*2**Math.min(syncFailures++,6));
      syncTimer=setTimeout(()=>{if(generation===syncGeneration)syncScores(id,active);},delay);
      failed(err);
    });
  }
  function bindSeason(id) {
    unsubscribeSeason();
    if (!id) return;
    boundSeasonId = id;
    let legacyStop;
    const listenLegacy=()=>onSnapshot(collection(db,'seasons',id,'results'),{includeMetadataChanges:true},snap=>{
      if(boundSeasonId!==id)return;
      const next={...resultMap};
      for(const change of snap.docChanges({includeMetadataChanges:true})){
        if(change.doc.metadata.hasPendingWrites)continue;
        if(change.type==='removed')delete next[change.doc.id];
        else next[change.doc.id]=change.doc.data();
      }
      resultMap=next;resultsReady=!snap.metadata.fromCache;
      publish();resumeDirectSale();
    },failed);
    seasonSubscriptions.push(onSnapshot(doc(db,'seasons',id),{includeMetadataChanges:true},snap=>{
      if(snap.metadata.hasPendingWrites || boundSeasonId!==id)return;
      season = snap.data();
      seasonConfirmed=!snap.metadata.fromCache;
      if(season && seasonConfirmed && season.format>=2)syncScores(id,season);
      else if(seasonConfirmed && !season)resultsReady=true;
      else if(season && !(season.format>=2) && !legacyStop)legacyStop=listenLegacy();
      if(config && activeUid())void refreshArchives(activeUid(),id,season?.number);
      recoverPurchase();
      publish();
      resumeDirectSale();
      recoverUpgrade();
      void resumeRenewal();
    },failed),()=>legacyStop?.());
    seasonSubscriptions.push(onSnapshot(query(entries(id,activeUid()),orderBy('at','desc'),limit(1)),{includeMetadataChanges:true},snap=>{
      if(snap.metadata.hasPendingWrites)return;
      const latest=snap.docs[0]?.data();
      submitted=latest && {lineup:latest.lineup,at:latest.at?.toMillis(),entry:snap.docs[0].id};
      publish();
    },failed));
  }
  function syncSeasonSubscription() {
    const id = profile && config ? activeId() : '';
    if (id!==boundSeasonId) bindSeason(id);
    if (!id || !config?.browserMatchCalculation || (config.deviceGames && !config.deviceGamesPaused)) {
      matchInputStop?.();
      matchInputStop=undefined;
      matchInputs={};
      return;
    }
    if (!matchInputStop) matchInputStop=onSnapshot(collection(db,'seasons',id,'matchInputs'),snap=>{
      matchInputs=Object.fromEntries(snap.docs.map(row=>[row.id,row.data()]));
      publish();
    },err=>console.warn('경기 계산 입력을 불러오지 못했습니다.',err.code));
  }
  function syncRosterSubscription() {
    if (!profile || rosterStop) return;
    rosterStop = onSnapshot(rosterRef,snap=>{
      members = snap.data()?.members || {};
      rosterReady = true;
      const uid = activeUid();
      if (config && !config.attendanceFrom && uid && profile?.createdAt && !members[uid] && !enrollment) {
        const {name,owner,createdAt:at} = profile;
        enrollment = setDoc(rosterRef,{members:{[uid]:{name,owner,at,...(profile.startingIds?{startingIds:profile.startingIds}:{})}}},{merge:true})
          .catch(err=>{ if (err.code!=='permission-denied') failed(err); })
          .finally(()=>{ enrollment=undefined; });
      }
      publish();
    },failed);
  }
  async function syncClock() {
    if (clockWork) return clockWork;
    clockWork = (async () => {
      const start = performance.now();
      const clockKey=scope()+'/clock',cached=readLocal(clockKey);
      const age=Date.now()-cached?.at;
      if(age>=0 && age<TIME_VALID_MS && Number.isFinite(cached?.offset) && Math.abs(cached.offset)<60000){
        baseTime=Date.now()+cached.offset;baseTick=start;syncAt=start-age;clockReady=true;return;
      }
      const clockRef = doc(db,'clock',activeUid());
      await timeout(setDoc(clockRef,{at:serverTimestamp()}));
      const snap = await timeout(getDocFromServer(clockRef));
      const timestamp = snap.data()?.at;
      if (!timestamp) throw new Error('서버 시각을 확인할 수 없습니다.');
      baseTime = timestamp.toMillis();
      baseTick = (start + performance.now())/2;
      syncAt = performance.now();
      writeLocal(clockKey,{at:Date.now(),offset:baseTime+(syncAt-baseTick)-Date.now()});
      clockReady = true;
    })().finally(() => { clockWork = undefined; });
    return clockWork;
  }
  function bindUser(user) {
    visitComplete=visitPending='';retryVisit=0;
    void fa.refresh(null);
    teamStyles={};seasonCache.clear();cachedProfile=false;
    clearTimeout(giftTimer);giftTimer=undefined;marketStop?.();giftStop?.();marketStop=giftStop=undefined;
    subscriptions.forEach(stop=>stop());
    subscriptions = [];
    unsubscribeSeason();
    rosterStop?.();
    rosterStop=undefined;
    rosterReady=false;
    enrollment=undefined;
    members={};
    gifts=[];
    archiveLookup='';archivePacks=[];archivePrizes=[];nameSeason=0;bookStop?.();bookStop=undefined;bookSeq=0;bookReady=false;creditRetry=0;creditWork=undefined;noticed.clear();records.clear();
    economyWallet=economyMarket=economyRequest=undefined;
    walletReady=false;walletLoaded=false;
    clearTimeout(renewalTimer);renewalFailures=renewalPausedUntil=0;renewalMessage='';
    directWork=undefined;
    clearSaleRetry();
    packStatus='';
    upgradeWork=undefined;
    clearTimeout(upgradeRetry);upgradePause=upgradeReceipt=undefined;
    upgradeStatus='';
    economyBound=false;
    queued.clear();
    heads.clear();analysis.clear();
    profile = config = undefined;
    clockReady = false;
    syncAt = -Infinity;
    error = '';
    loading = !!user;
    publish();
    if (!user) return;
    let ownRead = false;
    let configRead = false;
    const ready = () => { if(error===quotaMessage && ownRead && configRead)error=''; loading = !(ownRead && configRead); publish(); };
    const watchEconomy=()=>{
      if (profile && config?.deviceGames && !bookStop) {
        bookStop=onSnapshot(doc(db,'matchBooks',user.uid),{includeMetadataChanges:true},s=>{
          if(s.metadata.hasPendingWrites || activeUid()!==user.uid)return;
          bookSeq=s.data()?.seq||0;bookReady=!s.metadata.fromCache;publish();void credits()?.catch(failed);
        },failed);
      }
      if (!profile || !config?.economySeason || economyBound) return;
      economyBound=true;
      subscriptions.push(onSnapshot(doc(db,'wallets',user.uid),{includeMetadataChanges:true},snap=>{
        if(activeUid()!==user.uid)return;
        walletReady=!snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
        if(walletReady)walletLoaded=true;
        economyWallet=snap.data();watchDetails(); publish();resumeDirectSale();recoverUpgrade();
        void resumeRenewal();
      },failed));
      subscriptions.push(onSnapshot(doc(db,'economyRequests',user.uid),snap=>{
        economyRequest=snap.data();watchDetails();
        if(economyRequest?.id===saleRetry?.id && economyRequest?.status!=='pending')clearSaleRetry();
        publish();
        resumeDirectSale();
        recoverUpgrade();
      },failed));
      watchDetails();
    };
    let stylesBound=false;
    subscriptions.push(onSnapshot(clubRef(),{includeMetadataChanges:true},snap=>{
      if(activeUid()!==user.uid || snap.metadata.hasPendingWrites)return;
      cachedProfile=snap.metadata.fromCache;
      profile = snap.data();watchDetails();
      if(profile && !stylesBound && !cachedProfile){
        stylesBound=true;
        subscriptions.push(onSnapshot(query(collection(db,'clubLooks'),limit(32)),rows=>{
          if(activeUid()!==user.uid)return;
          teamStyles=Object.fromEntries(rows.docs.map(row=>[row.id,row.data()]));
          publish();
        },err=>{if(err.code!=='resource-exhausted')stylesBound=false;}));
      }
      recoverPurchase();
      recoverUpgrade();
      watchEconomy();
      syncRosterSubscription();
      syncSeasonSubscription();
      ownRead = true;
      ready();
    },failed));
    subscriptions.push(onSnapshot(configRef,snap=>{
      config = snap.data();syncEditions(config);watchDetails();
      watchEconomy();
      syncSeasonSubscription();
      if (!config) error = '아직 서버에 리그 설정이 없습니다.';
      else if(error==='아직 서버에 리그 설정이 없습니다.')error='';
      configRead = true;
      ready();
      recoverUpgrade();
    },failed));
    watchDetails();
    syncClock().catch(()=>{});
  }
  async function lineupEntryAt(active,team,cutoff) {
    const latest = query(entries(active.id,team.id),where('at','<',Timestamp.fromMillis(cutoff)),orderBy('at','desc'),limit(1));
    const snap = await getDocsFromServer(latest);
    const selected=snap.docs[0]?.data();
    if (selected) return {lineup:selected.lineup,at:selected.at.toMillis(),source:'submitted'};
    const carried=carriedLineup(active,team.id,cutoff);
    return carried ? {...carried,source:'carried'} : {lineup:team.lineup,source:'default'};
  }
  async function findLineup(active,team,cutoff) {
    return (await lineupEntryAt(active,team,cutoff)).lineup;
  }
  async function publishSchedule() {
    const id=activeId();
    const path=doc(db,'seasons',id);
    const stored = await timeout(runTransaction(db,async tx=>{
      const [current,roster] = await Promise.all([tx.get(path),tx.get(rosterRef)]);
      const registered=roster.data()?.members || {};
      const currentSeason=current.data();
      if (!currentSeason) {
        const first=Object.entries(registered).sort((a,b)=>a[1].at.toMillis()-b[1].at.toMillis()||a[0].localeCompare(b[0])).slice(0,2);
        if (id!=='s1' || first.length<2) return null;
        const openedAt=Math.max(first[1][1].at.toMillis(),config.scheduleFrom||0), firstKickoff=nextMatchSlot(openedAt);
        const initial={id,number:1,seed:openedAt,engine:LEGACY_ENGINE_VERSION,rolling:true,openedAt,firstKickoff,
          openers:first.map(([uid])=>uid),rounds:ONLINE_ROUNDS,published:0,nextAt:firstKickoff,fixtures:[],rests:[],roundFixtures:[],byMatch:{}};
        tx.set(path,initial);
        return {season:initial,registered,changed:true};
      }
      if (currentSeason.format>=2) {
        if (currentSeason.closedAt || (currentSeason.circuit&&currentSeason.pending)) return null;
        const time = now();
        let change;
        if(time>=decemberPreparationAt && needsDecemberUpgrade(currentSeason)){
          change=decemberUpgrade(currentSeason);
        } else if (currentSeason.phase==='regular' && !currentSeason.regularEnd && roundDrawTime(currentSeason,regularSlot(currentSeason,registered))<=time) {
          change=planRegularRound(currentSeason,registered);
        } else if (phaseDue(currentSeason,time)) {
          change=advancePlayoff(currentSeason,currentTeams(currentSeason,registered),resultMap,time);
        }
        if (!change) return null;
        for (const game of change.roundFixtures || []) if(!game.cup)tx.set(ref(id,'fixtures',game.id),game);
        tx.update(path,change);
        return {season:{...currentSeason,...change},registered,changed:true};
      }
      if (!currentSeason.rolling || currentSeason.published>=currentSeason.rounds || currentSeason.nextAt>now()) {
        return {season:currentSeason,registered};
      }
      const plan=planOnlineRound(currentSeason,registered);
      if (!plan) return {season:currentSeason,registered};
      const change={
        published:currentSeason.published+1,nextAt:roundKickoff(currentSeason.firstKickoff,currentSeason.published+1),
        fixtures:currentSeason.fixtures.concat(plan.fixtures),rests:currentSeason.rests.concat(plan.rest),roundFixtures:plan.fixtures,
        activeIds:plan.fixtures.flatMap(f=>[f.home,f.away]).concat(plan.rest?[plan.rest]:[]),
        byMatch:{...currentSeason.byMatch,...Object.fromEntries(plan.fixtures.map(game=>[game.id,game]))},
      };
      tx.update(path,change);
      return {season:{...currentSeason,...change},registered,changed:true};
    }));
    if (stored && id===activeId()) {
      if (!season || (stored.season.published ?? 0) >= (season.published ?? 0)) season=stored.season;
      members={...stored.registered,...members};
      publish();
    }
    return !!stored?.changed;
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
      tx.set(leaseRef,{uid:activeUid(),tab,until:Math.floor(now()+LEASE_MS),engine:fixtureEngine(active,fixture.kickoff),
        ...lineupPolicy(active,fixture.kickoff)});
      return true;
    });
    if (!claimed) return false;
    let [home,away] = await Promise.all([fixture.home,fixture.away].map(teamId=>findLineup(active,
      active.teams?.find(team=>team.id===teamId) || {id:teamId,lineup:defaultLineup(members[teamId]?.startingIds||config.starterIds,cards)},fixture.kickoff)));
    if (contracts() && fixture.kickoff>=contracts()) {
      [home,away]=await Promise.all([home,away].map(async (lineup,index)=>{
        const uid=index?fixture.away:fixture.home;
        const contract=(await getDocFromServer(doc(db,'clubs',uid))).data();
        if (!contract) return lineup;
        const legal=contractLineup(contract,lineup,cards,contracts(),fixture.kickoff);
        if (!legal) throw new Error('유효한 계약을 가진 선발 11명을 구성할 수 없습니다.');
        return legal;
      }));
    }
    const growth=config.trainingEffectiveAt && fixture.kickoff>=config.trainingEffectiveAt
      ? await Promise.all([workshop.matchGrowth(fixture.home,home,fixture.kickoff),workshop.matchGrowth(fixture.away,away,fixture.kickoff)])
      : undefined;
    await loadDetails([...home.ids,...away.ids]);
    const match = playoffResult(simulateMatch(active,fixture,home,away,cards,growth),fixture);
    return runTransaction(db,async tx=>{
      const seasonRef = doc(db,'seasons',id);
      const tableRefs = fixture.playoff || active.tableFormat===2 ? [] : [ref(id,'table',fixture.home),ref(id,'table',fixture.away)];
      const [old,lease,current,...table] = await Promise.all([tx.get(resultRef),tx.get(leaseRef),
        active.format>=2 ? tx.get(seasonRef) : null,...tableRefs.map(r=>tx.get(r))]);
      if (old.exists()) return true;
      const held = lease.data();
      if (!held || held.tab!==tab || held.until<=now()) return false;
      tx.set(resultRef,{...match,...lineupPolicy(active,fixture.kickoff),settledAt:serverTimestamp(),tab});
      tableRefs.forEach((record,index)=>tx.set(record,{p:(table[index].data()?.p||0)+1,lastMatch:fixture.id}));
      if (current) tx.update(seasonRef,{...regularResultUpdate(current.data(),fixture),pending:current.data().pending-1,lastSavedMatch:fixture.id});
      return true;
    });
  }
  async function requestOfficialMatch(active,fixture) {
    const key=active.id+'/'+fixture.id;
    if (queued.has(key)) return;
    const path=ref(active.id,'economyQueue',fixture.id);
    await runTransaction(db,async tx=>{
      const [job,result]=await Promise.all([tx.get(path),tx.get(ref(active.id,'results',fixture.id))]);
      if (!job.exists() && !result.exists()) tx.set(path,{uid:activeUid(),at:serverTimestamp()});
    });
    queued.add(key);
  }
  async function submitMatchCandidate(active,fixture) {
    const input=matchInputs[fixture.id];
    if (!input || input.deadline<now() || candidates.has(fixture.id)) return;
    await loadDetails([...input.home.lineup.ids,...input.away.lineup.ids]);
    if (active.id!==season?.id || input.deadline<now()) return;
    const path=ref(active.id,'matchCandidates',fixture.id), uid=activeUid();
    if (!uid) return;
    const payload=compactMatchResult(runPreparedMatch({...active,positionVersion:fixture.kickoff>=config.positionsAt?2:1,balanceVersion:fixture.kickoff>=config.balanceAt?2:1,matchTimingAt:config.matchTimingAt},fixture,input,cards));
    try {
      await runTransaction(db,async tx=>{
        const old=await tx.get(path);
        if (!old.exists()) tx.set(path,{uid,payload,at:serverTimestamp()});
      });
    } catch (error) {
      if (error.code!=='permission-denied' || (!(await getDocFromServer(path)).exists() && input.deadline>=now())) throw error;
    }
    candidates.add(fixture.id);
  }
  async function packPrefs(options,ids){
    if(!config?.browserSales||!config.deviceGames||(!options?.B&&!options?.C))return;
    await loadSummaries(ids).catch(()=>{});
    return {...options,tiers:new Map(ids.map(id=>[id,cards.get(id)?.tier]))};
  }
  async function revealPack(id,options) {
    const uid=activeUid();
    const profileRef = clubRef();
    const earned=isEarnedReward(id);
    const {invite,deckId}=await runTransaction(db,async tx=>{
      const snap=(await tx.get(profileRef)).data();
      if (snap.receiptIds.includes(id)) throw new Error('이미 개봉한 팩입니다.');
      if (snap.pendingPack) {
        if ((snap.pendingReward || snap.pendingPack)!==id) throw new Error('열고 있는 팩을 먼저 확인해 주세요.');
        return {invite:snap.invite,deckId:snap.pendingPack};
      }
      const sequence=(snap.rewardOpened || 0)+1;
      if(earnedStockWaiting(snap,id))throw Error('보상 팩을 준비하고 있습니다. 다음 보충 후 같은 보상을 열 수 있습니다.');
      const deckId=earned ? rewardDeckId(sequence) : id;
      tx.update(profileRef,{pendingPack:deckId,tickets:snap.tickets-(id.startsWith('p-')?4:0),
        ...(earned?{pendingReward:id}:{})});
      return {invite:snap.invite,deckId};
    });
    const path=doc(db,'invites',invite,'packs',deckId);
    let pack;
    try {
      pack=(await getDocFromServer(path)).data();
    } catch (error) {
      if (error.code==='permission-denied' && (await getDocFromServer(profileRef)).data()?.receiptIds.includes(id)) {
        throw new Error('이미 개봉한 팩입니다.');
      }
      throw error;
    }
    if (!pack) throw new Error('팩 내용을 불러오지 못했습니다. 개봉을 다시 눌러 주세요.');
    const prefs=await packPrefs(options,pack.cards);
    return withProjectionWallet(walletReady?economyWallet:undefined,()=>activeUid()===uid,hint=>runTransaction(db,async tx=>{
      const snap = (await tx.get(profileRef)).data();
      if(activeUid()!==uid)throw new Error('구단이 변경되었습니다.');
      if (snap.receiptIds.includes(id)) return {cards:pack.cards,alreadyRedeemed:true};
      if (snap.pendingPack!==deckId || (snap.pendingReward || snap.pendingPack)!==id) throw new Error('팩 개봉 상태가 바뀌었습니다.');
      const {owned,duplicates,fresh} = unpackCards(snap.owned,pack.cards);
      const {kept,wallet,sale}=await settleOpenedCards(db,tx,uid,deckId,snap,pack.cards,owned,hint?prefs:null,hint);
      const version=config?.deviceGames && kept.length!==snap.owned.length && writeMatchProjection(db,tx,uid,kept,wallet??(await tx.get(doc(db,'wallets',uid))).data());
      const {fields,bonus}=packCredit(snap,pack.cards,duplicates,!id.startsWith('p-')&&!CHOICES.includes(id));
      tx.update(profileRef,{owned:kept,...fields,pendingPack:'',receiptIds:[...snap.receiptIds,id],
        ...(earned?{pendingReward:'',rewardOpened:pack.sequence,...(snap.earnedThrough-pack.sequence<=4?{rewardStockLow:true}:{})}:{})});
      return {cards:pack.cards,duplicates,bonus,fresh,version,sale};
    }));
  }
  return {
    faReload(){fa.reload();syncFA();},
    async faOffer(id){
      const sale=await fa.offer(id);
      return sale&&(!config?.attendanceFrom||members[sale.seller])?sale:null;
    },
    async faListings(more){
      const result=await fa.listings(more);
      if(config?.attendanceFrom)result.items=result.items.filter(s=>members[s.seller]);
      return result;
    },faHistory:fa.history,
    async faAction(action){
      const u=activeUid();
      if(!u||!config?.dailyFA)throw Error('FA 시장 준비 중입니다.');
      if(!clockReady||performance.now()-syncAt>TIME_VALID_MS)await syncClock();
      if(['list','buy'].includes(action.op))await credits(true);
      if(activeUid()!==u)throw Error('구단이 변경되었습니다.');
      const result=await transactFA(db,u,action,now);
      syncFA();
      return result;
    },
    setView(page){view=page;watchDetails();if(config?.dailyFA)syncFA();},
    async saveFavorites(ids){
      if(!Array.isArray(ids)||ids.length>300||ids.some(id=>!profile?.owned.includes(id)))throw Error('보유 선수만 300명까지 보호할 수 있습니다.');
      await timeout(updateDoc(clubRef(),{favorites:[...new Set(ids)]}));
    },
    async saveClubExtras({style,goal,progress}){
      const uid=activeUid(), path=clubRef();
      if(!uid||!profile)throw Error('구단을 먼저 확인해 주세요.');
      if(style)await timeout(setDoc(doc(db,'clubLooks',uid),style));
      if(goal||progress)await timeout(runTransaction(db,async tx=>{
        const current=(await tx.get(path)).data();
        if(!current||uid!==activeUid())throw Error('구단이 변경됐습니다.');
        if(goal && goal.sid!==season?.id)throw Error('시즌이 변경됐습니다.');
        const fields={};
        if(goal)fields.goal=goal;
        if(progress){
          const merged=mergeProgress(current.progress,progress);
          if(JSON.stringify(current.progress)!==JSON.stringify(merged))fields.progress=merged;
        }
        if(Object.keys(fields).length)tx.update(path,fields);
      }));
    },
    async seasonHistory(id){
      if(id===season?.id)return {season:viewSeason(),results:resultMap};
      if(!/^s[1-9][0-9]*$/.test(id))throw Error('시즌을 확인하세요.');
      const uid=activeUid(), key=historyScope()+'/archive-2/'+id;
      if(!seasonCache.has(key))seasonCache.set(key,(async()=>{
        let past=readLocal(key);
        if(!past?.closedAt)past=(await getDocFromServer(doc(db,'seasons',id))).data();
        if(!past||uid!==activeUid())throw Error('시즌 기록을 확인할 수 없습니다.');
        if(past.closedAt)writeLocal(key,past);
        const store=recordFor(id);await store.sync(past);
        return {season:past,results:{...store.scores}};
      })().catch(err=>{seasonCache.delete(key);throw err;}));
      return seasonCache.get(key);
    },
    resumeDirectSale:()=>resumeDirectSale(economyRequest,true),
    resumeUpgrade:manualUpgrade,
    resumeRenewal:()=>resumeRenewal(true),
    async upgradeHistory(card) {
      const list=collection(db,'wallets',activeUid(),'ledger');
      const snap=await timeout(getDocsFromServer(query(list,where('card','==',card),limit(20))));
      return snap.docs.map(row=>row.data()).filter(row=>row.kind==='upgrade'&&row.outcome);
    },
    readGrantNotices:()=>timeout(readGrantNotices(db,activeUid())),
    acknowledgeGrantNotices:notice=>timeout(acknowledgeGrantNotices(db,activeUid(),notice)),
    async economyAction(action) {
      if(action.kind==='pack' && config?.packsPaused)throw Error('카드팩 구매가 일시 중지되었습니다.');
      if (season?.engine!==POSITION_ENGINE_VERSION) throw new Error('구단 포인트 기능은 새 시즌부터 이용할 수 있습니다.');
      if(action.auto&&(!config?.browserUpgrades||!config.deviceGames))throw Error('자동 강화를 사용할 수 없습니다.');
      if(action.kind==='upgrade' && config?.browserUpgrades && config.deviceGames)return upgrade(action);
      if(action.kind==='renew' && config?.deviceGames){
        // An older cached setting must not send another renewal to the scheduled worker.
        if(!config.browserRenewals){
          const latest=(await timeout(getDocFromServer(configRef))).data();
          if(!latest?.browserRenewals)throw Error('기기 계약 연장 설정을 확인 중입니다. 잠시 뒤 다시 시도해 주세요.');
          config=latest;
        }
        return queueRenewal(action);
      }
      if(action.kind==='renew'&&action.items)throw Error('기기 계약 연장 기능을 확인해 주세요.');
      await credits(true);
      if (action.kind==='pack' && config?.browserPacks) {
        await purchase(true);
        return '미개봉 팩 1개를 받았습니다.';
      }
      const path=doc(db,'economyRequests',activeUid());
      const direct=action.kind==='sell' && config?.browserSales===true;
      const sale=action.packSale;
      if(sale&&(!direct||!sale.version||sale.uid!==activeUid()))throw Error('자동 판매 보류');
      const request={id:sale?.id||crypto.randomUUID(),kind:action.kind,key:action.key||'',keys:direct?saleOrder(action.keys||[]):action.keys||[],
        amount:action.amount||0,confirmed:!!action.confirmed,market:action.market||'',at:serverTimestamp(),status:'pending',
        ...(direct ? {route:'direct',processed:0,awarded:0,receipt:''} : {})};
      await timeout(runTransaction(db,async tx=>{
        if ((await tx.get(path)).data()?.status==='pending') throw new Error('처리 중인 거래가 있습니다.');
        if(sale){
          const current=await tx.get(doc(db,'matchBooks',sale.uid,'source','current'));
          if(activeUid()!==sale.uid||current.data()?.version!==sale.version)throw Error('선수단 변경으로 자동 판매 보류');
        }
        tx.set(path,request);
      }));
      if (direct) resumeDirectSale(request);
      return direct ? '판매를 처리하고 있습니다.' : '거래를 접수했습니다.';
    },
    async pastMarkets() {
      const snap=await timeout(getDocsFromServer(query(collection(db,'faHistory'),orderBy('closesAt','desc'),limit(6))));
      return snap.docs.map(doc=>doc.data());
    },
    async olderWallet(after) {
      const list=collection(db,'wallets',activeUid(),'ledger');
      const snap=await timeout(getDocsFromServer(query(list,orderBy('at','desc'),orderBy(documentId(),'desc'),
        startAfter(after.at,after.id),limit(20))));
      return snap.docs.map(doc=>doc.data());
    },
    async walletRecord(id) {
      return (await timeout(getDocFromServer(doc(db,'wallets',activeUid(),'ledger',id)))).data();
    },
    quizClock:now,
    async answerQuiz(day,topic,choice) {
      if (!clockReady || performance.now()-syncAt>TIME_VALID_MS) await syncClock();
      if (!config?.rewardsFrom || day!==quizDay(now())) throw new Error('오늘의 퀴즈가 바뀌었습니다.');
      if (!Number.isInteger(choice) || quizQuestion(day,topic)?.[2]!==choice) return false;
      const id=quizRewardId(day,topic), path=clubRef();
      return timeout(runTransaction(db,async tx=>{
        const snap=(await tx.get(path)).data();
        const earned=snap.quizEarned || [];
        if (!earned.includes(id)) tx.update(path,{lastQuiz:{day,topic,choice},quizEarned:[...earned,id]});
        return true;
      }));
    },
    loadWorkshop:()=>timeout(workshop.loadWorkshop()),
    trainingProgress:details=>timeout(workshop.progress(details)),
    startTraining:(id,skill)=>timeout(workshop.startTraining(id,skill)),
    claimTraining:id=>timeout(workshop.claimTraining(id)),
    cancelTraining:(id,started)=>timeout(workshop.cancelTraining(id,started)),
    async publicLineup(id,{withUpgradeLevels=false}={}) {
      const user=historyScope(),active=viewSeason();
      const key=JSON.stringify([user,active?.id,active?.round,active?.pending,id,withUpgradeLevels,Math.floor(now()/3600000)]);
      const saved=analysis.get(key);
      if(saved&&performance.now()<saved.until)return structuredClone(await saved.work);
      const work=this.readPublicLineup(id,withUpgradeLevels);
      analysis.set(key,{work,until:performance.now()+15000});
      if(analysis.size>24)analysis.delete(analysis.keys().next().value);
      try{
        const value=await work;
        if(user!==historyScope())return null;
        return structuredClone(value);
      }catch(err){analysis.delete(key);throw err;}
    },
    async readPublicLineup(id,withUpgradeLevels){
      const active=viewSeason();
      const team=active?.teams.find(candidate=>candidate.id===id);
      if (!team) return null;
      const cutoff=Math.floor(now())+1;
      const [selection,versions]=await Promise.all([
        timeout(lineupEntryAt(active,team,cutoff)),
        withUpgradeLevels && config?.deviceGames ? timeout(getDocsFromServer(query(
          collection(db,'matchBooks',id,'versions'),orderBy('at','desc'),limit(1)))) : null,
      ]);
      const [growth]=await Promise.all([
        config?.trainingEffectiveAt ? timeout(workshop.matchGrowth(id,selection.lineup,cutoff)) : {},
        loadDetails(selection.lineup.ids),
      ]);
      const players=versions?.docs[0]?.get('players')||{};
      const upgradeLevels=versions && Object.fromEntries(selection.lineup.ids.map(key=>[key,players[key]?.level||0]));
      const enhancements=Object.fromEntries(selection.lineup.ids.filter(key=>players[key]?.level)
        .map(key=>[key,cardEnhancement(players[key])]));
      return {...selection,growth,upgradeLevels,enhancements};
    },
    async extendContract(id,materials,requestId) {
      if (!contracts()) throw new Error('계약 연장이 비활성 상태입니다.');
      await syncClock();
      const uid=activeUid(), path=clubRef(), receipt=doc(db,'contractRenewals',requestId);
      const staff=doc(db,'workshops',uid);
      const issuedAt=Math.floor(now());
      return timeout(runTransaction(db,async tx=>{
        const [old,clubSnap,work]=await Promise.all([tx.get(receipt),tx.get(path),tx.get(staff)]);
        if (old.exists()) return old.data();
        const club=clubSnap.data();
        const protectedIds=[...(club.lineupHead?.ids||submitted?.lineup.ids||[]),...(work.data()?.slots||[])];
        const quote=quoteRenewal({club,id,materials,cards,protectedIds,effectiveAt:contracts(),now:issuedAt});
        if (quote.points<quote.cost) throw new Error('재료 카드 점수가 부족합니다.');
        const owned=club.owned.filter(card=>!materials.includes(card));
        const renewals={...club.contracts,[id]:quote.expires};
        tx.update(path,{owned,contracts:renewals,lastRenewal:requestId});
        tx.set(receipt,{uid,card:id,materials,expires:quote.expires,issuedAt,at:serverTimestamp()});
        return quote;
      }));
    },
    online:true,ground:()=>groundInfo(db,activeUid()),expand:level=>expand(db,activeUid(),level,now),refreshGameCredits:()=>credits(),get uid() { return activeUid(); },now,clock:now,scheduleDue,
    async login() {
      await setPersistence(auth,browserLocalPersistence);
      if (emulator) await signInAnonymously(auth);
      else await signInWithPopup(auth,new GoogleAuthProvider());
    },
    logout:() => signOut(auth),
    start(onChange) {
      listener = onChange;
      publish();
      watchRecovery(db,()=>{
        if(!activeUid())return;
        if(error===quotaMessage)error='';
        if(!clockReady)syncClock().catch(()=>{});
        if(profile && config){
          resumeDirectSale();recoverUpgrade();recoverPurchase();void resumeRenewal();
          creditRetry=0;void credits()?.catch(failed);
        }
        publish();
      });
      onAuthStateChanged(auth,bindUser,failed);
    },
    async rejoin(){
      const uid=activeUid();
      if(!uid||!archived())return;
      if(cachedProfile)throw Error('온라인 연결 후 다시 시도해 주세요.');
      await runTransaction(db,async tx=>{
        const [r,c,cfg]=await Promise.all([tx.get(rosterRef),tx.get(clubRef()),tx.get(configRef)]);
        if(r.data().members[uid])return;
        if(Object.keys(r.data().members).length>=10)throw Error('현재 빈자리가 없습니다.');
        const {name,owner,startingIds}=c.data();
        tx.set(rosterRef,{members:{[uid]:{name,owner,at:serverTimestamp(),...(startingIds?{startingIds}:{})}}},{merge:true});
        tx.set(doc(db,'seasonVisits',cfg.data().seasonId),{[uid]:serverTimestamp()},{merge:true});
      });
    },
    async register({name,owner}) {
      if (!config) throw new Error('리그 설정을 불러오지 못했습니다.');
      const uid = activeUid();
      const profileRef = clubRef();
      const available = query(collection(db,'invites'),where('ownerUid','==',''),limit(1));
      for (let attempt=0;attempt<10;attempt++) {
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
            if(config.attendanceFrom){
              const cfg=await tx.get(configRef);
              tx.set(doc(db,'seasonVisits',cfg.data().seasonId),{[uid]:serverTimestamp()},{merge:true});
            }
            const startingIds=seat.data().startingIds;
            const owned=startingIds||config.starterIds;
            const starterInfo=startingIds?{startingIds}:{};
            if(config.deviceGames) writeMatchProjection(db,tx,uid,owned,null);
            tx.update(candidate.ref,{ownerUid:uid});
            tx.set(profileRef,{
              name,owner,nextName:'',nextOwner:'',invite:candidate.id,owned,...starterInfo,tickets:0,rewardStockLow:true,
              receiptIds:[],pastPacks:[],pendingPack:'',createdAt:serverTimestamp(),
              ...(seat.data().chooseFifth?{chooseFifth:true}:{}),progress:acquiredProgress({owned}),
            });
            tx.set(rosterRef,{members:{[uid]:{name,owner,at:serverTimestamp(),...starterInfo}}},{merge:true});
            return true;
          }));
          if (registered) return;
        } catch (error) {
          if (error.code!=='permission-denied' && error.code!=='aborted') throw error;
          const latest = await timeout(getDocFromServer(candidate.ref));
          if (latest.exists() && latest.data().ownerUid===''){
            if(config.attendanceFrom && error.code==='permission-denied')throw Error('참가 정원 또는 등록 상태를 확인해 주세요. 최대 10개 구단입니다.');
            throw error;
          }
        }
      }
      throw new Error('참가 자리를 확인하고 있습니다. 잠시 뒤 다시 시도해 주세요.');
    },
    async changeNames({name,owner}) {
      if(!config.deviceGames) return timeout(updateDoc(clubRef(),{nextName:name,nextOwner:owner}));
      const uid=activeUid();
      await timeout(runTransaction(db,async tx=>{
        const [r,s]=await Promise.all([tx.get(rosterRef),tx.get(doc(db,'seasons',activeId()))]);
        const old=r.data().members[uid];
        tx.update(clubRef(),{nextName:name,nextOwner:owner});
        tx.update(rosterRef,{['members.'+uid]:{...old,nextName:name,nextOwner:owner,effectiveSeason:s.data().number+1}});
      }));
    },
    async saveLineup(lineup) {
      if(lineup.grid===2)lineup={...lineup,grid:3};
      await credits(true);
      if (!viewSeason()?.teams?.some(team=>team.id===activeUid())) {
        throw new Error('이번 시즌에 참가한 구단만 라인업을 제출할 수 있습니다.');
      }
      if (!validateLineup(lineup,profile.owned,cards)) throw new Error('선발 선수를 확인해 주세요.');
      if (!expandedEngine(season.engine) && (!LEGACY_FORMATIONS.includes(lineup.formation) ||
          ['cells','roles','instructions'].some(field=>Object.hasOwn(lineup,field)))) {
        throw new Error('새 포메이션과 추가 전술은 다음 시즌부터 사용할 수 있습니다.');
      }
      const newContracts=season.engine===POSITION_ENGINE_VERSION;
      if (!contracts() && !newContracts) {
        await timeout(addDoc(entries(season.id,activeUid()),{at:serverTimestamp(),lineup}));
        return;
      }
      const next=season.fixtures.find(f=>!f.cancelled && f.kickoff>now() && [f.home,f.away].includes(activeUid()));
      if (lineup.ids.some(id=>newContracts ? condition(economyWallet,id).remaining===0 : contractEnd(profile,id,contracts())<=(next?.kickoff||now()))) {
        throw new Error('다음 경기 전에 계약이 만료되는 선수를 교체하세요.');
      }
      const entry=doc(entries(season.id,activeUid()));
      await timeout(runTransaction(db,async tx=>{
        tx.set(entry,{at:serverTimestamp(),lineup});
        tx.update(clubRef(),{lineupHead:{entry:entry.id,season:season.id,ids:lineup.ids}});
      }));
      // The committed timestamp, not the response time, determines eligibility at kickoff.
      if(submitted?.entry===entry.id && submitted.at)return submitted.at;
      return (await timeout(getDocFromServer(entry))).data()?.at?.toMillis();
    },
    async settle(onProgress) {
      if (!profile || !config || !seasonConfirmed || !resultsReady) return;
      if (!scheduleDue() && (season?.pending===0 || !season?.fixtures.some(f=>!f.cancelled && !resultMap[f.id] && f.kickoff<=now()))) return;
      const uid=activeUid(),sid=activeId();
      const cooldownKey=scope()+'/settlement-quota';
      return withLocalTurn('touchline:'+web.projectId+'/settle/'+sid,tab,async (owns,share)=>{
        const cooldown=readLocal(cooldownKey);
        if(cooldown?.until>Date.now())return {cooldown:true,until:now()+cooldown.until-Date.now(),progress:cooldown.progress};
        let progress;
        try{const result=await this.settleOwned((done,total,phase)=>{
        progress={done,total};
        share?.(done,total);onProgress(done,total,phase);
      },()=>owns() && activeUid()===uid && activeId()===sid);
        if(cooldown)writeLocal(cooldownKey,null);
        return result;
        }catch(error){
          if(error.code!=='resource-exhausted' && !/quota exceeded/i.test(error.message||''))throw error;
          const delay=!cooldown?.delay?30000:cooldown.delay<120000?120000:300000;
          writeLocal(cooldownKey,{until:Date.now()+delay,delay,progress});
          return {cooldown:true,until:now()+delay,progress};
        }
      },
        (wait,progress)=>{onProgress(progress?.done||0,progress?.total||Math.max(1,season?.pending||0),'other');
          return {waiting:true,until:now()+Math.max(50,wait)};});
    },
    async settleOwned(onProgress,owns) {
      if (!clockReady || performance.now()-syncAt>TIME_VALID_MS) await syncClock();
      if(canRoll()){
        const current=season,final=resultMap.p2m1,teams=currentTeams(current,members),entryAt=nextSeasonOpening(current,final);
        const prizes=config.seasonPrizesFrom && current.number>=config.seasonPrizesFrom &&
          current.fixtures.every(f=>f.cancelled || resultMap[f.id]) ? seasonPrizes(current,resultMap,now(),config.rankedPacksFrom) : undefined;
        await rollDeviceSeason({db,season:current,results:resultMap,final,teams,now,prizes,tableFormat:config.nextTableFormat,movementVersion:config.nextMovementVersion,tacticalVersion:config.nextTacticalVersion,carry:async()=>{
          const carried=await Promise.all(teamsFor(members,Infinity).map(async team=>{
            const chosen=await lineupEntryAt(current,team,entryAt);
            return chosen.source==='default' ? null : [team.id,{at:chosen.at,lineup:chosen.lineup}];
          }));
          return Object.fromEntries(carried.filter(Boolean));
        }});
        return;
      }
      const waitingForSchedule = scheduleDue();
      if (waitingForSchedule) {
        for (let i=0;i<=ONLINE_ROUNDS*2 && scheduleDue();i++) if (!await publishSchedule()) break;
      }
      const active = season;
      const due = active?.fixtures.filter(f=>!f.cancelled && !resultMap[f.id] && f.kickoff<=now()) || [];
      if (!due.length) return;
      if (config.deviceGames && !config.deviceGamesPaused && active.engine===POSITION_ENGINE_VERSION) {
        const batchScope=historyScope()+'/'+active.id;
        if(headScope!==batchScope){headScope=batchScope;heads=new Map();}
        const ordered=due.sort((a,b)=>a.kickoff-b.kickoff||a.id.localeCompare(b.id));
        const started=Math.floor(now());
        for(const f of ordered) if(!noticed.has(active.id+'/'+f.id))noticed.set(active.id+'/'+f.id,started);
        if(!group || group.sid!==active.id || ordered.every(f=>!group.ids.has(f.id)))group={sid:active.id,ids:new Set()};
        for(const f of ordered)group.ids.add(f.id);
        const total=group.ids.size;
        let done=[...group.ids].filter(id=>resultMap[id]).length;
        if(heldUntil>now()){onProgress(done,total,'other');return {waiting:true,until:heldUntil};}
        for(const f of ordered){
          if(activeId()!==active.id || !owns()) break;
          if(resultMap[f.id] || season?.scoreIds?.includes(f.id) || season?.pending===0)continue;
          onProgress(done,total,'device');
          const key=scope()+'/'+active.id+'/'+f.id;
          if(!gamesRunning.has(key)){
            const work=settleDeviceGame({db,teamStyles,active:{...active,formFrom:config.formFrom,formRevision:config.formRevision,positionVersion:f.kickoff>=config.positionsAt?2:1,balanceVersion:f.kickoff>=config.balanceAt?2:1,matchTimingAt:config.matchTimingAt,squadContractsAt:config.squadContractsAt},fixture:f,
              uid:activeUid(),tab,now,cards,starters:config.starterIds,randomUpgradeAt:config.randomUpgradeAt,
              cache:{scope:historyScope(),inputs,heads},owns,
              observed:noticed.get(active.id+'/'+f.id),loadDetails,onHeld:until=>{heldUntil=until+Math.floor(Math.random()*325);},
              findLineup:id=>findLineup(active,active.teams?.find(t=>t.id===id)||{id,lineup:defaultLineup(members[id]?.startingIds||config.starterIds,cards)},f.kickoff),
              growth:(id,lineup)=>config.trainingEffectiveAt && f.kickoff>=config.trainingEffectiveAt ? workshop.matchGrowth(id,lineup,f.kickoff,true):{}});
            gamesRunning.set(key,work);work.finally(()=>gamesRunning.delete(key)).catch(()=>{});
          }
          const saved=await timeout(gamesRunning.get(key));
          if(!saved){onProgress(done,total,heldUntil>now()?'other':'retry');return {waiting:true,until:heldUntil};}
          for(const id of [f.home,f.away])inputs.delete(active.id+'/'+f.id+'/'+id);
          done++;onProgress(done,total,'device');
        }
        return;
      }
      if (active.engine===POSITION_ENGINE_VERSION) {
        if (due.some(f=>!queued.has(active.id+'/'+f.id))) onProgress(0,due.length,'requesting');
        await Promise.all(due.map(fixture=>timeout(requestOfficialMatch(active,fixture))));
        if (config.browserMatchCalculation) {
          await Promise.all(due.map(fixture=>timeout(submitMatchCandidate(active,fixture))));
        }
        return {waiting:true,seasonId:active.id,requested:due.map(f=>f.id)};
      }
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
    async openPack(id,options) {
      if(config?.packsPaused || (config?.signupPacks===false && (id==='welcome' || id===config.expansionPack)))throw Error('현재 이 팩을 열 수 없습니다.');
      if(config?.squadContractsAt && bookSeq>(economyWallet?.gameSeq||0))await timeout(credits(true));
      if(isRankedPack(id)){
        const uid=activeUid(),settings=config;
        return timeout(openRankedPack(db,{uid,id,preferences:ids=>packPrefs(options,ids),walletHint:walletReady?economyWallet:undefined,deviceGames:settings.deviceGames,isCurrent:()=>activeUid()===uid,
          draw:async()=>packFor(await loadPackPool(settings),()=>crypto.getRandomValues(new Uint32Array(1))[0]/0x1_0000_0000,
            '',settings.catalogRelease?ODDS:LEGACY_ODDS)}),PACK_OPEN_LIMIT);
      }
      return timeout(revealPack(id,options),PACK_OPEN_LIMIT);
    },
    lastGiftBatch(){
      const saved=readLocal(scope()+'/last-gift-batch');
      const receipt=profile?.lastGift;
      return saved && receipt?.job===saved.job && receipt.index===saved.index &&
        saved.reset===(profile.squadResetId||'') && Array.isArray(saved.cards) && saved.cards.length===15 ? saved:null;
    },
    async yearGift(kind,key,count){
      const uid=activeUid();
      if(kind!=='lotto'){
        if(readLocal(renewalKey())||economyRequest?.status==='pending')throw Error('거래가 끝난 뒤 사용해 주세요.');
        await credits(true);
      }
      return redeemYearGift(db,uid,kind,key,count,()=>activeUid()===uid);
    },
    async christmas(job,pick){
      const uid=activeUid();
      if(!uid||config?.packsPaused)throw Error('카드팩을 열 수 없습니다.');
      await credits(true);
      return timeout(claimChristmas(db,uid,job,pick,()=>activeUid()===uid),PACK_OPEN_LIMIT);
    },
    async openGift(id,index,count=1,prefs,cursor) {
      if(config?.packsPaused)throw Error('카드팩 개봉이 일시 중지되었습니다.');
      if(config?.squadContractsAt && bookSeq>(economyWallet?.gameSeq||0))await timeout(credits(true));
      const uid=activeUid();
      const live=()=>activeUid()===uid&&!config?.packsPaused;
      const hint=gifts.find(g=>g.id===id);
      const open=data=>openGiftPack(db,uid,id,index,live,config?.deviceGames,data,count,
        result=>{if(activeUid()===uid)writeLocal(scope()+'/last-gift-batch',{...result,reset:profile.squadResetId||''});},walletReady?economyWallet:undefined,config.browserSales?prefs:null);
      return timeout(cursor?openQueuedGift(db,uid,id,index,count,cursor,hint,live,open):open(hint),PACK_OPEN_LIMIT);
    },
    replay:(sid,mid)=>recordFor(sid).replay(mid),
    async archive(id) {
      const path=doc(db,'seasons',id), uid=activeUid();
      const old=await getDocFromServer(path),store=recordFor(id);
      await store.sync({...old.data(),pending:undefined});
      const results={...store.scores};
      const final=await archivedSeason(db,path,old.data(),config.seasonPrizesFrom,results,config.rankedPacksFrom);
      const ownAwards=final.prizes?.awards?.[uid]||{};
      const claims=Object.keys(ownAwards).length ? await getDocsFromServer(query(collection(db,'awardClaims',uid,'cards'),where('sid','==',id))) : null;
      return {season:final,results,awards:ownAwards,claims:Object.fromEntries((claims?.docs||[]).map(row=>[row.get('card'),row.get('skill')]))};
    },
    async claimSeasonAward(sid,id,skill){
      if(!profile?.owned.includes(id)) throw new Error('수상한 선수를 보유 중일 때 받을 수 있습니다.');
      await loadDetails([id]);
      return timeout(redeemSeasonAward(db,activeUid(),sid,cards.get(id),skill));
    },
    async feedbackPage(cursor) {
      const constraints = [orderBy('createdAt','desc'),limit(21)];
      if (cursor) constraints.push(startAfter(cursor));
      const snap = await timeout(getDocsFromServer(query(collection(db,'feedback'),...constraints)));
      const shown = snap.docs.slice(0,20);
      return {
        posts:shown.map(post=>({id:post.id,...post.data()})),
        next:snap.docs.length>shown.length ? shown.at(-1) : null,
      };
    },
    newFeedbackId() {
      return doc(collection(db,'feedback')).id;
    },
    async saveFeedback({id,version,title,body}) {
      const uid = activeUid();
      const post = doc(db,'feedback',id);
      return timeout(runTransaction(db,async tx=>{
        const current = (await tx.get(post)).data();
        if (current?.authorId===uid && current.title===title && current.body===body &&
          (current.version===version || current.version===(version ?? -1)+1)) return;
        if (version===null && !current) {
          const author = (await tx.get(doc(db,'clubs',uid))).data();
          if (!author) throw new Error('구단을 등록한 뒤 의견을 남길 수 있습니다.');
          tx.set(post,{title,body,authorId:uid,clubName:author.name,ownerName:author.owner,
            createdAt:serverTimestamp(),updatedAt:serverTimestamp(),version:0});
          return;
        }
        if (version===null || current?.authorId!==uid || current.version!==version) {
          throw new Error('글이 변경되었거나 삭제되었습니다. 목록을 새로고침해 주세요.');
        }
        tx.update(post,{title,body,updatedAt:serverTimestamp(),version:version+1});
      }));
    },
    async deleteFeedback({id,version}) {
      const uid = activeUid();
      const post = doc(db,'feedback',id);
      return timeout(runTransaction(db,async tx=>{
        const current = (await tx.get(post)).data();
        if (!current) return;
        if (current.authorId!==uid || current.version!==version) {
          throw new Error('글이 변경되었습니다. 목록을 새로고침해 주세요.');
        }
        tx.delete(post);
      }));
    },
  };
}
