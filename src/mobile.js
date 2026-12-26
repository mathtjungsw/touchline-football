const sections={
  lineup:['라인업','M3 5h18v14H3z M12 5v14 M3 9h3v6H3 M21 9h-3v6h3'],
  roster:['선수단','M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21v-2a7 7 0 0 1 14 0v2 M16 5a4 4 0 0 1 0 8 M18 15a6 6 0 0 1 4 6'],
  league:['경기','M3 5h18v13H3z M8 21h8 M12 18v3 M8 9v5 M15 9h2v5h-2z'],
  packs:['카드팩','M5 6l-2 1 4 14 3-1 M8 5l-2 1 4 14 3-1 M10 4l9-2 3 15-9 2z'],
  economy:['FA 시장','M4 20h16 M5 17h7 M5 7l6-5 5 6-6 5z M13 10l7 8'],
  more:['더보기','M4 6h16 M4 12h16 M4 18h16'],
};
const owner={training:'roster',match:'league',feedback:'more'};
const tabs={roster:[['roster','선수단'],['training','훈련']],league:[['match','경기실'],['league','일정·순위']]};
const panels={player:'.tl-side-detail',tactics:'.tl-coaching',filters:'.tl-roster-tools'};

export function mobileLayout(root,state,{show,dismissDialog,train,portraits}) {
  const q=s=>root.querySelector(s);
  const media=matchMedia('(max-width: 720px), (max-height: 540px) and (pointer: coarse)');
  const dock=q('#tl-phone-nav'), sub=q('#tl-phone-sections'), main=q('.tl-main');
  const positions=new Map();
  const role=q('#tl-position-tools'), marker=document.createComment('position controls');
  role.before(marker);
  const stats=q('#tl-lineup-player-stats'), extras=q('#tl-player-extras');
  const shop=q('.tl-shop-banner'), inventory=q('#tl-pack-inventory-view');
  const credits=q('.tl-credits'), creditsHome=document.createComment('credits');
  credits.before(creditsHome);
  let sheet='',opener,lastTabs='',restoring=false,returningLayer=false,replaceSheetEntry=false;
  dock.innerHTML=Object.entries(sections).map(([page,[title,path]])=>
    '<button type="button" data-phone-page="'+page+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>'+title+'</button>').join('');
  const route=()=>({page:state.page,packTab:state.packTab,leagueTab:state.leagueTab});
  const locationKey=()=>[state.page,state.page==='packs'?state.packTab:state.page==='league'?state.leagueTab:''].join('/');
  function mark(push=false,layer='') {
    if (!media.matches || !state.club || restoring) return;
    const current={...route(),layer,top:main.scrollTop};
    history[push?'pushState':'replaceState']({...history.state,touchline:current},'');
  }
  function pageChanged(previous) {
    sync();
    if (!media.matches || !state.club || previous===state.page) return;
    main.scrollTop=positions.get(locationKey())||0;
    mark(previous!=='start' && !replaceSheetEntry);
    replaceSheetEntry=false;
  }
  function beforePage() {
    replaceSheetEntry=false;
    if (!media.matches) return;
    replaceSheetEntry=!!sheet && history.state?.touchline?.layer==='sheet';
    if (sheet) closeSheet(false);
    positions.set(locationKey(),main.scrollTop);
    if (state.page!=='start' && !replaceSheetEntry) mark();
  }
  function sync() {
    const active=media.matches && !!state.club;
    const creditsTarget=active ? q('[data-page=more]') : creditsHome.parentNode;
    if (credits.parentNode!==creditsTarget) {
      if (active) creditsTarget.append(credits);
      else creditsHome.after(credits);
    }
    root.toggleAttribute('data-phone',active);
    root.dataset.screen=state.page;
    dock.hidden=!active;
    if (!active) {sub.hidden=true;return;}
    const group=owner[state.page]||state.page;
    for (const item of dock.children) {
      if(item.dataset.phonePage==='economy'){
        item.hidden=!state.economy;
        dock.classList.toggle('has-market',!!state.economy);
      }
      if (item.dataset.phonePage===group) item.setAttribute('aria-current','page');
      else item.removeAttribute('aria-current');
    }
    const list=(tabs[group]||[]).filter(([page])=>!q('.tl-nav [data-view="'+page+'"]').hidden);
    const key=JSON.stringify([list,state.page]);
    if (lastTabs!==key) {
      lastTabs=key;
      sub.innerHTML=list.map(([page,label])=>'<button type="button" data-phone-page="'+page+'" aria-pressed="'+(state.page===page)+'">'+label+'</button>').join('');
    }
    sub.hidden=list.length<2;
    for (const b of q('.tl-more-menu').querySelectorAll('[data-phone-page]')) b.hidden=q('.tl-nav [data-view="'+b.dataset.phonePage+'"]').hidden;
  }
  function openSheet(name) {
    if (!media.matches || sheet || !panels[name]) return;
    opener=document.activeElement;
    mark(); sheet=name; root.dataset.sheet=name;
    q('.tl-phone-shade').hidden=false;
    const panel=q(panels[name]);
    if (name==='player') extras.open=false;
    panel.scrollTop=0;
    panel.setAttribute('role','dialog');
    panel.setAttribute('aria-label',({player:'선수 교체와 역할',tactics:'감독 전술',filters:'선수단 필터'})[name]);
    if (name==='player') portraits(panel);
    panel.querySelector('[data-phone-close]').focus({preventScroll:true});
    mark(true,'sheet');
  }
  function closeSheet(pop=true) {
    if (!sheet) return;
    q(panels[sheet]).removeAttribute('role');
    const focus=sheet==='player'?q('.tl-token[aria-pressed=true]'):opener;
    sheet=''; delete root.dataset.sheet;
    q('.tl-phone-shade').hidden=true;
    focus?.focus({preventScroll:true});
    if (pop) leaveLayer('sheet');
  }
  function leaveLayer(layer) {
    if (!media.matches || restoring || history.state?.touchline?.layer!==layer) return;
    returningLayer=true;
    history.back();
  }
  function arrange() {
    if (media.matches) {
      extras.append(stats,role);
      q('.tl-odds').before(shop);
    } else {
      marker.after(role);
      q('#tl-lineup-player-actions').before(stats);
      inventory.prepend(shop);
      closeSheet(false);
      if(state.page==='more') show('lineup');
    }
    sync();
  }
  root.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if (!media.matches || !b) return;
    if (b.hasAttribute('data-phone-close')) closeSheet();
    else if (b.hasAttribute('data-phone-reset')) q('[data-action=reset-positions]').click();
    else if (b.hasAttribute('data-phone-move')) {
      closeSheet();
      if (!state.editingPositions){const mode=q('[data-action=position-mode]');mode.dataset.preselect='1';mode.click();}
    }
    else if (b.dataset.phoneSheet) openSheet(b.dataset.phoneSheet);
    else if (b.dataset.phonePage) {
      const page=b.dataset.phonePage;
      if(page==='economy'){
        if(dock.contains(b)&&state.fa)q('#tl-fa-preview').click();
        else {show(page);main.scrollTop=0;}
        return;
      }
      if (page!==state.page) {show(page);if(page==='training') train();}
    }
  });
  window.addEventListener('popstate',event=>{
    if (!media.matches || !state.club) return;
    if (returningLayer) {returningLayer=false;mark(false,sheet?'sheet':event.state?.touchline?.layer||'');return;}
    const r=event.state?.touchline;
    restoring=true;
    try {
      if (q('.tl-view-expanded')) {q('#tl-match-fullscreen').click();return;}
      if (!q('#tl-overlay').hidden) {void dismissDialog();return;}
      if (sheet) {closeSheet(false);return;}
      if (!r) return;
      state.packTab=r.packTab;state.leagueTab=r.leagueTab;
      show(r.page);main.scrollTop=r.top||0;
    } finally {restoring=false;}
  });
  root.addEventListener('touchline-view-size',event=>{
    if (event.detail) {mark();mark(true,'match-size');}
    else leaveLayer('match-size');
  });
  document.addEventListener('keydown',event=>{
    if (!sheet || !q('#tl-overlay').hidden || event.defaultPrevented) return;
    if(event.key==='Escape'){event.preventDefault();closeSheet();return;}
    if(event.key!=='Tab') return;
    const buttons=[...q(panels[sheet]).querySelectorAll('button:not(:disabled),input,select:not(:disabled),summary')]
      .filter(el=>el.getClientRects().length);
    const edge=event.shiftKey?buttons[0]:buttons.at(-1);
    if(edge===document.activeElement){event.preventDefault();(event.shiftKey?buttons.at(-1):buttons[0])?.focus();}
  });
  media.addEventListener('change',arrange);
  arrange();
  return {sync,beforePage,pageChanged,openSheet,closeSheet,
    compareLayer:()=>mark(true,'dialog'),
    reviewLineup:(depth,go)=>{
      if(!media.matches||history.state?.touchline?.layer!=='dialog'){go();return;}
      returningLayer=true;
      window.addEventListener('popstate',go,{once:true});
      history.go(-depth);
    },
    dialogOpened:()=>{if (!sheet) mark();mark(true,'dialog');},
    dialogClosed:()=>leaveLayer('dialog'),
    beforeTab:()=>{if(media.matches){positions.set(locationKey(),main.scrollTop);mark();}},
    afterTab:()=>{if(media.matches){main.scrollTop=positions.get(locationKey())||0;mark(true);}}};
}
