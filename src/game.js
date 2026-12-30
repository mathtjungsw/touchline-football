import {simulateTactical} from './tactical.js';
import {ratingSummary} from './match-metrics.js';
import {MENTALITIES,PASS_STYLES,validInstructions} from './coaching.js';
import {FORMATIONS,lineupSlots,slots,validLayout} from './formation.js';
import {PRESETS,gridSlot,gridRoles,upgradeGrid} from './grid.js';
import {person,duplicateSlots,uniqueCards} from './player-identity.js';
import {bestAssignments,positionFit,positionScore} from './player-positions.js';
import {LIVE_MS,MATCH_SECONDS,timedKickoff} from './match-time.js';
export {FORMATIONS,slots};
export {LIVE_MS,MATCH_SECONDS};

export const LEGACY_ENGINE_VERSION = '1';
export const TACTICAL_ENGINE_VERSION = '2';
export const COACHING_ENGINE_VERSION = '3';
export const POSITION_ENGINE_VERSION = '5';
export const FORMATION_ENGINE_VERSION = '4';
export const ENGINE_VERSION = POSITION_ENGINE_VERSION;
export const expandedEngine = version => version===FORMATION_ENGINE_VERSION || version===POSITION_ENGINE_VERSION;
export const POSITIONS = ['GK', 'DF', 'MF', 'FW'];
export const POSITION_NAMES = {GK:'골키퍼', DF:'수비수', MF:'미드필더', FW:'공격수'};
export const ODDS = [['SS',0.05],['S',2],['A',12],['B',36],['C',49.95]];
export const LEGACY_ODDS = [['S',3],['A',12],['B',35],['C',50]];
export const MILESTONES = [4,8,12];
export const EXCHANGES_PER_POSITION = 8;
export const STARTER_COUNTS = {GK:2, DF:5, MF:5, FW:3};

export function createStarter(cards) {
  const names = {
    GK:['Tomasz Kuszczak','Shay Given'],
    DF:["John O'Shea",'Chris Smalling','David Luiz','Emmanuel Eboué','Rafael'],
    MF:['Antonio Valencia','Anderson','Tomáš Rosický','Joe Cole','Sandro'],
    FW:['Daniel Sturridge','Nicklas Bendtner','Demba Ba']
  };
  return POSITIONS.flatMap(pos => names[pos].map(name => {
    const player = cards.find(p => p.name === name && p.tier === 'C' && p.position === pos);
    if (!player) throw new Error('시작 선수 자료가 없습니다. ' + name);
    return player.id;
  }));
}

export function defaultLineup(ids, cards, formation = '4-4-2', tactic = '균형') {
  ids=uniqueCards(ids,cards);
  const byPosition = Object.fromEntries(POSITIONS.map(pos => [pos,ids.filter(id => cards.get(id)?.position === pos)]));
  const picks = slots(formation).map(slot => byPosition[slot.pos].shift());
  return {formation,tactic,ids:picks};
}

export function validateLineup(lineup, owned, cards) {
  return !!lineup && Object.hasOwn(FORMATIONS,lineup.formation) && Object.hasOwn(PASS_STYLES,lineup.tactic) &&
    (!Object.hasOwn(lineup,'mentality') || Object.hasOwn(MENTALITIES,lineup.mentality)) &&
    validLayout(lineup) && validInstructions(lineup) &&
    Array.isArray(lineup.ids) && lineup.ids.length === 11 && new Set(lineup.ids).size === 11 && !duplicateSlots(lineup.ids,cards).length &&
    lineup.ids.every(id => owned.includes(id) && cards.has(id)) && cards.get(lineup.ids[0]).position === 'GK' &&
    lineup.ids.slice(1).every(id => cards.get(id).position !== 'GK');
}

export function swapStarters(lineup, first, second, cards) {
  const ids = [...lineup.ids];
  if (first===second || !ids[first] || !ids[second] ||
      (cards.get(ids[first])?.position==='GK')!==(cards.get(ids[second])?.position==='GK')) return null;
  [ids[first],ids[second]]=[ids[second],ids[first]];
  return {...lineup,ids};
}

export function autoLineup(lineup, owned, cards, locked = new Set()) {
  const formationSlots = lineupSlots(lineup);
  const candidates = [...new Set(owned)].filter(id=>cards.has(id));
  if(duplicateSlots(candidates,cards).length)return detailedAutoLineup(lineup,candidates,cards,locked);
  const scoreOrder = (a,b)=>cards.get(b).overall-cards.get(a).overall || a.localeCompare(b);
  const ids = formationSlots.map((slot,index)=>{
    const id=lineup.ids[index];
    return locked.has(id) && candidates.includes(id) && (cards.get(id).position==='GK')===(slot.pos==='GK') ? id : null;
  });
  const used = new Set(ids.filter(Boolean));
  for (const position of POSITIONS) {
    const places = formationSlots.flatMap((slot,index)=>slot.pos===position && !ids[index] ? [index] : []);
    const current = new Set(places.map(index=>lineup.ids[index]));
    const picks = candidates.filter(id=>!used.has(id) && cards.get(id).position===position).sort((a,b)=>
      cards.get(b).overall-cards.get(a).overall || Number(current.has(b))-Number(current.has(a)) || a.localeCompare(b)
    ).slice(0,places.length);
    const selected = new Set(picks);
    for (const index of places) {
      const previous = lineup.ids[index];
      if (selected.delete(previous)) ids[index]=previous;
    }
    const open = [...selected];
    for (const index of places) {
      ids[index] ||= open.shift() || null;
      if (ids[index]) used.add(ids[index]);
    }
  }
  const reserves = candidates.filter(id=>!used.has(id) && cards.get(id).position!=='GK').sort(scoreOrder);
  return {...lineup,ids:ids.map((id,index)=>id || (index ? reserves.shift() || null : null))};
}

export function detailedAutoLineup(lineup,owned,cards,locked=new Set()) {
  const slots=lineupSlots(lineup);
  const lookup=cards;
  cards=new Map([...new Set(owned)].map(id=>[id,lookup.get(id)]).filter(([,card])=>card));
  const pool=[...cards.keys()].sort();
  const ids=slots.map((slot,index)=>{
    const id=lineup.ids[index];
    return locked.has(id) && pool.includes(id) && (cards.get(id).position==='GK')===(slot.pos==='GK') ? id : null;
  });
  const kept=new Map();
  ids.forEach((id,i)=>{
    if(!id)return;
    const key=person(cards.get(id))??id,prev=kept.get(key);
    if(prev!==undefined){
      if(positionScore(cards.get(id),slots[i])>positionScore(cards.get(ids[prev]),slots[prev]))ids[prev]=null;
      else {ids[i]=null;return;}
    }
    kept.set(key,i);
  });
  const free=slots.flatMap((slot,index)=>ids[index] ? [] : [index]);
  if(!free.length)return {...lineup,ids};
  const groups=new Map();
  for(const id of pool){
    const key=person(cards.get(id))??id;
    if(kept.has(key))continue;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(id);
  }
  const candidates=[...groups.values(),...free.map(()=>[])];
  function score(index,id){
    const card=cards.get(id), slot=slots[index];
    if ((slot.pos==='GK')!==(card.position==='GK')) return -4e6;
    const fit=positionFit(card,slot);
    // Across the full lineup the primary-position preference can offset up to one point.
    if(card.positions)return Math.round(card.overall*fit.factor*100)*100+Number(lineup.ids[index]===id)*5+Number(fit.factor===1);
    const primaryBonus=fit.label==='주 포지션' ? Math.floor(1200/free.length) : 0;
    return Number(fit.suitable)*2e6 + Math.round(card.overall*fit.factor*100)*12 + primaryBonus + Number(lineup.ids[index]===id);
  }
  const choices=free.map(index=>candidates.map(group=>{
    let id=null,value=-2e6;
    for(const candidate of group){
      const next=score(index,candidate);
      if(next>value){id=candidate;value=next;}
    }
    return {id,value};
  }));
  const weights=choices.map(row=>row.map(x=>x.value));
  bestAssignments(weights).forEach((column,row)=>{
    const id=choices[row][column].id;
    ids[free[row]]=weights[row][column]>-2e6?id:null;
  });
  return {...lineup,ids};
}

// Reposition just the starting eleven, including empty slots. Never recruit a substitute here.
export function resetShape(lineup,formation,cards,locked=new Set()){
  const cells=[...PRESETS[formation]];
  const old=upgradeGrid(lineup,FORMATIONS[lineup.formation]);
  const weights=cells.slice(1).map((cell,j)=>old.cells.slice(1).map((from,i)=>{
    const id=lineup.ids[i+1],card=id&&cards.get(id);
    const distance=Math.abs(cell%9-from%9)+Math.abs(Math.floor(cell/9)-Math.floor(from/9));
    const score=card?Math.round(card.overall*positionFit(card,gridSlot(cell)).factor*100):0;
    return (locked.has(id)?(cell===from?1e11:-distance*1e8):0)+score*10000-distance*32-Number(i!==j);
  }));
  const order=[0,...bestAssignments(weights).map(i=>i+1)];
  const next={...lineup,grid:3,formation,cells,ids:order.map(i=>lineup.ids[i])};
  if(lineup.roles)next.roles=order.map((i,j)=>gridRoles(cells[j]).includes(lineup.roles[i])?lineup.roles[i]:'기본');
  return next;
}

export function editFormation(lineup, formation, owned, cards) {
  const next = defaultLineup([...new Set([...lineup.ids,...owned])],cards,formation,lineup.tactic);
  const used = new Set(next.ids.filter(Boolean));
  const spare = uniqueCards([...used,...owned],cards).filter(id => !used.has(id) && cards.get(id).position !== 'GK');
  const {cells,grid,roles,...settings}=lineup;
  return {...settings,formation,ids:next.ids.map(id => id || spare.shift())};
}

const drawPools=new WeakMap();
export function packFor(cards, random = Math.random, position = '', odds = ODDS) {
  if(!drawPools.has(cards)){
    const groups=new Map();
    for(const card of cards){
      for(const key of [card.tier,card.position+card.tier]){
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(card.id);
      }
    }
    drawPools.set(cards,groups);
  }
  const groups=drawPools.get(cards);
  return Array.from({length:3}, () => {
    const roll = random();
    let cutoff = 0;
    const [tier] = odds.find(([,chance]) => (cutoff += Math.round(chance*100))/10000 > roll);
    const pool = groups.get(position+tier);
    if (!pool?.length) throw new Error('이 포지션의 카드가 없습니다.');
    return pool[Math.floor(random()*pool.length)];
  });
}

export function unpackCards(owned,cards){
  const prior=new Set(owned);
  const fresh=cards.map(id=>{
    if(prior.has(id))return false;
    prior.add(id);
    return true;
  });
  return {owned:[...prior],fresh,duplicates:fresh.filter(n=>!n).length};
}

export function applyPack(owned, cards) {
  const next=unpackCards(owned,cards);
  return {owned:next.owned,duplicates:next.duplicates};
}

const DAY = 86_400_000;
const HOUR = 3_600_000;
const SEOUL = 9 * HOUR;
export const ONLINE_ROUNDS = 14;
function openingAfter(now) {
  const localMidnight = Math.floor((now + SEOUL) / DAY) * DAY - SEOUL;
  const firstEvening = localMidnight + 19 * HOUR;
  return firstEvening > now ? firstEvening : firstEvening + DAY;
}

export function nextMatchSlot(now) {
  const first = openingAfter(now);
  const today = first-DAY;
  for (const hour of [1,2,3]) {
    const candidate = today+hour*HOUR;
    if (candidate>now) return candidate;
  }
  return first;
}

export function roundKickoff(first,index) {
  const seoulHour = Math.floor((first+SEOUL)/HOUR)%24;
  const withinEvening = index+seoulHour-19;
  return first+index*HOUR+Math.floor(withinEvening/4)*20*HOUR;
}

export function planOnlineRound(season,members) {
  const round = season.published+1;
  const kickoff = roundKickoff(season.firstKickoff,round-1);
  const eligible = Object.keys(members).filter(id=>members[id].at.toMillis()<kickoff).sort();
  if (eligible.length<2) return null;
  if (eligible.length===8 && eligible.every(id=>members[id].at.toMillis()<season.firstKickoff)) {
    const fixed = makeSeason(season.number,eligible.map(id=>({id})),season.openedAt,season.firstKickoff);
    return {fixtures:fixed.fixtures.filter(game=>game.round===round).map(game=>({...game,kickoff})),rest:''};
  }
  const meetings = new Map(), rests = new Map(), played = new Map(), homeCount = new Map();
  for (const game of season.fixtures) {
    const pair = game.home+'|'+game.away;
    meetings.set(pair,(meetings.get(pair)||0)+1);
    homeCount.set(game.home,(homeCount.get(game.home)||0)+1);
    for (const id of [game.home,game.away]) played.set(id,(played.get(id)||0)+1);
  }
  for (const id of season.rests) if (id) rests.set(id,(rests.get(id)||0)+1);
  const pairCost = (home,away) => {
    const direct = meetings.get(home+'|'+away)||0;
    const reverse = meetings.get(away+'|'+home)||0;
    const immediate = season.fixtures.some(f=>f.round===round-1 &&
      ((f.home===home && f.away===away) || (f.home===away && f.away===home)));
    const house = id=>2*(homeCount.get(id)||0)-(played.get(id)||0);
    return (direct+reverse)**2*100+direct*20+(immediate?10:0)+house(home)-house(away);
  };
  function bestPairs(ids) {
    if (!ids.length) return {cost:0,pairs:[]};
    const [first,...others]=ids;
    let best;
    for (const rival of others) {
      const keep = pairCost(first,rival)<=pairCost(rival,first);
      const pair = keep ? [first,rival] : [rival,first];
      const next = bestPairs(others.filter(id=>id!==rival));
      const cost = pairCost(...pair)+next.cost;
      if (!best || cost<best.cost) best={cost,pairs:[pair,...next.pairs]};
    }
    return best;
  }
  let rest = '';
  if (eligible.length%2) {
    const earlier = round>1 ? roundKickoff(season.firstKickoff,round-2) : Infinity;
    const returning = eligible.filter(id=>members[id].at.toMillis()<earlier);
    const pool = returning.length ? returning : eligible;
    rest = [...pool].sort((a,b)=>
      Number(a===season.rests.at(-1))-Number(b===season.rests.at(-1)) ||
      (rests.get(a)||0)-(rests.get(b)||0) ||
      (played.get(b)||0)-(played.get(a)||0) || a.localeCompare(b))[0];
  }
  const pairs = bestPairs(eligible.filter(id=>id!==rest)).pairs;
  const fixtures = pairs.map(([home,away],i)=>({id:'r'+round+'m'+(i+1),round,kickoff,home,away}));
  return {fixtures,rest};
}

export function makeSeason(number, teams, now, firstKickoff = openingAfter(now)) {
  const fixed = [...teams.map(team => team.id)];
  if (fixed.length < 2 || fixed.length > 10 || new Set(fixed).size !== fixed.length) {
    throw new Error('시즌에는 서로 다른 구단이 2~10개 필요합니다.');
  }
  if (fixed.length % 2) fixed.push(null);
  const rotation = [...fixed];
  const rounds = [];
  for (let round=0;round<rotation.length-1;round++) {
    const pairs = [];
    for (let i=0;i<rotation.length/2;i++) {
      const a = rotation[i], b = rotation[rotation.length-1-i];
      if (a && b) pairs.push((round+i)%2===0 ? [a,b] : [b,a]);
    }
    rounds.push(pairs);
    rotation.splice(1,0,rotation.pop());
  }
  const legs = [...rounds,...rounds.map(pairs => pairs.map(([a,b]) => [b,a]))];
  const id = 's' + number;
  const seed = Math.floor(now);
  const fixtures = legs.flatMap((pairs,i) => pairs.map(([home,away],j) => ({
    id:'r'+(i+1)+'m'+(j+1), round:i+1, home, away,
    kickoff:firstKickoff + Math.floor(i/4)*DAY + (i%4)*HOUR,
  })));
  return {id,number,seed,engine:ENGINE_VERSION,teams,fixtures,rounds:legs.length};
}

export function matchState(fixture, result, now) {
  if (fixture.cancelled) return 'cancelled';
  if (now < fixture.kickoff) return 'scheduled';
  if (!result) return 'pending';
  return now < broadcastStart(fixture,result) + LIVE_MS ? 'live' : 'past';
}

export const broadcastStart=(fixture,result)=>Math.max(fixture.kickoff,result?.broadcastAt||0);

export function liveSeconds(kickoff, now, end=MATCH_SECONDS) {
  return Math.max(0,Math.min(end,(now-kickoff)*end/LIVE_MS));
}

export function visibleResults(season, results, now) {
  return season.fixtures.flatMap(f => matchState(f,results[f.id],now) === 'past' ? [{...results[f.id],fixture:f}] : []);
}

export function seasonFinished(season, results, now) {
  if (season.closedAt) return true;
  if (season.format>=2) return season.phase==='finished';
  return (!season.rolling || season.published===season.rounds) &&
    season.fixtures.every(f => matchState(f,results[f.id],now) === 'past');
}

export function standings(season, results, now) {
  const rows = season.teams.map(team => ({...team,p:0,w:0,d:0,l:0,gf:0,ga:0,gd:0,pts:0,miniPoints:0,miniGD:0}));
  const byId = new Map(rows.map(row => [row.id,row]));
  const matches = visibleResults(season,results,now).filter(({fixture})=>!fixture.playoff);
  for (const {fixture, homeGoals, awayGoals} of matches) {
    record(byId.get(fixture.home),homeGoals,awayGoals);
    record(byId.get(fixture.away),awayGoals,homeGoals);
  }
  const primary = row => [row.pts,row.gd,row.gf].join('/');
  for (const {fixture,homeGoals,awayGoals} of matches) {
    const home = byId.get(fixture.home), away = byId.get(fixture.away);
    if (primary(home) === primary(away)) {
      home.miniPoints += points(homeGoals,awayGoals);
      away.miniPoints += points(awayGoals,homeGoals);
      home.miniGD += homeGoals-awayGoals;
      away.miniGD += awayGoals-homeGoals;
    }
  }
  const order = (a,b) => (season.format>=2 ? Number(b.p>0)-Number(a.p>0) : 0) ||
    b.pts-a.pts || b.gd-a.gd || b.gf-a.gf || b.miniPoints-a.miniPoints || b.miniGD-a.miniGD;
  rows.sort((a,b) => order(a,b) || (season.format>=2 ? (a.joinedAt || 0)-(b.joinedAt || 0) : 0) || a.id.localeCompare(b.id));
  rows.forEach((row,i) => { row.rank = i && order(row,rows[i-1])===0 ? rows[i-1].rank : i+1; });
  return rows;
}

const points = (goals,allowed) => goals > allowed ? 3 : goals === allowed ? 1 : 0;
function record(table,goals,allowed) {
  table.p++;
  table.gf += goals;
  table.ga += allowed;
  table.gd = table.gf-table.ga;
  table[goals > allowed ? 'w' : goals === allowed ? 'd' : 'l']++;
  table.pts += points(goals,allowed);
}

export function latestLineup(history, cutoff, fallback) {
  let latest;
  for (const entry of history) {
    if (entry.at < cutoff && (!latest || entry.at >= latest.at)) latest = entry;
  }
  return latest?.lineup || fallback;
}

export function carriedLineup(season,uid,cutoff=Infinity) {
  const entry=season?.carriedLineups?.[uid];
  return entry && entry.at<cutoff && season.lineupEffectiveAt<=cutoff ? entry : undefined;
}

export function lineupPolicy(season,kickoff) {
  return Number.isFinite(season.lineupEffectiveAt) && season.lineupEffectiveAt<=kickoff ? {lineupPolicy:2} : {};
}

export function fixtureEngine(season,kickoff) {
  const activation=season.engineEffectiveAt;
  const cutoff=activation ? activation.seconds*1000+activation.nanoseconds/1_000_000 : -Infinity;
  return kickoff<cutoff ? season.previousEngine : season.engine;
}

export function randomFrom(seed) {
  let value = 2166136261;
  for (const char of String(seed)) value = Math.imul(value ^ char.charCodeAt(0),16777619);
  return () => {
    value = (value + 0x6D2B79F5)|0;
    let r = Math.imul(value^(value>>>15),value|1);
    r ^= r + Math.imul(r^(r>>>7),r|61);
    return ((r^(r>>>14))>>>0)/4294967296;
  };
}

const clamp = (v,min,max) => Math.max(min,Math.min(max,v));
function rate(player, ...keys) {
  return keys.reduce((sum,key) => sum + player.attributes[key],0)/keys.length;
}

function unit(lineup,cards) {
  const positions = slots(lineup.formation);
  const players = lineup.ids.map((id,i) => {
    const {pos,x,y} = positions[i];
    const player = cards.get(id);
    const factor = player.position === pos ? 1 : .74;
    return {player,id,pos,x,y,factor};
  });
  const mids = players.filter(p => p.pos === 'MF');
  const defense = players.filter(p => p.pos === 'DF');
  const forwards = players.filter(p => p.pos === 'FW');
  const mean = (group, ...keys) => group.reduce((sum,p) => sum+rate(p.player,...keys)*p.factor,0)/group.length;
  return {
    players,mids,forwards,tactic:lineup.tactic,
    links:mean(mids,'passing','vision','decisions','ballControl'),
    work:mean(mids,'workRate','stamina','positioning'),
    defense:mean(defense,'tackling','positioning','decisions'),
    speed:mean(forwards,'acceleration','speed'),
    keeper:rate(players[0].player,'reflexes','handling','oneOnOne','positioning')
  };
}

// The first official kickoff after the Korean card update. Practice uses a synthetic clock.
export const KOREA_RATINGS_AT=Date.parse('2026-12-15T08:00:00+09:00');
export function fixtureCards(cards,kickoff){
  if(!(kickoff<Date.parse('2026-12-30T16:00:00+09:00')))return cards;
  return {has:id=>cards.has(id),get(id){
    const current=cards.get(id);
    const before=current?.ssBefore||current?.gradeBefore;
    const card=before?{...current,...before}:current;
    return kickoff<KOREA_RATINGS_AT&&card?.previousRatings?{...card,...card.previousRatings}:card;
  }};
}

export function simulateMatch(season,fixture,homeLineup,awayLineup,cards,growth,enhancements) {
  if(!season.practicePair)cards=fixtureCards(cards,fixture.kickoff);
  if(season.cardChangeAt && fixture.kickoff<season.cardChangeAt){
    const source=cards;
    cards={get(id){
      const card=source.get(id);
      return card?.legacyTier ? {...card,tier:card.legacyTier,scouting:{...card.scouting,trait:card.legacyTrait}} : card;
    }};
  }
  const engine=fixtureEngine(season,fixture.kickoff);
  if (![LEGACY_ENGINE_VERSION,TACTICAL_ENGINE_VERSION,COACHING_ENGINE_VERSION,FORMATION_ENGINE_VERSION,ENGINE_VERSION].includes(engine)) throw new Error('이 경기의 엔진 버전을 열 수 없습니다.');
  const seed=season.practicePair && season.id==='practice-sandbox'
    ? [season.seed,season.id,fixture.id] : [season.seed,season.id,fixture.id,homeLineup.ids,awayLineup.ids];
  if ([LEGACY_ENGINE_VERSION,TACTICAL_ENGINE_VERSION].includes(engine)) seed.push(homeLineup.tactic,awayLineup.tactic);
  const rand=randomFrom(seed.join('|'));
  if (engine!==LEGACY_ENGINE_VERSION) {
    const lineups=[homeLineup,awayLineup];
    const positions=lineups.map(lineup=>expandedEngine(engine) ? lineupSlots(lineup) : slots(lineup.formation));
    const timing=engine===ENGINE_VERSION && timedKickoff(season.matchTimingAt,fixture.kickoff) ? randomFrom(seed.join('|')+'|stoppage') : null;
    const stoppage=timing?[1+Math.floor(timing()*3),2+Math.floor(timing()*4)]:undefined;
    const mode=season.formMode&&!fixture.playoff&&!fixture.cup&&engine==='5'?season.formMode:0;
    const form=mode?{mode,revision:season.formRevision,overalls:season.formOveralls,key:['form1',season.id,fixture.id,fixture.kickoff].join('|'),roll:key=>randomFrom(key)()}:null;
    const match=simulateTactical(fixture,lineups,positions,cards,rand,engine,growth,enhancements,season.movementVersion,stoppage,season.tacticalVersion,season.balanceVersion,season.positionVersion,form);
    if(form)match.formVersion=season.formRevision===3?3:mode>=4?2:1;
    if(match.tacticalVersion===2)match.ratings=ratingSummary(match);
    return match;
  }
  const teams = [unit(homeLineup,cards),unit(awayLineup,cards)];
  const counts = [0,0];
  const possession = [0,0];
  const shots = [0,0];
  const events = [];
  const moves = [];
  const total = 33;
  for (let i=0;i<total;i++) {
    const edge = (teams[0].links-teams[1].links)*.022 + (teams[0].work-teams[1].work)*.011;
    const possessionBias = teams[0].tactic === '점유' ? .037 : teams[0].tactic === '역습' ? -.027 : 0;
    const otherBias = teams[1].tactic === '점유' ? .046 : teams[1].tactic === '역습' ? -.025 : 0;
    const side = rand() < clamp(.518 + edge + possessionBias-otherBias,.25,.75) ? 0 : 1;
    const own = teams[side], other = teams[1-side];
    const support = own.mids[Math.floor(rand()*own.mids.length)];
    const pool = [...own.forwards,...(rand() < .34 ? [support] : [])];
    const attacker = pool[Math.floor(rand()*pool.length)];
    const start = Math.floor(i*MATCH_SECONDS/total);
    const end = Math.floor((i+1)*MATCH_SECONDS/total);
    const quick = own.tactic === '역습';
    const shotChance = .34 + (own.links-other.defense)*.02 + (quick ? (own.speed-11)*.02 : 0);
    const finish = rate(attacker.player,'finishing','composure','positioning') * attacker.factor;
    const chance = clamp(.22+(finish-other.keeper)*.018+(rate(support.player,'vision','passing')-12)*.006,.08,.42);
    const farSide = rand() < .5 ? -1 : 1;
    const lane = Math.round(50 + 22*farSide + rand()*14 - 7);
    let kind = 'build';
    if (rand() < clamp(shotChance,.19,.62)) {
      shots[side]++;
      const outcome = rand();
      kind = outcome < chance ? 'goal' : outcome < chance + .42 ? 'save' : 'shot';
      if (kind === 'goal') counts[side]++;
      events.push({at:end-13,kind,side,playerId:kind==='save' ? other.players[0].id : attacker.id,assistId:kind==='save' ? attacker.id : support.id});
    }
    possession[side] += end-start;
    moves.push({start,end,side,lane,kind,quick});
  }
  if (!events.length) events.push({at:MATCH_SECONDS-60,kind:'build',side:moves.at(-1).side,playerId:'',assistId:''});
  return {
    home:fixture.home,away:fixture.away,kickoff:fixture.kickoff,homeLineup,awayLineup,engine,
    homeGoals:counts[0],awayGoals:counts[1],shots,homePossession:Math.round(possession[0]*100/MATCH_SECONDS),events,moves
  };
}

export function scoreAt(result, second) {
  const goals = [0,0];
  for (const event of result.events) {
    if (event.at > second) break;
    if (event.kind === 'goal') goals[event.side]++;
  }
  return goals;
}

export function ballAt(result, second) {
  const moves = result.moves;
  const phase = moves.findIndex(move => second < move.end);
  const i = phase < 0 ? moves.length-1 : phase;
  const current = moves[i];
  const progress = clamp((second-current.start)/(current.end-current.start),0,1);
  const direction = current.side === 0 ? 1 : -1;
  const lane = current.lane/100;
  const finish = current.kind==='goal' ? .978 : current.kind==='save' ? .902 : current.kind==='shot' ? .962 : .67;
  const linger = 1-13/(current.end-current.start);
  const points = current.quick ? [[0,.22,.51],[.42,.55,lane],[.66,.76,lane],[linger,finish,.51],[1,finish,.51]] :
    [[0,.27,.51],[.24,.39,lane],[.46,.52,1-lane],[.68,.72,lane],[linger,finish,.5],[1,finish,.5]];
  const previous = moves[i-1];
  if (previous) {
    const priorDir = previous.side === 0 ? 1 : -1;
    const priorEnd = previous.kind==='goal' ? .978 : previous.kind==='save' ? .902 : previous.kind==='shot' ? .962 : .67;
    points[0][1] = priorDir===direction ? priorEnd : 1-priorEnd;
  }
  const upper = points.findIndex(point => point[0] >= progress);
  const end = points[Math.max(1,upper)], begin = points[Math.max(1,upper)-1];
  const t = (progress-begin[0])/(end[0]-begin[0]);
  const x = begin[1]+(end[1]-begin[1])*t;
  const y = begin[2]+(end[2]-begin[2])*t;
  return {x:direction===1 ? x : 1-x,y,side:current.side};
}
