import {MATCH_SECONDS,matchState} from './game.js';
import {tacticalActions} from './tactical.js';

const passes=new Set(['pass','through','switch','cross','corner']);
const goalCredits=new WeakMap();
const teamOf=index=>Math.floor(index/11);

function assistsFromMoves(result,lineups) {
  const assists=new Map();
  const cardAt=index=>lineups[teamOf(index)][index%11];
  let pass;
  for (const action of tacticalActions(result,MATCH_SECONDS)) {
    const {actor,target,kind,at}=action;
    if (passes.has(kind) && actor!==target && teamOf(actor)===teamOf(target)) {
      pass={actor,target};
    } else if (kind!=='carry' || pass?.target!==actor || actor!==target) {
      if (kind==='goal' && pass?.target===actor) {
        assists.set(at,{side:teamOf(actor),scorer:cardAt(actor),player:cardAt(pass.actor)});
      }
      pass=undefined;
    }
  }
  return assists;
}

function contributions(result) {
  if (goalCredits.has(result)) return goalCredits.get(result);
  const events=(result.events || []).filter(event=>event.kind==='goal' && event.playerId && (event.side===0 || event.side===1));
  const lineups=[result.homeLineup?.ids || [],result.awayLineup?.ids || []];
  const assists=events.length && typeof result.moves==='string' ? assistsFromMoves(result,lineups) : null;
  const credits=[];
  for (const {at,side,playerId,assistId} of events) {
    const direct=assists?.get(at);
    const assist=assists ? (direct?.side===side && direct.scorer===playerId ? direct.player : '') : assistId;
    credits.push({side,scorer:playerId,assist:assist!==playerId && lineups[side].includes(assist) ? assist : ''});
  }
  goalCredits.set(result,credits);
  return credits;
}

function firstFive(rows,stat) {
  const leaders=rows.filter(row=>row[stat]>0).sort((a,b)=>b[stat]-a[stat] ||
    a.clubId.localeCompare(b.clubId) || a.playerId.localeCompare(b.playerId)).slice(0,5);
  return leaders.map(row=>({clubId:row.clubId,playerId:row.playerId,count:row[stat],
    rank:leaders.findIndex(leader=>leader[stat]===row[stat])+1}));
}

export function playerLeaders(season,results,now) {
  const players=new Map();
  function add(clubId,playerId,stat) {
    const key=JSON.stringify([clubId,playerId]);
    if (!players.has(key)) players.set(key,{clubId,playerId,goals:0,assists:0});
    players.get(key)[stat]++;
  }
  for (const fixture of season?.fixtures || []) {
    const result=results[fixture.id];
    if (matchState(fixture,result,now)!=='past') continue;
    for (const {side,scorer,assist} of contributions(result)) {
      const clubId=side ? fixture.away : fixture.home;
      add(clubId,scorer,'goals');
      if (assist) add(clubId,assist,'assists');
    }
  }
  const rows=[...players.values()];
  return {goals:firstFive(rows,'goals'),assists:firstFive(rows,'assists')};
}
