export function initInstall() {
  const button=document.querySelector('#tl-install'),help=document.querySelector('#tl-install-help');
  const standalone=matchMedia('(display-mode: standalone)');
  let pending;
  const installed=()=>standalone.matches || navigator.standalone===true;
  function refresh(){button.hidden=installed();if(installed())help.hidden=true;}
  standalone.addEventListener('change',refresh);
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();pending=event;refresh();});
  window.addEventListener('appinstalled',()=>{pending=null;button.hidden=true;help.hidden=true;});
  button.addEventListener('click',async()=>{
    if(pending) {
      const offer=pending;pending=null;help.hidden=true;
      try{await offer.prompt();await offer.userChoice;return;}catch{}
    }
    const ios=/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
    help.textContent=ios?'Safari에서 공유 → 홈 화면에 추가 → 웹 앱으로 열기 → 추가를 선택하세요.':
      '브라우저 메뉴에서 앱 설치 또는 홈 화면에 추가를 선택하세요.';
    help.hidden=false;
  });
  refresh();
  if(window.isSecureContext && 'serviceWorker' in navigator && !document.querySelector('script[src="./src/app.js"]')){
    void navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(()=>{});
  }
}
