import test from 'node:test';
import assert from 'node:assert/strict';
import {createStarter,defaultLineup,matchState,simulateMatch,LIVE_MS} from '../src/game.js';
import {cardSeasons} from '../src/catalog.js';
import {buildScene,sceneAt} from '../src/scene.js';
import {seasonRatings,contributions} from '../src/player-leaders.js';
import {matchMetrics,percentages,playerGrade,ratingSummary} from '../src/match-metrics.js';
import {matchTimeline} from '../src/match-time.js';
import {clipPlaylist,narrowDefence} from '../src/match-report.js';
import {matchSummary} from '../src/match-sync.js';
import {teamInstructions,validInstructions} from '../src/coaching.js';
import {opponentAdvice,tacticalEdit} from '../src/manager-advice.js';
import {practiceGame} from '../src/practice.js';
import {moveLineupSlot} from '../src/formation.js';
import {runPreparedMatch} from '../src/browser-match.js';

const first=cardSeasons[0].cards,cards=new Map(first.map(c=>[c.id,c]));
const team=defaultLineup(createStarter(first),cards,'4-3-3');
const game={id:'a',home:'me',away:'them',kickoff:1000};
const base={id:'s1',engine:'5',seed:100,movementVersion:2,matchTimingAt:100,fixtures:[game]};
const season={...base,tacticalVersion:2};
const direct=direction=>({...team,instructions:{direction}});

test('기존 시즌의 움직임과 전술은 그대로 두고 새 시즌의 방향 및 원정 진영을 반영한다',()=>{
  const old=simulateMatch(base,game,team,team,cards);
  const orig=simulateMatch(base,game,direct('오른쪽 집중'),team,cards);
  assert.equal(old.moves,orig.moves);
  assert.equal(old.ratings,undefined);
  assert.equal(teamInstructions(team).direction,undefined);
  assert.equal(teamInstructions(team,true).direction,'자동 판단');
  assert.equal(validInstructions(direct('무효')),false);
  const newer=simulateMatch(season,game,team,team,cards);
  assert.equal(newer.tacticalVersion,2);
  assert.deepEqual(simulateMatch(season,game,team,team,cards),newer);
  const now=buildScene(newer,cards),then=buildScene(old,cards);
  assert.equal(then.frames[0].players[12][1],then.frames[0].players[1][1]);
  assert.equal(now.frames[0].players[12][1],1-now.frames[0].players[1][1]);
  const {restart}=matchTimeline(newer);
  const second=sceneAt(now,restart);
  assert.ok(second.players[1][1]>.5);
  assert.ok(second.players[12][1]<.5);
});

test('수석코치 왼쪽 지시가 전술 편집과 실제 양 팀의 진입 위치를 바꾼다',()=>{
  const asymmetric=moveLineupSlot(team,7,18);
  const advice=opponentAdvice(asymmetric,team,id=>({...cards.get(id),attributes:{crossing:17,speed:16}}),true);
  assert.equal(advice.instructions.direction,'왼쪽 집중');
  const edited=tacticalEdit(advice,team);
  assert.equal(edited.lineup.instructions.direction,'왼쪽 집중');
  assert.ok(edited.changes.includes('공격 방향 왼쪽 집중'));
  assert.deepEqual(tacticalEdit(advice,edited.lineup).changes,[]);
  const totals=Array.from({length:2},()=>[0,0]);
  for(let seed=0;seed<15;seed++){
    for(const [choice,dir] of ['왼쪽 집중','오른쪽 집중'].entries()){
      const m=simulateMatch({...season,seed},game,direct(dir),direct(dir),cards);
      for(const [i,chart] of matchMetrics(m).charts.entries())totals[i][choice]+=chart.lanes[0]-chart.lanes[2];
    }
  }
  for(const [left,right] of totals)assert.ok(left>right,'lane margin '+left+' / '+right);
});

test('평점은 실제 출전과 유저 구단별로 집계하고 생중계·대여·이전 기록을 제외한다',()=>{
  const input={home:{lineup:team,loans:[team.ids[2]]},away:{lineup:team,loans:[]}};
  const m=runPreparedMatch(season,game,input,cards);
  const brief=matchSummary(m);
  assert.equal(brief.ratings.scores.length,22);
  assert.deepEqual(brief.ratings.loans,[2]);
  assert.ok(brief.ratings.scores.every(x=>Number.isInteger(x) && x>=10 && x<=100));
  assert.equal(matchState(game,m,1001),'live');
  assert.deepEqual(seasonRatings(season,{a:brief},1001),[]);
  assert.deepEqual(seasonRatings(season,{a:{...brief,ratings:undefined}},1e8),[]);
  const end=game.kickoff+LIVE_MS;
  const rows=seasonRatings({...season,fixtures:[game,game]},{a:brief},end);
  assert.equal(rows.length,21);
  assert.deepEqual(rows,seasonRatings(season,{a:m},end));
  assert.ok(rows.every(x=>x.provisional && x.appearances===1 && x.average<=10));
  assert.equal(rows.filter(x=>x.playerId===team.ids[1]).length,2);
  assert.equal(rows.find(x=>x.playerId===team.ids[2]).clubId,'them');
  assert.equal(rows.reduce((sum,row)=>sum+row.goals,0),
    contributions(m).filter(x=>x.stat==='goals' && !(x.side===0&&x.playerId===team.ids[2])).length);
  assert.equal(rows.reduce((sum,row)=>sum+row.mvp,0),Number(m.ratings.mvp!==2));
});

test('중원 평점 계산과 팀별 볼 탈취, 반대편 선방·크로스 연결 및 후반 진입 분리',()=>{
  const mid=playerGrade({position:'MF',goals:1,assists:1,passes:20,recoveries:2,targets:0,saves:0,losses:1,conceded:0});
  assert.equal(mid.exact,838);assert.equal(mid.score,84);
  assert.deepEqual(percentages([1,1,1]),[34,33,33]);
  assert.equal(percentages([0,0,0]),null);
  const match={homeLineup:team,awayLineup:team,engine:'5',homeGoals:0,awayGoals:0,events:[{at:56,side:0,kind:'save',playerId:team.ids[0]}],
    moves:'10,1,6,8,790,150;30,4,8,9,860,500;56,8,9,11,942,500;77,1,11,13,790,500;86,5,13,8,770,160;95,9,8,11,1000,380;146,12,19,19,0,10;175,13,19,20,120,820'};
  const m=matchMetrics(match);
  assert.equal(m.rows[11].saves,1);assert.equal(m.rows[0].saves,0);
  assert.equal(m.rows[8].recoveries,1);
  assert.equal(m.charts[1].breaks.length,1);assert.equal(m.charts[0].connected,1);
  assert.deepEqual(m.charts[0].lanes,[2,0,0]);
  assert.deepEqual(m.charts[1].lanes,[1,0,0]);
  assert.equal(ratingSummary(match).scores[m.mvp],Math.max(...m.rows.map(x=>x.score)));
});

test('연습은 같은 조건에서 재현되고 계약·공식 데이터에 손대지 않는다. 장면은 중복이나 하프타임을 건너뛴다',()=>{
  const data={draft:team,rival:team,opponent:{},ownGains:{},cards,uid:'me',id:'them',seed:132};
  const initial=structuredClone(team);
  const {result}=practiceGame(data);
  assert.deepEqual(team,initial);
  assert.deepEqual(practiceGame(data).result,result);
  const {restart,halfEnd,end}=matchTimeline(result);
  const windows=clipPlaylist(result);
  assert.ok(windows.length && windows.length<=5);
  for(const [i,c] of windows.entries()){
    assert.ok(c.start>=0 && c.stop<=end && c.start<=c.at && c.stop>=c.at);
    assert.ok(c.stop<=halfEnd || c.start>=restart);
    if(i)assert.ok(windows[i-1].stop<=c.start);
  }
  assert.deepEqual(clipPlaylist({homeGoals:0,awayGoals:0,events:[]}),[]);
});

test('패스와 가로채기의 소유권, 슈팅 직전 수비 지원은 표시 시각의 좌표만 사용한다',()=>{
  const result=simulateMatch(season,game,team,team,cards);
  const scene=buildScene(result,cards);
  const time=scene.calls.find(c=>c.kind==='intercept').at;
  const pass=scene.calls.find(c=>c.kind==='pass' && c.until===time);
  const inFlight=sceneAt(scene,(pass.at+time)/2);
  assert.equal(inFlight.owner,pass.actor);
  assert.equal(inFlight.target,undefined);
  assert.equal(sceneAt(scene,time).owner,scene.calls.find(c=>c.kind==='intercept').actor);
  const players=Array.from({length:22},()=>[.7,.5]);players[19]=[.31,.5];players[0]=[.05,.5];players[1]=[.27,.45];
  const frame={at:4,players,ball:[.31,.5]};
  const attack={actor:19,at:9};
  const source={calls:[{at:4,kind:'shot',actor:19}],frames:[frame]};
  assert.equal(narrowDefence(source,attack,0),1);
  assert.equal(narrowDefence({...source,restart:3},attack,0),null);
  assert.equal(narrowDefence(undefined,attack,0),null);
  assert.equal(narrowDefence(source,{...attack,actor:18},0),null);
});
import {factorFor,multiplier,playerRoll,teamRoll} from '../src/form.js';
test('league form uses independent rolls, bounded totals and a continuous gap factor',()=>{
  assert.equal(factorFor(0),1);assert.equal(factorFor(5),1);
  assert.equal(multiplier(7,8),1.1);assert.equal(multiplier(-7,-8),.9);
  assert.equal(multiplier(-3,4),1.01);
  for(const [fn,expected] of [[teamRoll,[10,20,40,20,10]],[playerRoll,[5,20,50,20,5]]]){
    const a=Array.from({length:100},(_,i)=>fn(i/100));
    assert.deepEqual([...new Set(a)].map(x=>a.filter(v=>v===x).length),expected);
    assert.equal(a.reduce((x,y)=>x+y),0);
  }
});
test('regular games repeat and knockout simulations bypass league form',()=>{
  const v={...season,balanceVersion:2,positionVersion:2},next={...v,formMode:3};
  const input={home:{lineup:team,loans:[]},away:{lineup:team,loans:[]}};
  const play=(s,f)=>runPreparedMatch(s,f,input,cards);
  const old=play(v,game),m=play(next,game);
  assert.equal(m.formVersion,1);assert.equal(old.formVersion,undefined);
  assert.ok(Array.from({length:10},(_,i)=>({...game,id:'r'+i+'m1'})).some(f=>play(v,f).moves!==play(next,f).moves));
  assert.deepEqual(play(next,game),m);
  for(const f of [{...game,id:'p2m1',playoff:2},{...game,id:'c4m1',cup:true,playoff:4},{...game,cup:true}]){
    assert.deepEqual(play(next,f),play(v,f));
  }
  assert.deepEqual(sceneAt(buildScene(m,cards),50),sceneAt(buildScene(play(next,game),cards),50));
});
import {applyForm,preference} from '../src/form.js';
test('second revision preserves the higher side and interpolates both distributions',()=>{
  assert.deepEqual([0,5,7,10,15,30].map(preference),[0,0,.2,.5,1,1]);
  for(const [roll,counts] of [[teamRoll,[15,30,40,10,5]],[playerRoll,[7,23,50,17,3]]]){
    const values=Array.from({length:100},(_,i)=>roll((i+.5)/100,1));
    assert.deepEqual([...new Set(values)].map(v=>values.filter(x=>x===v).length),counts);
  }
  function run(a,b,mode){
    const players=[a,b].map((overall,i)=>({overall,index:i*11,id:String(i),fit:1}));
    applyForm({players,teams:players.map(p=>[p])},game,{mode,key:'test',roll:key=>key.endsWith('team')?.35:.27});
    return players.map(p=>p.form);
  }
  assert.deepEqual(run(70,85,4),[1.06,1]);
  assert.deepEqual(run(85,70,4),[1,1.06]);
  assert.deepEqual(run(75,80,4),run(75,80,3));
  const v={...season,balanceVersion:2,positionVersion:2};
  const play=(mode,f)=>simulateMatch({...v,formMode:mode},f,team,team,cards);
  for(const f of [{...game,cup:true,playoff:4},{...game,playoff:2}])assert.deepEqual(play(4,f),play(0,f));
  assert.equal(play(4,game).formVersion,2);
  assert.deepEqual(play(4,game),play(4,game));
});
import {shotPressure,TRANSITION_AT} from '../src/tactical.js';
test('정면 수비 압박은 후방보다 강하며 거리가 멀면 사라진다',()=>{
  const p=[{index:0,pos:'DF',skills:{positioning:15}}];
  const score=(x,side=0)=>shotPressure([.5,.5],p,[[x,.5]],side);
  assert.ok(score(.54)>score(.46));
  assert.ok(score(.54)>score(.61));
  assert.equal(score(.75),0);
  assert.ok(Math.abs(score(.54)-score(.46,1))<1e-8);
});
test('전환 전술 적용 경계 전후의 경기와 리플레이 재현',()=>{
  const cfg={...season,balanceVersion:2,positionVersion:2};
  const play=kickoff=>simulateMatch(cfg,{...game,kickoff},
    {...team,mentality:'수비적',instructions:{transition:'대형 복귀'}},
    {...team,mentality:'공격적',instructions:{transition:'즉시 압박'}},cards);
  const prior=play(TRANSITION_AT-1),next=play(TRANSITION_AT);
  assert.equal(prior.moves,play(TRANSITION_AT-3600000).moves);
  assert.notEqual(next.moves,prior.moves);
  assert.deepEqual(next,play(TRANSITION_AT));
  for(const result of [prior,next]){
    const scene=buildScene(result,cards);
    assert.deepEqual(sceneAt(scene,4100),sceneAt(buildScene(play(result.kickoff),cards),4100));
  }
});
