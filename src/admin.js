import {initializeApp} from 'firebase/app';
import {connectAuthEmulator,getAuth,GoogleAuthProvider,onAuthStateChanged,signInWithPopup,signOut} from 'firebase/auth';
import {collection,connectFirestoreEmulator,doc,getDocFromServer,getDocsFromServer,getFirestore,limit,orderBy,query,startAfter} from 'firebase/firestore';
import {emulatorProject,firebaseConfig} from './firebase-settings.js';
import {grantedCards,MAX_GIFT_PACKS,saveGrantJob,sendGiftPacks} from './card-grants.js';
import {publishGrantNotice} from './card-grant-notices.js';
import {cards as byId,loadCardSummaries,loadPackPool,setCardAssetBase} from './card-data.js';
import {catalogRelease} from './catalog.js';

const emulated=location.hostname==='127.0.0.1' && new URLSearchParams(location.search).get('online')==='emulator';
const app=initializeApp(emulated?{projectId:emulatorProject,apiKey:'touchline-emulator-key'}:firebaseConfig);
setCardAssetBase('../');
const auth=getAuth(app), db=getFirestore(app);
if (emulated) {
  connectAuthEmulator(auth,'http://127.0.0.1:9299',{disableWarnings:true});
  connectFirestoreEmulator(db,'127.0.0.1',8280);
}
const $=id=>document.getElementById(id);
$('quantity').max=MAX_GIFT_PACKS;
const grants=collection(db,'cardGrants');
const errorText=error=>error.code==='permission-denied' || error.code==='auth/popup-blocked' ?
  (error.code==='permission-denied'?'지급 권한을 확인해 주세요.':'로그인 창 팝업을 허용해 주세요.') : '연결을 확인하고 다시 시도해 주세요.';
const setStatus=text=>{$('status').textContent=text;};
let clubs={}, selected=new Set(), request, pending, auditCursor, paying=false;
const storageKey=operator=>'touchline-pack-gifts:'+app.options.projectId+':'+operator;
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
  $('notice').disabled=paying || !!pending;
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
  const operator=auth.currentUser?.uid, reason=$('notice').value.trim(), all=event.submitter?.id==='all';
  if (paying || pending || !operator) return;
  if (!reason) { setStatus('안내 문구를 입력하세요.'); $('notice').focus(); return; }
  const quantity=$('quantity').valueAsNumber;
  if (!Number.isSafeInteger(quantity) || quantity<1 || quantity>MAX_GIFT_PACKS) {
    setStatus('구단당 카드팩 수량을 1개부터 '+MAX_GIFT_PACKS+'개까지 입력하세요.');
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
  request={id:doc(collection(db,'cardGrantJobs')).id,operator,targets,reason,quantity,announce:true};
  $('confirmation').textContent=targets.length+'개 구단 · 구단당 '+quantity+'팩 · 총 '+(targets.length*quantity)+'팩';
  $('confirm-notice').textContent=reason;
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
  let completed=0,total=0;
  $('job-result').hidden=false;
  $('job-entries').replaceChildren();
  setStatus('지급 요청을 처리하고 있습니다.');
  try {
    const config=(await getDocFromServer(doc(db,'system','league'))).data();
    if (auth.currentUser?.uid!==job.operator) return;
    const saved=await saveGrantJob(db,{...job,...(config?.catalogRelease===catalogRelease ? {catalogRelease} : {})});
    const cardSeasons=saved.catalogRelease ? config.cardSeasons : config.cardSeasons?.filter(season=>season<='2012-13');
    const deck=await loadPackPool({cardSeasons,catalogRelease:saved.catalogRelease});
    for (const uid of saved.targets) {
      if (auth.currentUser?.uid!==job.operator) return;
      const item=document.createElement('li');
      try {
        const packs=await sendGiftPacks(db,saved,uid,deck,(prepared,quantity)=>{
          setStatus(clubLabel(uid)+' · 카드팩 '+prepared+'/'+quantity+'개 준비 중');
        });
        total+=packs;
        completed++;
        item.textContent=clubLabel(uid)+' · 미개봉 카드팩 '+packs+'개 지급';
      } catch {
        item.textContent=clubLabel(uid)+' · 다시 시도 필요';
      }
      $('job-entries').append(item);
    }
    const remaining=saved.targets.length-completed;
    const result='총 '+total+'팩 지급 · 완료 '+completed+'곳';
    if (remaining) {
      setStatus(result+' · 다시 시도 '+remaining+'곳');
      return;
    }
    try { await publishGrantNotice(db,saved); }
    catch {
      setStatus(result+' · 안내 등록 대기. 이어서 지급을 누르면 안내 등록을 다시 시도합니다.');
      return;
    }
    if (auth.currentUser?.uid!==job.operator) return;
    setStatus(result+(saved.announce?' · 전체 안내 등록 완료':''));
    pending=undefined;
    $('notice').value='';
    try { localStorage.removeItem(storageKey(job.operator)); } catch {}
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
    await loadCardSummaries(snap.docs.flatMap(row=>grantedCards(row.data())));
    if (!older) $('entries').replaceChildren();
    for (const row of snap.docs) {
      const data=row.data();
      const item=document.createElement('li');
      const cards=data.kind==='pack'?[]:grantedCards(data);
      item.textContent=[data.at.toDate().toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),clubs[data.uid]?.name||'구단',
        data.kind==='pack'?data.quantity+'팩 지급':cards.length?cards.length+'장 지급':'지급 카드 없음',data.reason].join(' · ');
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
