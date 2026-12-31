import {cupDue,rounds,incomeMap} from './circuit.js';
import {broadcastStart,FORMATION_ENGINE_VERSION,LIVE_MS,makeSeason,randomFrom,seasonFinished,standings} from './game.js';

export function regularResultUpdate(season,fixture){
  if(season.tableFormat!==2 || fixture.playoff)return {};
  const regularGames={...season.regularGames};
  for(const uid of [fixture.home,fixture.away])regularGames[uid]={p:(regularGames[uid]?.p||0)+1,lastMatch:fixture.id};
  return {regularGames};
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SEOUL = 9 * HOUR;
export const HOME_AWAY_LIMIT = 2;
export const playoffName = {16:'8강 진출전',8:'8강',4:'준결승',2:'결승'};
export const decemberPreparationAt=Date.parse('2026-12-11T17:00:00+09:00');
export const decemberResumeAt=Date.parse('2026-12-11T18:00:00+09:00');
const decemberPauseAt=Date.parse('2026-12-11T10:00:00+09:00');
const decemberOpening=Date.parse('2026-12-11T08:00:00+09:00');

export function seasonCompletedAt(season,finalResult) {
  const final=season?.byMatch?.p2m1;
  if (!final || !finalResult || season.closedAt || season.pending!==0 ||
      !['playoff','finished'].includes(season.phase) || !matchWinner(finalResult)) return null;
  const settled=finalResult.settledAt?.toMillis?.() || finalResult.settledMs || 0;
  return Math.ceil(Math.max(broadcastStart(final,finalResult)+LIVE_MS,settled));
}

export function nextSeasonOpening(season,finalResult) {
  const completedAt=seasonCompletedAt(season,finalResult);
  return completedAt===null ? null : nextOnlineSlot(completedAt);
}

export function seasonTitleWinners(season,results,now) {
  if (!season || season.earlyClose) return [];
  if (season.format>=2) {
    if (season.closedAt && season.champion) return [season.champion];
    const completed=seasonCompletedAt(season,results.p2m1);
    return completed!==null && completed<=now ? [matchWinner(results.p2m1)] : [];
  }
  if (!season.teams?.length || !seasonFinished(season,results,now)) return [];
  return standings(season,results,now).filter(row=>row.rank===1 && row.p>0).map(row=>row.id);
}

export function addSeasonTitles(totals,winners) {
  for (const id of winners) totals[id]=(totals[id]||0)+1;
  return totals;
}

export function nextOnlineSlot(now) {
  const midnight = Math.floor((now+SEOUL)/DAY)*DAY-SEOUL;
  const hour = Math.max(8,Math.floor((now-midnight)/HOUR)+1);
  return hour<=22 ? midnight+hour*HOUR : midnight+DAY+8*HOUR;
}

export function newOnlineSeason(number,now,firstKickoff=nextOnlineSlot(now),format=3) {
  return {
    id:'s'+number,number,format,engine:FORMATION_ENGINE_VERSION,seed:Math.floor(now),rolling:true,
    openedAt:Math.floor(now),firstKickoff,nextAt:firstKickoff,phase:'regular',
    published:0,founders:[],counts:{},fixtures:[],byMatch:{},byeSlots:[],regularEnd:0,
    pending:0,lastSavedMatch:'',roundFixtures:[],activeIds:[],seeds:[],playoff:0,champion:'',
    ...(format===3 ? {pairCounts:{},requiredPlayed:0} : {}),
    ...(format===3 && number>1 ? {gamesPerVenue:1} : {}),
  };
}

export function memberTime(member) {
  return member.at.toMillis();
}

export function regularGameResumeAt(season) {
  return season?.id==='s1' && season.firstKickoff===decemberOpening && season.phase==='regular' &&
    season.nextAt>=decemberPauseAt && season.nextAt<=decemberResumeAt ? decemberResumeAt : 0;
}

export function needsDecemberUpgrade(s){
  return !!regularGameResumeAt(s) && !s.closedAt && s.engine==='5' && s.published===2 &&
    (s.movementVersion!==2 || s.tableFormat!==2);
}

export function decemberUpgrade(s){
  if(!needsDecemberUpgrade(s))return null;
  const ids=s.scoreIds||[];
  if(s.pending!==0 || ids.length!==s.fixtures.length || new Set(ids).size!==ids.length)
    throw Error('확정된 오전 경기 기록을 확인해 주세요.');
  const regularGames={};
  for(const mid of ids){
    const f=s.byMatch[mid];
    if(!f || f.id!==mid || f.cancelled || f.playoff || f.kickoff>=decemberPauseAt)
      throw Error('오전 경기 대진과 확정 기록이 다릅니다.');
    for(const uid of [f.home,f.away])regularGames[uid]={p:(regularGames[uid]?.p||0)+1,lastMatch:mid};
  }
  return {nextAt:decemberResumeAt,tableFormat:2,movementVersion:2,regularGames};
}

export function regularSlot(season,members) {
  const nextAt=Math.max(season.nextAt,regularGameResumeAt(season));
  if (season.published) return nextAt;
  const times = Object.values(members).map(memberTime).sort((a,b)=>a-b);
  const lead=season.openingDrawAt ? season.firstKickoff-season.openingDrawAt : 0;
  return times.length<2 ? Infinity : Math.max(nextAt,nextOnlineSlot(times[1]+lead));
}

export function roundDrawTime(season,kickoff) {
  return !season.published && season.openingDrawAt ? kickoff-(season.firstKickoff-season.openingDrawAt) : kickoff;
}

export function seasonMembers(season,members) {
  if (season.seeds.length) return season.seeds;
  return Object.keys(members).filter(id=>!season.regularEnd || memberTime(members[id])<=season.regularEnd);
}

function canCompleteFounders(founders,available,counts) {
  let home = 0;
  let away = 0;
  let lateHome = 0;
  let lateAway = 0;
  let largest = 0;
  for (const id of available) {
    const [h,a] = counts[id];
    const missingHome = HOME_AWAY_LIMIT-h;
    const missingAway = HOME_AWAY_LIMIT-a;
    if (founders.includes(id)) {
      home += missingHome;
      away += missingAway;
      largest = Math.max(largest,missingHome+missingAway);
    } else {
      lateHome += missingHome;
      lateAway += missingAway;
    }
  }
  // Only same-club pairings are forbidden. Match as many required home and away places as possible.
  const pairs = Math.min(home,away,home+away-largest);
  return home-pairs<=lateAway && away-pairs<=lateHome;
}

function scheduleChange(season,fixtures,nextAt) {
  return {
    published:season.published+1,nextAt,
    fixtures:season.fixtures.concat(fixtures),roundFixtures:fixtures,
    activeIds:fixtures.flatMap(game=>[game.home,game.away]),
    byMatch:{...season.byMatch,...Object.fromEntries(fixtures.map(f=>[f.id,f]))},
    pending:season.pending+fixtures.length,
  };
}

export function planRegularRound(season,members) {
  if (season.format===3) return planOpponentRound(season,members);
  if (season.regularEnd) return null;
  const kickoff = regularSlot(season,members);
  if (!Number.isFinite(kickoff)) return null;
  const available = Object.keys(members).filter(id=>memberTime(members[id])<kickoff).sort();
  const founders = season.founders.length ? season.founders : available;
  const counts = Object.fromEntries(available.map(id=>[id,[...(season.counts[id] || [0,0])]]));
  const eligible = available.filter(id=>counts[id].some(n=>n<HOME_AWAY_LIMIT));
  const meetings = new Map();
  for (const fixture of season.fixtures) {
    const key = [fixture.home,fixture.away].sort().join('|');
    meetings.set(key,(meetings.get(key) || 0)+1);
  }
  const rests = new Map();
  for (const rest of season.byeSlots) rests.set(rest.id,(rests.get(rest.id)||0)+1);
  const played = id=>counts[id][0]+counts[id][1];
  const bonus = id=>20*(rests.get(id)||0)+Number(!founders.includes(id) && !played(id))*300;
  const round = season.published+1;
  let best = {score:-Infinity,pairs:[]};
  function search(remaining,pairs,score) {
    if (!remaining.length) {
      if (score>best.score && canCompleteFounders(founders,available,counts)) best={score,pairs:[...pairs]};
      return;
    }
    const [first,...others] = remaining;
    for (const opponent of others) {
      const repeats = meetings.get([first,opponent].sort().join('|')) || 0;
      const benefit = 10000+bonus(first)+bonus(opponent)-80*repeats**2;
      for (const [home,away] of [[first,opponent],[opponent,first]]) {
        if (counts[home][0]===HOME_AWAY_LIMIT || counts[away][1]===HOME_AWAY_LIMIT) continue;
        const balance = counts[away][0]-counts[away][1]-counts[home][0]+counts[home][1];
        counts[home][0]++;
        counts[away][1]++;
        pairs.push([home,away]);
        search(others.filter(id=>id!==opponent),pairs,score+benefit+balance);
        pairs.pop();
        counts[home][0]--;
        counts[away][1]--;
      }
    }
    search(others,pairs,score);
  }
  search(eligible,[],0);
  if (!best.pairs.length) return null;
  const fixtures = best.pairs.map(([home,away],index)=>{
    counts[home][0]++;
    counts[away][1]++;
    return {id:'r'+round+'m'+(index+1),round,kickoff,home,away};
  });
  const participants = new Set(best.pairs.flat());
  const byeSlots = eligible.filter(id=>!participants.has(id)).map(id=>({id,round,kickoff}));
  const complete = founders.every(id=>counts[id].every(n=>n===HOME_AWAY_LIMIT));
  return {
    ...scheduleChange(season,fixtures,nextOnlineSlot(kickoff)),founders,
    counts:Object.fromEntries(Object.entries(counts).filter(([,places])=>places.some(Boolean))),
    byeSlots:season.byeSlots.concat(byeSlots),regularEnd:complete ? kickoff+LIVE_MS : 0,
  };
}

export function previewRegularSchedule(season,members) {
  if (season.phase!=='regular' || season.closedAt || (!season.published && season.openingDrawAt)) return null;
  const next=planRegularRound(season,members);
  if (!next) return null;
  // Reuse the round planner without advancing the stored season or starting any matches.
  let projected={...season,...next};
  while (!projected.regularEnd) {
    if(cupDue(projected)){
      const cup=planRegularRound(projected,members);
      projected=cup?{...projected,...cup}:{...projected,cupStep:(projected.cupStep||0)+1,nextAt:nextOnlineSlot(projected.nextAt)};
      continue;
    }
    const round=planRegularRound(projected,members);
    if (!round) break;
    projected={...projected,...round};
  }
  return {
    next,
    fixtures:projected.fixtures.slice(season.fixtures.length),
    byeSlots:projected.byeSlots.slice(season.byeSlots.length),
  };
}

function planOpponentRound(season,members) {
  if(cupDue(season)){
    const step=season.cupStep||0,{games,level}=rounds(season)[step],kickoff=season.nextAt;
    const fixtures=games.filter(g=>!g.bye).map(({id,home,away})=>({id,home,away,round:season.published,kickoff,playoff:level,cup:true}));
    if(fixtures.some(f=>!f.home||!f.away))return null;
    return {...scheduleChange(season,fixtures,nextOnlineSlot(kickoff)),published:season.published,cupStep:step+1};
  }
  if (season.regularEnd) return null;
  const kickoff = regularSlot(season,members);
  if (!Number.isFinite(kickoff)) return null;
  const cutoff=roundDrawTime(season,kickoff);
  const available = Object.keys(members).filter(id=>memberTime(members[id])<cutoff).sort();
  const founders = season.founders.length ? season.founders : available;
  const founding = new Set(founders);
  const previousPairs = season.pairCounts;
  const gamesPerVenue=season.gamesPerVenue ?? HOME_AWAY_LIMIT;
  const timesPlayed = (home,away)=>previousPairs[home]?.[away] || 0;
  const counts = season.counts;
  const round = season.published+1;
  const slots = makeSeason(season.number,founders.map(id=>({id})),season.openedAt,kickoff).fixtures;
  const firstCycle = slots.filter(game=>timesPlayed(game.home,game.away)===0);
  const outstanding = firstCycle.length ? firstCycle : slots.filter(game=>timesPlayed(game.home,game.away)<gamesPerVenue);
  const coreRound = outstanding[0]?.round;
  const required = new Map(outstanding.filter(game=>game.round===coreRound).map(game=>[game.home,game.away]));
  const isRequired = (home,away)=>required.get(home)===away;
  const rests = new Map();
  for (const rest of season.byeSlots) rests.set(rest.id,(rests.get(rest.id)||0)+1);
  const debut = id=>!founding.has(id) && !counts[id];
  function preference(home,away) {
    if (timesPlayed(home,away)>=gamesPerVenue) return null;
    if (founding.has(home) && founding.has(away) && !isRequired(home,away)) return null;
    const [homeGames,homeTrips] = counts[home] || [0,0];
    const [awayGames,awayTrips] = counts[away] || [0,0];
    return 1000+10000*Number(isRequired(home,away))+
      100000*(Number(debut(home))+Number(debut(away)))-
      20*(timesPlayed(home,away)+timesPlayed(away,home))+
      (rests.get(home)||0)+(rests.get(away)||0)+homeTrips-homeGames+awayGames-awayTrips;
  }
  const options = new Map(available.map(home=>[home,new Map(available.filter(away=>home!==away)
    .map(away=>[away,preference(home,away)]).filter(([,score])=>score!==null))]));
  let best = {score:-Infinity,pairs:[]};
  function search(ids,pairs,score) {
    if (!ids.length) {
      if (score>best.score) best={score,pairs:[...pairs]};
      return;
    }
    const [first,...others]=ids;
    for (const rival of others) {
      for (const [home,away] of [[first,rival],[rival,first]]) {
        const value = options.get(home).get(away);
        if (value===undefined) continue;
        pairs.push([home,away]);
        search(others.filter(id=>id!==rival),pairs,score+value);
        pairs.pop();
      }
    }
    search(others,pairs,score);
  }
  search(available,[],0);
  if (!best.pairs.length) return null;
  const pairCounts = {...previousPairs};
  const totals = {...counts};
  let requiredPlayed = season.requiredPlayed;
  const fixtures = best.pairs.map(([home,away],index)=>{
    const [hosted,travelled] = totals[home] || [0,0];
    const [awayHosted,awayTravelled] = totals[away] || [0,0];
    totals[home]=[hosted+1,travelled];
    totals[away]=[awayHosted,awayTravelled+1];
    pairCounts[home]={...pairCounts[home],[away]:timesPlayed(home,away)+1};
    const required = founding.has(home) && founding.has(away);
    if (required) requiredPlayed++;
    return {id:'r'+round+'m'+(index+1),round,kickoff,home,away,required};
  });
  const playing = new Set(best.pairs.flat());
  const byeSlots = available.filter(id=>!playing.has(id)).map(id=>({id,round,kickoff}));
  const complete = requiredPlayed===gamesPerVenue*founders.length*(founders.length-1);
  return {
    ...scheduleChange(season,fixtures,nextOnlineSlot(kickoff)),founders,counts:totals,pairCounts,requiredPlayed,
    byeSlots:season.byeSlots.concat(byeSlots),regularEnd:complete ? kickoff+LIVE_MS : 0,
  };
}

const bracketOrder = {2:[1,2],4:[1,4,2,3],8:[1,8,4,5,2,7,3,6],16:[1,16,8,9,4,13,5,12,2,15,7,10,3,14,6,11]};

export const playoffField=(season,seeds=season.seeds)=>season.number>=15?seeds.slice(0,5):seeds;

export function bracketRounds(seeds,results) {
  const size = seeds.length<=2 ? 2 : seeds.length<=4 ? 4 : seeds.length<=8 ? 8 : 16;
  let entrants = bracketOrder[size].map(seed=>seeds[seed-1] || '');
  const rounds = [];
  for (let level=size;level>=2;level/=2) {
    const games = [];
    const winners = [];
    for (let index=0;index<entrants.length;index+=2) {
      const slot = index/2+1;
      const id = 'p'+level+'m'+slot;
      const known = entrants.slice(index,index+2).every(team=>team!==null);
      let [home,away] = entrants.slice(index,index+2);
      if (home && away && seeds.indexOf(home)>seeds.indexOf(away)) [home,away]=[away,home];
      const result = results[id];
      const winner = known ? home && away ? (result ? matchWinner(result) : null) : home || away : null;
      games.push({id,home,away,winner,bye:known && !!winner && (!home || !away)});
      winners.push(winner);
    }
    rounds.push({level,games});
    entrants=winners;
  }
  return rounds;
}

export function playoffResult(result,fixture) {
  if (!fixture.playoff || result.homeGoals!==result.awayGoals) return result;
  const random = randomFrom([fixture.id,fixture.kickoff,result.home,result.away,result.homeLineup.ids,result.awayLineup.ids].join('|'));
  const base = 2+Math.floor(random()*4);
  const kicks = random()<.5 ? [base+1,base] : [base,base+1];
  return {...result,kicks};
}

export function matchWinner(result) {
  const [home,away] = result.kicks || [result.homeGoals,result.awayGoals];
  return home===away ? null : home>away ? result.home : result.away;
}

export function phaseDue(season,now) {
  if (!season || season.closedAt || season.pending) return false;
  if (season.phase==='regular') return !!season.regularEnd && season.regularEnd<=now;
  return season.phase==='playoff' && season.roundFixtures[0].kickoff+LIVE_MS<=now;
}

export function advancePlayoff(season,teams,results,now) {
  if (!phaseDue(season,now)) return null;
  if (season.roundFixtures?.some(f=>broadcastStart(f,results[f.id])+LIVE_MS>now)) return null;
  if (season.fixtures.some(game=>!results[game.id])) return null;
  const seeds = season.seeds.length ? season.seeds : standings({...season,teams},results,now).map(team=>team.id);
  if (seeds.length<2) return null;
  if (season.playoff===2) {
    const champion = matchWinner(results.p2m1);
    return champion ? {phase:'finished',champion} : null;
  }
  const rounds = bracketRounds(playoffField(season,seeds),results);
  const next = season.playoff ? rounds.find(stage=>stage.level===season.playoff/2) : rounds[0];
  const kickoff = nextOnlineSlot(now);
  const fixtures = next.games.filter(game=>game.home && game.away).map(game=>({
    id:game.id,home:game.home,away:game.away,round:season.published+1,kickoff,playoff:next.level,
  }));
  if (!fixtures.length) return null;
  return {
    ...scheduleChange(season,fixtures,kickoff),phase:'playoff',seeds,playoff:next.level,...(season.circuit?{income:incomeMap({...season,seeds})}:{}),
  };
}
