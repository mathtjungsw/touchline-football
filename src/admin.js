import {initializeApp} from 'firebase/app';
import {connectAuthEmulator,getAuth,GoogleAuthProvider,onAuthStateChanged,signInWithPopup,signOut} from 'firebase/auth';
import {collection,connectFirestoreEmulator,doc,getDocFromServer,getDocsFromServer,getFirestore,limit,orderBy,query,runTransaction,serverTimestamp,startAfter} from 'firebase/firestore';
import {emulatorProject,firebaseConfig} from './firebase-settings.js';
import {POSITION_NAMES} from './game.js';
import dataset from '../data/players-2010-11.json';

const emulated=location.hostname==='127.0.0.1' && new URLSearchParams(location.search).get('online')==='emulator';
const app=initializeApp(emulated?{projectId:emulatorProject,apiKey:'touchline-emulator-key'}:firebaseConfig);
const auth=getAuth(app), db=getFirestore(app);
if (emulated) {
  connectAuthEmulator(auth,'http://127.0.0.1:9299',{disableWarnings:true});
  connectFirestoreEmulator(db,'127.0.0.1',8280);
}
const byId=new Map(dataset.cards.map(card=>[card.id,card]));
const $=id=>document.getElementById(id);
const grants=collection(db,'cardGrants');
const errorText=error=>error.code==='permission-denied' || error.code==='auth/popup-blocked' ?
  (error.code==='permission-denied'?'지급 권한을 확인해 주세요.':'로그인 창 팝업을 허용해 주세요.') : '연결을 확인하고 다시 시도해 주세요.';
const setStatus=text=>{$('status').textContent=text;};
const opts=(element,items,first)=>{
  const prior=element.value;
  element.replaceChildren(new Option(first,''),...items.map(([value,label])=>new Option(label,value)));
  if (items.some(([key])=>key===prior)) element.value=prior;
};
let clubs={}, ownership=new Set(), request, auditCursor, clubLoad=0;
function filterClubs() {
  const term=$('club-search').value.trim().toLowerCase();
  opts($('clubs'),Object.entries(clubs).filter(([,club])=>(club.name+' '+club.owner).toLowerCase().includes(term))
    .map(([key,club])=>[key,club.name+' · '+club.owner]),'선택');
  void loadOwnership();
}
function filterPlayers() {
  const term=$('player-search').value.trim().toLowerCase(), league=$('league').value;
  opts($('players'),dataset.cards.filter(card=>(!league||card.league===league) &&
    (card.nameKo.toLowerCase().includes(term)||card.name.toLowerCase().includes(term)))
    .sort((a,b)=>a.nameKo.localeCompare(b.nameKo,'ko'))
    .map(card=>[card.id,card.nameKo+' · '+card.tier+' · '+POSITION_NAMES[card.position]+(ownership.has(card.id)?' · 보유 중':'')]),'선택');
  selection();
}
function selection() {
  const owned=ownership.has($('players').value);
  $('selection').textContent=owned?'이 구단이 이미 보유한 카드입니다.':'';
  $('review').disabled=owned;
}
async function loadOwnership() {
  const key=$('clubs').value, serial=++clubLoad;
  ownership=new Set();
  filterPlayers();
  if (!key) return;
  try {
    const snapshot=await getDocFromServer(doc(db,'clubs',key));
    if (serial===clubLoad) {
      ownership=new Set(snapshot.data()?.owned);
      filterPlayers();
    }
  } catch (error) {
    setStatus(errorText(error));
  }
}
onAuthStateChanged(auth,async user=>{
  $('login').hidden=!!user;
  $('logout').hidden=!user;
  $('workspace').hidden=true;
  $('entries').replaceChildren();
  $('older').hidden=true;
  if (!user) return setStatus('운영자 계정으로 로그인하세요.');
  try {
    const token=await user.getIdTokenResult(true);
    if (auth.currentUser?.uid!==user.uid) return;
    if (token.claims.touchlineAdmin!==true) return setStatus('이 계정에는 카드 지급 권한이 없습니다.');
    const roster=await getDocFromServer(doc(db,'system','roster'));
    if (auth.currentUser?.uid!==user.uid) return;
    clubs=roster.data()?.members||{};
    $('workspace').hidden=false;
    setStatus('');
    filterClubs();
  } catch (error) {
    setStatus(errorText(error));
  }
});
$('league').append(...Object.entries(dataset.leagues||{}).map(([key,label])=>new Option(label,key)));
$('login').onclick=()=>{ void signInWithPopup(auth,new GoogleAuthProvider()).catch(error=>setStatus(errorText(error))); };
$('logout').onclick=()=>{ void signOut(auth).catch(error=>setStatus(errorText(error))); };
$('club-search').oninput=filterClubs;
$('clubs').onchange=loadOwnership;
$('player-search').oninput=filterPlayers;
$('league').onchange=filterPlayers;
$('players').onchange=selection;
$('grant-form').onsubmit=event=>{
  event.preventDefault();
  const uid=$('clubs').value, card=$('players').value, reason=$('reason').value.trim();
  if (!clubs[uid] || !byId.has(card) || !reason || ownership.has(card)) return;
  const signature=JSON.stringify([uid,card,reason,auth.currentUser.uid]);
  if (signature!==request?.signature) request={ref:doc(grants),uid,card,reason,signature};
  $('confirmation').textContent=clubs[uid].name+' · '+byId.get(card).nameKo+' · '+reason;
  $('confirm').showModal();
};
$('send').onclick=async()=>{
  const {ref,uid,card,reason}=request;
  const operator=auth.currentUser?.uid;
  const clubRef=doc(db,'clubs',uid);
  $('send').disabled=true;
  try {
    await runTransaction(db,async tx=>{
      const [prior,club]=await Promise.all([tx.get(ref),tx.get(clubRef)]);
      if (prior.exists()) return;
      if (!club.exists()) throw new Error('대상 구단을 찾지 못했습니다.');
      if (club.data().owned.includes(card)) throw new Error('이 구단이 이미 보유한 카드입니다.');
      tx.update(clubRef,{owned:[...club.data().owned,card],lastGrant:ref.id});
      tx.set(ref,{uid,card,reason,operator,at:serverTimestamp()});
    });
    $('confirm').close();
    setStatus(clubs[uid].name+'에 '+byId.get(card).nameKo+' 카드 한 장을 지급했습니다.');
    await loadOwnership();
  } catch (error) {
    $('confirm').close();
    setStatus(error.code?errorText(error):error.message);
  } finally {
    $('send').disabled=false;
  }
};
async function audit(older) {
  const page=20;
  try {
    const snap=await getDocsFromServer(query(grants,orderBy('at','desc'),...(older&&auditCursor?[startAfter(auditCursor)]:[]),limit(page)));
    if (!older) $('entries').replaceChildren();
    for (const row of snap.docs) {
      const data=row.data();
      const item=document.createElement('li');
      item.textContent=[data.at.toDate().toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),clubs[data.uid]?.name||'구단',
        byId.get(data.card)?.nameKo||'선수',data.reason].join(' · ');
      $('entries').append(item);
    }
    auditCursor=snap.docs.at(-1);
    $('older').hidden=snap.size<page;
  } catch (error) {
    setStatus(errorText(error));
  }
}
$('audit').onclick=()=>{ void audit(false); };
$('older').onclick=()=>{ void audit(true); };
