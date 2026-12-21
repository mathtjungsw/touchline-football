const defaults={search:'',position:'',tier:'',league:'',season:'',sort:'high',first:'workRate',second:''};
const modes=['all','starters','due','sell','star'];

export function rosterMemory(root){
  const main=root.querySelector('.tl-main');
  const controls=Object.entries(defaults).map(([name,value])=>[name,root.querySelector('#tl-roster-'+name),value]);
  const scroller=()=>root.hasAttribute('data-phone')?main:document.scrollingElement;
  const rows=()=>root.querySelectorAll('#tl-roster-cards .tl-squad-card,#tl-roster-list [data-player-row],#tl-starter-contracts [data-player-row]');
  let key,data,active=false,timer,frame,dirty=false;
  function write(){
    if(!key)return;
    try{localStorage.setItem(key,JSON.stringify(data));}catch{}
  }
  function open(account){
    clearTimeout(timer);cancelAnimationFrame(frame);
    active=false;dirty=false;frame=0;
    key=account?'touchline:roster:v1:'+account:null;
    let saved;
    try{if(key)saved=JSON.parse(localStorage.getItem(key));}catch{}
    data={view:saved?.view==='list'?'list':'cards',mode:modes.includes(saved?.mode)?saved.mode:'all',
      active:saved?.active===true,fields:{}};
    for(const [name,control,fallback] of controls){
      const value=saved?.fields?.[name];
      control.value=typeof value==='string'?value:fallback;
      if(control.selectedIndex===-1)control.value=fallback;
      data.fields[name]=control.value;
    }
    const pos=saved?.pos;
    if(Number.isFinite(pos?.top)&&pos.top>=0&&Number.isFinite(pos.offset)&&Number.isInteger(pos.index))
      data.pos={top:pos.top,offset:pos.offset,index:pos.index,id:typeof pos.id==='string'?pos.id:''};
    return data;
  }
  function settings(view,mode){
    const fields=Object.fromEntries(controls.map(([name,c])=>[name,c.value]));
    if(view===data.view&&mode===data.mode&&JSON.stringify(fields)===JSON.stringify(data.fields))return;
    Object.assign(data,{view,mode,fields,pos:null});
    write();
    scroll();
  }
  function capture(){
    clearTimeout(timer);
    if(!active||!key||frame||!root.querySelector('[data-page="roster"]').getClientRects().length)return;
    const box=scroller(),top=box.scrollTop,edge=box===main?main.getBoundingClientRect().top:0;
    const list=rows();
    if(!list.length&&data.pos)return;
    const pos={top,index:-1,offset:0,id:''};
    if(top>0)for(let i=0;i<list.length;i++){
      const rect=list[i].getBoundingClientRect();
      if(rect.bottom<=edge)continue;
      if(rect.top<=edge+12){
        pos.id=list[i].dataset.playerRow||list[i].querySelector('.tl-card-detail')?.dataset.id||'';
        pos.index=i;pos.offset=rect.top-edge;
      }
      break;
    }
    data.pos=pos;write();
  }
  function restore(){
    if(!active||dirty||!data.pos)return;
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{
      frame=0;
      const box=scroller(),pos=data.pos;
      if(!active||!pos||dirty)return;
      const list=Array.from(rows());
      const row=list.find(el=>(el.dataset.playerRow||el.querySelector('.tl-card-detail')?.dataset.id)===pos.id)
        ||list[Math.min(pos.index,list.length-1)];
      const edge=box===main?main.getBoundingClientRect().top:0;
      box.scrollTop=row?box.scrollTop+row.getBoundingClientRect().top-edge-pos.offset:pos.top;
    });
  }
  function enter(){
    active=true;dirty=false;data.active=true;write();
    if(!data.pos)scroller().scrollTop=0;
    restore();
  }
  function leave(){
    capture();active=false;data.active=false;cancelAnimationFrame(frame);frame=0;write();
  }
  function scroll(){
    if(!active||frame)return;
    clearTimeout(timer);timer=setTimeout(capture,160);
  }
  for(const target of [window,main])target.addEventListener('scroll',scroll,{passive:true});
  for(const type of ['wheel','touchmove','pointerdown','keydown'])window.addEventListener(type,()=>{
    if(active)dirty=true;
  },{passive:true,capture:true});
  window.addEventListener('pagehide',capture);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)capture();});
  return {open,settings,restore,enter,leave,resume:()=>data?.active};
}
