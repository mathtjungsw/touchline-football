import {LIVE_MS, liveSeconds, matchState, scoreAt} from './game.js';
import {matchClock,matchTimeLabel,matchTimeline} from './match-time.js';
import {buildScene,sceneAt} from './scene.js';
import {clipPlaylist,reviewSheet} from './match-report.js';
import {matchKits} from './club-kits.js';

const SPEEDS = [1,2,4];
const GOAL_EFFECT_MS=1350;
export function crossedGoal(events,previous,second) {
  if (!Number.isFinite(previous) || second<=previous) return undefined;
  return events.findLast(event=>event.kind==='goal' && event.at>previous && event.at<=second && second-event.at<=90);
}
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*
  Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));

export function placeMatchLabel(point,{w,h},radius,{width,height},occupied,overlays) {
  const offsets=[[0,radius+3],[0,-radius-h-3],[radius+w/2+3,-h/2],[-radius-w/2-3,-h/2],
    [radius+4,radius+3],[-radius-4,radius+3],[0,2*radius+h+2],[0,-2*radius-2*h-2]];
  let best,crowding=Infinity,covered=Infinity;
  function compare(x,y) {
    const candidate={x:Math.max(2,Math.min(width-w-2,x)),y:Math.max(2,Math.min(height-h-2,y)),w,h};
    const behindHud=overlays.reduce((total,box)=>total+overlap(candidate,box),0);
    if (behindHud>covered) return false;
    const blocked=occupied.reduce((total,box)=>total+overlap(candidate,box),0);
    if (behindHud<covered || blocked<crowding) {
      best=candidate;
      covered=behindHud;
      crowding=blocked;
    }
    return !covered && !crowding;
  }
  for (const [dx,dy] of offsets) {
    if (compare(point.x+dx-w/2,point.y+dy)) return best;
  }
  if (covered) {
    // When a player is deep behind a banner, try the nearest edges of that banner.
    for (const box of overlays.filter(box=>overlap(best,box)>0)) {
      compare(point.x-w/2,box.y-h-3);
      compare(point.x-w/2,box.y+box.h+3);
      compare(box.x-w-3,point.y-h/2);
      compare(box.x+box.w+3,point.y-h/2);
    }
  }
  return best;
}
const CAPTION = {goal:'골',save:'골키퍼 선방',shot:'슈팅',build:'공격 전개'};
const CALL = {
  pass:'선수가 패스했습니다.',intercept:'선수가 공을 가로챘습니다.',shot:'선수가 슈팅했습니다.',
  goal:'선수가 골을 넣었습니다!',save:'선수가 슈팅을 막았습니다.',carry:'선수가 공을 몰고 전진합니다.',
  switch:'선수가 반대편으로 공을 돌렸습니다.',through:'선수가 수비 뒷공간으로 패스했습니다.',
  cross:'선수가 문전으로 크로스를 올렸습니다.',tackle:'선수가 태클로 공을 빼앗았습니다.',
  deflect:'선수에게 맞고 나가 코너킥이 됐습니다.',cornerSetup:'선수가 코너킥을 준비합니다.',
  corner:'선수가 코너킥을 연결했습니다.',cornerClear:'선수가 코너킥을 걷어냈습니다.',goalKick:'선수가 골킥으로 경기를 이어 갑니다.',
  traitSupport:'선수가 빠르게 패스를 받으러 접근합니다.',traitPress:'선수가 두 개의 심장으로 첫 압박에 합류합니다.',secondKickoff:'선수가 후반 킥오프를 합니다.',
};

export function createViewer(root, cards, clock, nameOf, onEnded, myTeam=()=>null,history=()=>({})) {
  const q = selector => root.querySelector(selector);
  const canvas = q('#tl-match-canvas');
  const stage=q('#tl-match-stage');
  const kicksLabel=q('#tl-match-kicks');
  const goalLabel=q('#tl-goal-effect');
  const hud=[q('.tl-match-scoreboard'),q('.tl-commentary'),q('#tl-match-fullscreen'),stage.querySelector('.tl-controls'),goalLabel];
  const ctx = canvas.getContext('2d');
  let fixture, result, season, mode = '', position = 0, speed = 1, playing = false;
  let timeline=matchTimeline();
  let frame = 0, lastTick = 0, stopAt = timeline.end, highlight = -1, lastEvents = '', lastStatus = '';
  const minuteLabel=second=>matchTimeLabel(timeline,second===timeline.halfEnd?second-.001:second);
  const clipStart=(at,start)=>Math.max(at>timeline.restart?timeline.restart:0,start);
  let scene, playerTargets = [], lastCall = '';
  let nameLabels, labelWidth = 0;
  let lastDrawn, goal, goalDeadline=0, goalTimer;
  let width = 0, height = 0;
  let overlayLayout;
  const viewOpen = () => !q('[data-page=match]').hidden;
  const active = () => fixture && result && viewOpen();

  function overlays() {
    if (!stage.classList.contains('tl-view-overlay')) {
      overlayLayout=undefined;
      return null;
    }
    if (!overlayLayout) {
      const view=canvas.getBoundingClientRect();
      const {paddingLeft,paddingTop,paddingRight,paddingBottom}=getComputedStyle(stage);
      overlayLayout={
        left:parseFloat(paddingLeft) || 0,top:parseFloat(paddingTop) || 0,
        right:parseFloat(paddingRight) || 0,bottom:parseFloat(paddingBottom) || 0,
        boxes:hud.flatMap(element=>{
          const b=element.getBoundingClientRect();
          return b.width && b.height ? [{element,x:b.left-view.left,y:b.top-view.top,w:b.width,h:b.height}] : [];
        }),
      };
    }
    return overlayLayout;
  }

  let strongNames=false,kits,sequence=[],clip=-1,focusMemory=[],teamFocus=0;
  const nameModes=[['all','전체 선수'],['near','공 주변'],['pair','소유자·패스 대상'],['team','우리 팀']];
  let nameMode='near';
  try{strongNames=localStorage.getItem('tl:match:names')==='all';}catch{}
  if(strongNames)nameMode='all';
  try{const pref=localStorage.getItem('tl:match:scope');if(nameModes.some(([key])=>key===pref))nameMode=pref;}catch{}
  const nameToggle=q('#tl-strong-names');
  nameToggle.checked=strongNames;
  nameToggle.addEventListener('change',()=>{
    strongNames=nameToggle.checked;
    if(strongNames){modeSelect.value='all';scope.onchange();}
    try{localStorage.setItem('tl:match:names',strongNames?'all':'focus');}catch{}
    if(scene && active())paint(sceneAt(scene,position));
  });
  const scope=document.createElement('div');
  scope.className='tl-rpt-scope';
  scope.innerHTML='<label>이름 표시 <select aria-label="선수 이름 표시">'+nameModes.map(([k,text])=>'<option value="'+k+'">'+text+'</option>').join('')+'</select></label>'+
    '<select aria-label="이름 표시 기준 팀" hidden><option value="0">홈 팀</option><option value="1">원정 팀</option></select>';
  q('#tl-highlights').before(scope);
  const [modeSelect,teamSelect]=scope.querySelectorAll('select');
  const screenScope=document.createElement('details');
  screenScope.className='tl-rpt-full';
  screenScope.innerHTML='<summary>이름</summary>'+scope.outerHTML;
  const [fullMode,fullTeam]=screenScope.querySelectorAll('select');
  stage.append(screenScope);
  hud.push(screenScope);
  screenScope.onchange=event=>{
    modeSelect.value=fullMode.value;teamSelect.value=fullTeam.value;
    scope.onchange();
    if(teamSelect.hidden || event.target===fullTeam)screenScope.open=false;
  };
  modeSelect.value=nameMode;
  function scopeTeam(){
    const uid=myTeam(),own=!!fixture && (uid===fixture.home || uid===fixture.away);
    teamSelect.hidden=own || nameMode!=='team';
    teamFocus=own?Number(uid===fixture.away):Number(teamSelect.value);
    fullMode.value=modeSelect.value;fullTeam.value=teamSelect.value;
    fullTeam.hidden=teamSelect.hidden;
  }
  scope.onchange=()=>{
    nameMode=modeSelect.value;
    try{localStorage.setItem('tl:match:scope',nameMode);}catch{}
    scopeTeam();
    if(active() && scene)paint(sceneAt(scene,position));
  };
  const clipsBar=document.createElement('div');
  clipsBar.className='tl-rpt-clips';
  clipsBar.innerHTML='<button type="button" class="tl-btn"></button><button type="button" class="tl-btn">다음 장면</button><button type="button" class="tl-btn">연속 종료</button>';
  q('#tl-history-controls').append(clipsBar);
  hud.push(clipsBar);
  const [startQueue,nextQueue,exitQueue]=clipsBar.querySelectorAll('button');
  const cancelClips=()=>{clip=-1;stopAt=timeline.end;};
  function playClip(index){
    const current=sequence[index];
    if(!current || mode!=='past')return;
    clip=index;
    highlight=-1;
    position=current.start;
    stopAt=current.stop;
    lastTick=0;playing=true;clearGoal();controls();redraw(position);schedule();
  }
  startQueue.onclick=()=>playClip(0);
  nextQueue.onclick=()=>playClip(clip+1);
  exitQueue.onclick=()=>{cancelClips();playing=false;controls();};
  function paint(snapshot) {
    if (!width || !height || !result) return;
    const pixels = Math.min(window.devicePixelRatio || 1,2);
    const dw=Math.round(width*pixels), dh=Math.round(height*pixels);
    if (canvas.width!==dw || canvas.height!==dh) { canvas.width=dw; canvas.height=dh; }
    ctx.setTransform(pixels,0,0,pixels,0,0);
    ctx.clearRect(0,0,width,height);
    const layout=overlays();
    const left=layout?.left||0, top=layout?.top||0;
    const availableWidth=width-left-(layout?.right||0);
    const availableHeight=height-top-(layout?.bottom||0);
    const fieldW=availableWidth*.89, fieldH=availableHeight*.86;
    const x=f=>left+availableWidth*.055+f*fieldW, y=f=>top+availableHeight*.07+f*fieldH;
    for (let i=0;i<10;i++) {
      ctx.fillStyle = i%2 ? '#112b2240':'#64af6121';
      ctx.fillRect(x(i/10),y(0),fieldW/10,fieldH);
    }
    ctx.lineWidth=1.1;
    ctx.strokeStyle='#d4ebd590';
    ctx.strokeRect(x(0),y(0),fieldW,fieldH);
    ctx.beginPath();
    ctx.moveTo(x(.5),y(0));
    ctx.lineTo(x(.5),y(1));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x(.5),y(.5),Math.min(fieldW*.09,fieldH*.16),0,Math.PI*2);
    ctx.stroke();
    ctx.fillStyle='#d4ebd590';
    ctx.fillRect(x(.5)-2,y(.5)-2,4,4);
    for (const right of [false,true]) {
      ctx.strokeRect(x(right ? .83 : 0),y(.19),fieldW*.17,fieldH*.62);
      ctx.strokeRect(x(right ? .94 : 0),y(.36),fieldW*.06,fieldH*.28);
      ctx.strokeRect(x(right ? 1 : -.028),y(.43),fieldW*.028,fieldH*.14);
    }
    if (goal && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const progress=Math.max(0,Math.min(1,1-(goalDeadline-performance.now())/GOAL_EFFECT_MS));
      const right=timeline.restart && goal.at>=timeline.restart ? goal.side===1:goal.side===0;
      const goalX=x(right?1:0), goalY=y(.5);
      ctx.save();
      ctx.globalAlpha=(1-progress)*.78;
      ctx.strokeStyle=goal.side===0?'#d5f6a8':'#ffc3a5';
      ctx.lineWidth=3;
      ctx.beginPath();
      ctx.arc(goalX,goalY,fieldH*(.08+.12*progress),right?Math.PI*.5:-Math.PI*.5,right?Math.PI*1.5:Math.PI*.5);
      ctx.stroke();
      ctx.restore();
    }
    const ball = {x:x(snapshot.ball[0]),y:y(snapshot.ball[1])};
    const overlayBoxes=layout?.boxes||[];
    for (const box of overlayBoxes) {
      const faded=box.element.classList.contains('tl-hud-dimmed');
      const margin=faded?15:7;
      box.element.classList.toggle('tl-hud-dimmed',
        ball.x>=box.x-margin && ball.x<=box.x+box.w+margin && ball.y>=box.y-margin && ball.y<=box.y+box.h+margin);
    }
    const size=Math.max(6,Math.min(10,width*.016));
    const locations = snapshot.players.map(([px,py])=>({x:x(px),y:y(py)}));
    const focus=[snapshot.owner,snapshot.target].filter(Number.isInteger);
    if(snapshot.call?.until>position && ['pass','shot','corner','through','cross','switch'].includes(snapshot.call.kind)){
      const recent=Math.max(snapshot.call?.at??position,position-.25*timeline.end/120);
      if(recent<position && !matchMedia('(prefers-reduced-motion: reduce)').matches){
        const from=sceneAt(scene,recent).ball;
        ctx.save();ctx.lineWidth=2.4;
        const stroke=ctx.createLinearGradient(x(from[0]),y(from[1]),ball.x,ball.y);
        stroke.addColorStop(0,'#e8ff9100');stroke.addColorStop(1,'#f2ffbce0');
        ctx.strokeStyle=stroke;
        ctx.beginPath();ctx.moveTo(x(from[0]),y(from[1]));ctx.lineTo(ball.x,ball.y);ctx.stroke();ctx.restore();
      }
    }
    for (const [index,point] of locations.entries()) {
        if(index===snapshot.owner){
          ctx.save();ctx.strokeStyle='#e5ff5c';ctx.lineWidth=2;
          ctx.beginPath();ctx.arc(point.x,point.y,size+3,0,Math.PI*2);ctx.stroke();ctx.restore();
        }
        const {x:cx,y:cy}=point;
        const side = index<11 ? 0 : 1;
        ctx.beginPath();
        ctx.arc(cx,cy,size,0,Math.PI*2);
        const kit=side?kits?.away:kits?.home;
        ctx.fillStyle=kit?.main || (side===0 ? '#d5f6a8' : '#ffc3a5');
        ctx.fill();
        if(kit && kit.pattern!=='plain'){
          ctx.save();ctx.clip();ctx.fillStyle=kit.trim;
          for(const offset of [-1,.65]){
            if(kit.pattern==='stripe')ctx.fillRect(cx+offset*size,cy-size,size*.35,size*2);
            else ctx.fillRect(cx-size,cy+offset*size,size*2,size*.35);
          }
          ctx.restore();
        }
        ctx.strokeStyle=kit?.trim || (side===0 ? '#163523' : '#59392c');
        ctx.stroke();
        if(kit && index%11===0){
          ctx.strokeStyle=kit.ink;ctx.strokeRect(cx-size-1,cy-size-1,2*size+2,2*size+2);
        }
        ctx.fillStyle=kit?.ink || '#152519';
        ctx.font='700 '+Math.round(size*1.06)+'px system-ui';
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        ctx.fillText(String(index%11+1),cx,cy+.3);
    }
    drawLabels(locations,ball,size,overlayBoxes,focus);
    ctx.beginPath();ctx.arc(ball.x,ball.y,Math.max(4,size*.43)+1.8,0,Math.PI*2);ctx.fillStyle='#13251d';ctx.fill();
    ctx.beginPath();
    ctx.arc(ball.x,ball.y,Math.max(3,size*.43),0,Math.PI*2);
    ctx.fillStyle='#fffdf2';
    ctx.fill();
    ctx.strokeStyle='#153421';
    ctx.stroke();
  }

  function drawLabels(locations,ball,radius,overlayBoxes,focus) {
    const font = width<490 ? 9 : 11;
    ctx.font='700 '+font+'px system-ui';
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    const occupied = locations.concat(ball).map(({x,y})=>({x:x-radius,y:y-radius,w:2*radius,h:2*radius}));
    if (!nameLabels || labelWidth!==width) {
      labelWidth=width;
      const fullNames = scene.ids.map(id=>cards.get(id)?.nameKo || '선수');
      const short = fullNames.map(name=>name.length>(width<490 ? 5 : 9) ? name.split(' ').at(-1) : name);
      nameLabels=short.map((name,index)=>{
        const offset = index<11 ? 0 : 11;
        const text=short.slice(offset,offset+11).filter(other=>other===name).length>1 ? fullNames[index] : name;
        return {name:fullNames[index],text,w:ctx.measureText(text).width+5};
      });
    }
    const distance=i=>Math.hypot(locations[i].x-ball.x,locations[i].y-ball.y)-(focusMemory.includes(i)?radius:0);
    let order=[...new Set([...focus,...locations.keys()])];
    if(nameMode==='pair')order=[...new Set(focus)];
    if(nameMode==='team')order=order.filter(i=>Number(i>=11)===teamFocus);
    if(nameMode==='near'){
      focusMemory=order.filter(i=>!focus.includes(i)).sort((a,b)=>distance(a)-distance(b)).slice(0,4);
      order=[...new Set([...focus,...focusMemory])];
    }
    const labels=order.map(index=>{
      const point=locations[index];
      const {name,text,w}=nameLabels[index];
      const h = font+3;
      const best=placeMatchLabel(point,{w,h},radius,{width,height},occupied,overlayBoxes);
      occupied.push(best);
      return {point,label:best,name,text,index,radius,number:index%11+1,side:index<11 ? '홈' : '원정'};
    });
    playerTargets=locations.map((point,index)=>({point,index,radius,number:index%11+1,name:nameLabels[index].name,side:index<11?'홈':'원정'}));
    for(const {label:best,text,index} of labels.reverse()){
      playerTargets[index].label=best;
      ctx.fillStyle='#0d261cea';
      ctx.fillRect(best.x,best.y,best.w,best.h);
      ctx.fillStyle=strongNames || focus.includes(index) ? '#ffffff' : index<11 ? '#b8d39e' : '#ddb8a3';
      ctx.fillText(text,best.x+best.w/2,best.y+best.h/2);
    }
  }

  function renderEvents(second) {
    const available = mode==='past' ? result.events : result.events.filter(e=>e.at<=second);
    const key = mode+':'+available.length+':'+highlight;
    if (key===lastEvents) return;
    lastEvents=key;
    const list = q('#tl-highlights');
    list.replaceChildren();
    if (!available.length && mode!=='past') {
      const text = document.createElement('p');
      text.className='tl-empty tl-quiet';
      text.textContent='아직 주요 장면이 없습니다.';
      list.append(text);
      return;
    }
    if(mode==='past'){
      const uid=myTeam(),side=uid===fixture.away?1:0;
      const clubs=[fixture.home,fixture.away].map(id=>nameOf(season,id));
      list.append(reviewSheet({result,results:history(season),side,clubs,cards,uid,season,fixture,scene,jump:moment}));
      if(!available.length)return;
      const details=document.createElement('details'),summary=document.createElement('summary');
      summary.textContent='전체 경기 기록 '+available.length+'개';details.append(summary);list.append(details);
    }
    const targetList=mode==='past'?list.querySelector(':scope > details'):list;
    available.forEach((event,index)=>{
      const row = document.createElement(mode==='past' ? 'button' : 'div');
      row.className='tl-highlight'+(mode==='past' ? '' : ' tl-event-static');
      if (mode==='past') {
        row.type='button';
        row.dataset.action='highlight';
        row.dataset.index=index;
        row.setAttribute('aria-pressed',String(highlight===index));
        row.setAttribute('aria-label',minuteLabel(event.at)+' '+CAPTION[event.kind]+' 재생');
      }
      const time=document.createElement('time');time.className='tl-mono';time.textContent=minuteLabel(event.at);
      const detail=document.createElement('span'),title=document.createElement('b'),meta=document.createElement('span');
      title.textContent=CAPTION[event.kind]+' · '+scoreAt(result,event.at).join('–');
      meta.className='tl-quiet';
      const teamSide = event.kind==='save' ? 1-event.side : event.side;
      meta.textContent=(teamSide===0 ? nameOf(season,fixture.home) : nameOf(season,fixture.away))+
        (event.playerId ? ' · '+(cards.get(event.playerId)?.nameKo || '선수') : '');
      detail.append(title,meta);
      row.append(time,detail);
      targetList.append(row);
    });
  }
  function clearGoal() {
    clearTimeout(goalTimer);
    goal=undefined;
    goalLabel.hidden=true;
    overlayLayout=undefined;
  }
  function redraw(second,playingFrame=false) {
    const scored=playingFrame ? crossedGoal(result.events,lastDrawn,second) : undefined;
    lastDrawn=second;
    if (scored) {
      clearGoal();
      goal=scored;
      goalDeadline=performance.now()+GOAL_EFFECT_MS;
      goalLabel.dataset.side=String(scored.side);
      goalLabel.textContent='골 · '+(cards.get(scored.playerId)?.nameKo || nameOf(season,scored.side===0?fixture.home:fixture.away))+
        ' · '+scoreAt(result,scored.at).join('–');
      goalLabel.hidden=false;
      goalTimer=setTimeout(()=>{
        clearGoal();
        if (active() && scene) paint(sceneAt(scene,position));
      },GOAL_EFFECT_MS);
    }
    const score = scoreAt(result,second).join(' — ');
    if (q('#tl-score').textContent!==score) q('#tl-score').textContent=score;
    const finished=second>=timeline.end;
    const kicks=result.kicks && finished ? '승부차기 '+result.kicks.join('–') : '';
    if (kicksLabel.textContent!==kicks) {
      kicksLabel.textContent=kicks;
      kicksLabel.hidden=!kicks;
    }
    const current=matchClock(timeline,second);
    const time = matchTimeLabel(timeline,second,true);
    if (q('#tl-match-time').textContent!==time) q('#tl-match-time').textContent=time;
    if (mode==='past') q('#tl-seek').value=Math.floor(second);
    const event=result.events.findLast(e=>e.at<=second && second-e.at<90);
    const label = finished?'경기 종료':current.halftime?'하프타임':current.added?'추가시간 +'+current.added+'분':
      event?CAPTION[event.kind]:mode==='live'?'실시간 관전':'리플레이';
    if (lastStatus!==label) {
      q('#tl-match-label').textContent=label;
      lastStatus=label;
    }
    renderEvents(second);
    const snapshot = sceneAt(scene,second);
    const call = snapshot.call;
    const message = finished ? '경기가 끝났습니다.' : current.halftime ? '하프타임입니다. 양 팀이 진영을 바꿉니다.' : call ?
      (cards.get(scene.ids[call.actor])?.nameKo || '')+(Number.isInteger(call.target)?' → '+(cards.get(scene.ids[call.target])?.nameKo||'선수')+' · ':'')+(cards.has(scene.ids[call.actor]) ? ' ' : '')+CALL[call.kind] :
      '선수들이 공을 전개하고 있습니다.';
    const key = message+':'+(call?.at ?? '');
    if (key!==lastCall) {
      lastCall=key;
      q('#tl-commentary').textContent=message;
      q('#tl-commentary-time').textContent=call && !finished && !current.halftime ? minuteLabel(call.at) : '';
    }
    paint(snapshot);
  }
  function controls() {
    q('#tl-history-controls').hidden=mode!=='past';
    q('#tl-match-note').textContent = mode==='live' ? '모두 같은 경기 시간으로 관전 중' : '경기 하이라이트';
    q('#tl-event-title').textContent = mode==='live' ? '경기 기록' : '결정적 장면';
    q('[data-action=play]').textContent = playing ? '일시정지' : position>=timeline.end ? '처음부터 재생' : '재생';
    q('[data-action=speed]').textContent = speed+'×';
    if(mode==='past' && result && !sequence.length)sequence=clipPlaylist(result,myTeam()===fixture.away?1:0);
    clipsBar.hidden=!sequence.length || mode!=='past';
    nextQueue.hidden=exitQueue.hidden=clip<0;
    nextQueue.disabled=clip===sequence.length-1;
    startQueue.textContent=clip>=0?'다시 · '+(clip+1)+'/'+sequence.length:'핵심 장면 이어 보기 · '+sequence.length+'개 / '+Math.round(sequence.reduce((sum,c)=>sum+c.stop-c.start,0)*LIVE_MS/timeline.end/1000/speed)+'초';
  }
  function tick(timestamp) {
    if (!active()) { frame=0; return; }
    if (mode==='live') {
      position=liveSeconds(Math.max(fixture.kickoff,result.broadcastAt||0),clock(),timeline.end);
      if (position>=timeline.end) {
        mode='past';
        lastEvents='';
        controls();
        redraw(position,true);
        frame=0;
        onEnded();
        return;
      }
    } else if (playing) {
      if (lastTick) position=Math.min(stopAt,position+Math.min(timestamp-lastTick,90)*timeline.end/LIVE_MS*speed);
      lastTick=timestamp;
      if (position>=stopAt) {
        if(clip>=0 && clip+1<sequence.length)playClip(clip+1);
        else{playing=false;if(clip>=0)cancelClips();controls();}
      }
    }
    redraw(position,true);
    if (mode==='live' || playing) frame=requestAnimationFrame(tick);
    else frame=0;
  }
  function schedule() {
    if (!frame && active()) frame=requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame=0;
    lastTick=0;
    playing=false;
  }
  function moment(at,start){
    if(mode!=='past' || !Number.isFinite(at) || !Number.isFinite(start))return;
    clip=-1;highlight=-1;position=clipStart(at,start);stopAt=Math.min(timeline.end,at+65);
    playing=true;lastTick=0;clearGoal();controls();redraw(position);schedule();
    stage.scrollIntoView({block:'nearest'});
  }
  const resize = new ResizeObserver(entries=>{
    const resizedCanvas=entries.find(entry=>entry.target===canvas);
    if (resizedCanvas) {
      width=resizedCanvas.contentRect.width;
      height=resizedCanvas.contentRect.height;
    }
    overlayLayout=undefined;
    if (active() && scene) paint(sceneAt(scene,position));
  });
  resize.observe(canvas);
  hud.forEach(element=>resize.observe(element));
  canvas.addEventListener('click',event=>{
    const rect = canvas.getBoundingClientRect();
    const x=event.clientX-rect.left, y=event.clientY-rect.top;
    const target = playerTargets.findLast(({point,label,radius})=>Math.hypot(x-point.x,y-point.y)<=radius+2 ||
      (label && x>=label.x && x<=label.x+label.w && y>=label.y && y<=label.y+label.h));
    const detail = q('#tl-match-player');
    detail.hidden=!target;
    if (target) detail.textContent=target.side+' '+target.number+'번 · '+target.name;
  });
  q('#tl-seek').addEventListener('input',event=>{
    if (mode!=='past') return;
    position=Number(event.target.value);
    highlight=-1;
    cancelClips();controls();
    clearGoal();
    redraw(position);
  });

  return {
    stop() { stop(); cancelClips(); clearGoal(); },
    destroy() { stop(); clearGoal(); resize.disconnect(); },
    set(activeSeason,selected,settled) {
      const modeNow = selected ? matchState(selected,settled,clock()) : '';
      const changed = season?.id!==activeSeason?.id || fixture?.id!==selected?.id || mode!==modeNow;
      const differentResult = result!==settled || season?.id!==activeSeason?.id || fixture?.id!==selected?.id;
      if (season?.id!==activeSeason?.id || fixture?.id!==selected?.id || !settled) clearGoal();
      season=activeSeason; fixture=selected; result=settled; mode=modeNow;
      if (!['live','past'].includes(mode) || !result) {
        stop();
        q('#tl-matchgrid').hidden=true;
        return false;
      }
      q('#tl-matchgrid').hidden=false;
      if (differentResult || !scene) {
        timeline=matchTimeline(result);
        q('#tl-seek').max=timeline.end;
        scene=buildScene(result,cards);lastEvents='';
        kits=matchKits(result.kits);
        q('#tl-match-home').previousElementSibling.style.backgroundColor=kits?.home.main||'';
        q('#tl-match-away').previousElementSibling.style.backgroundColor=kits?.away.main||'';
        canvas.setAttribute('aria-label','2D 경기장. 홈과 원정 선수의 번호와 공 위치를 표시합니다.');
        teamSelect.value='0';scopeTeam();
        sequence=[];clip=-1;focusMemory=[];
        nameLabels=null;
        q('#tl-match-player').hidden=true;
      }
      if (changed) {
        stop();
        speed=1;
        stopAt=timeline.end;
        highlight=-1;
        position=mode==='past' ? timeline.end : liveSeconds(Math.max(fixture.kickoff,result.broadcastAt||0),clock(),timeline.end);
        lastEvents='';
      }
      q('#tl-match-home').textContent=nameOf(season,fixture.home);
      q('#tl-match-away').textContent=nameOf(season,fixture.away);
      controls();
      redraw(position);
      schedule();
      return true;
    },
    moment,
    play() {
      if (mode!=='past') return;
      if (playing) { stop(); controls(); return; }
      if (position>=stopAt) {
        const at=result.events[highlight]?.at;
        position=highlight>=0 ? clipStart(at,at-145) : 0;
        if(highlight<0)stopAt=timeline.end;
      }
      playing=true;
      lastTick=0;
      controls();
      schedule();
    },
    speed() {
      if (mode!=='past') return;
      speed=SPEEDS[(SPEEDS.indexOf(speed)+1)%SPEEDS.length];
      controls();
    },
    highlight(index) {
      if (mode!=='past' || !result.events[index]) return;
      clip=-1;
      highlight=index;
      const at=result.events[index].at;
      position=clipStart(at,at-145);
      stopAt=Math.min(timeline.end,at+75);
      playing=true;
      lastTick=0;
      clearGoal();
      controls();
      redraw(position);
      q('[data-action=highlight][aria-pressed=true]')?.focus({preventScroll:true});
      schedule();
    },
  };
}
