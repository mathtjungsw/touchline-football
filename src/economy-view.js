import {autoLimit,stopReason,maxSpend,runAutoUpgrade} from './auto-upgrade.js';
import {positionText,matchesPosition} from './player-positions.js';
import {condition,CONTRACT_STEP,contractCost,contractQuote,nextContractCost,nextPrice,FAILURE_LIMIT,heldPoints,PACK_PRICE,SALE_LIMIT,SALE_PRICE,spendable,upgradePrice,UPGRADE_CHANCE,UPGRADE_COST,UPGRADE_SKILLS} from './economy.js';
import {watchPortraits} from './portraits.js';

import {budgetFor,bulkEligible,marketFit,marketPrices,matchesSaleGrade,replacementPlan,saleProtection,upgradeName,upgradeRange} from './squad-model.js';

export function createEconomyView({root,store,state,cards,ownCard,loadDetails,loadSummaries,openDialog,closeDialog,perform,system,escape,dateTime,seasonLabel,cardSeason,tierBadge,clubs,positionNames,protectedIds,lineup,refresh,ratingLabels,weights}) {
  const q=selector=>root.querySelector(selector);
  const money=()=>state.economy;
  const wallet=()=>money()?.wallet;
  function payout(row){
    if(row.kind==='stadium'&&Array.isArray(row.breakdown))return '<details><summary>지급 내역 보기</summary>'+row.breakdown.map((n,i)=>n?['정규 상금','컵 상금','플레이오프 상금','컵 경기 수익'][i]+' '+Number(n)+'P':'').filter(Boolean).join(' · ')+'</details>';
    const s=state.season,id=row.id?.split('-')[1],g=s?.gates?.[id],f=s?.byMatch?.[id];
    if(row.kind!=='match'||!g||!row.id.startsWith(s.id+'-'))return '';
    const fee=f.home===store.uid?g.fee:0,bonus=g.w===store.uid?2:0;
    return '<details><summary>경기 수익 보기</summary>기본 '+(row.delta-fee-bonus)+'P · 승리 '+bonus+'P · 입장 '+fee+'P</details>';
  }
  const points=value=>value.toLocaleString('ko-KR')+'P';
  const selected=new Set(), receipts=new Map(), histories=new Map();
  let past,pastKey,pendingAccount,proposal,marketPending,visibleScope,selectionSource,lastTrade,toastTimer;
  let older=[], historyLimit=12, fullyLoaded=false;
  const button=(action,label,id='',primary=false,disabled=false)=>'<button type="button" class="tl-btn'+(primary?' tl-primary':'')+
    '" data-action="money-'+action+'" data-id="'+escape(id)+'"'+(disabled?' disabled':'')+'>'+escape(label)+'</button>';
  const owner=()=>store.uid+'-'+(state.club?.squadResetId||'');
  const protections=()=>saleProtection(protectedIds(),protectedIds(false),state.club?.favorites);
  const allowedSales=()=>{
    const locked=protections();
    return new Set(state.club.owned.filter(id=>!locked.has(id)));
  };
  const budget=()=>budgetFor(lineup(),state.club.owned,wallet(),ownCard);
  const budgetLabel=()=>{
    if(money().pendingWear)return '출전 기록 반영 중 · 계약 수량 확인 대기';
    const {targets,cost,available,expired}=budget();
    return targets.length?'주전 '+(expired?'만료 '+expired+'명 · ':'')+'계약 임박 '+(targets.length-expired)+'명 · 연장비 '+points(cost)+' / 사용 가능 '+points(available):'';
  };
  function budgetBlock(purchase=0){
    const {targets,cost,free}=budget();
    if(!targets.length&&!money().pendingWear)return '';
    if(money().pendingWear)return '<p class="tl-warning">출전 기록을 반영하고 있습니다. 계약 비용을 다시 확인해 주세요.</p>';
    return '<div class="tl-cost-panel"><b>'+budgetLabel()+'</b><p>각 10경기 연장 시 '+(free<0?points(-free)+' 부족':'여유 '+points(free))+'</p>'+
      (purchase?'<p class="'+(free<purchase?'tl-warning':'tl-quiet')+'">팩 구매 후 '+(free<purchase?'연장비가 '+points(purchase-free)+' 부족합니다.':'연장비를 빼면 '+points(free-purchase)+' 남습니다.')+'</p>':'')+'</div>';
  }
  function toast(message,delay=5000){
    let el=q('#tl-trade-note');
    if(!el){el=document.createElement('div');el.id='tl-trade-note';el.className='tl-trade-note';el.setAttribute('role','status');root.append(el);}
    clearTimeout(toastTimer);el.hidden=!message;el.textContent=message||'';
    if(message&&delay)toastTimer=setTimeout(()=>{el.hidden=true;},delay);
  }
  function syncTrade(trade){
    const receipt=money()?.upgradeReceipt;
    if(receipt&&!receipts.has(receipt.id)){receipts.set(receipt.id,receipt);histories.delete(receipt.card);}
    if(trade?.kind==='sell'&&trade.route==='direct'){
      const key=trade.id+'/'+trade.status+'/'+trade.processed+'/'+(money().saleStatus||'');
      if(key===lastTrade)return;
      const active=lastTrade?.startsWith(trade.id+'/');
      lastTrade=key;
      if(trade.status==='pending')toast((money().saleStatus||'판매 중')+' · '+trade.processed+'/'+trade.keys.length+'장 · +'+points(trade.awarded||0),0);
      else if(active)toast(trade.status==='complete'?trade.message:'판매 중단 · '+trade.processed+'장 완료 · +'+points(trade.awarded)+' · 남은 명단을 확인하세요.');
    }else if(lastTrade){lastTrade=undefined;toast('');}
  }
  function rowTitle(entry){
    const row=receipts.get(entry.id)||entry;
    return row.outcome?(cards.get(row.card)?.nameKo||'선수')+' · '+upgradeName(row):entry.label;
  }
  function receiptBody(row) {
    const card=cards.get(row.card);
    const gains=condition(wallet(),row.card).upgradeGains;
    const current=state.club.owned.includes(row.card)&&gains?Object.entries(gains).filter(([,n])=>n):[];
    return '<div class="tl-cost-panel"><strong>'+escape(card?.nameKo||'선수')+(card?' · '+escape(cardSeason(card)):'')+' · '+escape(upgradeName(row))+'</strong>'+
      (row.skills?'<p>'+row.skills.map(k=>escape(ratingLabels[k]||k)+' +1').join(' · ')+'</p><p>종합 '+row.beforeOverall+' → '+row.afterOverall+'</p>':'')+
      (current.length?'<p class="tl-quiet">현재 보유 카드 누적 · '+current.map(([k,n])=>escape(ratingLabels[k]||k)+' +'+n).join(' · ')+'</p>':'')+
      '<p>'+points(-row.delta)+' 사용 · 거래 후 사용 가능 '+points(row.available)+'</p><small>'+dateTime(row.at)+'</small></div>';
  }
  async function playerHistory(id){
    const user=owner(), stamp=wallet().ledger.find(row=>row.kind==='upgrade')?.id;
    let cache=histories.get(id);
    if(!cache||cache.stamp!==stamp){
      const records=store.upgradeHistory?await store.upgradeHistory(id):wallet().ledger.filter(row=>row.card===id&&row.outcome);
      if(user!==owner())return [];
      for(const row of records)receipts.set(row.id,row);
      histories.set(id,{stamp});
    }
    return [...receipts.values()].filter(r=>r.card===id).sort((a,b)=>b.at-a.at);
  }
  function investment(id){
    const rows=[...receipts.values()].filter(row=>row.card===id);
    return rows.length?'확인한 구단 통산 '+rows.length+'회 투자 '+points(-rows.reduce((s,r)=>s+r.delta,0)):'확인된 투자 내역 없음';
  }
  async function showUpgradeRecord(id){
    const user=owner();
    const row=receipts.get(id)||[...wallet().ledger,...older].find(entry=>entry.id===id&&entry.outcome)||await store.walletRecord?.(id);
    if(user!==owner())return;
    if(!row?.outcome)throw Error('상세 기록이 없는 이전 강화입니다.');
    receipts.set(id,row);
    await loadSummaries([row.card]);
    if(user===owner())openDialog('선수 강화 내역',receiptBody(row)+button('history','이 선수의 강화 이력',row.card));
  }
  function statsLabel(stats){
    if(!stats.count)return '거래 기록 없음'+(stats.unsold?' · 유찰 '+stats.unsold+'건':'');
    return stats.count+'건'+(stats.count<3?' · 참고 표본 적음':'')+
      '<br>최저 '+points(stats.min)+' · 중앙 '+points(stats.median)+' · 최고 '+points(stats.max)+(stats.unsold?' · 유찰 '+stats.unsold+'건':'');
  }
  let marketRole='';
  root.addEventListener('change',event=>{
    if(event.target.id==='tl-fa-position'){marketRole=event.target.value;draw();q('#tl-fa-position')?.focus({preventScroll:true});}
  });
  function marketInfo(card){
    const fit=marketFit(lineup(),card,ownCard),history=past?marketPrices(card,past,cards):null;
    return '<div class="tl-market-stats">최초 30경기 · 연장 예상 '+points(contractCost(card))+
      (fit?'<p>'+fit.position+' 자리 '+fit.score.toFixed(1)+' · '+escape(fit.current)+' 대비 '+(fit.change>0?'+':'')+fit.change.toFixed(1)+'</p>':'')+
      (history?'<p class="tl-quiet">최근 마감 '+past.length+'회 · 같은 카드 '+statsLabel(history.same)+'</p>'+
        (history.similar?'<p class="tl-quiet">같은 등급·포지션 '+statsLabel(history.similar)+'</p>':''):
        button('market-info','최근 낙찰가 비교'))+'</div>';
  }
  async function loadPast(){
    const key=owner()+'/'+money()?.market?.id;
    if(past&&pastKey===key)return past;
    if(pendingAccount?.key===key)return pendingAccount.promise;
    const task={key};pendingAccount=task;
    task.promise=store.pastMarkets().then(async results=>{
      const rows=results.filter(row=>row.status==='closed').slice(0,6);
      await loadSummaries(rows.flatMap(round=>round.items.map(item=>item.card)));
      if(task===pendingAccount){past=rows;pastKey=key;}
      return rows;
    }).finally(()=>{if(task===pendingAccount)pendingAccount=undefined;});
    return task.promise;
  }
  function draw() {
    if (!money()) return;
    const {market,request}=money(), account=wallet();
    if(pastKey!==owner()+'/'+market?.id)past=undefined;
    const missing=market?.items.map(item=>item.card).filter(id=>cards.has(id) && !cards.get(id).nameKo);
    if(missing?.length && !marketPending){
      marketPending=loadSummaries(missing).then(()=>{if(state.page==='economy')draw();},()=>{}).finally(()=>{marketPending=undefined;});
    }
    const busy=request?.status==='pending';
    const stateLabel=request?.message||(busy?'거래 처리 대기 중입니다.':'');
    const ledger=[...new Map([...account.ledger,...older].map(row=>[row.id,row])).values()]
      .sort((a,b)=>b.at-a.at || (b.id>a.id ? 1 : b.id===a.id ? 0 : -1));
    const shown=market?.items.filter(item=>!marketRole||!cards.get(item.card)?.nameKo||matchesPosition(cards.get(item.card),marketRole));
    q('#tl-money').innerHTML='<div class="tl-money-balances">'+
      [['사용 가능',spendable(account)],['보류',heldPoints(account)],['총 보유',account.balance]].map(([name,amount])=>
        '<div><span class="tl-quiet">'+name+'</span><strong class="tl-mono">'+points(amount)+'</strong></div>').join('')+'</div>'+
      budgetBlock()+(stateLabel?'<p class="tl-status" role="status">'+escape(stateLabel)+'</p>':'')+
      (state.fa?'<div id="tl-daily-fa"></div>':
      '<div class="tl-split"><h2>FA 시장</h2>'+button('past','지난 시장')+'</div>'+
      '<label class="tl-select">영입 포지션 <select id="tl-fa-position">'+q('#tl-roster-position').innerHTML+'</select></label>'+
      (shown?.length===0?'<p>일치하는 선수가 없습니다.</p>':'')+
      (market?'<p class="tl-quiet">'+market.number+'회차 · '+dateTime(market.closesAt)+' 마감'+
        (store.clock()>=market.closesAt?' · 정산 중':'')+'</p><div class="tl-fa-list">'+shown.map(item=>{
          const card=cards.get(item.card);
          if (!card?.nameKo) return '<p class="tl-quiet">선수 자료를 불러오는 중입니다.</p>';
          const bid=account.bids[item.id];
          const owned=state.club.owned.includes(card.id);
          const inactive=busy || store.clock()>=market.closesAt;
          return '<article class="tl-panel tl-fa-card"><div class="tl-split"><span class="tl-quiet">정산 순서 '+item.id+'</span>'+
            tierBadge(card.tier)+'</div><div class="tl-fa-profile"><div><h3>'+escape(card.nameKo)+'</h3><p class="tl-quiet">'+escape(seasonLabel(cardSeason(card)))+
            ' · '+escape(clubs.get(card.clubId) || '')+'</p><p class="tl-quiet">'+
            escape(positionText(card,true))+' · 종합 '+card.overall+
            '</p></div>'+(card.photo?'<img alt="" data-portrait="'+escape(card.photo.file)+'" width="64" height="64">':'')+
            '</div>'+marketInfo(card)+'<p>최저 입찰 '+points(item.min)+(bid?' · 내 입찰 '+points(bid.amount):'')+'</p>'+
            '<div class="tl-chips">'+button('bid',owned?'이미 보유':bid?'입찰 수정':'비공개 입찰',item.id,true,inactive||owned)+
            (bid?button('cancel-bid','입찰 취소',item.id,false,inactive):'')+'</div></article>';
        }).join('')+'</div>':'<p class="tl-quiet">첫 영입 회차를 준비 중입니다.</p>'))+
      '<h2>포인트 내역</h2>'+(ledger.length?'<div class="tl-money-ledger">'+ledger.slice(0,historyLimit).map(row=>
        '<div class="tl-split"><span>'+escape(rowTitle(row))+payout(row)+'<small class="tl-quiet">'+dateTime(row.at)+' · 거래 후 '+points(row.available)+'</small>'+
        (row.kind==='upgrade'?button('upgrade-detail','강화 결과',row.id):'')+
        (row.hasSale || row.sold?button('sale-detail','판매 카드 보기',row.id):'')+'</span><strong>'+
        (row.delta>0?'+':'')+points(row.delta)+'</strong></div>').join('')+
        '</div>':'<p class="tl-quiet">아직 포인트 내역이 없습니다.</p>')+
      (ledger.length>historyLimit || (store.olderWallet && ledger.length>=20 && !fullyLoaded)?button('more','더 보기'):'');
    if(!state.fa)q('#tl-fa-position').value=marketRole;
    watchPortraits(q('#tl-money'));
  }
  function reset() {
    stopAuto();
    past=pastKey=pendingAccount=proposal=lastTrade=visibleScope=selectionSource=undefined;
    older=[];historyLimit=12;fullyLoaded=false;
    selected.clear();receipts.clear();histories.clear();
    clearTimeout(toastTimer);
    if(q('#tl-trade-note'))q('#tl-trade-note').hidden=true;
  }
  let saleBack;
  const saleFields=['search','position','tier','sort','direction'];
  function showSale(keys=[],visible,notice='',restore=false){
    if(!money())return;
    if(money().request?.status==='pending')return;
    const allowed=allowedSales();
    selected.clear();
    for(const key of keys)if(allowed.has(key)&&selected.size<SALE_LIMIT)selected.add(key);
    visibleScope=visible?new Set(visible):null;
    const saleFilter=(key,label)=>'<label class="tl-select">'+label+' <select id="tl-sale-'+key+'">'+q('#tl-roster-'+key).innerHTML+
      (key==='tier'?'<option value="BC">B·C 함께</option>':'')+'</select></label>';
    openDialog('선수 카드 일괄 판매',notice+'<input id="tl-sale-search" type="search" aria-label="선수 검색" placeholder="이름으로 찾기">'+
      '<div class="tl-sell-filters">'+saleFilter('position','포지션')+saleFilter('tier','등급')+
      '<label class="tl-select">정렬 <select id="tl-sale-sort">'+['종합','잔여 계약','판매가','강화 단계','티어','이름','포지션','시즌'].map((v,i)=>'<option value="'+i+'">'+v+'</option>').join('')+'</select></label>'+
      '<label class="tl-select">방향 <select id="tl-sale-direction" aria-label="정렬 방향"><option value="1">오름차순</option><option value="-1">내림차순</option></select></label></div>'+
      '<div class="tl-sell-controls" role="group" aria-label="등급별 빠른 선택">'+
      button('sale-grade','C만','C')+button('sale-grade','B만','B')+button('sale-grade','B·C 함께','BC')+'</div>'+
      '<div class="tl-sell-controls">'+button('select-sale','결과 전체 선택')+button('clear-sale','선택 해제')+'</div>'+
      '<p class="tl-quiet">선발·훈련·즐겨찾기는 보호됩니다. S등급과 강화 선수는 직접 선택해 주세요.</p>'+
      (visibleScope&&visibleScope.size<state.club.owned.length?button('show-all','선수단 검색 결과 안에서 판매 · 전체 보기'):'')+
      '<div id="tl-sale-list"></div><div class="tl-sale-foot"><p id="tl-sale-total" class="tl-status" role="status"></p>'+
      button('visible-only','보이는 선수만 남기기')+button('review-sale','선택한 카드 판매','',true)+'</div>');
    if(restore&&saleBack)for(const k of saleFields)q('#tl-sale-'+k).value=saleBack[k];
    drawSale();
    if(restore&&saleBack){
      q('#tl-sale-list').scrollTop=saleBack.list;
      q('#tl-sale-list').closest('#tl-dialog').scrollTop=saleBack.top;
    }
  }
  async function reviewRemaining() {
    const user=owner(),trade=money().request;
    if(trade?.route!=='direct'||!['partial','rejected'].includes(trade.status))return;
    const done=trade.keys.slice(0,trade.processed),rest=trade.keys.slice(trade.processed);
    await loadSummaries(trade.keys);
    if(user!==owner()||money()?.request?.id!==trade.id)return;
    const locks=protections(),owned=new Set(state.club.owned);
    const excluded=rest.filter(id=>!owned.has(id)||locks.has(id));
    const name=id=>escape(cards.get(id)?.nameKo||'선수');
    showSale(rest,rest,'<div class="tl-cost-panel"><b>판매 완료 '+done.length+'장 · +'+points(trade.awarded||0)+'</b>'+
      (done.length?'<details><summary>완료한 카드</summary>'+done.map(name).join(' · ')+'</details>':'')+
      (excluded.length?'<p>판매 제외 · '+excluded.map(id=>name(id)+' ('+(locks.get(id)||'미보유')+')').join(', ')+'</p>':'')+
      '<p>남은 카드 중 판매 가능한 선수만 다시 확인해 주세요.</p></div>');
  }
  function saleSearch(){
    const term=q('#tl-sale-search').value.trim().normalize('NFC');
    const tier=q('#tl-sale-tier').value;
    const key=Number(q('#tl-sale-sort').value),dir=Number(q('#tl-sale-direction').value);
    const position=q('#tl-sale-position').value;
    return state.club.owned.filter(id=>!visibleScope||visibleScope.has(id)).map(id=>cards.get(id)).filter(card=>
      card&&card.nameKo.normalize('NFC').includes(term)&&matchesSaleGrade(card.tier,tier)&&
      matchesPosition(card,position)).map(c=>{
        const p=condition(wallet(),c.id),rating=ownCard(c.id)?.overall,pos=positionText(c);
        return {c,rating,value:[rating,p.remaining,SALE_PRICE[c.tier],p.level,['C','B','A','S','SS'].indexOf(c.tier),c.nameKo,
          ['GK','DF','MF','FW'].indexOf(c.position)+pos,cardSeason(c)][key]};
      }).sort((a,b)=>Number(a.value==null)-Number(b.value==null)||dir*String(a.value).localeCompare(String(b.value),'ko',{numeric:true})||
        a.rating-b.rating||a.c.nameKo.localeCompare(b.c.nameKo,'ko')||cardSeason(a.c).localeCompare(cardSeason(b.c))||a.c.id.localeCompare(b.c.id)).map(x=>x.c);
  }
  function drawSale(){
    const locks=protections();
    selectionSource=new Set();
    q('#tl-sale-list').innerHTML=saleSearch().map(card=>{
      const id=card.id,lv=condition(wallet(),id).level;
      selectionSource.add(id);
      return '<label class="tl-sale-item"><input type="checkbox" data-sale-card="'+escape(id)+'"'+
        (selected.has(id)?' checked':'')+(locks.has(id)?' disabled':'')+'><span>'+escape(card.nameKo)+
        (lv?' · '+lv+'강':'')+'<small>종합 '+ownCard(id).overall+' · '+condition(wallet(),id).remaining+'경기 · '+escape(positionText(card))+' · '+escape(cardSeason(card))+' · '+card.tier+'등급'+
        (locks.has(id)?' · '+escape(locks.get(id)):state.draft?.ids.includes(id)?' · 편집 중 선발':'')+
        '</small></span><strong>'+points(SALE_PRICE[card.tier])+'</strong></label>';
    }).join('')||'<p class="tl-quiet">해당 선수가 없습니다.</p>';
    saleTotal();
  }
  const salesValue=()=>[...selected].reduce((sum,id)=>sum+SALE_PRICE[cards.get(id).tier],0);
  function saleTotal(){
    const hidden=[...selected].filter(id=>!selectionSource.has(id)).length,available=allowedSales().size,price=salesValue();
    q('#tl-sale-total').textContent='판매 가능 '+available+'장 중 '+selected.size+'장 선택'+(hidden?' · 숨김 '+hidden+'장':'')+
      ' · +'+points(price)+' · 판매 후 '+points(spendable(wallet())+price)+(selected.size>=SALE_LIMIT?' · 한도 도달':'');
    q('[data-action=money-visible-only]').hidden=!hidden;
    q('[data-action=money-review-sale]').disabled=!selected.size;
  }
  function reviewSale(){
    saleBack=Object.fromEntries(saleFields.map(k=>[k,q('#tl-sale-'+k).value]));
    saleBack.list=q('#tl-sale-list').scrollTop;saleBack.top=q('#tl-sale-list').closest('#tl-dialog').scrollTop;
    const allowed=allowedSales(),removed=[];
    for(const id of selected)if(!allowed.has(id)){selected.delete(id);removed.push(id);}
    if(!selected.size){showSale();system('선택한 카드가 판매 불가 상태로 변경됐습니다.',undefined,undefined,false);return;}
    const keys=[...selected],price=salesValue();
    const risk=keys.filter(key=>['SS','S'].includes(cards.get(key).tier)||condition(wallet(),key).level);
    const draft=keys.filter(key=>state.draft?.ids.includes(key));
    confirm('일괄 판매 확인','<p>'+selected.size+'장을 팔아 '+points(price)+'를 받습니다. 판매 후 사용 가능 '+points(spendable(wallet())+price)+'</p>'+
      (removed.length?'<p class="tl-warning">보유 또는 보호 상태가 변경된 '+removed.length+'장을 제외했습니다.</p>':'')+
      (risk.length?'<p class="tl-warning">S등급·강화 카드 '+risk.length+'장이 포함됩니다. 판매 후 복구할 수 없습니다.</p>':'')+
      (draft.length?'<p class="tl-warning">편집 중인 선발 '+draft.length+'명이 포함되어 있습니다.</p>':'')+
      '<div class="tl-money-ledger">'+keys.map(key=>'<p>'+saleDescription(key,condition(wallet(),key).level,SALE_PRICE[cards.get(key).tier])+'</p>').join('')+'</div>'+
      button('sale-back','다시 선택'),{kind:'sell',keys},'판매 확정');
  }
  let renewal;
  async function renewals(ids=[],single=false){
    if(money().renewalPending){
      openDialog('계약 연장','<p>'+escape(money().renewalStatus)+'</p>'+button('resume-renewal','연장 결과 확인','',true,money().renewing));
      return;
    }
    const user=owner(),targets=single?ids:state.club.owned;
    await loadDetails(targets);
    if(owner()!==user||!money())return;
    const starters=new Set(state.submitted?.ids||[]);
    const rows=targets.filter(key=>state.club.owned.includes(key)).map(key=>{
      const card=ownCard(key);
      return {key,name:card.nameKo,season:seasonLabel(cardSeason(card)),remaining:condition(wallet(),key).remaining,
        base:contractCost(card),state:condition(wallet(),key),starter:starters.has(key)};
    }).sort((a,b)=>a.remaining-b.remaining);
    const chosen=new Set(rows.filter(row=>ids.includes(row.key)).map(row=>row.key));
    renewal={user,rows,chosen,rounds:1};
    const count=rows.filter(row=>row.starter).length;
    openDialog('계약 미리 연장','<div class="tl-renew">'+
      (single?'':'<div class="tl-chips">'+button('starters','제출 주전 전체 선택','',false,!count)+button('clear-renew','선택 해제')+'</div>'+
      (!starters.size?'<small>제출한 라인업이 없습니다. 선수를 직접 선택하세요.</small>':count<starters.size?'<small>현재 미보유 주전 '+(starters.size-count)+'명 제외</small>':''))+
      '<div class="tl-renew-list">'+rows.map(row=>
        '<label class="tl-renew-row"><input type="checkbox" data-renew-id="'+escape(row.key)+'" '+(single?'disabled':'')+'>'+
        '<span><b>'+(row.starter?'주전 · ':'')+escape(row.name)+'</b><small>'+escape(row.season)+'</small></span>'+
        '<span class="tl-renew-cost"></span></label>').join('')+'</div>'+
      '<small>10경기마다 직전 가격의 1.2배로 반올림합니다. 출전하지 않아도 계약이 줄어듭니다.</small>'+
      '<div class="tl-renew-steps">'+button('round','−','minus')+[1,2,3].map(n=>button('round','+'+n*10,n+'')).join('')+button('round','＋','plus')+'</div>'+
      '<div id="tl-renew-total" aria-live="polite"></div>'+button('review-renew','연장 내역 확인','',true)+'</div>');
    updateRenewals();
  }
  function updateRenewals(){
    const {rows,chosen,rounds}=renewal;
    const games=rounds*CONTRACT_STEP;
    const items=[];
    q('.tl-renew-list').querySelectorAll('label').forEach((el,i)=>{
      const {key,base,state:prior,remaining}=rows[i],active=chosen.has(key);
      const {amount}=contractQuote(base,prior,rounds);
      el.querySelector('input').checked=active;
      el.querySelector('.tl-renew-cost').innerHTML=remaining+(active?' → '+(remaining+games):'')+'경기<small>'+points(amount)+'</small>';
      if(active)items.push({key,remaining,rounds,amount,base,start:prior.renewalCount??0});
    });
    const total=items.reduce((sum,item)=>sum+item.amount,0),available=spendable(wallet());
    let affordable=0;
    if(items.length){
      const quotes=rows.filter(r=>chosen.has(r.key)).map(r=>contractQuote(r.base,r.state));
      let rates=quotes.map(q=>q.amount);
      let budget=available;
      while(budget>0){
        budget-=rates.reduce((s,p)=>s+p,0);
        if(budget<0)break;
        affordable++;
        rates=affordable===1?quotes.map(q=>q.next):rates.map(nextPrice);
      }
    }
    q('.tl-renew-steps').querySelectorAll('button').forEach(el=>{
      el.disabled=(el.dataset.id==='minus'&&rounds===1)||(el.dataset.id==='plus'&&rounds>=affordable);
      el.classList.toggle('tl-primary',Number(el.dataset.id)===rounds);
    });
    q('#tl-renew-total').innerHTML='<b>'+items.length+'명 · 각 +'+games+'경기</b><strong>'+points(total)+'</strong>'+
      '<small>최대 +'+affordable*10+'경기 · 사용 가능 '+points(available)+'</small><small class="'+(total>available?'tl-warning':'')+'">'+
      (total>available?points(total-available)+' 부족':'연장 후 '+points(available-total))+'</small>';
    q('[data-action=money-review-renew]').disabled=!items.length||total>available||!Number.isSafeInteger(total);
    renewal.items=items;
    renewal.total=total;
  }
  function reviewRenewal(){
    const {items,total,user,rows,rounds}=renewal;
    const selectedRows=rows.filter(row=>renewal.chosen.has(row.key));
    confirm('계약 연장 확인','<p>'+items.length+'명에게 각 '+rounds*10+'경기를 추가합니다.</p>'+
      '<div class="tl-renew-list">'+selectedRows.map(row=>{const quote=contractQuote(row.base,row.state,rounds);return '<p>'+escape(row.name)+' · '+escape(row.season)+'<br>'+
      row.remaining+' → '+(row.remaining+rounds*10)+'경기 · '+points(quote.amount)+'<br><small>'+((row.state.renewalCount??0)+1)+'회차부터 '+quote.prices.map(points).join(' + ')+' · 다음 '+points(quote.next)+'</small></p>'}).join('')+'</div>'+
      '<b>총 '+points(total)+' · 연장 후 '+points(spendable(wallet())-total)+'</b>',
      {kind:'renew',items,user,total},'연장 확정');
  }
  async function previewReplacement(id){
    const node=q('#tl-replacement');
    if(!node)return;
    const horizon=condition(wallet(),id).remaining;
    const starters=money().starterIds||[];
    await loadSummaries(starters);
    if(!node.isConnected||!money()||!state.club.owned.includes(id))return;
    const results=replacementPlan(lineup(),state.club.owned,wallet(),cards,starters,ownCard,horizon);
    if(!node.isConnected)return;
    const row=results.find(item=>item.id===id);
    if(!row){node.textContent='예상 대체 선수를 확인할 수 없습니다.';return;}
    node.textContent='미연장 시 '+row.position+' · '+(row.loan?'대여 ':'')+(cards.get(row.sub)?.nameKo||'대체 선수')+
      ' · 자리 점수 '+(row.change>0?'+':'')+row.change.toFixed(1)+' · 전력 '+row.before+' → '+row.next+
      (results.length>1?' (만료 예상 '+results.length+'명 반영)':'');
  }
  function confirm(title,body,action,label) {
    proposal=action;
    if(action.kind==='sell')proposal.snapshot=action.keys.map(key=>condition(wallet(),key).level);
    openDialog(title,body+'<div class="tl-chips">'+button('commit',label,'',true)+
      button('back','닫기')+'</div>');
  }
  let auto,autoPreview;
  function stopAuto(){
    if(!auto)return;
    auto.stop=true;
    const b=q('[data-action="money-auto-stop"]');
    if(b){b.disabled=true;b.textContent='중지 중 · 결과 확인';}
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopAuto();});
  window.addEventListener('pagehide',stopAuto);
  window.addEventListener('offline',stopAuto);
  function autoState(id){
    if(!money()||!state.club?.owned.includes(id))return null;
    const card=ownCard(id),p=condition(wallet(),id);
    const blocked=money().walletLoaded===false||state.cachedProfile?'선수 정보 확인 중':
      money().upgradePending||money().upgrading?'이전 강화 결과 확인 필요':
      money().pendingWear||money().request?.status==='pending'||money().renewalPending||money().selling?'거래 또는 경기 정산 중':
      p.remaining<=0?'계약 만료':state.club.faListings?.[id]?'이적시장 등록 중':
      protectedIds(false).includes(id)?'훈련 중':
      !card.attributes?'능력치 확인 중':Object.values(card.attributes).every(n=>n>=20)?'모든 능력치 상한 도달':
      navigator.onLine===false&&store.online?'연결 확인 필요':'';
    return {level:p.level,failures:p.failures,tier:card.tier,available:spendable(wallet()),blocked};
  }
  function autoPanel(id){
    const s=autoState(id);
    if(!s)return '';
    autoPreview={id,...s};
    const reason=stopReason(s);
    return '<div class="tl-auto-box"><strong>자동 강화 · 누적 실패 '+s.failures+'/'+autoLimit(s.tier)+'회</strong>'+
      '<small>5강 또는 실패 '+autoLimit(s.tier)+'회에서 중단 · '+FAILURE_LIMIT[s.tier]+'회 실패 시 소멸</small>'+
      (reason?'<p>'+escape(reason)+'</p>':'<p>사용 가능 '+points(s.available)+' · 최대 '+points(maxSpend(s))+' 사용</p>')+
      button('auto-start','자동 강화 시작',id,true,!!reason||!!auto)+'</div>';
  }
  async function startAuto(id){
    if(auto||!state.club?.owned.includes(id))return;
    const start=autoState(id);
    if(!start||stopReason(start)||autoPreview?.id!==id||start.level!==autoPreview.level||
       start.failures!==autoPreview.failures||start.tier!==autoPreview.tier||maxSpend(start)>maxSpend(autoPreview)){
      await cardDialog(id);return;
    }
    const title=escape(cards.get(id).nameKo)+' · '+escape(seasonLabel(cardSeason(cards.get(id))));
    const task={stop:false,user:owner(),season:state.season?.id};
    auto=task;proposal=undefined;
    openDialog(title,'<section class="tl-auto-box">'+button('auto-stop','자동 강화 중지')+
      '<div id="tl-auto-status" role="status"></div></section>');
    const node=q('#tl-auto-status');
    const current=()=>task.user===owner()&&task.season===state.season?.id&&node.isConnected&&!q('#tl-overlay').hidden;
    const cancelled=()=>task.stop||document.hidden||!current();
    const progress=(run,done=false)=>{
      const gains=Object.entries(run.gains).map(([k,v])=>escape(ratingLabels[k]||k)+' +'+v);
      return '<h3>'+(done?'자동 강화 종료':run.level+'강 → '+(run.level+1)+'강 도전 · '+UPGRADE_CHANCE[run.level]+'%')+'</h3>'+
        (done?'<strong>'+escape(run.reason)+'</strong><p>'+start.level+'강 → '+run.level+'강</p>':'')+
        '<p>총 '+run.rows.length+'회 · 성공 '+run.success+'회 · 실패 '+(run.rows.length-run.success)+'회</p>'+
        '<p>누적 실패 '+run.failures+'/'+autoLimit(start.tier)+'회 · '+points(run.spent)+' 사용</p>'+
        '<p>사용 가능 '+points(run.available)+'</p>'+
        (gains.length?'<p class="tl-quiet">'+gains.join(' · ')+'</p>':'')+
        run.rows.map(r=>'<small>'+r.level+'강 → '+(r.level+1)+'강 '+(r.outcome==='success'?'성공':'실패')+'　−'+points(-r.delta)+'</small>').join('');
    };
    try{
      const run=await runAutoUpgrade({id,start,read:()=>autoState(id),cancelled,
        render:r=>{node.innerHTML=progress(r);},
        attempt:async action=>{
          const row=await store.economyAction(action);
          if(row?.outcome&&owner()===task.user){receipts.set(row.id,row);histories.delete(id);}
          return row;
        },
        wait:async run=>{
          for(let i=0;i<30&&!cancelled();i++){
            await new Promise(resolve=>setTimeout(resolve,i?100:350));
            if(cancelled())return;
            const s=autoState(id);
            if(!s||s.level===run.level&&s.failures===run.failures&&s.available===run.available)return;
          }
        }
      });
      if(current())openDialog(title,'<section class="tl-auto-box">'+progress(run,true)+
        (money()?.upgradePending?button('resume-upgrade','강화 결과 확인'):'')+
        button('card','선수 상세 보기',id,true)+'</section>');
    }finally{if(auto===task)auto=null;}
  }
  async function cardDialog(id,focus='') {
    const account=owner();
    await loadDetails([id]);
    if (account!==owner() || !state.club?.owned.includes(id) || !money()) return;
    const card=ownCard(id);
    const current=condition(wallet(),id);
    const endangered=current.failures+1>=FAILURE_LIMIT[card.tier];
    const locked=money()?.request?.status==='pending'||money()?.pendingWear;
    const price=nextContractCost(card,current);
    const training=protectedIds(false).includes(id);
    const capped=money()?.randomUpgrade && Object.values(card.attributes).every(value=>value>=20);
    const prev=protectedIds().includes(id)&&!training;
    const preview=current.level<UPGRADE_COST.length&&money().randomUpgrade?upgradeRange(card,cards.get(id),weights(card),current.level,money().steppedUpgrade):null;
    const remainingPoints=spendable(wallet());
    const upgradeCost=upgradePrice(card.tier,current.level);
    const unavailable=locked ? '경기 또는 거래 정산 후 다시 확인해 주세요.' : '';
    openDialog(escape(card.nameKo)+' · '+escape(seasonLabel(cardSeason(card))),'<p class="tl-status">계약 '+current.remaining+'경기'+
      (money().renewalCards?.includes(id)||money().renewalCard===id?' · 서버 확인 중':'')+' · '+current.level+'강 · 누적 실패 '+
      current.failures+'/'+FAILURE_LIMIT[card.tier]+'회</p><div class="tl-money-ledger">'+
      (card.tier==='SS'&&current.ssAt===(current.renewalCount??0)?'<p>승급 혜택 · 이번 10경기는 기존 가격, 다음 10경기는 '+points(contractQuote(72,current).next)+'</p>':'')+
      '<div class="tl-split"><span>계약 '+((current.renewalCount??0)+1)+'회차 · 10경기 연장 · '+points(price)+'</span>'+
      (money().renewalPending ? button('resume-renewal','연장 결과 확인','',true,money().renewing):
        button('renew','연장',id,true,locked||spendable(wallet())<price))+'</div>'+
      (
        '<p class="tl-quiet">연장 후 '+(current.remaining+10)+'경기 · 사용 가능 '+points(spendable(wallet())-price)+'</p>')+
      (remainingPoints<price?'<p class="tl-quiet">연장에 필요한 포인트가 부족합니다.</p>':'')+
      (prev&&current.remaining<=10?'<p class="tl-quiet" id="tl-replacement">미연장 시 대체 선수를 확인 중입니다.</p>':'')+
      (money().pendingWear?'<p class="tl-warning">출전 기록 반영 중입니다. 반영 후 다시 열어 주세요.</p>':'')+
      (current.level<UPGRADE_COST.length?'<div><div class="tl-split"><span>'+(current.level+1)+'강 도전 · '+
        UPGRADE_CHANCE[current.level]+'% · '+points(upgradePrice(card.tier,current.level))+'</span>'+
        button('upgrade','강화',id,true,capped||training||locked||money()?.upgradePending||spendable(wallet())<upgradePrice(card.tier,current.level))+'</div>'+
        '<div class="tl-cost-panel">'+(preview?'<strong>성공 시 능력치 '+preview.count+'개 +1</strong><p>예상 종합 '+preview.low+(preview.high===preview.low?'':'~'+preview.high)+' · 100회 표본</p>':'')+
        '도전 후 사용 가능 '+points(spendable(wallet())-upgradePrice(card.tier,current.level))+' · 소멸까지 실패 '+(FAILURE_LIMIT[card.tier]-current.failures)+'회</div>'+
        (capped?'<p class="tl-quiet">모든 능력치가 상한에 도달했습니다.</p>':'')+
        (training?'<p class="tl-quiet">훈련을 완료하거나 취소하면 강화할 수 있습니다.</p>':'')+
        (remainingPoints<upgradeCost?'<p class="tl-quiet">강화에 필요한 포인트가 부족합니다.</p>':'')+
        (money().upgradePending?button('resume-upgrade','강화 결과 확인'):'')+
        autoPanel(id)+
        (endangered?'<p class="tl-warning">다음 실패 시 카드가 소멸합니다.'+(prev?' 선발도 교체됩니다.':'')+'</p>':'')+'</div>':'<p>최대 강화에 도달했습니다.</p>')+'</div>'+
      (unavailable?'<p class="tl-quiet">'+unavailable+'</p>':'')+'<p class="tl-quiet" id="tl-invested">강화 이력을 확인합니다.</p>'+button('history','이 선수의 강화 이력',id));
    if(focus)q('#tl-dialog [data-action="money-'+focus+'"]:not(:disabled)')?.focus({preventScroll:true});
    const invested=q('#tl-invested'),sub=q('#tl-replacement');
    if(sub)void previewReplacement(id).catch(()=>{if(sub.isConnected)sub.textContent='미연장 시 대체 선수는 경기 전에 결정됩니다.';});
    if(focus==='renew')invested.textContent='';
    else void playerHistory(id).then(()=>{if(invested.isConnected)invested.textContent=investment(id);},
      ()=>{if(invested.isConnected)invested.textContent='기록을 불러오지 못했습니다. 이력에서 다시 확인하세요.';});
  }
  function openBid(id) {
    const market=money()?.market,item=market?.items.find(row=>row.id===id);
    if (!item) return;
    const current=wallet().bids[id]?.amount||0;
    const maximum=spendable(wallet())+current;
    proposal={kind:'bid',market:market.id,key:id};
    openDialog('FA 비공개 입찰','<form id="tl-bid-form"><p>'+escape(cards.get(item.card).nameKo)+' · 최저 '+points(item.min)+'</p>'+
      '<p class="tl-quiet">다른 구단에게는 내 입찰액이 공개되지 않습니다.</p><label class="tl-select">입찰 금액 <input type="number" step="1" id="tl-bid-amount" min="'+
      item.min+'" max="'+maximum+'" value="'+(current||item.min)+'" required></label><p id="tl-bid-quote" class="tl-quiet" role="status"></p>'+
      '<button type="submit" class="tl-btn tl-primary">입찰 저장</button></form>');
    bidQuote();
  }
  function bidQuote() {
    const current=wallet().bids[proposal.key]?.amount||0;
    const amount=q('#tl-bid-amount').valueAsNumber;
    const difference=amount-current;
    q('#tl-bid-quote').textContent=Number.isFinite(amount) ? '현재 보류 '+points(current)+
      (difference>=0?' · 추가 보류 ':' · 보류 해제 ')+points(Math.abs(difference))+
      ' · 저장 후 사용 가능 '+points(spendable(wallet())-difference) : '입찰액을 입력하세요.';
  }
  function saleDescription(id,level,price) {
    const card=cards.get(id);
    return escape(card.nameKo)+' · '+escape(seasonLabel(cardSeason(card)))+' · '+card.tier+' 티어'+
      (level?' · '+level+'강':'')+' · '+points(price);
  }
  async function showSaleRecord(id) {
    const uid=store.uid;
    const record=[...wallet().ledger,...older].find(row=>row.id===id && row.sold) || await store.walletRecord?.(id);
    if (store.uid!==uid || !record?.sold) return;
    await loadSummaries(record.sold.map(card=>card.id));
    if(store.uid!==uid)return;
    openDialog(record.kind==='expiry'?'계약 만료 자동 판매':'판매한 선수 카드','<p>'+dateTime(record.at)+' · '+points(record.delta)+' 지급'+
      (record.kind==='expiry'?' · '+escape(record.sid+' / '+record.mid):'')+'</p><div class="tl-money-ledger">'+
      record.sold.map(({id,level,price})=>'<p>'+saleDescription(id,level,price)+'</p>').join('')+'</div>');
  }
  const send=action=>perform(async()=>{
    if (action.kind==='sell'){
      const locked=protections(),owned=new Set(state.club.owned);
      if(action.keys.some((id,i)=>!owned.has(id)||locked.has(id)||condition(wallet(),id).level!==action.snapshot[i])){
        reviewSale();system('선수 상태가 바뀌었습니다. 명단을 다시 확인해 주세요.',undefined,undefined,false);return;
      }
      action={kind:'sell',keys:action.keys};
    }
    if(action.kind==='renew'){
      if(action.user!==owner()||!action.items.length||money().pendingWear||money().renewalPending||money().request?.status==='pending'||
         action.total>spendable(wallet())||action.items.some(item=>!state.club.owned.includes(item.key)||
          item.remaining!==condition(wallet(),item.key).remaining||item.start!==(condition(wallet(),item.key).renewalCount??0)||contractQuote(contractCost(ownCard(item.key)),condition(wallet(),item.key),item.rounds).amount!==item.amount)){
        closeDialog();
        throw Error('계약 또는 포인트가 바뀌었습니다. 연장 내역을 다시 확인해 주세요.');
      }
    }
    proposal=undefined;
    const uid=store.uid;
    closeDialog();
    const result=await store.economyAction(action);
    if(uid!==store.uid)return;
    if(result?.outcome){
      receipts.set(result.id,result);histories.delete(result.card);
      if(['roster','lineup'].includes(state.page)&&q('#tl-overlay').hidden)openDialog('선수 강화 결과',receiptBody(result));
      else toast(rowTitle(result));
    }else if(result?.skills)openDialog('선수 강화 결과','<p>'+escape(result.message)+'</p>');
    else system(result,undefined,undefined,false);
  });
  async function pastDialog() {
    const uid=owner();
    openDialog('지난 FA 시장','<div id="tl-past-market">결과를 불러오는 중입니다.</div>');
    const node=q('#tl-past-market');
    try {
      const rounds=await loadPast();
      if (uid!==owner()||!node.isConnected)return;
      node.innerHTML=rounds.map(market=>'<section class="tl-money-ledger"><h3>'+market.number+'회차 · '+
        dateTime(market.closesAt)+'</h3>'+market.items.map(item=>'<p>'+escape(cards.get(item.card)?.nameKo||'선수')+' · '+
        (item.uid?escape(item.winner)+' '+points(item.amount):'유찰')+'</p>').join('')+'</section>').join('')||
        '<p>정산이 끝난 회차가 없습니다.</p>';
      if(state.page==='economy')draw();
    } catch {if(node.isConnected)node.textContent='시장 내역을 다시 열어 주세요.';}
  }
  function click(action,id) {
    if (!money()) return;
    if(action==='auto-stop'){stopAuto();return;}
    if(auto)return;
    switch (action) {
      case 'auto-start':void perform(()=>startAuto(id));break;
      case 'sale': showSale(); break;
      case 'resume-sale': store.resumeDirectSale?.(); break;
      case 'review-remaining': void perform(reviewRemaining); break;
      case 'resume-upgrade': store.resumeUpgrade?.(); break;
      case 'resume-renewal': closeDialog();void store.resumeRenewal();break;
      case 'sale-grade':
      case 'select-sale': {
        const group=action==='sale-grade'?id:'all',locked=protections();
        if(action==='sale-grade'){
          q('#tl-sale-tier').value=group;
          selected.clear();
        }else{
          for(const id of selectionSource)selected.delete(id);
        }
        for(const card of saleSearch())if(bulkEligible(card,wallet(),locked,group)&&selected.size<SALE_LIMIT)selected.add(card.id);
        drawSale();break;
      }
      case 'sale-back':showSale([...selected],visibleScope,'',true);break;
      case 'show-all':visibleScope=null;q('[data-action=money-show-all]').hidden=true;drawSale();break;
      case 'visible-only':for(const key of selected)if(!selectionSource.has(key))selected.delete(key);drawSale();break;
      case 'clear-sale':selected.clear();drawSale();break;
      case 'review-sale':reviewSale();break;
      case 'upgrade-detail':void perform(()=>showUpgradeRecord(id));break;
      case 'history':void perform(async()=>{
        const user=owner(),rows=await playerHistory(id);
        if(user!==owner())return;
        openDialog('강화 이력','<p>'+escape(cards.get(id)?.nameKo||'선수')+' · '+investment(id)+'</p>'+
          '<p class="tl-quiet">같은 시즌 카드의 재영입 전 지출을 포함합니다. 한 번에 최대 20건을 조회하고 이 기기에서 확인한 영수증만 합산합니다.</p>'+rows.map(receiptBody).join(''));
      });break;
      case 'market-info':void perform(async()=>{await loadPast();if(state.page==='economy')draw();});break;
      case 'pack':
        if (spendable(wallet())<PACK_PRICE) { system('구매하려면 '+points(PACK_PRICE-spendable(wallet()))+'가 더 필요합니다.',undefined,undefined,false); break; }
        confirm('포인트로 일반 팩 구매','<p>'+points(PACK_PRICE)+'를 사용해 미개봉 카드팩 1개를 받습니다.</p>'+
          '<p class="tl-quiet">사용 가능 '+points(spendable(wallet()))+' → 구매 후 '+points(spendable(wallet())-PACK_PRICE)+' · 선수 카드 3장</p>'+budgetBlock(PACK_PRICE),{kind:'pack'},points(PACK_PRICE)+'로 구매');
        break;
      case 'card': void perform(()=>cardDialog(id)); break;
      case 'lineup-renew': case 'lineup-upgrade':void perform(()=>cardDialog(id,action.slice(7)));break;
      case 'renew': void perform(()=>renewals([id],true));break;
      case 'starters': renewal.chosen=new Set(renewal.rows.filter(row=>row.starter).map(row=>row.key));updateRenewals();break;
      case 'clear-renew': renewal.chosen.clear();updateRenewals();break;
      case 'round':
        renewal.rounds=id==='plus'?renewal.rounds+1:id==='minus'?Math.max(1,renewal.rounds-1):Number(id);
        updateRenewals();break;
      case 'review-renew':reviewRenewal();break;
      case 'upgrade': {
        const card=cards.get(id), current=condition(wallet(),id);
        const danger=current.failures+1>=FAILURE_LIMIT[card.tier];
        const limit=UPGRADE_SKILLS[money()?.steppedUpgrade?current.level:0];
        const eligible=money()?.randomUpgrade?Math.min(limit,Object.values(ownCard(id).attributes).filter(value=>value<20).length):null;
        confirm('선수 강화','<p>'+escape(card.nameKo)+' · '+current.level+'강 → '+(current.level+1)+'강</p>'+
          '<p>성공률 '+UPGRADE_CHANCE[current.level]+'% · '+points(upgradePrice(card.tier,current.level))+' 소모</p>'+
          (eligible?'<p>성공하면 서로 다른 능력치 '+eligible+'개가 1점씩 오릅니다.</p>':'')+
          '<p class="tl-quiet">누적 실패 '+current.failures+'/'+FAILURE_LIMIT[card.tier]+'회 · 도전 후 사용 가능 '+
          points(spendable(wallet())-upgradePrice(card.tier,current.level))+'</p>'+
          '<p>'+investment(id)+' · 소멸까지 실패 '+(FAILURE_LIMIT[card.tier]-current.failures)+'회</p>'+
          (danger?'<p class="tl-warning">'+escape(card.nameKo)+' · 이번 실패 시 카드 소멸'+(protectedIds().includes(id)?' · 선발 교체 필요':'')+'</p>':''),
          {kind:'upgrade',key:id,amount:current.level,failures:current.failures,confirmed:danger},'강화 도전');
        break;
      }
      case 'commit': if (proposal) void send(proposal); break;
      case 'bid': openBid(id); break;
      case 'cancel-bid': confirm('입찰 취소','<p>마감 전 입찰을 취소하고 보류 포인트를 돌려받습니다.</p>',
        {kind:'cancelBid',market:money().market.id,key:id},'입찰 취소 확정'); break;
      case 'past': void pastDialog(); break;
      case 'sale-detail': void perform(()=>showSaleRecord(id)); break;
      case 'more': void perform(async()=>{
        const uid=store.uid;
        const rows=[...wallet().ledger,...older].sort((a,b)=>b.at-a.at || (b.id>a.id ? 1 : b.id===a.id ? 0 : -1));
        if (rows.length<=historyLimit && store.olderWallet && rows.length) {
          const page=await store.olderWallet(rows.at(-1));
          if (store.uid!==uid) return;
          older.push(...page);
          fullyLoaded=page.length<20;
        }
        historyLimit+=12;
        draw();
      }); break;
      case 'back': closeDialog(); break;
    }
  }
  function input(target) {
    if(target.dataset.renewId&&renewal){
      if(target.checked)renewal.chosen.add(target.dataset.renewId);
      else renewal.chosen.delete(target.dataset.renewId);
      updateRenewals();
    }
    if (target.id==='tl-bid-amount') bidQuote();
    if(target.id==='tl-sale-sort')q('#tl-sale-direction').value=target.value==='7'?'-1':'1';
    if(saleFields.some(k=>target.id==='tl-sale-'+k))drawSale();
    if (target.dataset.saleCard) {
      if (!target.checked) selected.delete(target.dataset.saleCard);
      else if (selected.size<SALE_LIMIT) selected.add(target.dataset.saleCard);
      else target.checked=false;
      saleTotal();
    }
  }
  return {draw,reset,stopAuto,click,input,protections,allowedSales,showSale,budgetLabel,renewals,syncTrade,submit:()=>proposal && send({...proposal,amount:q('#tl-bid-amount').valueAsNumber})};
}
