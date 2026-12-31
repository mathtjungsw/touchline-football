import {matchState} from './game.js';
import {matchTimeline} from './match-time.js';
import {tacticalActions} from './tactical.js';
import {bracketRounds,playoffField} from './league.js';

export function teamMatchResult(fixture,result,uid) {
  const home=fixture.home===uid;
  const scored=home ? result.homeGoals : result.awayGoals;
  const allowed=home ? result.awayGoals : result.homeGoals;
  const kicks=fixture.playoff && result.kicks;
  const margin=scored-allowed || (kicks ? (kicks[0]-kicks[1])*(home?1:-1) : 0);
  return {id:fixture.id,opponent:home?fixture.away:fixture.home,home,scored,allowed,
    kicks:kicks?(home?kicks:[kicks[1],kicks[0]]):null,outcome:margin>0?'승':margin<0?'패':'무'};
}

export function recentTeamResults(season,results,uid,now) {
  return (season?.fixtures||[]).filter(f=>f.home && f.away && (f.home===uid || f.away===uid) &&
    matchState(f,results[f.id],now)==='past').sort((a,b)=>b.kickoff-a.kickoff).slice(0,5)
    .map(f=>teamMatchResult(f,results[f.id],uid));
}

export function headToHead(season,results,uid,opponent,now){
  const games=(season?.fixtures||[]).filter(f=>!f.playoff && [f.home,f.away].includes(uid) &&
    [f.home,f.away].includes(opponent) && matchState(f,results[f.id],now)==='past').sort((a,b)=>b.kickoff-a.kickoff);
  const record={w:0,d:0,l:0,latest:games[0]};
  for(const f of games){
    const {outcome}=teamMatchResult(f,results[f.id],uid);
    record[outcome==='승'?'w':outcome==='패'?'l':'d']++;
  }
  return record;
}

export function seedOutlook(rows,uid,season={}){
  const index=rows.findIndex(row=>row.id===uid);
  if(index<0 || rows.length<2 || rows.length>10)return '';
  const field=playoffField(season,rows.map(r=>r.id));
  if(index>=field.length)return '현재 '+(index+1)+'위 · 플레이오프 진출권 밖 · 5위와 승점 '+(rows[4].pts-rows[index].pts)+'점 차';
  const pair=bracketRounds(field,{})[0].games.find(g=>g.home===uid || g.away===uid);
  const other=rows.find(r=>r.id===(pair.home===uid?pair.away:pair.home));
  const gap=index?rows[index-1].pts-rows[index].pts:null;
  return ['현재 '+(index+1)+'번 시드',gap===null?'리그 선두':gap?'바로 위 순위까지 승점 '+gap:'바로 위 구단과 승점 동률',
    pair.bye?'예상 첫 라운드 부전승':'예상 상대 '+other.name].join(' · ');
}

export function matchReview(result,side=0){
  const {end,restart}=matchTimeline(result);
  const plays=[...tacticalActions(result,end)], events=result.events||[], goals=[0,0];
  const winner=Math.sign(result.homeGoals-result.awayGoals), candidates=[], observations=[];
  const attacks=new Map(), sequences=[[],[]];
  const shots=['goal','save','wide','deflect'];
  let lastTeam=-1,previous=0;
  for(const a of plays){
    const team=Math.floor(a.actor/11);
    if(restart && previous<restart && a.at>=restart){sequences[0]=[];sequences[1]=[];lastTeam=-1;}
    previous=a.at;
    if(team!==lastTeam || ['restart','goalKick','cornerSetup'].includes(a.kind))sequences[team]=[];
    const sequence=sequences[team];sequence.push(a);
    attacks.set(a.at,Math.max(restart && a.at>restart?restart:0,a.at-180,(sequence[0]?.at??a.at)-36));
    if(shots.includes(a.kind) && team===side){
      const recent=sequence.slice(-5,-1);
      for(const [kind,title,tip] of [['cross','측면 크로스 후 슈팅','측면 전개를 시험해 보세요.'],['through','뒷공간 패스 후 슈팅','전방 침투 역할을 시험해 보세요.'],['recovery','탈환 후 슈팅','역습 전개를 시험해 보세요.']]){
        if(recent.some(p=>kind==='recovery'?['intercept','tackle'].includes(p.kind):p.kind===kind))
          observations.push({kind,title,tip,at:a.at});
      }
    }
    if(['intercept','tackle'].includes(a.kind)){lastTeam=Math.floor(a.target/11);sequences[lastTeam]=[a];}
    else lastTeam=team;
  }
  const change=events.map(e=>{
    const before=goals[0]-goals[1];
    if(e.kind==='goal')goals[e.side]++;
    return {before,after:goals[0]-goals[1]};
  });
  let deciding=-1;
  if(winner){for(let i=events.length-1;i>=0;i--){if(events[i].kind==='goal' && Math.sign(change[i].after)===winner && Math.sign(change[i].before)!==winner){deciding=i;break;}}}
  const goalSeen=[0,0];
  events.forEach((e,i)=>{
    if(!['goal','save','shot','build'].includes(e.kind))return;
    const play=plays.find(p=>p.at===e.at), goal=e.kind==='goal';
    if(goal)goalSeen[e.side]++;
    const trailing=change[i].before*(e.side===0?1:-1);
    const hadTrailed=change.slice(0,i).some(s=>s.after*(e.side===0?1:-1)<0);
    const prior=play && plays.findLast(p=>p.at<e.at);
    const depth=prior?(e.side===0?prior.point[0]:1-prior.point[0]):0;
    const role=i===deciding?'결승골':goal && trailing===0 && hadTrailed?'역전골':goal && change[i].after===0?'동점골':
      goal && goalSeen[0]+goalSeen[1]===1?'선제골':goal?'추가골':e.kind==='save'?'골키퍼 선방':e.kind==='shot'?(depth>=.78?'문전 슈팅':'슈팅'):'공격 전개';
    const priority=({'결승골':100,'역전골':90,'동점골':80,'선제골':70,'추가골':60,'골키퍼 선방':40,'문전 슈팅':25,'슈팅':24,'공격 전개':10})[role];
    candidates.push({at:e.at,start:attacks.get(e.at)??Math.max(0,e.at-145),title:role,index:i,
      weight:priority+(change[i].before===0?3:0)+depth});
  });
  if(!candidates.length && plays.length){
    const attack=plays.filter(p=>['through','carry','cross','pass'].includes(p.kind)).sort((a,b)=>{
      const depth=p=>p.actor<11?p.point[0]:1-p.point[0];return depth(b)-depth(a);
    })[0];
    if(attack)candidates.push({at:attack.at,start:attacks.get(attack.at),title:'가장 깊이 전진한 공격',weight:1});
  }
  const moments=candidates.sort((a,b)=>b.weight-a.weight || a.at-b.at).slice(0,3).sort((a,b)=>a.at-b.at);
  const counts=new Map();
  for(const o of observations)counts.set(o.kind,(counts.get(o.kind)||0)+1);
  const observation=observations.sort((a,b)=>counts.get(b.kind)-counts.get(a.kind))[0];
  return {moments,observation:observation && {...observation,start:attacks.get(observation.at),count:counts.get(observation.kind)},
    shots:events.filter(e=>shots.includes(e.kind)||e.kind==='shot').filter(e=>e.side===side).length};
}
