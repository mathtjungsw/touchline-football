import {caps,costs,cupSlots,fans,field,prizes,rounds,stage,ticket,attendance} from './circuit.js';
import {nextOnlineSlot} from './league.js';
import {spendable} from './economy.js';

export function cupView(s,uid,results,now,name,date){
  const slots=cupSlots(field(s).length);
  if(!slots.length)return '두 구단이 모이면 추첨합니다.';
  const out=rounds(s,now).map((r,i)=>{
    let kick=s.fixtures.find(f=>f.cup&&f.playoff===r.level)?.kickoff;
    if(!kick){
      kick=s.fixtures.find(f=>f.round===1&&!f.playoff)?.kickoff||s.firstKickoff;
      for(let j=0;j<slots[i]+i;j++)kick=nextOnlineSlot(kick);
    }
    return '<section><h3>'+stage(r.level)+' · '+date(kick)+'</h3>'+r.games.map((g,k)=>{
      const team=(id,n)=>id?name(id):stage(r.level*2)+' '+(2*k+1+n)+'경기 승자';
      const own=[g.home,g.away].includes(uid),m=results[g.id];
      const label=g.bye?name(g.winner)+' · 부전승':team(g.home,0)+' — '+team(g.away,1);
      const score=g.winner&&m&&!g.bye?m.homeGoals+' : '+m.awayGoals+(m.kicks?' · 승부차기 '+m.kicks.join(' : '):''):'';
      const f=s.byMatch[g.id];
      return '<div class="tl-cup-row '+(own?'tl-own':'')+'"><b>'+(k+1)+'. '+label+'</b>'+
        (f&&f.kickoff<=now?'<button class="tl-btn" data-action="watch" data-id="'+g.id+'">'+(score?score+' ›':'관전')+'</button>':'')+
        (g.winner&&!g.bye?'<small>'+(r.level===2?'🏆 우승 ':'진출 ')+name(g.winner)+'</small>':'')+'</div>';
    }).join('')+'</section>';
  }).join('');
  return '<h2>터치라인 컵</h2><p class="tl-quiet">'+(field(s).includes(uid)?'내 대진은 강조 표시됩니다.':'다음 시즌부터 참가합니다.')+
    ' 왼쪽이 홈팀입니다. 단판 무승부는 승부차기로 결정하며 계약은 차감하지 않습니다.</p>'+
    '<p>우승 25P · 준우승 15P · 4강 탈락 10P · 8강 및 예선 탈락 5P</p>'+out;
}

export function gateText(s,f,uid,now){
  const g=s?.gates?.[f?.id];
  if(!g)return '';
  const cap=g.level*5000,win=g.w===uid,base=!g.w?11:win?12:10,bonus=win?2:0,fee=f.home===uid?g.fee:0;
  return '홈 구장 '+g.level+'단계 · '+g.n.toLocaleString()+'명 ('+Math.round(g.n*100/cap)+'%)'+(g.n===cap?' 매진':'')+
    (g.rival?' · 라이벌전':'')+(g.stars.length?' · 스타 '+g.stars.join(', '):'')+
    (now>=g.end&&[f.home,f.away].includes(uid)?' · 기본 '+base+' + 승리 '+bonus+' + 입장 '+fee+' = '+(base+bonus+fee)+'P · 경기팩 1개':'');
}

export function groundView(s,uid,level,w,now,name,date){
  const cap=level*5000,cost=costs[level],balance=spendable(w);
  const games=s.fixtures.filter(f=>f.home===uid&&s.gates?.[f.id]?.end<=now).sort((a,b)=>b.kickoff-a.kickoff);
  const recent=games.slice(0,8),sum=fn=>games.reduce((v,f)=>v+fn(s.gates[f.id]),0);
  const diff=g=>ticket(Math.min(cap+5000,g.d))-ticket(Math.min(cap,g.d));
  const extra=recent.reduce((v,f)=>v+diff(s.gates[f.id]),0);
  const n=games.length,r=s.circuit.rivals[uid],points=prizes(s,uid,now),fan=fans(s,uid,now);
  const next=s.fixtures.find(f=>f.home===uid&&f.kickoff>now);
  const est=next&&attendance(s,next,[],level);
  return '<div class="tl-ground"><h3>'+level+'단계 · '+cap.toLocaleString()+'석</h3><b>매진 수익 '+caps[level]+'P · 팬 충성도 '+fan+' / 100 (시작 '+(s.circuit.fans[uid]??50)+')</b>'+
    '<p>'+(r?'라이벌 '+name(r.id)+' · 최근 '+r.count+'전 · 경쟁 점수 '+r.score+(r.final?' · 결승 맞대결':''):'지정 라이벌 없음')+'</p>'+
    (est?'<p>다음 홈경기 · '+name(next.away)+'<br>스타 제외 예상 '+est.n.toLocaleString()+'명 · '+est.fee+'P</p>':'')+
    '<h3>이번 시즌 홈 '+n+'경기 · 입장 수익 '+sum(g=>g.fee)+'P</h3>'+
    (n?'평균 '+Math.round(sum(g=>g.n)/n).toLocaleString()+'명 · 점유율 '+Math.round(sum(g=>g.n)*100/sum(g=>g.level*5000))+'% · 매진 '+sum(g=>Number(g.n===g.level*5000))+'회':'홈경기 기록 부족')+
    '<p>상금 · 정규 '+points[0]+'P / 컵 '+points[1]+'P / 플레이오프 '+points[2]+'P</p>'+
    (cost?'<section class="tl-cost-panel"><h3>증축 후 '+(cap+5000).toLocaleString()+'석 · 매진 '+caps[level+1]+'P</h3>'+
      '<p>'+(recent.length?extra?'최근 '+recent.length+'경기 기준 추가 수입 '+(extra/recent.length).toFixed(1)+'P/경기 · 예상 회수 '+Math.ceil(cost*recent.length/extra)+'홈경기':'현재 수요로는 추가 수익 없음':'예상 회수 기간 계산을 위한 기록 부족')+'</p>'+
      '<p>사용 가능 '+balance+'P · 비용 '+cost+'P · '+(cost>balance?(cost-balance)+'P 부족':'결제 후 '+(balance-cost)+'P')+'</p>'+
      '<button class="tl-btn tl-primary" data-action="expand-ground" data-id="'+level+'" '+(cost>balance?'disabled':'')+'>증축하기</button></section>':'<b>최대 규모</b>')+
    '<details><summary>전체 10단계 증축표</summary>'+caps.slice(1).map((p,i)=>'<p>'+(i+1)+'단계 · '+((i+1)*5000).toLocaleString()+'석 · '+costs[i]+'P · 매진 '+p+'P</p>').join('')+'</details>'+
    recent.map(f=>{const g=s.gates[f.id];return '<p>'+date(f.kickoff)+' · '+name(f.away)+'<br>수요 '+g.d+'명 · 초과 '+(g.d-g.n)+'명 · 입장 '+g.fee+'P'+(cost?' · 증축 예상 +'+diff(g)+'P':'')+'</p>';}).join('')+'</div>';
}
