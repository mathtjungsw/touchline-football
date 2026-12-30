import {POSITION_DETAIL,positionsOf,positionText,lineupRating} from './player-positions.js';
import {spendable,condition,nextContractCost,FAILURE_LIMIT} from './economy.js';
import {privatePhase,validHold,floorBid,sealedFrom,auctionHours,bidCheck,dailyHold,left} from './fa.js';
import {cardSeason} from './catalog.js';
import {growthAt,cardEnhancement,improveCard} from './training.js';
export function listingCard(base,s,dataset){
  if(!base?.attributes)return base;
  const gains=growthAt(Object.fromEntries(Object.entries(s.training?.stamps||{}).map(([k,v])=>[k,Object.values(v)])));
  return improveCard(base,gains,dataset.overallWeights,dataset.overallProfileWeights,cardEnhancement(s.player));
}
export function marketView({comparePlayers,q,state,store,cards,cardBack,loadCardSummaries,loadCardDetails,ownCard,escape:e,show,openDialog,closeDialog,portrait,seasonLabel,dateTime,watchPortraits,locks,draw,system,dataset}){
 let phaseKey='';
 let tab='today',scope,offers,history,loading=false,pending=false,alert='',filter='',role='',tier='',sort='new',ceiling='',page=0,confirm,selected,seenNote;
 const btn=(action,label,id='',primary=false,disabled=false)=>'<button type="button" data-action="fa" data-fa="'+action+'" data-id="'+e(id)+'" class="tl-btn'+(primary?' tl-primary':'')+'" '+(disabled?'disabled':'')+'>'+e(label)+'</button>';
 const money=()=>state.economy.wallet;
 const price=n=>Number(n).toLocaleString('ko-KR')+'P';
 const cardName=id=>cards.get(id)?.nameKo||'선수';
 const points=()=>spendable(money());
 const own=id=>state.club.owned.includes(id)||!!state.club.faListings?.[id];
 const main=()=>q('#tl-daily-fa');
 const now=()=>store.clock();
 const duration=t=>{const m=Math.max(0,Math.ceil((t-now())/60000));return Math.floor(m/60)+'시간 '+m%60+'분';};
 const isBlocked=id=>state.draft?.ids.includes(id)||state.submitted?.ids.includes(id)||state.club.favorites?.includes(id)||locks().has(id)||!condition(money(),id).remaining;
 const header=(id,score,level=0)=>{
   const c=cards.get(id);
   return !c?.nameKo?'선수 자료 확인 중…':'<div class="fa-player" data-tier="'+c.tier+'">'+portrait(c)+'<div><small>'+e(seasonLabel(cardSeason(c)))+' · '+e(positionText(c,true))+'</small><h3>'+e(c.nameKo)+(level?' · '+level+'강':'')+'</h3><b>'+c.tier+' 티어 · 종합 '+(score||c.overall)+'</b></div></div>';
 };
 function inspect(key,card,rating,level){
   return '<button type="button" class="fa-inspect" data-action="fa" data-fa="inspect" data-id="'+e(key)+'">'+header(card,rating,level)+'<span>선수 상세 ›</span></button>';
 }
 function quote(r){
   const hold=dailyHold(money()),mine=validHold(r,hold);
   if(now()>=r.closes)return !r.result?'마감 · 결과 확인 중':r.result==='유찰'?'유찰':e(r.result)+' 낙찰 · '+price(r.high);
   if(now()<r.opens)return dateTime(r.opens)+' 개장 · 시작가 '+price(r.min);
   if(privatePhase(r,now()))return '<b>🔒 비공개 입찰 · '+duration(r.closes)+'</b><div class="tl-split"><span>내 입찰액</span><strong class="fa-price">'+(mine?price(hold.amount):'미입찰')+'</strong></div>최소 입찰가 '+price(floorBid(r,hold))+' · 마감까지 보류';
   return (r.high?'<b>최고 입찰 구단 · '+e(r.leaderName||'구단 확인 중')+(mine?' (내 구단)':'')+'</b>':'아직 입찰 없음')+
    '<div class="tl-split"><span>'+(r.high?'현재 최고가':'시작가')+'</span><strong class="fa-price">'+price(r.high||r.min)+'</strong></div>'+
    (mine?'보류 '+price(hold.amount)+' · ':'')+'최소 입찰가 '+price(Math.max(r.min,r.high+1))+
    (navigator.onLine===false||state.fa.error?' · 연결 대기 중 (마지막 확인값)':'');
 }
 function renderRound(r,preview){
   if(!r)return '';
   const hold=dailyHold(money()),mine=validHold(r,hold),closed=now()>=r.closes,early=now()<r.opens;
   return '<article class="fa-lot '+(preview?'fa-next':'')+'"><div class="tl-split"><strong>'+(preview?'내일의 경매':early?'오늘 08시 개장':closed?'경매 종료':'오늘의 경매')+'</strong><small>'+(early?auctionHours(r):closed?auctionHours(r).slice(-5)+' 마감':'마감까지 '+duration(r.closes))+'</small></div>'+inspect('day-'+r.day,r.card,r.rating)+
     '<div class="fa-quote" aria-live="polite">'+quote(r)+'</div>'+
     (early||preview||closed?'':btn('bid',own(r.card)?'보유 중':mine?'증액하기':'입찰하기','',true,own(r.card)))+'</article>';
 }
  let historyUntil=0,hasMore=false;
 async function load(force=false,append=false){
   if(!force&&tab==='mine'&&history&&performance.now()<historyUntil)return;
   if(loading)return;
   const user=scope,mode=tab;loading=true;
   try{
    const reply=await (mode==='mine'?store.faHistory(force):store.faListings(append));
    const data=Array.isArray(reply)?reply:reply.items;
    if(user!==scope)return;
    await loadCardSummaries(data.map(d=>d.card));
    if(mode!=='mine')await hydrate(data);
    if(user!==scope)return;
    if(mode==='mine'){
      history=data;
      historyUntil=data.some(s=>s.day&&!s.result)?0:performance.now()+30000;
    }else{
      hasMore=!!reply.more;
      offers=append?[...new Map([...(offers||[]),...data].map(s=>[s.id,s])).values()]:data;
    }
   }catch{alert='거래 정보를 불러오지 못했습니다. 새로고침해 주세요.';}
   finally{loading=false;render();}
 }
 const options=(values,chosen)=>values.map(v=>'<option '+(chosen===v?'selected':'')+'>'+e(v)+'</option>').join('');
 function stock(){
   const target=q('#fa-stock');if(!target)return;
   const rows=(offers||[]).filter(s=>{
    const c=cards.get(s.card);return s.until>now() && c?.nameKo?.includes(filter.trim()) && (!role||role==='전체 포지션'||c.position===role||positionsOf(c).main.includes(role)) &&
      (!tier||tier==='전체 등급'||tier===c.tier) && (!ceiling||s.amount<=Number(ceiling));
   }).sort((a,b)=>sort==='낮은 가격'?a.amount-b.amount:sort==='높은 가격'?b.amount-a.amount:sort==='종합순'?b.rating-a.rating:b.until-a.until);
   target.innerHTML=rows.slice(page*10,page*10+10).map(s=>offer(s)).join('')||'<p class="tl-quiet">'+(loading?'매물을 확인하고 있습니다.':'조건에 맞는 매물이 없습니다.')+'</p>';
   if(hasMore)target.innerHTML+='<p class="tl-quiet">불러온 매물에서 검색·정렬합니다.</p>'+btn('more',loading?'조회 중':'매물 10건 더 보기','',false,loading);
   if(page||rows.length>10)target.innerHTML+='<div class="tl-chips">'+btn('prev','이전','',false,!page)+(page+1)+' / '+Math.ceil(rows.length/10)+btn('next','다음','',false,rows.length<=(page+1)*10)+'</div>';
   watchPortraits(target);
 }
 function offer(s){
   const mine=s.seller===store.uid;
   return '<article class="fa-lot">'+inspect(s.id,s.card,s.rating,s.player.level)+'<p>'+e(s.name)+' · 계약 '+s.remaining+'경기 · 다음 10경기 '+(marketCard(s)?price(nextContractCost(marketCard(s),{...s.player,ssAt:undefined})):'확인 중')+' · '+duration(s.until)+' 남음</p><div class="tl-split"><strong>'+price(s.amount)+'</strong>'+btn(mine?'cancel':'details',mine?'등록 취소':'영입 조건 확인',s.id,!mine)+'</div></article>';
 }
 function render(){
   const f=state.fa,strip=q('#tl-fa-preview');
   if(scope!==state.dataScope){scope=state.dataScope;offers=history=undefined;hasMore=false;tab='today';alert='';confirm=null;}
   strip.hidden=!f?.tomorrow||!state.club;
   if(!f||!state.club||!state.economy)return;
   refreshListingContract();
   const ids=[f.today?.card,f.tomorrow?.card,...(f.own||[]).map(s=>s.card)].filter(id=>id&&!cards.get(id)?.nameKo);
   if(ids.length&&!pending){pending=true;loadCardSummaries(ids).then(()=>render(),()=>{}).finally(()=>{pending=false;});}
   if(f.tomorrow)strip.textContent='내일 경매 · '+cardName(f.tomorrow.card)+' '+f.tomorrow.rating+' · '+price(f.tomorrow.min)+'부터 ›';
   const note=state.club.faNote;
   if(note?.at?.toMillis && note.at.toMillis()!==seenNote){
    seenNote=note.at.toMillis();
    try{const k=scope+'/fa-seen';if(localStorage.getItem(k)!==String(seenNote)){system(note.message,undefined,undefined,false);localStorage.setItem(k,String(seenNote));}}catch{}
   }
   if(!main()||state.page!=='economy')return;
   phaseKey=phase(f.today);
   tick();
   const last=note?'<p class="tl-quiet">'+e(note.message)+'</p>':'';
   const current=(f.own||[]).filter(s=>s.status==='open').map(s=>offer({...s,remaining:left(s,state.trainingGameSeq||0),rating:marketCard(s)?.overall})).join('');
   main().innerHTML='<div class="tl-split"><h2>FA 시장</h2>'+btn('refresh','새로고침')+'</div><div class="fa-tabs">'+
     [['today','오늘의 경매'],['sales','이적시장'],['mine','내 거래']].map(([k,n])=>btn(k,n,'',tab===k)).join('')+'</div>'+
     (alert||f.error?'<p class="tl-status" role="status">'+e(alert||f.error)+'</p>':'')+
     (tab==='today'?(renderRound(f.today,false)||'<p>경매 일정을 준비하고 있습니다.</p>')+renderRound(f.tomorrow,true)+
       '<p class="tl-quiet">'+(f.today?'오늘 '+auctionHours(f.today)+' · ':'')+'한국 시간 · '+(f.today?.day>=sealedFrom?'14:30부터 비공개 입찰 · 동액은 선착순':'공개 최고가')+' · 감액 및 취소 불가</p><p class="tl-quiet">월 공격수 · 화 윙 · 수 미드필더 · 목 중앙수비·수비형 미드필더 · 금 풀백 · 토 골키퍼 · 일 랜덤</p>':
      tab==='sales'?btn('list','내 선수 판매 등록','',true)+'<div class="fa-filters"><input placeholder="선수명" aria-label="선수명" id="fa-search" value="'+e(filter)+'"><input type="number" min="1" placeholder="최대 가격 (P)" aria-label="최대 가격" id="fa-limit" value="'+e(ceiling)+'"><select aria-label="포지션" id="fa-role">'+options(['전체 포지션','GK','DF','MF','FW','CB','LB','RB','CM','DM','AM','LW','RW','ST'],role)+'</select><select aria-label="등급" id="fa-tier">'+options(['전체 등급','SS','S','A','B','C'],tier)+'</select><select aria-label="정렬" id="fa-sort">'+options(['최신순','낮은 가격','높은 가격','종합순'],sort)+'</select></div><div id="fa-stock"></div>':
       last+(dailyHold(money())?'<p>경매 보류 '+price(dailyHold(money()).amount)+'</p>':'')+'<h3>판매 중</h3>'+(current||'<p>등록된 선수가 없습니다.</p>')+
       '<h3>최근 거래와 경매</h3>'+(history||[]).map(s=>'<p>'+e(cardName(s.card))+' · '+e(s.day?(s.result||'결과 정산 중'):s.status==='sold'?(s.buyer===store.uid?'영입':'판매'):'등록 종료')+(s.day&&!s.result?'':' · '+price(s.amount||s.high))+'<br><small>'+dateTime(s.closes||s.ended.toMillis())+'</small></p>').join('')+btn('legacy','이전 시장 기록'));
   stock();watchPortraits(main());
 }
 function refreshListingContract(){
   const pick=q('#fa-pick');
   if(!pick)return;
   for(const option of pick.options){
     const label=option.dataset.player+' · 잔여 '+condition(money(),option.value).remaining+'경기';
     if(option.textContent!==label)option.textContent=label;
   }
   showListingContract(pick.value);
 }
 function showListingContract(id){
   const output=q('#fa-contract');
   const label='계약 잔여 '+condition(money(),id).remaining+'경기';
   if(output.textContent!==label)output.textContent=label;
 }
 function input(el){
   if(el.id==='fa-pick')return showListingContract(el.value);
   const fields={'fa-search':v=>filter=v,'fa-limit':v=>ceiling=v,'fa-role':v=>role=v,'fa-tier':v=>tier=v,'fa-sort':v=>sort=v};
   if(fields[el.id]){fields[el.id](el.value);page=0;stock();}
 }
 const number=(amount)=>'<label>금액 (P) <input id="fa-amount" type="number" inputmode="numeric" min="1" step="1" value="'+amount+'"></label>';
 function ask(action,body){
   confirm={...action,user:store.uid};
   openDialog('거래 확인',body+btn('confirm','확정','',true)+btn('back','돌아가기'));
 }
 async function click(button){
   const {fa:a,id}=button.dataset;
   const f=state.fa;if(!f)return;
   const r=f.today;
   if(a==='inspect')return inspectCard(id);
   if(a==='enter'){tab='today';show('economy');main()?.scrollIntoView({block:'start'});return;}
   if(a==='legacy'){
     const rows=await store.pastMarkets();
     await loadCardSummaries(rows.flatMap(d=>d.items.map(i=>i.card)));
     openDialog('이전 FA 시장',rows.map(d=>d.items.map(i=>'<p>'+e(cardName(i.card))+' · '+e(i.winner||'유찰')+' · '+price(i.amount||0)+'</p>').join('')).join('')||'이전 기록이 없습니다.');return;
   }
   if(['today','mine','sales','refresh'].includes(a)){
     if(a!=='refresh')tab=a;
     alert='';page=0;render();
     if(tab!=='today')await load(a==='refresh');else if(a==='refresh')store.faReload?.();
     return;
   }
   if(a==='more'){await load(true,true);return;}
   if(a==='next'||a==='prev'){page+=a==='next'?1:-1;stock();return;}
   if(a==='back'){confirm=null;closeDialog();return;}
   if(a==='bid'){
     selected=r;
     openDialog('FA 입찰',header(r.card,r.rating)+liveQuote(r)+number(floorBid(r,dailyHold(money())))+'<div class="tl-chips">'+btn('min','최소 금액')+btn('plus','+10P','10')+btn('plus','+50P','50')+'</div><p>입찰 후 감액·취소할 수 없습니다.</p>'+btn('bid-check','입찰 확인','',true));return;
   }
   if(a==='min'||a==='plus'){const el=q('#fa-amount');el.value=a==='min'?floorBid(r,dailyHold(money())):Number(el.value)+Number(id);return;}
   if(a==='bid-check'){
     const amount=q('#fa-amount').valueAsNumber,hold=dailyHold(money())?.amount||0;
     checkUI(selected.day===r.day,'경매 날짜가 바뀌었습니다.');
     if(!privatePhase(r,now())&&selected.high!==r.high){
       selected=r;throw Error('현재 최고가가 바뀌었습니다. '+price(r.high+1)+'부터 다시 입찰해 주세요.');
     }
     bidCheck(r,now(),amount,points()+hold,own(r.card),selected.high,dailyHold(money()));
     ask({op:'bid',day:r.day,high:r.high,amount,sealed:privatePhase(r,now()),previous:dailyHold(money())?.token||'',requestId:crypto.randomUUID()},header(r.card,r.rating)+liveQuote(r)+'<p>입찰 '+price(amount)+' · 추가 보류 '+price(Math.max(0,amount-hold))+'<br>남은 사용 가능 포인트 '+price(points()+hold-amount)+'</p><p>확정 후 감액하거나 취소할 수 없습니다.</p>');return;
   }
   if(a==='list'){
     const choices=state.club.owned.filter(k=>!isBlocked(k)).map(ownCard).filter(Boolean).sort((a,b)=>b.overall-a.overall);
     if(id)checkUI(choices.some(c=>c.id===id),'주전·고정·보호 선수는 등록할 수 없습니다.');
     checkUI(choices.length,'주전·고정·보호 선수를 제외한 판매 후보가 없습니다.');
     const options=choices.map(c=>'<option value="'+e(c.id)+'" data-player="'+e(c.nameKo+' · '+c.overall+' · '+cardSeason(c))+'" '+(c.id===id?'selected':'')+'></option>').join('');
     openDialog('FA 판매 등록','<label>판매 선수 <select id="fa-pick">'+options+'</select></label>'+
       '<p class="tl-pill" id="fa-contract" aria-live="polite"></p>'+number('')+
       '<p>수수료 0% · 최대 3장 · 24시간 등록<br>등록 중에도 계약이 차감됩니다. 선발·훈련·강화·연장은 등록 취소 후 가능합니다.</p>'+btn('list-check','판매 조건 확인','',true));
     refreshListingContract();return;
   }
   if(a==='list-check'){
     const k=q('#fa-pick').value,amount=q('#fa-amount').valueAsNumber;
     checkUI(Number.isSafeInteger(amount)&&amount>0,'1P 이상의 정수를 입력하세요.');
     checkUI(!isBlocked(k),'주전·고정·보호 선수는 등록할 수 없습니다.');
     ask({op:'list',card:k,amount},header(k,ownCard(k).overall,condition(money(),k).level)+'<p>계약 '+condition(money(),k).remaining+'경기 · 실수령 '+price(amount)+'</p>'+(amount>1000?'<p>높은 판매가입니다. 금액을 확인하세요.</p>':''));return;
   }
   if(a==='cancel'){ask({op:'cancel',id},'<p>판매 등록을 취소하고 선수단으로 돌려보낼까요?</p>');return;}
   if(a==='details'){
     const prior=offers.find(x=>x.id===id);
     const s=store.faOffer?await store.faOffer(id):prior;
     checkUI(s&&s.until>now(),'이미 종료된 매물입니다. 목록을 새로고침해 주세요.');
     await hydrate([s]);
     const base=cards.get(s.card),best=state.club.owned.map(ownCard).filter(c=>c?.position===base.position).sort((a,b)=>b.overall-a.overall)[0];
     const gains=growthAt(Object.fromEntries(Object.entries(s.training?.stamps||{}).map(([k,v])=>[k,Object.values(v)])));
     ask({op:'buy',id,amount:s.amount,remaining:s.remaining},header(s.card,s.rating,s.player.level)+
       '<p>기본 '+base.overall+' · 강화 실패 '+s.player.failures+'회 · 잔여 '+s.remaining+'경기 · 다음 연장 '+price(nextContractCost(marketCard(s),{...s.player,ssAt:undefined}))+'</p><p>훈련 '+(Object.entries(gains).map(([k,v])=>e(dataset.ratingLabelsKo[k]||k)+' +'+v).join(' · ')||'없음')+'</p>'+
       (best?'<p>내 같은 계열 최고 · '+e(best.nameKo)+' '+best.overall+'</p>':'')+
       '<p>영입 '+price(s.amount)+' · 구매 후 '+price(points()-s.amount)+'</p>');return;
   }
   if(a==='confirm'){
     const action=confirm;confirm=null;closeDialog();
     checkUI(action?.user===store.uid,'구단 정보를 다시 확인하세요.');
     alert=await store.faAction(action);
     historyUntil=0;
     system(alert,undefined,undefined,false);
     if(action.op==='list')tab='mine';
     if(tab!=='today'&&state.page==='economy')await load(true);
     render();
   }
 }
 function checkUI(ok,msg){if(!ok)throw Error(msg);}
 async function hydrate(rows){
   await loadCardDetails(rows.map(s=>s.card));
   for(const s of rows)s.rating=marketCard(s).overall;
 }
 let currentKey='',generation=0;
 function closed(){
   generation++;
   if(currentKey){
     const key=currentKey;currentKey='';
     queueMicrotask(()=>Array.from(main()?.querySelectorAll('.fa-inspect')||[]).find(b=>b.dataset.id===key)?.focus({preventScroll:true}));
   }
 }
 const marketCard=s=>listingCard(cards.get(s.card),s,dataset);
  function round(key){
   return [state.fa?.today,state.fa?.tomorrow].find(r=>r&&'day-'+r.day===key);
 }
 const phase=r=>r?r.day+'/'+(now()>=r.closes?'closed':privatePhase(r,now())?'sealed':now()<r.opens?'early':'open'):'';
 function tick(){
   if(state.fa&&phaseKey!==phase(state.fa.today)){alert='';render();return;}
   const node=q('#fa-live-quote');
   if(!node||q('#tl-overlay').hidden)return;
   const r=round(node.dataset.key);
   if(confirm?.op==='bid'&&(!r||now()>=r.closes||confirm.sealed!==privatePhase(r,now()))){
     confirm=null;closeDialog();render();return;
   }
   const html=r?quote(r):'경매 날짜가 변경되었습니다.';
   if(node.innerHTML!==html)node.innerHTML=html;
 }
 function liveQuote(r){
   return '<div class="fa-quote" aria-live="polite" id="fa-live-quote" data-key="day-'+r.day+'">'+quote(r)+'</div>';
 }
 async function inspectCard(key){
   const seq=++generation,user=scope,r=round(key);
   currentKey=key;
   openDialog('선수 상세','선수 정보를 불러오는 중…');
   const valid=()=>seq===generation&&user===scope&&!q('#tl-overlay').hidden;
   try{
     const ownSale=state.fa.own?.find(x=>x.id===key);
     const item=ownSale||offers?.find(x=>x.id===key);
     if(!r&&!item)throw Error();
     const id=r?.card||item.card;
     const [,sale]=await Promise.all([loadCardDetails([id]),r?null:store.faOffer?store.faOffer(key):item]);
     if(!valid())return;
     if(!r&&(!sale||sale.until<=now()||sale.status!=='open'||!sale.remaining)){
       offers=offers?.filter(s=>s.id!==key);stock();
       openDialog('선수 상세','판매 또는 계약이 종료된 매물입니다.');return;
     }
     const base=cards.get(id),card=sale?marketCard(sale):base;
     if(item&&sale)Object.assign(item,sale,{rating:card.overall});
     const roles=Object.entries(POSITION_DETAIL).filter(([role])=>(role==='GK')===(card.position==='GK'));
     const primary=positionsOf(card).main[0];
     const fit=roles.map(([role,label])=>'<option value="'+role+'" '+(role===primary?'selected':'')+'>'+role+' · '+label+'</option>').join('');
     const status=sale?'<div class="fa-quote"><b>'+e(sale.name)+' · '+price(sale.amount)+'</b><br>잔여 계약 '+sale.remaining+'경기 · '+duration(sale.until)+' 남음<br>강화 '+sale.player.level+'강 · 실패 '+sale.player.failures+' / '+FAILURE_LIMIT[card.tier]+'회</div>':liveQuote(round(key)||r);
     openDialog('선수 상세','<section class="fa-profile">'+header(id,card.overall,sale?.player.level)+
       '<p>기본 종합 '+base.overall+' · 현재 종합 '+card.overall+'</p>'+status+
       '<label>포지션별 적용 종합 <select id="fa-fit">'+fit+'</select></label><output id="fa-fit-value"></output>'+
       '<button type="button" class="tl-btn" id="fa-compare">내 선수와 비교</button>'+cardBack(card,false,true)+'</section>');
     q('#fa-compare').onclick=()=>comparePlayers(id,true,{card,sale,ended:()=>sale?sale.until<=now()||sale.status!=='open':now()>=r.closes});
     const field=q('#fa-fit');
     field.onchange=()=>{q('#fa-fit-value').textContent=lineupRating(card,{detail:field.value,pos:card.position}).text;};
     field.onchange();watchPortraits(q('#tl-dialog'));tick();
   }catch(err){
     if(valid())openDialog('선수 상세','선수 정보를 확인하지 못했습니다. '+btn('inspect','다시 시도',key));
   }
 }
 return {render,click,input,hydrate,closed,tick};
}
