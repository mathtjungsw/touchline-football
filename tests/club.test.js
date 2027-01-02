import {liveBadge} from '../src/live-edition.js';
test('LIVE 표시는 해당 시즌의 기본 능력치만 비교한다',()=>{
  assert.equal(liveBadge({id:'euro-2008-09-q1'}),'');
  const c={id:'euro-2026-27-q1',liveDelta:-2,level:5};
  assert.match(liveBadge(c,true),/▼2/);
  assert.match(liveBadge({...c,liveDelta:1},true),/▲1/);
});
import {titleStars,cupTrophies} from '../src/title-stars.js';
test('컵대회 결승 중계 종료 후 우승을 더하고 다음 시즌에 중복 집계하지 않는다',()=>{
  assert.equal(cupTrophies({},'a',0),'');
  for(const n of [1,4,5,7,9,10,12]){
    const previous={circuit:{titles:{a:n-1}}};
    const live={...previous,gates:{c2m1:{w:'a',end:100}}};
    assert.equal(cupTrophies(live,'a',99),cupTrophies(previous,'a',99));
    const badge=cupTrophies(live,'a',100);
    assert.equal(badge,cupTrophies({circuit:{titles:{a:n}}},'a',101));
    assert.equal(badge.split('>5</text>').length-1,Math.floor(n/5));
    assert.equal(badge.split('width="15"').length-1,n%5);
    assert.ok(badge.includes('aria-label="컵대회 누적 우승 '+n+'회"'));
  }
});
test('우승 5회마다 숫자 별 하나와 나머지 작은 별을 표시한다',()=>{
  assert.equal(titleStars(0),'');
  for(const n of [1,4,5,7,9,10,12,19]){
    const badge=titleStars(n);
    assert.equal(badge.split('class="tl-five">5').length-1,Math.floor(n/5));
    assert.equal(badge.split('★').length-1,n%5);
    assert.ok(badge.includes('aria-label="시즌 누적 우승 '+n+'회"'));
  }
});
import test from 'node:test';
import assert from 'node:assert/strict';
import {cards} from '../src/card-data.js';
import {acquiredProgress,collectionIndex,collectionProgress,mergeProgress,knownCards} from '../src/club-collection.js';
import {clubStyle,contrast,matchKits,kitFor} from '../src/club-kits.js';
import {seasonRatings} from '../src/player-leaders.js';
import {bestEleven,careerHistory,careerMoments,clubRivals,clubSeason,clubHonours,goalOptions,goalResult,leagueNews} from '../src/club-records.js';

const build=()=>{
  const ids=Array.from({length:11},(_,i)=>'p'+i);
  const positions=['GK','DF','DF','DF','DF','MF','MF','MF','FW','FW','FW'];
  const teams=['aa','bb','cc','dd'].map(id=>({id,name:'구단 '+id}));
  const fixtures=[],results={};
  for(let i=1;i<=6;i++){
    const home=i%2?'aa':'bb',away=home==='aa'?'bb':'aa';
    const f={id:'r'+i,round:i,home,away,kickoff:i*1000000};
    const side=home==='aa'?0:1;
    fixtures.push(f);
    results[f.id]={home,away,kickoff:f.kickoff,homeGoals:side?0:1,awayGoals:side?1:0,
      stats:[{side,stat:'goals',playerId:'p9'},{side:1-side,stat:'saves',playerId:'p0'}],
      ratings:{ids:[...ids,...ids],positions:[...positions,...positions],scores:ids.concat(ids).map((_,j)=>j%11===9?85:64),
        loans:[],mvp:11*side+9,tactics:['역습','역습']}};
  }
  const season={id:'s1',number:1,teams,fixtures,format:3,phase:'regular',founders:teams.map(t=>t.id)};
  return {season,results};
};

test('도감 전체와 현역, 과거 보유, 중복·FA 재획득 및 별도 기기에서의 획득을 구분한다',()=>{
  const index=collectionIndex(),ids=[...cards.keys()];
  assert.equal(index.rows.length,17640);assert.equal(index.totals.korea,51);
  assert.equal(index.teams.size,9*98);
  const firstTeam=index.rows.filter(r=>r.group===index.rows[0].group).map(r=>r.id);
  assert.equal(firstTeam.length,20);
  const p1=acquiredProgress({owned:firstTeam},[ids.at(-1)]),p2=acquiredProgress({owned:[ids.at(-2)]});
  const merged=mergeProgress({...p1,awards:['korea']},{...p2,awards:['elite']});
  const profile={owned:[firstTeam[1]],progress:merged};
  assert.deepEqual(knownCards(profile),new Set([...firstTeam,ids.at(-1),ids.at(-2)]));
  assert.deepEqual(acquiredProgress(profile,[firstTeam[1]]),merged);
  assert.deepEqual(merged.awards.sort(),['elite','korea']);
  assert.ok(p1.seen.length<=2940);
  assert.ok(collectionProgress(profile).awards.includes('rim'));
  const all=collectionProgress({owned:ids});
  assert.equal(all.total,ids.length);
  assert.equal(all.awards.length,5);
  assert.deepEqual(mergeProgress({goals:{s1:{met:true}}},{goals:{s1:{met:false},s2:{met:true}}}).goals,{s1:{met:true},s2:{met:true}});
});

test('미래 경기는 공개하지 않으며 구단별 동일 카드와 대여, 재영입, 중복 집계를 분리한다',()=>{
  const {season,results}=build();
  const c=clubSeason(season,results,'aa',6120000-1);
  assert.equal(c.games.length,5);
  assert.equal(c.people.find(p=>p.playerId==='p9').goals,5);
  assert.equal(c.people.find(p=>p.playerId==='p0').saves,0);
  results.r6.ratings.loans=[20];
  season.champion='aa';season.phase='finished';season.closedAt=6120000;
  const done=clubSeason(season,results,'aa',6120000);
  const player=done.people.find(p=>p.playerId==='p9');
  assert.equal(player.appearances,5);assert.equal(player.titles,1);assert.equal(player.mvp,5);
  assert.equal(clubSeason(season,results,'bb',6120000).people.find(p=>p.playerId==='p9').goals,0);
  const merged=careerHistory([done,c,done]);
  assert.equal(merged.people.find(p=>p.playerId==='p9').appearances,5);
  assert.equal(careerMoments(merged,'p9').filter(m=>m.label==='첫 득점').length,1);
  delete results.r5.ratings;
  assert.ok(clubSeason(season,results,'aa',6120000).partial);
});

test('승부차기와 실점을 분리하고 연승·역습 칭호와 목표의 기준 시각을 적용한다',()=>{
  const {season,results}=build();
  Object.assign(season.fixtures.at(-1),{playoff:2});
  Object.assign(results.r6,{homeGoals:0,awayGoals:0,kicks:[5,3],stats:[]});
  const data=clubSeason(season,results,'aa',7000000);
  const [rival]=clubRivals(careerHistory([data]));
  assert.ok(rival.rival);assert.equal(rival.w,5);assert.equal(rival.l,1);
  assert.equal(rival.gf,5);assert.equal(rival.ga,0);assert.equal(rival.longest,5);assert.equal(rival.streak,0);
  assert.deepEqual(clubHonours(data).awards,['counter','defense']);
  assert.equal(goalResult({sid:'s1',kind:'streak',at:2500000,value:3},data).actual,3);
  assert.equal(goalResult({sid:'s1',kind:'goals',at:2000000,value:3},data).met,true);
  assert.equal(goalResult({sid:'s1',kind:'rank',value:3,at:0},data).met,false);
  assert.ok(goalOptions(season,data,'aa',1000000,{sid:'s1',at:999999}).locked);
  assert.equal(goalResult({sid:'s2'},data),null);
  const final=clubSeason({...season,regularEnd:5500000,phase:'finished',closedAt:6300000},results,'aa',7000000);
  assert.ok(goalResult({sid:'s1',kind:'rank',value:3,at:0},final).met);
});

test('베스트 11은 포지션별 적격자를 채우고 임시 출전 기록은 순위에서 구별한다',()=>{
  const {season,results}=build();
  const temp=bestEleven(seasonRatings(season,results,2500000));
  assert.equal(temp.flatMap(t=>t.players).filter(Boolean).length,0);
  const rows=seasonRatings(season,results,7000000);
  const order=bestEleven([...rows,...rows].reverse());
  const chosen=order.flatMap(t=>t.players);
  assert.equal(chosen.length,11);assert.equal(new Set(chosen.map(p=>p.clubId+'/'+p.playerId)).size,11);
  assert.deepEqual(order,bestEleven(rows));
});

test('신문은 라운드 전체 중계가 끝날 때 공개하고 빈 경기·취소 경기·기사 중복을 걸러낸다',()=>{
  const {season,results}=build();
  season.fixtures.push({id:'later',home:'cc',away:'dd',kickoff:1500000,round:1});
  results.later={home:'cc',away:'dd',homeGoals:0,awayGoals:0};
  assert.equal(leagueNews(season,results,1619999).length,0);
  const issues=leagueNews(season,results,1620000);
  assert.equal(issues.length,1);assert.equal(issues[0].stories.length,2);
  assert.equal(leagueNews(season,results,7000000).length,6);
  season.fixtures.at(-1).cancelled=true;
  assert.equal(leagueNews(season,results,1120000)[0].stories.length,1);
});

test('유니폼 대비, 대체 조합, 기존 경기 및 문자 안전성을 보장한다',()=>{
  const style=clubStyle({initial:'<x>',main:'red',shape:'other'},'정승원FC');
  assert.equal(style.initial,'정');assert.equal(style.shape,'shield');assert.equal(style.main,'#c4f67f');
  assert.equal(matchKits(),null);assert.equal(kitFor({},'aa','bb'),undefined);
  for(const main of ['#ffffff','#101010','#c4f67f','#ce6157','#767676']){
    const shirt={main,trim:main,pattern:'stripe'};
    const result=kitFor({aa:{home:shirt},bb:{away:shirt,home:shirt}},'aa','bb');
    assert.notEqual(result.home.main,result.away.main);
    const display=matchKits(result);
    assert.ok(contrast(display.home.main,display.home.ink)>=4.5);
    assert.ok(contrast(display.away.main,display.away.ink)>=4.5);
  }
});
