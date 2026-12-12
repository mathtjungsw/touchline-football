import {condition,CONTRACT_STEP,contractCost,FAILURE_LIMIT,heldPoints,PACK_PRICE,SALE_LIMIT,SALE_PRICE,spendable,UPGRADE_CHANCE,UPGRADE_COST,UPGRADE_SKILLS} from './economy.js';
import {watchPortraits} from './portraits.js';

export function createEconomyView({root,store,state,cards,ownCard,loadDetails,loadSummaries,openDialog,closeDialog,perform,system,escape,dateTime,seasonLabel,cardSeason,tierBadge,clubs,positionNames,protectedIds}) {
  const q=selector=>root.querySelector(selector);
  const money=()=>state.economy;
  const wallet=()=>money()?.wallet;
  const points=value=>value.toLocaleString('ko-KR')+'P';
  const selected=new Set();
  let past, pendingAccount, proposal, marketPending;
  let older=[], historyLimit=12, fullyLoaded=false;
  const button=(action,label,id='',primary=false,disabled=false)=>'<button type="button" class="tl-btn'+(primary?' tl-primary':'')+
    '" data-action="money-'+action+'" data-id="'+escape(id)+'"'+(disabled?' disabled':'')+'>'+escape(label)+'</button>';
  function draw() {
    if (!money()) return;
    const {market,request}=money(), account=wallet();
    const missing=market?.items.map(item=>item.card).filter(id=>cards.has(id) && !cards.get(id).nameKo);
    if(missing?.length && !marketPending){
      marketPending=loadSummaries(missing).then(()=>{if(state.page==='economy')draw();},()=>{}).finally(()=>{marketPending=undefined;});
    }
    const busy=request?.status==='pending';
    const stateLabel=request?.message||(busy?'거래 처리 대기 중입니다.':'');
    const ledger=[...new Map([...account.ledger,...older].map(row=>[row.id,row])).values()]
      .sort((a,b)=>b.at-a.at || (b.id>a.id ? 1 : b.id===a.id ? 0 : -1));
    q('#tl-money').innerHTML='<div class="tl-money-balances">'+
      [['사용 가능',spendable(account)],['보류',heldPoints(account)],['총 보유',account.balance]].map(([name,amount])=>
        '<div><span class="tl-quiet">'+name+'</span><strong class="tl-mono">'+points(amount)+'</strong></div>').join('')+'</div>'+
      (stateLabel?'<p class="tl-status" role="status">'+escape(stateLabel)+'</p>':'')+
      '<div class="tl-split"><h2>FA 시장</h2>'+button('past','지난 시장')+'</div>'+
      (market?'<p class="tl-quiet">'+market.number+'회차 · '+dateTime(market.closesAt)+' 마감'+
        (store.clock()>=market.closesAt?' · 정산 중':'')+'</p><div class="tl-fa-list">'+market.items.map(item=>{
          const card=cards.get(item.card);
          if (!card?.nameKo) return '<p class="tl-quiet">선수 자료를 불러오는 중입니다.</p>';
          const bid=account.bids[item.id];
          const owned=state.club.owned.includes(card.id);
          const inactive=busy || store.clock()>=market.closesAt;
          return '<article class="tl-panel tl-fa-card"><div class="tl-split"><span class="tl-quiet">정산 순서 '+item.id+'</span>'+
            tierBadge(card.tier)+'</div><div class="tl-fa-profile"><div><h3>'+escape(card.nameKo)+'</h3><p class="tl-quiet">'+escape(seasonLabel(cardSeason(card)))+
            ' · '+escape(clubs.get(card.clubId) || '')+'</p><p class="tl-quiet">'+
            escape(card.scouting?.main || positionNames[card.position])+' · 종합 '+card.overall+
            '</p></div>'+(card.photo?'<img alt="" data-portrait="'+escape(card.photo.file)+'" width="64" height="64">':'')+
            '</div><p>최저 입찰 '+points(item.min)+(bid?' · 내 입찰 '+points(bid.amount):'')+'</p>'+
            '<div class="tl-chips">'+button('bid',owned?'이미 보유':bid?'입찰 수정':'비공개 입찰',item.id,true,inactive||owned)+
            (bid?button('cancel-bid','입찰 취소',item.id,false,inactive):'')+'</div></article>';
        }).join('')+'</div>':'<p class="tl-quiet">첫 영입 회차를 준비 중입니다.</p>')+
      '<h2>포인트 내역</h2>'+(ledger.length?'<div class="tl-money-ledger">'+ledger.slice(0,historyLimit).map(row=>
        '<div class="tl-split"><span>'+escape(row.label)+'<small class="tl-quiet">'+dateTime(row.at)+' · 거래 후 '+points(row.available)+'</small>'+
        (row.hasSale || row.sold?button('sale-detail','판매 카드 보기',row.id):'')+'</span><strong>'+
        (row.delta>0?'+':'')+points(row.delta)+'</strong></div>').join('')+
        '</div>':'<p class="tl-quiet">아직 포인트 내역이 없습니다.</p>')+
      (ledger.length>historyLimit || (store.olderWallet && ledger.length>=20 && !fullyLoaded)?button('more','더 보기'):'');
    watchPortraits(q('#tl-money'));
  }
  function reset() {
    past=undefined;
    pendingAccount=undefined;
    proposal=undefined;
    older=[];
    historyLimit=12;
    fullyLoaded=false;
    selected.clear();
  }
  const allowedSales=()=>state.club.owned.filter(id=>!protectedIds().includes(id));
  function showSale() {
    selected.clear();
    const saleFilter=(key,label)=>'<label class="tl-select">'+label+' <select id="tl-sale-'+key+'">'+q('#tl-roster-'+key).innerHTML+'</select></label>';
    openDialog('선수 카드 일괄 판매','<div class="tl-chips"><label class="tl-select">선수 검색 <input id="tl-sale-search" type="search"></label>'+
      saleFilter('position','포지션')+saleFilter('season','시즌')+saleFilter('tier','등급')+
      button('select-sale','검색 결과 선택')+button('clear-sale','선택 해제')+
      '</div><div id="tl-sale-list" class="tl-money-ledger"></div><p id="tl-sale-total" class="tl-status"></p>'+
      button('review-sale','선택한 카드 판매','',true));
    drawSale();
  }
  function saleSearch() {
    const term=q('#tl-sale-search').value.trim();
    const tier=q('#tl-sale-tier').value;
    const season=q('#tl-sale-season').value, position=q('#tl-sale-position').value;
    return state.club.owned.map(id=>cards.get(id)).filter(card=>card && card.nameKo.includes(term) &&
      (!tier || card.tier===tier) && (!season || cardSeason(card)===season) &&
      (!position || card.position===position || card.scouting?.main===position || card.scouting?.other?.includes(position)));
  }
  function drawSale() {
    const allowed=new Set(allowedSales());
    q('#tl-sale-list').innerHTML=saleSearch().map(card=>'<label class="tl-split"><span><input type="checkbox" data-sale-card="'+
      escape(card.id)+'"'+(selected.has(card.id)?' checked':'')+(allowed.has(card.id)?'':' disabled')+'> '+escape(card.nameKo)+
      ' · '+escape(seasonLabel(cardSeason(card)))+(!allowed.has(card.id)?' · 선발 또는 훈련 중':'')+'</span><strong>'+
      points(SALE_PRICE[card.tier])+'</strong></label>').join('')||'<p class="tl-quiet">해당 선수가 없습니다.</p>';
    saleTotal();
  }
  const salesValue=()=>[...selected].reduce((sum,id)=>sum+SALE_PRICE[cards.get(id).tier],0);
  function saleTotal() {
    q('#tl-sale-total').textContent=selected.size+' / '+SALE_LIMIT+'장 선택 · '+points(salesValue());
    q('[data-action=money-review-sale]').disabled=!selected.size;
  }
  function confirm(title,body,action,label) {
    proposal=action;
    openDialog(title,body+'<div class="tl-chips">'+button('commit',label,'',true)+
      button('back','닫기')+'</div>');
  }
  async function cardDialog(id) {
    await loadDetails([id]);
    if (!state.club?.owned.includes(id)) return;
    const card=ownCard(id);
    const current=condition(wallet(),id);
    const endangered=current.failures+1>=FAILURE_LIMIT[card.tier];
    const locked=money()?.request?.status==='pending';
    const price=contractCost(card);
    const training=protectedIds(false).includes(id);
    const capped=money()?.randomUpgrade && Object.values(card.attributes).every(value=>value>=20);
    openDialog(escape(card.nameKo),'<p class="tl-status">계약 '+current.remaining+'경기 · '+current.level+'강 · 누적 실패 '+
      current.failures+'/'+FAILURE_LIMIT[card.tier]+'회</p><div class="tl-money-ledger">'+
      '<div class="tl-split"><span>계약 10경기 연장 · '+points(price)+'</span>'+
      button('renew','연장',id,true,locked||current.remaining>CONTRACT_STEP||spendable(wallet())<price)+'</div>'+
      (current.level<UPGRADE_COST.length?'<div><div class="tl-split"><span>'+(current.level+1)+'강 도전 · '+
        UPGRADE_CHANCE[current.level]+'% · '+points(UPGRADE_COST[current.level])+'</span>'+
        button('upgrade','강화',id,true,capped||training||locked||money()?.upgradePending||spendable(wallet())<UPGRADE_COST[current.level])+'</div>'+
        (capped?'<p class="tl-quiet">모든 능력치가 상한에 도달했습니다.</p>':'')+
        (training?'<p class="tl-quiet">훈련을 완료하거나 취소하면 강화할 수 있습니다.</p>':'')+
        (endangered?'<p class="tl-status">다음 실패 시 카드가 소멸합니다.</p>':'')+'</div>':'<p>최대 강화에 도달했습니다.</p>')+'</div>');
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
    openDialog('판매한 선수 카드','<p>'+dateTime(record.at)+' · '+points(record.delta)+' 지급</p><div class="tl-money-ledger">'+
      record.sold.map(({id,level,price})=>'<p>'+saleDescription(id,level,price)+'</p>').join('')+'</div>');
  }
  const send=action=>perform(async()=>{
    if (action.kind==='pack') closeDialog();
    const result=await store.economyAction(action);
    if (action.kind!=='pack') closeDialog();
    if(result?.skills)openDialog('선수 강화 결과','<p>'+escape(result.message)+'</p>');
    else system(result,undefined,undefined,false);
  });
  async function pastDialog() {
    const uid=store.uid;
    if (pendingAccount===uid) return;
    pendingAccount=uid;
    openDialog('지난 FA 시장','<div id="tl-past-market">결과를 불러오는 중입니다.</div>');
    try {
      past=await store.pastMarkets();
      await loadSummaries(past.flatMap(round=>round.items.map(item=>item.card)));
      if (uid!==store.uid || !q('#tl-past-market')) return;
      q('#tl-past-market').innerHTML=past.map(market=>'<section class="tl-money-ledger"><h3>'+market.number+'회차 · '+
        dateTime(market.closesAt)+'</h3>'+market.items.map(item=>'<p>'+escape(cards.get(item.card)?.nameKo||'선수')+' · '+
        (item.uid?escape(item.winner)+' '+points(item.amount):'유찰')+'</p>').join('')+'</section>').join('')||
        '<p>정산이 끝난 회차가 없습니다.</p>';
    } catch { if (q('#tl-past-market')) q('#tl-past-market').textContent='시장 내역을 다시 열어 주세요.'; }
    finally { pendingAccount=undefined; }
  }
  function click(action,id) {
    if (!money()) return;
    switch (action) {
      case 'sale': showSale(); break;
      case 'resume-sale': store.resumeDirectSale?.(); break;
      case 'resume-upgrade': store.resumeUpgrade?.(); break;
      case 'select-sale': {
        const allowed=new Set(allowedSales());
        for (const card of saleSearch()) if (allowed.has(card.id) && selected.size<SALE_LIMIT) selected.add(card.id);
        drawSale();
        break;
      }
      case 'clear-sale': selected.clear(); drawSale(); break;
      case 'review-sale':
        confirm('일괄 판매 확인','<p>'+selected.size+'장을 팔아 '+points(salesValue())+'를 받습니다.</p><div class="tl-money-ledger">'+
          [...selected].map(key=>'<p>'+saleDescription(key,condition(wallet(),key).level,SALE_PRICE[cards.get(key).tier])+'</p>').join('')+'</div>',
          {kind:'sell',keys:[...selected]},'판매 확정');
        break;
      case 'pack':
        if (spendable(wallet())<PACK_PRICE) { system('구매하려면 '+points(PACK_PRICE-spendable(wallet()))+'가 더 필요합니다.',undefined,undefined,false); break; }
        confirm('포인트로 일반 팩 구매','<p>'+points(PACK_PRICE)+'를 사용해 미개봉 카드팩 1개를 받습니다.</p>'+
          '<p class="tl-quiet">사용 가능 '+points(spendable(wallet()))+' → 구매 후 '+points(spendable(wallet())-PACK_PRICE)+' · 선수 카드 3장</p>',{kind:'pack'},points(PACK_PRICE)+'로 구매');
        break;
      case 'card': void perform(()=>cardDialog(id)); break;
      case 'renew': confirm('계약 10경기 연장','<p>'+condition(wallet(),id).remaining+'경기 → '+
        (condition(wallet(),id).remaining+CONTRACT_STEP)+'경기 · '+points(contractCost(ownCard(id)))+'</p>'+
        '<p class="tl-quiet">연장 후 사용 가능 '+points(spendable(wallet())-contractCost(ownCard(id)))+'</p>',
        {kind:'renew',key:id,amount:contractCost(ownCard(id))},'연장 확정'); break;
      case 'upgrade': {
        const card=cards.get(id), current=condition(wallet(),id);
        const danger=current.failures+1>=FAILURE_LIMIT[card.tier];
        const limit=UPGRADE_SKILLS[money()?.steppedUpgrade?current.level:0];
        const eligible=money()?.randomUpgrade?Math.min(limit,Object.values(ownCard(id).attributes).filter(value=>value<20).length):null;
        confirm('선수 강화','<p>'+escape(card.nameKo)+' · '+current.level+'강 → '+(current.level+1)+'강</p>'+
          '<p>성공률 '+UPGRADE_CHANCE[current.level]+'% · '+points(UPGRADE_COST[current.level])+' 소모</p>'+
          (eligible?'<p>성공하면 서로 다른 능력치 '+eligible+'개가 1점씩 오릅니다.</p>':'')+
          '<p class="tl-quiet">누적 실패 '+current.failures+'/'+FAILURE_LIMIT[card.tier]+'회 · 도전 후 사용 가능 '+
          points(spendable(wallet())-UPGRADE_COST[current.level])+'</p>'+
          (danger?'<p class="tl-status">이번 강화에 실패하면 선수 카드가 사라집니다.</p>':''),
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
    if (target.id==='tl-bid-amount') bidQuote();
    if (['tl-sale-search','tl-sale-tier','tl-sale-season','tl-sale-position'].includes(target.id)) drawSale();
    if (target.dataset.saleCard) {
      if (!target.checked) selected.delete(target.dataset.saleCard);
      else if (selected.size<SALE_LIMIT) selected.add(target.dataset.saleCard);
      else target.checked=false;
      saleTotal();
    }
  }
  return {draw,reset,click,input,submit:()=>proposal && send({...proposal,amount:q('#tl-bid-amount').valueAsNumber})};
}
