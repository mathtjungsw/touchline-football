import {COACHING_ENGINE_VERSION,expandedEngine,MATCH_SECONDS,slots,TACTICAL_ENGINE_VERSION} from './game.js';
import {lineupSlots} from './formation.js';
import {tacticalScene} from './tactical.js';

const mix = (a,b,t)=>a+(b-a)*t;
const clamp = (value,low,high)=>Math.min(high,Math.max(low,value));
const halfway = (a,b,t)=>a.map((value,index)=>mix(value,b[index],t));

export function buildScene(result,cards=new Map()) {
  const teams = [result.homeLineup,result.awayLineup];
  const formations = teams.map(lineup=>expandedEngine(result.engine) ? lineupSlots(lineup) : slots(lineup.formation));
  if (expandedEngine(result.engine) || [TACTICAL_ENGINE_VERSION,COACHING_ENGINE_VERSION].includes(result.engine)) return tacticalScene(result,formations,cards);
  const frames = [];
  const calls = [];
  const player = (side,index)=>side*11+index;
  const indexOf = (side,id)=>teams[side].ids.indexOf(id);
  const say = (at,kind,actor)=>calls.push({at,kind,actor});
  const facing = (side,x)=>side ? 1-x : x;
  const foot = (side,location)=>[clamp(location[0]+(side ? -.016 : .016),.014,.986),location[1]+.013];
  function frame(at,ball,side,positions={}) {
    const formation = formations.flatMap((lineup,team)=>lineup.map((slot,index)=>{
      const base = facing(team,.11+(1-slot.y)*.43);
      const shift = (ball[0]-.5)*(index===0 ? .07 : .36);
      const width = index===0 ? .12 : .26;
      return [
        clamp(base+shift+(index && team===side ? (team ? -.057 : .057) : 0),.035,.965),
        clamp(slot.x+(ball[1]-.5)*width,.05,.95),
      ];
    }));
    for (const [index,position] of Object.entries(positions)) formation[index]=position;
    frames.push({at,ball,players:formation});
  }
  function possession(at,side,index,location) {
    frame(at,foot(side,location),side,{[player(side,index)]:location});
  }
  let previous;
  result.moves.forEach((move,number)=>{
    const {side,start,end,kind,lane} = move;
    const event = result.events.find(item=>item.at>=start && item.at<end && item.kind===kind && kind!=='build');
    const attacking = formations[side];
    const forwards = attacking.flatMap((slot,index)=>slot.pos==='FW' ? [index] : []);
    const mids = attacking.flatMap((slot,index)=>slot.pos==='MF' ? [index] : []);
    const shooter = indexOf(side,event?.kind==='save' ? event.assistId : event?.playerId);
    const runner = shooter<0 ? forwards[number%forwards.length] : shooter;
    const assisting = indexOf(side,event?.kind==='save' ? undefined : event?.assistId);
    const holder = assisting>=0 && assisting!==runner ? assisting : mids.find(index=>index!==runner);
    const flank = clamp(lane/100,.21,.79);
    const restart = !previous || previous.kind==='goal' || previous.kind==='shot';
    const previousSide = previous?.kind==='save' ? 1-previous.side : previous?.side;
    const sideChanged = previous && previousSide!==side;
    const source = restart ? [facing(side,.48),.5] : frames.at(-1).ball.map((pos,index)=>
      index===0 ? clamp(pos-(side ? -.016 : .016),.04,.96) : clamp(pos-.013,.05,.95)
    );
    const setter = restart ? holder : sideChanged ? 1+number%4 : previous.kind==='save' ? 0 : previous.runner;
    const release = start+Math.round((end-start)*(move.quick ? .31 : .38));
    const receive = start+Math.round((end-start)*.61);
    const passFrom = [clamp(mix(source[0],facing(side,.57),.58),.06,.94),mix(source[1],flank,.63)];
    const passTo = [facing(side,kind==='build' ? .67 : .75),mix(flank,.5,.14)];
    possession(start+(previous ? 18 : 0),side,setter,source);
    if (sideChanged && !restart) say(start+18,'intercept',player(side,setter));
    possession(release,side,setter,passFrom);
    if (setter!==runner) say(release,'pass',player(side,setter));
    possession(receive,side,runner,passTo);
    if (kind==='build' || !event) {
      possession(end,side,runner,[facing(side,.69),mix(flank,.5,.16)]);
    } else {
      const shootAt = Math.max(receive+1,event.at-27);
      const contact = [facing(side,.83),mix(flank,.5,.6)];
      possession(shootAt,side,runner,contact);
      say(shootAt,'shot',player(side,runner));
      const goalY = .5+(flank-.5)*.21;
      const defender = 1-side;
      if (kind==='save') {
        const keeper = [facing(side,.95),goalY];
        possession(event.at,defender,0,keeper);
        possession(end,defender,0,keeper);
        say(event.at,'save',player(defender,0));
      } else {
        const target = kind==='goal' ? [facing(side,1.018),goalY] :
          [facing(side,1.025),flank<.5 ? .38 : .63];
        frame(event.at,target,side,{[player(side,runner)]:contact});
        frame(end,target,side);
        if (kind==='goal') say(event.at,'goal',player(side,runner));
      }
    }
    previous={...move,runner};
  });
  return {frames,calls,ids:teams.flatMap(lineup=>lineup.ids)};
}

export function sceneAt(scene,second) {
  const time = clamp(second,0,scene.end??MATCH_SECONDS);
  const {frames,calls} = scene;
  let lo = 0;
  let hi = frames.length-1;
  while (lo<hi) {
    const middle = (lo+hi)>>>1;
    if (frames[middle].at<time) lo=middle+1;
    else hi=middle;
  }
  const end = frames[lo];
  const start = frames[Math.max(0,lo-1)];
  const ratio = start.at===end.at || time===end.at ? 1 :
    end.at===scene.restart ? 0 : (time-start.at)/(end.at-start.at);
  const call = calls.findLast(event=>event.at<=time);
  return {
    ball:halfway(start.ball,end.ball,ratio),
    players:start.players.map((point,index)=>halfway(point,end.players[index],ratio)),
    owner:end.at===time && Number.isInteger(end.owner)?end.owner:call?.until>time?call.actor:(Number.isInteger(start.owner)?start.owner:undefined),
    target:call?.at<time && call.until>time ? call.target : undefined,
    call:call && time-call.at<145 ? call : null,
  };
}
