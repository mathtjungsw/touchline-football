import {matchState,standings,seasonFinished} from './game.js';
import {seasonTitleWinners,playoffName} from './league.js';
import {teamMatchResult} from './matchday.js';
import {contributions} from './player-leaders.js';

const involving=(f,id)=>f.home===id||f.away===id;
const chronological=(a,b)=>a.kickoff-b.kickoff || a.id.localeCompare(b.id);
export const clubName=(s,id)=>s?.teams?.find(t=>t.id===id)?.name||'구단';
const uniqueMatches=season=>[...new Map((season?.fixtures||[]).filter(f=>!f.cancelled).map(f=>[f.id,f])).values()].sort(chronological);
const blankRow=playerId=>({playerId,appearances:0,goals:0,assists:0,saves:0,mvp:0,titles:0});
const fields=['appearances','goals','assists','saves','mvp','titles'];
const statsFor=(rows,id)=>{
  if(!rows.has(id))rows.set(id,blankRow(id));
  return rows.get(id);
};
const addStats=(row,add)=>{for(const k of fields)row[k]+=add[k]||0;};
export const resolvedSeason=(season,results,now)=>!!season && !season.earlyClose &&
  (season.format>=2 ? !!season.closedAt && season.closedAt<=now : seasonFinished(season,results,now));
export function regularFinished(season,results,now){
  if(!season||season.earlyClose)return false;
  if(season.format>=2)return season.phase!=='regular'&&!!season.regularEnd&&season.regularEnd<=now;
  return seasonFinished(season,results,now);
}

// Personal summaries contain no opponents' wallets or line-ups. Missing old
// appearance data stays unknown instead of being inferred from a current XI.
export function clubSeason(season,results,uid,now){
  const fixtures=uniqueMatches(season).filter(f=>involving(f,uid)&&matchState(f,results[f.id],now)==='past');
  const champion=seasonTitleWinners(season,results,now).includes(uid);
  const standing=standings(season,results,now).find(t=>t.id===uid);
  const games=fixtures.map(f=>{
    const result=results[f.id], home=f.home===uid, side=home?0:1, data=result.ratings,
      lineup=home?result.homeLineup:result.awayLineup;
    const own=data?.ids?.slice(11*side,11*side+11)||lineup?.ids;
    const loans=new Set(result.loans?.[home?'home':'away']||[]);
    for(const i of data?.loans||[])if(Math.floor(i/11)===side)loans.add(data.ids[i]);
    const ids=(own||[]).filter(id=>id&&!loans.has(id));
    const stats=contributions(result).filter(row=>row.side===side&&!loans.has(row.playerId))
      .map(({playerId,stat})=>[playerId,stat]);
    const mvp=data?.ids?.[data.mvp];
    const game=teamMatchResult(f,result,uid);
    const goals=stats.filter(([,stat])=>stat==='goals');
    return {...game,sid:season.id,number:season.number,kickoff:f.kickoff,stage:f.playoff||0,round:f.round,
      name:clubName(season,game.opponent),ids,stats,known:!!own?.length,scoredRating:!!data,
      tactic:data?.tactics?.[side]||lineup?.tactic||'',
      mvp:mvp && Math.floor(data.mvp/11)===side && !loans.has(mvp)?mvp:'',
      winner:f.playoff===2&&!game.kicks&&game.scored>game.allowed&&goals.length===game.scored?goals[game.allowed]?.[0]||'':''};
  });
  const people=new Map();
  for(const g of games){
    for(const player of new Set(g.ids))statsFor(people,player).appearances++;
    for(const [player,stat] of g.stats)statsFor(people,player)[stat]++;
    if(g.mvp)statsFor(people,g.mvp).mvp++;
  }
  if(champion)for(const p of people.values())if(p.appearances)p.titles++;
  const endGame=games.filter(g=>g.stage).at(-1);
  return {sid:season.id,number:season.number,name:standing?.name||'',champion,
    closed:resolvedSeason(season,results,now),early:!!season.earlyClose,regularOver:regularFinished(season,results,now),
    rank:standing?.p?standing.rank:null,participated:!!standing,
    playoffs:endGame?(endGame.stage===2?(champion?'우승':'결승'):playoffName[endGame.stage]):'',
    games,people:[...people.values()],partial:games.some(g=>!g.known||!g.scoredRating)};
}
export function careerHistory(records){
  const seasons=[...new Map(records.filter(Boolean).map(s=>[s.sid,s])).values()]
    .filter(s=>s.participated||s.games.length).sort((a,b)=>a.number-b.number);
  const people=new Map();
  for(const s of seasons)for(const p of s.people)addStats(statsFor(people,p.playerId),p);
  return {seasons,people:[...people.values()],games:seasons.flatMap(s=>s.games).sort(chronological),
    partial:seasons.some(s=>s.partial)};
}
export function careerMoments(history,playerId){
  let goals=0,assists=0,appearances=0;
  const moments=[];
  const mark=(game,label)=>moments.push({game,label});
  for(const g of history.games){
    if(g.ids.includes(playerId)&&[50,100,150,200].includes(++appearances))mark(g,appearances+'경기 출전');
    for(const [id,stat] of g.stats){
      if(id!==playerId)continue;
      if(stat==='goals'&&[1,10,30,50,100].includes(++goals))mark(g,goals===1?'첫 득점':goals+'골 달성');
      if(stat==='assists'&&[1,10,30,50,100].includes(++assists))mark(g,assists===1?'첫 도움':assists+'도움 달성');
    }
    if(g.winner===playerId)mark(g,'결승전 결승골');
    if(g.mvp===playerId)mark(g,'경기 MVP');
  }
  return moments.reverse();
}
export function clubRivals(history){
  const all=new Map();
  for(const g of history.games){
    if(!all.has(g.opponent))all.set(g.opponent,{id:g.opponent,w:0,d:0,l:0,gf:0,ga:0,streak:0,longest:0,games:[]});
    const row=all.get(g.opponent);
    row.games.push(g);row.name=g.name;row.last=g.kickoff;
    row[g.outcome==='승'?'w':g.outcome==='패'?'l':'d']++;
    row.gf+=g.scored;row.ga+=g.allowed;row.streak=g.outcome==='승'?row.streak+1:0;
    row.longest=Math.max(row.streak,row.longest);
  }
  const order=[...all.values()].sort((a,b)=>b.games.length-a.games.length||b.last-a.last||a.id.localeCompare(b.id));
  return order.map((row,i)=>({...row,rival:i<3&&row.games.length>=4}));
}
export function clubHonours(record){
  const games=record?.games||[];
  const counter=games.filter(g=>g.tactic==='역습');
  let clean=0,best=0;
  for(const game of games){
    if(game.stage)continue;
    clean=!game.allowed?clean+1:0;
    best=Math.max(best,clean);
  }
  const wins=counter.filter(g=>g.outcome==='승').length,awards=[];
  if(wins>=3 && counter.length>=5)awards.push('counter');
  if(best>=3)awards.push('defense');
  return {awards,wins,played:counter.length,clean:best};
}
export const goalNames={rank:'정규 순위',goals:'정규 득점',streak:'정규 연승'};
export function goalResult(goal,record){
  if(!goal || goal.sid!==record.sid)return null;
  const scored=record.games.filter(g=>!g.stage&&g.kickoff>goal.at);
  let streak=0,best=0;
  for(const g of scored){
    streak=g.outcome==='승'?streak+1:0;
    best=Math.max(streak,best);
  }
  const actual=goal.kind==='rank'?record.rank:goal.kind==='goals'?scored.reduce((n,g)=>n+g.scored,0):best;
  return {kind:goal.kind,value:goal.value,actual,streak,locked:record.regularOver||scored.length>0,
    met:goal.kind==='rank'?record.regularOver&&actual!==null&&actual<=goal.value:actual>=goal.value};
}
export function goalOptions(season,record,uid,now,goal){
  const own=uniqueMatches(season).filter(f=>!f.playoff&&involving(f,uid)),future=own.filter(f=>f.kickoff>now);
  const canSchedule=season?.format>=2&&season.phase==='regular'&&!season?.regularEnd;
  const complete=record.early||record.regularOver||(!future.length&&!canSchedule);
  const locked=goal?.sid===record.sid&&own.some(f=>f.kickoff>goal.at&&f.kickoff<=now);
  // A rolling league only publishes a single round at a time. Give a conservative
  // bound from the founder schedule without showing unscheduled games as fixtures.
  const n=season?.founders?.length||0;
  const expected=season?.founders?.includes(uid)?Math.max(0,(n-1)*2*(season?.gamesPerVenue||2)-own.length):0;
  const available=future.length+(canSchedule?expected:0);
  return {complete,locked,available,
    limits:{rank:Math.max(1,season?.teams?.length||1),goals:999,streak:Math.min(999,available)},
    defaults:{rank:Math.min(3,Math.max(1,season?.teams?.length||1)),goals:Math.max(1,available),streak:Math.min(3,available)}};
}
export function bestEleven(rows){
  const order=(a,b)=>(b.points/b.appearances-a.points/a.appearances)||b.appearances-a.appearances||
    b.mvp-a.mvp||(b.rolePoints||0)-(a.rolePoints||0)||a.clubId.localeCompare(b.clubId)||a.playerId.localeCompare(b.playerId);
  const selected=new Set(),formation=[];
  for(const [pos,n] of [['FW',3],['MF',3],['DF',4],['GK',1]]){
    const choices=rows.filter(r=>r.position===pos&&r.eligible&&!r.provisional&&r.appearances>=3).sort(order);
    const players=[];
    for(const row of choices){
      const id=row.clubId+'/'+row.playerId;
      if(players.length===n)break;
      if(!selected.has(id)){players.push(row);selected.add(id);}
    }
    while(players.length<n)players.push(null);
    formation.push({pos,players});
  }
  return formation;
}
export function leagueNews(season,results,now){
  const groups=new Map(),ordered=uniqueMatches(season);
  for(const game of ordered){
    const key=game.playoff?'po'+game.playoff:'r'+game.round;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(game);
  }
  const news=[],past=[];
  for(const group of groups.values()){
    if(!group.every(g=>matchState(g,results[g.id],now)==='past'))break;
    const rankBefore=standings({...season,fixtures:past},results,now);
    past.push(...group);
    const rankAfter=standings({...season,fixtures:past},results,now);
    const candidates=[];
    for(const f of group){
      const result=results[f.id],winner=teamMatchResult(f,result,f.home).outcome;
      const win=winner==='승'?f.home:winner==='패'?f.away:null,loss=win===f.home?f.away:f.home;
      const title=clubName(season,f.home)+' '+result.homeGoals+'–'+result.awayGoals+' '+clubName(season,f.away)+
        (result.kicks?' · 승부차기 '+result.kicks.join('–'):'');
      const story=(priority,headline,playerId='')=>candidates.push({priority,title,headline,game:f,playerId,
        margin:Math.abs(result.homeGoals-result.awayGoals)});
      if(f.playoff&&win)story(0,clubName(season,win)+(f.playoff===2?' 우승':' '+(f.playoff===4?'결승':'준결승')+' 진출'));
      const before=id=>rankBefore.find(t=>t.id===id&&t.p>0)?.rank;
      if(win&&!f.playoff){
        if(before(win)-before(loss)>=2)story(1,clubName(season,win)+'의 이변 · 직전 '+before(loss)+'위 격파');
        const rise=before(win)-rankAfter.find(t=>t.id===win)?.rank;
        if(rise>0)story(2,clubName(season,win)+' '+rise+'계단 상승');
      }
      const scores=new Map();
      for(const row of contributions(result)){
        const key=row.side+'/'+row.playerId;
        if(row.stat==='goals')scores.set(key,(scores.get(key)||0)+1);
      }
      const top=[...scores].sort((a,b)=>b[1]-a[1])[0];
      if(top?.[1]>=2)story(4,'한 경기 '+top[1]+'골',top[0].slice(2));
      const goals=result.homeGoals+result.awayGoals;
      story(goals>=4?3:5,goals>=4?'두 팀 합계 '+goals+'골':win?clubName(season,win)+' 승리':'승점 1점씩 나눈 두 팀');
    }
    const used=new Set(),stories=[];
    for(const c of candidates.sort((a,b)=>a.priority-b.priority||b.margin-a.margin||a.game.id.localeCompare(b.game.id))){
      if(!used.has(c.game.id)){used.add(c.game.id);stories.push(c);}
      if(stories.length===3)break;
    }
    news.push({label:group[0].playoff?playoffName[group[0].playoff]:group[0].round+'라운드',stories});
  }
  return news.reverse();
}
