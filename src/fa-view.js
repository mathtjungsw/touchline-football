import {spendable,condition} from './economy.js';
import {bidCheck,dailyHold,left} from './fa.js';
import {cardSeason} from './catalog.js';
import {growthAt,cardEnhancement,improveCard} from './training.js';
export function marketView({q,state,store,cards,loadCardSummaries,loadCardDetails,ownCard,escape:e,show,openDialog,closeDialog,portrait,seasonLabel,dateTime,watchPortraits,locks,draw,system,dataset}){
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
   return !c?.nameKo?'선수 자료 확인 중…':'<div class="fa-player" data-tier="'+c.tier+'">'+portrait(c)+'<div><small>'+e(seasonLabel(cardSeason(c)))+' · '+e(Array.isArray(c.positions?.primary)?c.positions.primary[0]:c.positions?.primary||c.position)+'</small><h3>'+e(c.nameKo)+(level?' · '+level+'강':'')+'</h3><b>'+c.tier+' 티어 · 종합 '+(score||c.overall)+'</b></div></div>';
 };
 function renderRound(r,preview){
   if(!r)return '';
   const hold=dailyHold(money()),mine=hold?.token===r.token,closed=now()>=r.closes,early=now()<r.opens;
   const min=Math.max(r.high+1,r.min);
   return '<article class="fa-lot '+(preview?'fa-next':'')+'"><div class="tl-split"><strong>'+(preview?'내일의 경매':early?'오늘 08시 개장':closed?'경매 종료':'오늘의 경매')+'</strong><small>'+(preview||early?dateTime(r.opens)+' 시작':closed?'22시 마감':'마감까지 '+duration(r.closes))+'</small></div>'+header(r.card,r.rating)+
     (closed?'<b>'+e(r.result||(r.high?'낙찰 확인 중':'유찰'))+(r.high?' · '+price(r.high):'')+'</b>':
      '<div class="tl-split"><span>'+(r.high?'현재 최고가':'시작가')+'</span><strong class="fa-price">'+price(r.high||r.min)+'</strong></div>'+
      (early||preview?'':(mine?'<p>내가 최고가 · '+price(hold.amount)+' 보류 중</p>':'')+
      btn('bid',own(r.card)?'보유 중':(mine?'증액하기':'입찰하기')+' · '+price(min)+'부터','',true,own(r.card))))+'</article>';
 }
 async function load(){
   if(loading)return;
   const user=scope,mode=tab;loading=true;
   try{
    const data=await (mode==='mine'?store.faHistory():store.faListings());
    if(user!==scope)return;
    await loadCardSummaries(data.map(d=>d.card));
    if(mode!=='mine')await hydrate(data);
    if(user!==scope)return;
    if(mode==='mine')history=data;else offers=data;
   }catch{alert='거래 정보를 불러오지 못했습니다. 새로고침해 주세요.';}
   finally{loading=false;render();}
 }
 const options=(values,chosen)=>values.map(v=>'<option '+(chosen===v?'selected':'')+'>'+e(v)+'</option>').join('');
 function stock(){
   const target=q('#fa-stock');if(!target)return;
   const rows=(offers||[]).filter(s=>{
    const c=cards.get(s.card);return s.until>now() && c?.nameKo?.includes(filter.trim()) && (!role||role==='전체 포지션'||c.position===role||c.positions?.primary?.includes(role)) &&
      (!tier||tier==='전체 등급'||tier===c.tier) && (!ceiling||s.amount<=Number(ceiling));
   }).sort((a,b)=>sort==='낮은 가격'?a.amount-b.amount:sort==='높은 가격'?b.amount-a.amount:sort==='종합순'?b.rating-a.rating:b.until-a.until);
   target.innerHTML=rows.slice(page*10,page*10+10).map(s=>offer(s)).join('')||'<p class="tl-quiet">'+(loading?'매물을 확인하고 있습니다.':'조건에 맞는 매물이 없습니다.')+'</p>';
   if(page||rows.length>10)target.innerHTML+='<div class="tl-chips">'+btn('prev','이전','',false,!page)+(page+1)+' / '+Math.ceil(rows.length/10)+btn('next','다음','',false,rows.length<=(page+1)*10)+'</div>';
   watchPortraits(target);
 }
 function offer(s){
   const mine=s.seller===store.uid;
   return '<article class="fa-lot">'+header(s.card,s.rating,s.player.level)+'<p>'+e(s.name)+' · 계약 '+s.remaining+'경기 · '+duration(s.until)+' 남음</p><div class="tl-split"><strong>'+price(s.amount)+'</strong>'+btn(mine?'cancel':'details',mine?'등록 취소':'상세 · 영입',s.id,!mine)+'</div></article>';
 }
 function render(){
   const f=state.fa,strip=q('#tl-fa-preview');
   if(scope!==state.dataScope){scope=state.dataScope;offers=history=undefined;tab='today';alert='';confirm=null;}
   strip.hidden=!f?.tomorrow||!state.club;
   if(!f||!state.club||!state.economy)return;
   const ids=[f.today?.card,f.tomorrow?.card,...(f.own||[]).map(s=>s.card)].filter(id=>id&&!cards.get(id)?.nameKo);
   if(ids.length&&!pending){pending=true;loadCardSummaries(ids).then(()=>render(),()=>{}).finally(()=>{pending=false;});}
   if(f.tomorrow)strip.textContent='내일 경매 · '+cardName(f.tomorrow.card)+' '+f.tomorrow.rating+' · '+price(f.tomorrow.min)+'부터 ›';
   const note=state.club.faNote;
   if(note?.at?.toMillis && note.at.toMillis()!==seenNote){
    seenNote=note.at.toMillis();
    try{const k=scope+'/fa-seen';if(localStorage.getItem(k)!==String(seenNote)){system(note.message,undefined,undefined,false);localStorage.setItem(k,String(seenNote));}}catch{}
   }
   if(!main()||state.page!=='economy')return;
   const last=note?'<p class="tl-quiet">'+e(note.message)+'</p>':'';
   const current=(f.own||[]).filter(s=>s.status==='open').map(s=>offer({...s,remaining:left(s,state.trainingGameSeq||0),rating:ownCard(s.card)?.overall})).join('');
   main().innerHTML='<div class="tl-split"><h2>FA 시장</h2>'+btn('refresh','새로고침')+'</div><div class="fa-tabs">'+
     [['today','오늘의 경매'],['sales','이적시장'],['mine','내 거래']].map(([k,n])=>btn(k,n,'',tab===k)).join('')+'</div>'+
     (alert||f.error?'<p class="tl-status" role="status">'+e(alert||f.error)+'</p>':'')+
     (tab==='today'?(renderRound(f.today,false)||'<p>경매 일정을 준비하고 있습니다.</p>')+renderRound(f.tomorrow,true)+
       '<p class="tl-quiet">매일 08~22시 · 공개 최고가 · 입찰 후 감액 및 취소 불가</p>':
      tab==='sales'?btn('list','내 선수 판매 등록','',true)+'<div class="fa-filters"><input placeholder="선수명" aria-label="선수명" id="fa-search" value="'+e(filter)+'"><input type="number" min="1" placeholder="최대 가격 (P)" aria-label="최대 가격" id="fa-limit" value="'+e(ceiling)+'"><select aria-label="포지션" id="fa-role">'+options(['전체 포지션','GK','DF','MF','FW','CB','LB','RB','CM','DM','AM','LW','RW','ST'],role)+'</select><select aria-label="등급" id="fa-tier">'+options(['전체 등급','S','A','B','C'],tier)+'</select><select aria-label="정렬" id="fa-sort">'+options(['최신순','낮은 가격','높은 가격','종합순'],sort)+'</select></div><div id="fa-stock"></div>':
       last+(dailyHold(money())?'<p>경매 보류 '+price(dailyHold(money()).amount)+'</p>':'')+'<h3>판매 중</h3>'+(current||'<p>등록된 선수가 없습니다.</p>')+
       '<h3>최근 거래와 경매</h3>'+(history||[]).map(s=>'<p>'+e(cardName(s.card))+' · '+e(s.day?(s.result||(s.high?'낙찰 확인 중':'유찰')):s.status==='sold'?(s.buyer===store.uid?'영입':'판매'):'등록 종료')+' · '+price(s.amount||s.high)+'<br><small>'+dateTime(s.closes||s.ended.toMillis())+'</small></p>').join('')+btn('legacy','이전 시장 기록'));
   stock();watchPortraits(main());
 }
 function input(el){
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
   if(a==='enter'){tab='today';show('economy');main()?.scrollIntoView({block:'start'});return;}
   if(a==='legacy'){
     const rows=await store.pastMarkets();
     await loadCardSummaries(rows.flatMap(d=>d.items.map(i=>i.card)));
     openDialog('이전 FA 시장',rows.map(d=>d.items.map(i=>'<p>'+e(cardName(i.card))+' · '+e(i.winner||'유찰')+' · '+price(i.amount||0)+'</p>').join('')).join('')||'이전 기록이 없습니다.');return;
   }
   if(['today','mine','sales','refresh'].includes(a)){
     if(a!=='refresh')tab=a;
     alert='';page=0;render();
     if(tab!=='today')await load();else store.faReload?.();
     return;
   }
   if(a==='next'||a==='prev'){page+=a==='next'?1:-1;stock();return;}
   if(a==='back'){confirm=null;closeDialog();return;}
   if(a==='bid'){
     selected=r;
     openDialog('공개 최고가 입찰',header(r.card,r.rating)+number(Math.max(r.min,r.high+1))+'<div class="tl-chips">'+btn('min','최소 금액')+btn('plus','+10P','10')+btn('plus','+50P','50')+'</div><p>최고가를 넘으면 기존 입찰자의 보류가 풀립니다.</p>'+btn('bid-check','입찰 확인','',true));return;
   }
   if(a==='min'||a==='plus'){const el=q('#fa-amount');el.value=a==='min'?Math.max(r.min,r.high+1):Number(el.value)+Number(id);return;}
   if(a==='bid-check'){
     const amount=q('#fa-amount').valueAsNumber,hold=dailyHold(money())?.amount||0;
     checkUI(selected.day===r.day,'경매 날짜가 바뀌었습니다.');
     bidCheck(r,now(),amount,points()+hold,own(r.card),selected.high);
     ask({op:'bid',day:r.day,high:r.high,amount},header(r.card,r.rating)+'<p>입찰 '+price(amount)+' · 추가 보류 '+price(amount-hold)+'<br>남은 사용 가능 포인트 '+price(points()+hold-amount)+'</p><p>확정 후 감액하거나 취소할 수 없습니다.</p>');return;
   }
   if(a==='list'){
     const choices=state.club.owned.filter(k=>!isBlocked(k)).map(ownCard).filter(Boolean).sort((a,b)=>b.overall-a.overall);
     if(id)checkUI(choices.some(c=>c.id===id),'주전·고정·보호 선수는 등록할 수 없습니다.');
     checkUI(choices.length,'주전·고정·보호 선수를 제외한 판매 후보가 없습니다.');
     openDialog('FA 판매 등록','<label>판매 선수 <select id="fa-pick">'+choices.map(c=>'<option value="'+e(c.id)+'" '+(c.id===id?'selected':'')+'>'+e(c.nameKo)+' · '+c.overall+' · '+e(cardSeason(c))+'</option>').join('')+'</select></label>'+number('')+'<p>수수료 0% · 최대 3장 · 24시간 등록<br>등록 중에도 계약이 차감됩니다. 선발·훈련·강화·연장은 등록 취소 후 가능합니다.</p>'+btn('list-check','판매 조건 확인','',true));return;
   }
   if(a==='list-check'){
     const k=q('#fa-pick').value,amount=q('#fa-amount').valueAsNumber;
     checkUI(Number.isSafeInteger(amount)&&amount>0,'1P 이상의 정수를 입력하세요.');
     checkUI(!isBlocked(k),'주전·고정·보호 선수는 등록할 수 없습니다.');
     ask({op:'list',card:k,amount},header(k,ownCard(k).overall,condition(money(),k).level)+'<p>계약 '+condition(money(),k).remaining+'경기 · 실수령 '+price(amount)+'</p>'+(amount>1000?'<p>높은 판매가입니다. 금액을 확인하세요.</p>':''));return;
   }
   if(a==='cancel'){ask({op:'cancel',id},'<p>판매 등록을 취소하고 선수단으로 돌려보낼까요?</p>');return;}
   if(a==='details'){
     const s=offers.find(x=>x.id===id);await loadCardDetails([s.card]);
     const base=cards.get(s.card),best=state.club.owned.map(ownCard).filter(c=>c?.position===base.position).sort((a,b)=>b.overall-a.overall)[0];
     const gains=growthAt(Object.fromEntries(Object.entries(s.training?.stamps||{}).map(([k,v])=>[k,Object.values(v)])));
     ask({op:'buy',id,amount:s.amount,remaining:s.remaining},header(s.card,s.rating,s.player.level)+
       '<p>기본 '+base.overall+' · 강화 실패 '+s.player.failures+'회 · 잔여 '+s.remaining+'경기</p><p>훈련 '+(Object.entries(gains).map(([k,v])=>e(dataset.ratingLabelsKo[k]||k)+' +'+v).join(' · ')||'없음')+'</p>'+
       (best?'<p>내 같은 계열 최고 · '+e(best.nameKo)+' '+best.overall+'</p>':'')+
       '<p>영입 '+price(s.amount)+' · 구매 후 '+price(points()-s.amount)+'</p>');return;
   }
   if(a==='confirm'){
     const action=confirm;confirm=null;closeDialog();
     checkUI(action?.user===store.uid,'구단 정보를 다시 확인하세요.');
     alert=await store.faAction(action);
     system(alert,undefined,undefined,false);
     if(action.op==='list')tab='mine';
     if(tab!=='today'&&state.page==='economy')await load();
     render();
   }
 }
 function checkUI(ok,msg){if(!ok)throw Error(msg);}
 async function hydrate(rows){
   await loadCardDetails(rows.map(s=>s.card));
   for(const s of rows){
     const base=cards.get(s.card);
     const gains=growthAt(Object.fromEntries(Object.entries(s.training?.stamps||{}).map(([k,v])=>[k,Object.values(v)])));
     s.rating=improveCard(base,gains,dataset.overallWeights,dataset.overallProfileWeights,cardEnhancement(s.player)).overall;
   }
 }
 return {render,click,input,hydrate};
}
