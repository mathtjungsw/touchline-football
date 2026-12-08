import {initializeApp} from 'firebase/app';
import {connectAuthEmulator,getAuth,GoogleAuthProvider,onAuthStateChanged,signInWithPopup,signOut} from 'firebase/auth';
import {collection,connectFirestoreEmulator,doc,getDocFromServer,getDocsFromServer,getFirestore,limit,orderBy,query,startAfter} from 'firebase/firestore';
import {emulatorProject,firebaseConfig} from './firebase-settings.js';
import {grantedCards,grantRandomCards,saveGrantJob} from './card-grants.js';
import dataset from '../data/players-2010-11.json';

const emulated=location.hostname==='127.0.0.1' && new URLSearchParams(location.search).get('online')==='emulator';
const app=initializeApp(emulated?{projectId:emulatorProject,apiKey:'touchline-emulator-key'}:firebaseConfig);
const auth=getAuth(app), db=getFirestore(app);
if (emulated) {
  connectAuthEmulator(auth,'http://127.0.0.1:9299',{disableWarnings:true});
  connectFirestoreEmulator(db,'127.0.0.1',8280);
}
const byId=new Map(dataset.cards.map(card=>[card.id,card]));
const deck=[...byId.keys()];
const $=id=>document.getElementById(id);
$('quantity').max=deck.length;
const grants=collection(db,'cardGrants');
const errorText=error=>error.code==='permission-denied' || error.code==='auth/popup-blocked' ?
  (error.code==='permission-denied'?'지급 권한을 확인해 주세요.':'로그인 창 팝업을 허용해 주세요.') : '연결을 확인하고 다시 시도해 주세요.';
const setStatus=text=>{$('status').textContent=text;};
let clubs={}, selected=new Set(), request, pending, auditCursor, paying=false;
const storageKey=operator=>'touchline-grants:'+operator;
const clubLabel=uid=>clubs[uid]?.name||'구단';
const cardName=id=>byId.get(id)?.nameKo||id;
function showCardNames(item,cards) {
  if (cards.length===1) item.append(' · '+cardName(cards[0]));
  if (cards.length>1) {
    const details=document.createElement('details'), summary=document.createElement('summary'), list=document.createElement('p');
    summary.textContent='지급 선수 보기';
    list.textContent=cards.map(cardName).join(', ');
    details.append(summary,list);
    item.append(details);
  }
}
function selection() {
  $('selection').textContent=Object.keys(clubs).length+'개 등록 구단 중 '+selected.size+'개 선택';
  $('review').disabled=paying || !!pending || !selected.size;
  $('all').disabled=paying || !!pending || !Object.keys(clubs).length;
  $('resume').hidden=!pending;
  $('resume').disabled=paying;
  $('quantity').disabled=paying || !!pending;
}
function filterClubs() {
  const term=$('club-search').value.trim().toLowerCase();
  const matches=Object.entries(clubs).filter(([,club])=>(club.name+' '+club.owner).toLowerCase().includes(term))
    .sort(([,a],[,b])=>a.name.localeCompare(b.name,'ko'));
  $('clubs').replaceChildren(...matches.map(([id,club])=>{
    const label=document.createElement('label'), input=document.createElement('input');
    input.type='checkbox';
    input.checked=selected.has(id);
    input.value=id;
    label.append(input,club.name+' · '+club.owner);
    return label;
  }));
  if (!matches.length) $('clubs').textContent='검색 조건에 맞는 구단이 없습니다.';
  selection();
}
onAuthStateChanged(auth,async user=>{
  $('login').hidden=!!user;
  $('logout').hidden=!user;
  $('workspace').hidden=true;
  $('entries').replaceChildren();
  $('older').hidden=true;
  $('job-result').hidden=true;
  selected=new Set();
  request=pending=undefined;
  auditCursor=undefined;
  if (!user) return setStatus('운영자 계정으로 로그인하세요.');
  try {
    const token=await user.getIdTokenResult(true);
    if (auth.currentUser?.uid!==user.uid) return;
    if (token.claims.touchlineAdmin!==true) return setStatus('이 계정에는 카드 지급 권한이 없습니다.');
    const roster=await getDocFromServer(doc(db,'system','roster'));
    if (auth.currentUser?.uid!==user.uid) return;
    clubs=roster.data()?.members||{};
    try { pending=JSON.parse(localStorage.getItem(storageKey(user.uid)))||undefined; } catch {}
    $('workspace').hidden=false;
    setStatus(pending?'처리 중인 지급을 이어갈 수 있습니다.':'');
    filterClubs();
  } catch (error) {
    setStatus(errorText(error));
  }
});
$('login').onclick=()=>{ void signInWithPopup(auth,new GoogleAuthProvider()).catch(error=>setStatus(errorText(error))); };
$('logout').onclick=()=>{ void signOut(auth).catch(error=>setStatus(errorText(error))); };
$('club-search').oninput=filterClubs;
$('clubs').onchange=event=>{
  const {value,checked}=event.target;
  if (checked) selected.add(value);
  else selected.delete(value);
  selection();
};
$('grant-form').onsubmit=async event=>{
  event.preventDefault();
  const operator=auth.currentUser?.uid, reason=$('reason').value.trim(), all=event.submitter?.id==='all';
  if (paying || pending || !operator) return;
  if (!reason) { setStatus('지급 사유를 입력하세요.'); $('reason').focus(); return; }
  const quantity=$('quantity').valueAsNumber;
  if (!Number.isSafeInteger(quantity) || quantity<1 || quantity>deck.length) {
    setStatus('구단당 지급 수량을 1장부터 '+deck.length+'장까지 입력하세요.');
    $('quantity').focus();
    return;
  }
  const chosen=[...selected];
  paying=true;
  selection();
  try {
    const latest=await getDocFromServer(doc(db,'system','roster'));
    if (auth.currentUser?.uid!==operator) return;
    clubs=latest.data()?.members||{};
  } catch (error) {
    setStatus(errorText(error));
    return;
  } finally {
    paying=false;
    filterClubs();
  }
  const targets=all?Object.keys(clubs):chosen.filter(id=>clubs[id]);
  if (!targets.length) { setStatus('지급 대상 구단을 선택하세요.'); return; }
  request={id:doc(collection(db,'cardGrantJobs')).id,operator,targets,reason,quantity};
  $('confirmation').textContent=targets.length+'개 구단 · 구단당 '+quantity+'장 · 총 최대 '+(targets.length*quantity)+'장 · '+reason;
  $('confirm-clubs').replaceChildren(...targets.map(uid=>{
    const item=document.createElement('li');
    item.textContent=clubLabel(uid);
    return item;
  }));
  $('confirm').showModal();
};
async function pay(job) {
  if (paying || !job || job.operator!==auth.currentUser?.uid) return;
  pending=job;
  try { localStorage.setItem(storageKey(job.operator),JSON.stringify(job)); } catch {}
  paying=true;
  selection();
  let completed=0, partial=0, empty=0, total=0;
  $('job-result').hidden=false;
  $('job-entries').replaceChildren();
  setStatus('지급 요청을 처리하고 있습니다.');
  try {
    const saved=await saveGrantJob(db,job);
    for (const uid of saved.targets) {
      if (auth.currentUser?.uid!==job.operator) return;
      const item=document.createElement('li');
      try {
        const cards=await grantRandomCards(db,saved,uid,deck);
        total+=cards.length;
        if (cards.length===saved.quantity) completed++;
        else if (cards.length) partial++;
        else empty++;
        item.textContent=clubLabel(uid)+' · '+(cards.length?cards.length+'장 지급':'지급 가능한 카드 없음')+
          (cards.length && cards.length<saved.quantity?' / 요청 '+saved.quantity+'장':'');
        showCardNames(item,cards);
      } catch {
        item.textContent=clubLabel(uid)+' · 다시 시도 필요';
      }
      $('job-entries').append(item);
    }
    const remaining=saved.targets.length-completed-partial-empty;
    setStatus('총 '+total+'장 지급 · 완료 '+completed+'곳'+(partial?' · 일부 지급 '+partial+'곳':'')+
      ' · 후보 없음 '+empty+'곳'+(remaining?' · 다시 시도 '+remaining+'곳':''));
    if (!remaining) {
      pending=undefined;
      try { localStorage.removeItem(storageKey(job.operator)); } catch {}
    }
  } catch (error) {
    setStatus(error.code?errorText(error):error.message);
  } finally {
    paying=false;
    selection();
  }
}
$('send').onclick=()=>{ $('confirm').close(); void pay(request); };
$('resume').onclick=()=>{ void pay(pending); };
async function audit(older) {
  const page=20;
  try {
    const snap=await getDocsFromServer(query(grants,orderBy('at','desc'),...(older&&auditCursor?[startAfter(auditCursor)]:[]),limit(page)));
    if (!older) $('entries').replaceChildren();
    for (const row of snap.docs) {
      const data=row.data();
      const item=document.createElement('li');
      const cards=grantedCards(data);
      item.textContent=[data.at.toDate().toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),clubs[data.uid]?.name||'구단',
        cards.length ? cards.length+'장 지급' : '지급 가능한 카드 없음',data.reason].join(' · ');
      showCardNames(item,cards);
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
