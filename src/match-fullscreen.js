export function createMatchFullscreen(root) {
  const stage=root.querySelector('#tl-match-stage');
  const button=root.querySelector('#tl-match-fullscreen');
  const hint=root.querySelector('#tl-match-rotate');
  const portrait=window.matchMedia('(orientation: portrait)');
  const touch=window.matchMedia('(any-pointer: coarse)');
  const orientation=window.screen.orientation;
  const nativeElement=()=>document.fullscreenElement || document.webkitFullscreenElement;
  let expanded, exitingNative=false;

  function syncButton() {
    button.textContent=expanded?'전체화면 종료':'전체화면';
    button.setAttribute('aria-pressed',String(!!expanded));
    hint.hidden=!(expanded && portrait.matches && touch.matches);
    stage.classList.toggle('tl-view-overlay',!!expanded && touch.matches && !portrait.matches);
  }

  function exitNative() {
    if (nativeElement()!==stage || exitingNative) return;
    const exit=document.exitFullscreen || document.webkitExitFullscreen;
    if (!exit) return;
    exitingNative=true;
    try {
      const request=exit.call(document);
      if (request) void Promise.resolve(request).catch(()=>{}).finally(()=>{ exitingNative=false; });
      // Legacy Safari reports exit through its fullscreenchange event.
    } catch { exitingNative=false; }
  }

  function releaseDirection() {
    try { orientation?.unlock?.(); } catch {}
  }

  function close(restore=true) {
    if (!expanded) return;
    const prior=expanded;
    expanded=undefined;
    stage.classList.remove('tl-view-expanded');
    root.dispatchEvent(new CustomEvent('touchline-view-size',{detail:false}));
    stage.removeAttribute('role');
    stage.removeAttribute('aria-modal');
    document.documentElement.classList.remove('tl-view-scroll-lock');
    for (const element of prior.background) element.removeAttribute('inert');
    syncButton();
    if (prior.lockRequested) releaseDirection();
    exitNative();
    if (restore) requestAnimationFrame(()=>{
      if (expanded || !button.getClientRects().length) return;
      button.focus({preventScroll:true});
      window.scrollTo({left:prior.scrollX,top:prior.scrollY,behavior:'instant'});
    });
  }

  function nativeChanged() {
    if (nativeElement()!==stage) {
      exitingNative=false;
      if (expanded?.native) close();
      return;
    }
    if (!expanded) { exitNative(); return; }
    if (!expanded.requested || exitingNative || expanded.native) return;
    const current=expanded;
    current.native=true;
    if (!touch.matches || !orientation?.lock) return;
    current.lockRequested=true;
    try {
      void Promise.resolve(orientation.lock('landscape')).then(()=>{
        if (expanded!==current && !expanded?.lockRequested) releaseDirection();
      },()=>{});
    } catch {}
  }

  function toggle() {
    if (expanded) { close(); return; }
    const background=[];
    for (let node=stage;node!==root;node=node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling!==node && !sibling.hasAttribute('inert')) {
          sibling.setAttribute('inert','');
          background.push(sibling);
        }
      }
    }
    const current={background,scrollX:window.scrollX,scrollY:window.scrollY,native:false,requested:false,lockRequested:false};
    expanded=current;
    stage.classList.add('tl-view-expanded');
    root.dispatchEvent(new CustomEvent('touchline-view-size',{detail:true}));
    stage.setAttribute('role','dialog');
    stage.setAttribute('aria-modal','true');
    document.documentElement.classList.add('tl-view-scroll-lock');
    syncButton();
    button.focus({preventScroll:true});
    const request=stage.requestFullscreen || stage.webkitRequestFullscreen;
    if (!request || exitingNative) return;
    current.requested=true;
    try {
      void Promise.resolve(request.call(stage)).then(nativeChanged,()=>{ current.requested=false; });
    } catch { current.requested=false; }
  }

  button.addEventListener('click',toggle);
  for (const media of [portrait,touch]) {
    if (media.addEventListener) media.addEventListener('change',syncButton);
    else media.addListener?.(syncButton);
  }
  document.addEventListener('fullscreenchange',nativeChanged);
  document.addEventListener('webkitfullscreenchange',nativeChanged);
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && expanded && nativeElement()!==stage) {
      event.preventDefault();
      close();
    }
  });
  window.addEventListener('pagehide',()=>close(false));
  return {close};
}
