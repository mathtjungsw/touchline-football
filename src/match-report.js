import {matchMetrics,percentages} from './match-metrics.js';
import {matchTimeline,matchTimeLabel,LIVE_MS} from './match-time.js';
import {scoreAt} from './game.js';
import {matchReview} from './matchday.js';
import {teamInstructions} from './coaching.js';
import {sceneAt} from './scene.js';

const cache=new WeakMap();
const passes={점유:'티키타카',측면:'측면 전개'};
const display=tactic=>passes[tactic]||tactic;
const noteKey=uid=>'tl:coach:seen:'+location.pathname+':'+uid;

export function rememberAdvice(uid,sid,fixture,details,advice,draft){
  if(!uid || !fixture || !advice || !details?.lineup || !draft)return;
  try{
    const key=noteKey(uid);
    const list=JSON.parse(localStorage.getItem(key)||'[]');
    const current={sid,id:fixture.id,kickoff:fixture.kickoff,title:advice.title,at:details.at||0,
      opponent:details.lineup.ids.join(','),players:draft.ids.join(','),tactic:advice.tactic,
      instructions:advice.instructions,mentality:advice.mentality};
    const payload=JSON.stringify([current,...list.filter(r=>r.sid!==sid||r.id!==fixture.id)].slice(0,40));
    if(localStorage.getItem(key)!==payload)localStorage.setItem(key,payload);
  }catch{/* Optional notes never block the manager's report. */}
}

function readNote(uid,sid,fixture){
  try{
    return JSON.parse(localStorage.getItem(noteKey(uid))||'[]').find(n=>n.sid===sid && n.id===fixture.id && n.kickoff===fixture.kickoff);
  }catch{return null;}
}

function matchEvents(result){
  let data=cache.get(result);
  if(!data){
    data={metrics:matchMetrics(result),reviews:[matchReview(result,0),matchReview(result,1)]};
    cache.set(result,data);
  }
  return data;
}

export function clipPlaylist(result,side=0){
  const {end,halfEnd,restart}=matchTimeline(result);
  const {reviews,metrics}=matchEvents(result),choices=[...reviews[side].moments];
  const goals=new Set(choices.map(m=>m.at));
  for(const [index,event] of (result.events||[]).entries()){
    if(goals.has(event.at))continue;
    const weight=event.kind==='goal'?58:event.kind==='save'?36:18;
    choices.push({at:event.at,index,title:event.kind==='goal'?'득점':event.kind==='save'?'선방':'슈팅',weight});
  }
  if(metrics){
    for(const c of metrics.charts[side].chances){
      if(Number.isFinite(c.turnover) && c.at-c.turnover<150){
        choices.push({...c,weight:52,title:'볼 탈취 후 슈팅'});
      }else if(c.linked)choices.push({...c,weight:34,title:'크로스 후 슈팅'});
    }
    if(metrics.charts[side].breaks[0])choices.push({...metrics.charts[side].breaks[0],title:'역습 허용',weight:49});
  }
  // Avoid repeating one attack. A merged window stays in its original half.
  const queue=[];
  const duration=Math.round(end*5000/LIVE_MS);
  for(const choice of choices.sort((a,b)=>(b.weight||0)-(a.weight||0) || a.at-b.at)){
    if(queue.length>=5)break;
    const latter=restart && choice.at>=restart;
    const low=latter?restart:0,high=latter?end:(halfEnd||end);
    const start=Math.max(low,Math.min(high-duration,choice.at-duration+56));
    const stop=Math.min(high,start+duration);
    if(queue.some(c=>start<c.stop && c.start<stop))continue;
    queue.push({...choice,start,stop});
  }
  return queue.sort((a,b)=>a.start-b.start);
}

const tag=(type,cls,text)=>{
  const node=document.createElement(type);
  if(cls)node.className=cls;
  if(text!=null)node.textContent=text;
  return node;
};

export function eventHeading(result,at,actor,cards,clubs){
  const event=result.events?.find(e=>e.at===at);
  const side=event?(event.kind==='save'?1-event.side:event.side):Number(actor>=11);
  const id=event?.playerId || (side?result.awayLineup:result.homeLineup)?.ids?.[actor%11];
  return [clubs[side],cards.get(id)?.nameKo,scoreAt(result,at).join('–')].filter(Boolean).join(' · ');
}

export function narrowDefence(scene,danger,side){
  const shot=scene?.calls?.findLast(c=>c.at<danger.at && c.kind==='shot');
  if(!shot || shot.actor!==danger.actor || !scene.frames?.length)return null;
  const {players}=sceneAt(scene,shot.at);
  const [x,y]=players[shot.actor];
  const right=scene.restart && shot.at>=scene.restart ? side===0 : side===1;
  const defenders=players.slice(side*11+1,side*11+11);
  const count=defenders.filter(([u,v])=>(right?u>=x:u<=x) && Math.abs(v-y)<=.15).length;
  return count<2?count:null;
}

export function reviewSheet({result,side,clubs,cards,uid,season,fixture,scene,jump}){
  const {reviews,metrics}=matchEvents(result);
  const wrap=tag('div','tl-rpt');
  const timeline=matchTimeline(result);
  function link(title,moment,parent=wrap){
    const b=tag('button','tl-moment tl-rpt-event');
    b.type='button';
    const at=moment.at===timeline.halfEnd?moment.at-.001:moment.at;
    b.append(tag('b','',matchTimeLabel(timeline,at)+'　'+title+'　›'),tag('small','',eventHeading(result,moment.at,moment.actor,cards,clubs)));
    b.onclick=()=>jump(moment.at,moment.start??Math.max(0,moment.at-175));
    parent.append(b);
  }
  const review=reviews[side];
  review.moments.forEach(m=>link(m.title,m));
  if(result.kicks)wrap.append(tag('p','','승부차기 '+result.kicks.join(' – ')));
  if(!review.moments.length)wrap.append(tag('p','tl-quiet','기록된 결정적 장면이 없습니다.'));
  const coach=tag('div','tl-rpt-coach');
  coach.append(tag('b','','수석코치 분석 · '+clubs[side]));
  wrap.append(coach);
  if(!metrics){
    coach.append(tag('p','tl-quiet','기록된 슈팅 '+review.shots+'회 · 이 경기의 상세 전개 자료는 없습니다.'));
    return wrap;
  }
  const lineup=side?result.awayLineup:result.homeLineup,opponent=side?result.homeLineup:result.awayLineup;
  const note=uid===(side?fixture.away:fixture.home)?readNote(uid,season.id,fixture):null;
  const direction=lineup.instructions?.direction||'자동 판단';
  if(note){
    const instructions=teamInstructions(lineup,true);
    const matches=lineup.tactic===note.tactic && (!note.mentality || (lineup.mentality||'균형')===note.mentality) &&
      Object.entries(note.instructions||{}).every(([k,v])=>instructions[k]===v);
    coach.append(tag('p','tl-quiet','경기 전 조언 · '+note.title+' ('+(matches?'전술 일치':'실제 설정 다름')+')'));
    if(note.players!==lineup.ids.join(',') || note.opponent!==opponent.ids.join(','))
      coach.append(tag('p','tl-quiet','조언을 확인할 때와 출전 명단이 달라졌습니다.'));
  }
  const selected=display(lineup.tactic)+(result.tacticalVersion===2?' · '+direction:'');
  const replacements=result.loans?.[side?'away':'home']?.length;
  coach.append(tag('p','','실제 전술 · '+selected+(replacements?' · 대여 '+replacements+'명':'')));
  const team=metrics.charts[side],lanes=percentages(team.lanes);
  coach.append(tag('p','tl-quiet','공격 지역 첫 진입 · '+(lanes?'공격 방향 기준':'진입 기록 없음')));
  if(lanes){
    const div=tag('div','tl-rpt-lanes');
    lanes.forEach((share,i)=>{
      const bar=tag('div');
      bar.style.setProperty('--tl-share',share+'%');
      bar.append(tag('b','',['왼쪽','중앙','오른쪽'][i]+' '+share+'%'),tag('small','',team.lanes[i]+'회'));
      div.append(bar);
    });
    coach.append(div);
  }
  coach.append(tag('p','','패스 성공 '+team.passes+'회 · 슈팅 '+team.shots+'회'),
    tag('p','','크로스 '+team.crosses+'회 중 '+team.connected+'회 슈팅 연결'),
    tag('p','tl-quiet','공을 잃고 15초 안에 슈팅 허용 '+team.breaks.length+'회'));
  const tip=team.breaks.length?'공을 잃은 직후 대형 복귀를 시험해 보세요.':
    team.crosses>=4 && !team.connected?'크로스 직전 문전 지원을 확인하고 안쪽 침투를 시험해 보세요.':
    team.shots<4?'슈팅이 적었어요. 공격수 한 명에게 뒷공간 침투를 맡겨 보세요.':
    team.connected>1?'크로스가 슈팅으로 이어졌어요. 같은 측면 조합을 다시 시험해 보세요.':
    review.observation?.tip||'다음 상대의 수비 배치와 공격 방향을 비교해 보세요.';
  coach.append(tag('p','tl-rpt-tip',tip));
  const opportunity=team.chances.find(c=>c.linked)||team.chances.find(c=>c.kind==='goal')||team.chances[0]||team.sequences[0];
  const danger=team.breaks[0]||metrics.charts[1-side].chances.find(c=>c.kind==='goal')||metrics.charts[1-side].chances[0];
  if(opportunity)link(opportunity.linked?'크로스 후 슈팅':'공격 전개',opportunity,coach);
  if(danger){
    const cover=narrowDefence(scene,danger,side);
    if(cover!=null)coach.append(tag('p','tl-quiet','수비 공백 · 슈팅 직전 슈터 앞에 우리 선수 '+cover+'명 (골키퍼 제외, 좌우 각 경기장 폭의 15% 이내)'));
    link(team.breaks.length?'역습 허용':'수비 장면',danger,coach);
  }

  const mvp=result.ratings?.mvp??metrics.mvp;
  const best=metrics.rows[mvp];
  if(best)wrap.append(tag('div','tl-rpt-mvp',(result.ratings?'경기 MVP':'이전 경기 · 참고 평점')+'　'+clubs[best.side]+' · '+
    (cards.get(best.id)?.nameKo||'선수')+' '+((result.ratings?.scores?.[mvp]??best.score)/10).toFixed(1)));
  for(const teamSide of [side,1-side]){
    const panel=tag('details','tl-rpt-grades');
    panel.append(tag('summary','',clubs[teamSide]+' 선수 평점'));
    for(const row of metrics.rows.filter(r=>r.side===teamSide).sort((a,b)=>b.exact-a.exact)){
      const stat=[[row.goals,'골'],[row.assists,'도움'],[row.saves,'선방'],[row.targets,'유효 슈팅'],[row.passes,'패스 성공'],[row.recoveries,'탈취'],[row.losses,'손실']]
        .filter(([count])=>count).map(([count,title])=>title+' '+count).join(' · ');
      const tr=tag('div');
      const loan=result.ratings?.loans?.includes(row.index)?' · 대여':'';
      tr.append(tag('b','',row.position+'  '+(cards.get(row.id)?.nameKo||'선수')+loan),tag('strong','',((result.ratings?.scores?.[row.index]??row.score)/10).toFixed(1)),
        tag('small','',stat||'기본 출전'));
      panel.append(tr);
    }
    wrap.append(panel);
  }
  return wrap;
}
