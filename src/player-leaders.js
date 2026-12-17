import {matchState} from './game.js';
import {matchTimeline} from './match-time.js';
import {tacticalActions} from './tactical.js';

const passes=new Set(['pass','through','switch','cross','corner']);
const matchCredits=new WeakMap();
const teamOf=index=>Math.floor(index/11);

function assistsFromMoves(result,lineups) {
  const assists=new Map();
  const cardAt=index=>lineups[teamOf(index)][index%11];
  const {end,restart}=matchTimeline(result);
  let pass,previous=0;
  for (const action of tacticalActions(result,end)) {
    const {actor,target,kind,at}=action;
    if(restart && previous<restart && at>=restart)pass=undefined;
    previous=at;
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

export function contributions(result) {
  if (matchCredits.has(result)) return matchCredits.get(result);
  if(Array.isArray(result.stats)){
    const valid=result.stats.filter(row=>row && (row.side===0 || row.side===1) &&
      typeof row.playerId==='string' && ['goals','assists','saves'].includes(row.stat));
    matchCredits.set(result,valid);return valid;
  }
  const events=result.events || [];
  const lineups=[result.homeLineup?.ids || [],result.awayLineup?.ids || []];
  const assists=typeof result.moves==='string' && events.some(event=>event.kind==='goal') ? assistsFromMoves(result,lineups) : null;
  const credits=[];
  for (const {at,kind,side,playerId,assistId} of events) {
    if (!playerId || (side!==0 && side!==1)) continue;
    if (kind==='goal') {
      const direct=assists?.get(at);
      const assist=assists ? (direct?.side===side && direct.scorer===playerId ? direct.player : '') : assistId;
      credits.push({side,playerId,stat:'goals'});
      if (assist && assist!==playerId && lineups[side].includes(assist)) {
        credits.push({side,playerId:assist,stat:'assists'});
      }
    } else if (kind==='save' && lineups[1-side][0]===playerId) {
      // The saved event's side is the shooting team.
      credits.push({side:1-side,playerId,stat:'saves'});
    }
  }
  matchCredits.set(result,credits);
  return credits;
}

function rankings(rows,stat,limit) {
  const leaders=rows.filter(row=>row[stat]>0).sort((a,b)=>b[stat]-a[stat] ||
    a.clubId.localeCompare(b.clubId) || a.playerId.localeCompare(b.playerId)).slice(0,limit);
  return leaders.map(row=>({clubId:row.clubId,playerId:row.playerId,count:row[stat],
    rank:leaders.findIndex(leader=>leader[stat]===row[stat])+1}));
}

export function playerLeaders(season,results,now,limit=5) {
  const players=new Map();
  function add(clubId,playerId,stat) {
    const key=JSON.stringify([clubId,playerId]);
    if (!players.has(key)) players.set(key,{clubId,playerId,goals:0,assists:0,saves:0});
    players.get(key)[stat]++;
  }
  for (const fixture of season?.fixtures || []) {
    if(fixture.cup)continue;
    const result=results[fixture.id];
    if (matchState(fixture,result,now)!=='past') continue;
    for (const {side,playerId,stat} of contributions(result)) {
      add(side ? fixture.away : fixture.home,playerId,stat);
    }
  }
  const rows=[...players.values()];
  return {goals:rankings(rows,'goals',limit),assists:rankings(rows,'assists',limit),saves:rankings(rows,'saves',limit)};
}

export function seasonRatings(season,results,now){
  const teams=new Map(),players=new Map(),seen=new Set();
  for(const f of season?.fixtures||[]){
    const match=results?.[f.id],data=match?.ratings;
    if(matchState(f,match,now)!=='past' || seen.has(f.id) ||
       !data || data.ids?.length!==22 || data.scores?.length!==22 || data.positions?.length!==22)continue;
    seen.add(f.id);
    const credits=contributions(match);
    for(const id of [f.home,f.away])teams.set(id,(teams.get(id)||0)+1);
    for(let i=0;i<22;i++){
      if(data.loans?.includes(i))continue;
      const side=Number(i>=11),clubId=side?f.away:f.home,playerId=data.ids[i],key=JSON.stringify([clubId,playerId]);
      const position=data.positions[i],score=data.scores[i];
      if(!['GK','DF','MF','FW'].includes(position)||!Number.isInteger(score)||score<10||score>100||!playerId)continue;
      if(!players.has(key))players.set(key,{clubId,playerId,appearances:0,points:0,mvp:0,goals:0,assists:0,saves:0,roles:{}});
      const row=players.get(key);
      const role=row.roles[position]??={count:0,last:0,sum:0};
      role.count++;role.last=Math.max(role.last,f.kickoff);role.sum+=score;
      row.appearances++;row.points+=score;
      if(data.mvp===i)row.mvp++;
      for(const c of credits)if(c.side===side && c.playerId===playerId)row[c.stat]++;
    }
  }
  const rows=Array.from(players.values(),({roles,...row})=>{
    const games=teams.get(row.clubId),minimum=Math.max(3,Math.ceil(games*.3));
    const [position,role]=Object.entries(roles).sort(([,a],[,b])=>b.count-a.count || b.last-a.last)[0];
    return {...row,position,rolePoints:role.sum,average:row.points/10/row.appearances,
      eligible:row.appearances>=minimum || games<3,provisional:games<3,minimum};
  }).sort((a,b)=>Number(b.eligible)-Number(a.eligible)||b.average-a.average||b.appearances-a.appearances||
    b.mvp-a.mvp||b.rolePoints-a.rolePoints||a.clubId.localeCompare(b.clubId)||a.playerId.localeCompare(b.playerId));
  let rank=0;
  for(const [i,row] of rows.entries()){
    if(!i||row.points*rows[i-1].appearances!==rows[i-1].points*row.appearances)rank=i+1;
    row.rank=row.eligible?rank:null;
  }
  return rows;
}
