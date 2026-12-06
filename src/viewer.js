import {ballAt, LIVE_MS, liveSeconds, MATCH_SECONDS, matchState, scoreAt, slots} from './game.js';

const SPEEDS = [1,2,4];
const minuteLabel = second => String(Math.ceil(second/60))+'′';
const timeText = second => String(Math.floor(second/60)).padStart(2,'0')+':'+String(Math.floor(second%60)).padStart(2,'0');
const CAPTION = {goal:'골',save:'골키퍼 선방',shot:'슈팅',build:'공격 전개'};

export function createViewer(root, cards, clock, nameOf, onEnded) {
  const q = selector => root.querySelector(selector);
  const canvas = q('#tl-match-canvas');
  const ctx = canvas.getContext('2d');
  let fixture, result, season, mode = '', position = 0, speed = 1, playing = false;
  let frame = 0, lastTick = 0, stopAt = MATCH_SECONDS, highlight = -1, lastEvents = '', lastStatus = '';
  let width = 0, height = 0;
  const viewOpen = () => !q('[data-page=match]').hidden;
  const active = () => fixture && result && viewOpen();

  function paint(second) {
    if (!width || !height || !result) return;
    const pixels = Math.min(window.devicePixelRatio || 1,2);
    const dw=Math.round(width*pixels), dh=Math.round(height*pixels);
    if (canvas.width!==dw || canvas.height!==dh) { canvas.width=dw; canvas.height=dh; }
    ctx.setTransform(pixels,0,0,pixels,0,0);
    ctx.clearRect(0,0,width,height);
    const fieldW=width*.89, fieldH=height*.86;
    const x=f=>width*.055+f*fieldW, y=f=>height*.07+f*fieldH;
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
    const ball = ballAt(result,second);
    const trail = ballAt(result,Math.max(0,second-5));
    const size=Math.max(6,Math.min(11,width*.016));
    const teams=[result.homeLineup,result.awayLineup];
    for (const [side,lineup] of teams.entries()) {
      const direction = side === 0 ? 1 : -1;
      slots(lineup.formation).forEach((slot,i)=>{
        const core = .16+(1-slot.y)*.44;
        const keeper = slot.pos==='GK';
        const px = keeper ? .055 : core + (ball.x-.5)*.22*direction + (ball.side===side ? .075 : 0) + Math.sin(second*.019+i*1.19)*.026;
        const py = Math.max(.05,Math.min(.95,slot.x+(ball.y-.5)*(keeper ? .22 : .13)+Math.sin(second*.025+i*.77)*.031));
        const cx = x(side===0 ? px : 1-px), cy = y(py);
        ctx.beginPath();
        ctx.arc(cx,cy,size,0,Math.PI*2);
        ctx.fillStyle=side===0 ? '#d5f6a8' : '#ffc3a5';
        ctx.fill();
        ctx.strokeStyle=side===0 ? '#163523' : '#59392c';
        ctx.stroke();
        ctx.fillStyle='#152519';
        ctx.font='700 '+Math.round(size*1.06)+'px system-ui';
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        ctx.fillText(String(i+1),cx,cy+.3);
      });
    }
    ctx.beginPath();
    ctx.moveTo(x(trail.x),y(trail.y));
    ctx.lineTo(x(ball.x),y(ball.y));
    ctx.strokeStyle='#f1ffe0a3';
    ctx.lineWidth=1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x(ball.x),y(ball.y),Math.max(3,size*.43),0,Math.PI*2);
    ctx.fillStyle='#fffdf2';
    ctx.fill();
    ctx.strokeStyle='#153421';
    ctx.stroke();
  }

  function renderEvents(second) {
    const available = mode==='past' ? result.events : result.events.filter(e=>e.at<=second);
    const key = mode+':'+available.length+':'+highlight;
    if (key===lastEvents) return;
    lastEvents=key;
    const list = q('#tl-highlights');
    list.replaceChildren();
    if (!available.length) {
      const text = document.createElement('p');
      text.className='tl-empty tl-quiet';
      text.textContent='아직 주요 장면이 없습니다.';
      list.append(text);
      return;
    }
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
      title.textContent=CAPTION[event.kind];
      meta.className='tl-quiet';
      const teamSide = event.kind==='save' ? 1-event.side : event.side;
      meta.textContent=(teamSide===0 ? nameOf(season,fixture.home) : nameOf(season,fixture.away))+
        (event.playerId ? ' · '+(cards.get(event.playerId)?.nameKo || cards.get(event.playerId)?.name || '') : '');
      detail.append(title,meta);
      row.append(time,detail);
      list.append(row);
    });
  }
  function redraw(second) {
    const score = scoreAt(result,second).join(' — ');
    if (q('#tl-score').textContent!==score) q('#tl-score').textContent=score;
    const time = timeText(second);
    if (q('#tl-match-time').textContent!==time) q('#tl-match-time').textContent=time;
    if (mode==='past') q('#tl-seek').value=Math.floor(second);
    const event=result.events.findLast(e=>e.at<=second && second-e.at<90);
    const label = event ? CAPTION[event.kind] : mode==='live' ? '실시간 관전' : second>=MATCH_SECONDS ? '경기 종료' : '리플레이';
    if (lastStatus!==label) {
      q('#tl-match-label').textContent=label;
      lastStatus=label;
    }
    renderEvents(second);
    paint(second);
  }
  function controls() {
    q('#tl-history-controls').hidden=mode!=='past';
    q('#tl-match-note').textContent = mode==='live' ? '모두 같은 경기 시간으로 관전 중' : '경기 하이라이트';
    q('#tl-event-title').textContent = mode==='live' ? '경기 기록' : '주요 장면';
    q('[data-action=play]').textContent = playing ? '일시정지' : position>=MATCH_SECONDS ? '처음부터 재생' : '재생';
    q('[data-action=speed]').textContent = speed+'×';
  }
  function tick(timestamp) {
    if (!active()) { frame=0; return; }
    if (mode==='live') {
      position=liveSeconds(fixture.kickoff,clock());
      if (position>=MATCH_SECONDS) {
        mode='past';
        lastEvents='';
        controls();
        redraw(position);
        frame=0;
        onEnded();
        return;
      }
    } else if (playing) {
      if (lastTick) position=Math.min(stopAt,position+Math.min(timestamp-lastTick,90)*MATCH_SECONDS/LIVE_MS*speed);
      lastTick=timestamp;
      if (position>=stopAt) { playing=false; controls(); }
    }
    redraw(position);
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
  const resize = new ResizeObserver(entries=>{
    width=entries[0].contentRect.width;
    height=entries[0].contentRect.height;
    if (active()) paint(position);
  });
  resize.observe(canvas);
  q('#tl-seek').addEventListener('input',event=>{
    if (mode!=='past') return;
    position=Number(event.target.value);
    highlight=-1;
    stopAt=MATCH_SECONDS;
    redraw(position);
  });

  return {
    stop,
    set(activeSeason,selected,settled) {
      const modeNow = selected ? matchState(selected,settled,clock()) : '';
      const changed = season?.id!==activeSeason?.id || fixture?.id!==selected?.id || mode!==modeNow;
      season=activeSeason; fixture=selected; result=settled; mode=modeNow;
      if (!['live','past'].includes(mode) || !result) {
        stop();
        q('#tl-matchgrid').hidden=true;
        return false;
      }
      q('#tl-matchgrid').hidden=false;
      if (changed) {
        stop();
        speed=1;
        stopAt=MATCH_SECONDS;
        highlight=-1;
        position=mode==='past' ? MATCH_SECONDS : liveSeconds(fixture.kickoff,clock());
        lastEvents='';
      }
      q('#tl-match-home').textContent=nameOf(season,fixture.home);
      q('#tl-match-away').textContent=nameOf(season,fixture.away);
      controls();
      redraw(position);
      schedule();
      return true;
    },
    play() {
      if (mode!=='past') return;
      if (playing) { stop(); controls(); return; }
      if (position>=stopAt) {
        position=highlight>=0 ? Math.max(0,result.events[highlight].at-145) : 0;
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
      highlight=index;
      const at=result.events[index].at;
      position=Math.max(0,at-145);
      stopAt=Math.min(MATCH_SECONDS,at+75);
      playing=true;
      lastTick=0;
      controls();
      redraw(position);
      q('[data-action=highlight][aria-pressed=true]')?.focus({preventScroll:true});
      schedule();
    },
  };
}
