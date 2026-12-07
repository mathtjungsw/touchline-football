import {MENTALITIES,PASS_STYLES} from './coaching.js';

const ACTIONS = ['carry','pass','switch','through','cross','intercept','tackle','goal','save','wide','restart'];
const SHOTS = new Set(['goal','save','wide']);
const RECOVERY = new Set(['intercept','tackle']);
const clamp = (n,min,max)=>Math.max(min,Math.min(max,n));
const mix = (a,b,t)=>a+(b-a)*t;
const distance = (a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const sideOf = index=>index<11 ? 0 : 1;
const teamPoint = (side,x,y)=>[side ? 1-x : x,y];
const depth = (side,point)=>side ? 1-point[0] : point[0];
const inside = ([x,y])=>[clamp(x,.035,.965),clamp(y,.045,.955)];
const foot = (side,[x,y])=>[clamp(x+(side ? -.014 : .014),0,1),y];
const plant = (side,[x,y])=>[x+(side ? .014 : -.014),y];
const rating = (player,key)=>player.skills?.[key] ?? 10;

function pitch(lineups,formations,cards,engine) {
  const players = formations.flatMap((slots,side)=>slots.map((slot,index)=>{
    const id=lineups[side].ids[index];
    const card=cards.get(id);
    return {id,side,pos:slot.pos,index:side*11+index,width:slot.x,base:.09+(1-slot.y)*.59,
      fit:card?.position===slot.pos ? 1 : .83,skills:card?.attributes};
  }));
  const coaching=engine==='3' ? lineups.map(lineup=>({style:PASS_STYLES[lineup.tactic],
    mentality:MENTALITIES[lineup.mentality || '균형']})) : null;
  return {players,lineups,teams:[players.slice(0,11),players.slice(11)],coaching};
}

function initial(field) {
  const players=field.players.map(player=>teamPoint(player.side,player.base,player.width));
  const owner=field.teams[0].find(player=>player.pos==='MF').index;
  players[owner]=[.486,.5];
  return {players,owner,ball:[.5,.5],at:0,kind:'restart',turnAt:-Infinity};
}

function moveToward(player,from,to,seconds,time) {
  const remaining=clamp(1-(time/5400)*(.26-rating(player,'stamina')*.008),.72,1);
  const maximum=seconds*(.0044+rating(player,'speed')*.00026+rating(player,'acceleration')*.00017)*
    remaining*player.fit;
  const fraction=Math.min(1,maximum/Math.max(distance(from,to),.0001));
  return [mix(from[0],to[0],fraction),mix(from[1],to[1],fraction)];
}

function ordered(players,score,count) {
  return players.map(player=>[player,score(player)]).sort((a,b)=>b[1]-a[1] || a[0].index-b[0].index)
    .slice(0,count).map(([player])=>player.index);
}

function previousTargets(field,state,ball,side,attacking,at) {
  const team=field.teams[side];
  const tactic=field.lineups[side].tactic;
  const ballDepth=depth(side,ball);
  const players=team.filter(player=>player.pos!=='GK' && player.index!==state.owner);
  const centerBack=player=>player.pos==='DF' && Math.abs(player.width-.5)<.3;
  const support=attacking ? ordered(players.filter(player=>ballDepth<.42 || !centerBack(player)),player=>
    rating(player,'workRate')*.018+rating(player,'passing')*.012-distance(state.players[player.index],ball)
      +(player.pos==='MF' ? .19 : 0),tactic==='점유' ? 3 : 2) : [];
  const runs=attacking ? ordered(players.filter(player=>player.pos!=='DF' && !support.includes(player.index)),player=>
    rating(player,'acceleration')*.023+rating(player,'positioning')*.014-distance(state.players[player.index],ballDepth<.58 ? ball : teamPoint(side,.83,player.width))
    +(player.pos==='FW' ? .15 : 0),tactic==='역습' ? 3 : 2) : [];
  const press=attacking ? [] : ordered(players,player=>rating(player,'workRate')*.014+rating(player,'tackling')*.01-
    distance(state.players[player.index],ball)*1.6,tactic==='점유' ? 2 : 1);
  return team.map(player=>{
    if (player.pos==='GK') {
      return teamPoint(side,.046+clamp(ballDepth*.1,0,.048),clamp(mix(.5,ball[1],.5-ballDepth*.25),.28,.72));
    }
    const timing=Math.sin(at/77+player.index*2.399);
    const role=player.pos==='DF' ? .68 : player.pos==='FW' ? .92 : .83;
    let x=player.base+clamp((ballDepth-.48)*role,-.28,.38)+(attacking ? .045 : -.04);
    let y=mix(player.width,ball[1],attacking ? .10 : .24)+timing*.022;
    const supplier=support.indexOf(player.index);
    const runner=runs.indexOf(player.index);
    const presser=press.indexOf(player.index);
    if (supplier>=0) {
      const angle=tactic==='점유' ? .135 : .20;
      x=ballDepth+[-.11,.055,-.17][supplier]+timing*.035;
      y=ball[1]+(supplier===0 ? -angle : angle)*(ball[1]<.3 ? 1.55 : ball[1]>.7 ? .72 : 1);
    } else if (runner>=0) {
      const run=tactic==='역습' ? .27 : .18;
      x=Math.max(x,ballDepth+run-runner*.035);
      y=mix(player.width,ball[1],runner===0 ? .33 : .13)+timing*.06;
    } else if (presser>=0) {
      x=ballDepth-.05-presser*.055;
      y=mix(ball[1],player.width,.22+presser*.13);
    } else if (!attacking) {
      const nearest=field.teams[1-side].filter(other=>other.pos!=='GK')
        .reduce((best,other)=>distance(state.players[other.index],state.players[player.index])<
          distance(state.players[best.index],state.players[player.index]) ? other : best);
      const threat=state.players[nearest.index];
      const attention=.2+rating(player,'positioning')*.011;
      x=mix(x,depth(side,threat)-.07,attention);
      y=mix(y,threat[1],attention);
    } else if (player.pos==='DF' && (player.width<.23 || player.width>.77) && ballDepth>.42) {
      x+=.06+Math.max(0,timing)*.06;
    }
    x+=timing*(.012+rating(player,'workRate')*.0014);
    if (attacking && centerBack(player)) x=Math.min(x,.48+(ballDepth-.5)*.20);
    return inside(teamPoint(side,x,y));
  });
}

function coachedTargets(field,state,ball,side,attacking,at) {
  const {style,mentality}=field.coaching[side];
  const tactic=field.lineups[side].tactic;
  const ballDepth=depth(side,ball);
  const flank=ball[1]<.5 ? -1 : 1;
  const team=field.teams[side];
  const opponents=field.teams[1-side].slice(1);
  const outlets=team.slice(1).filter(player=>player.index!==state.owner);
  const counter=tactic==='역습' && at-state.turnAt<135;
  const centralBack=player=>player.pos==='DF' && Math.abs(player.width-.5)<.25;
  const support=attacking ? ordered(outlets.filter(player=>!centralBack(player) || ballDepth<.37),player=>
    rating(player,'workRate')*.009+rating(player,'passing')*.006-distance(state.players[player.index],ball)*1.4+
    Number(player.pos==='MF')*.09,style.support) : [];
  const runners=attacking ? ordered(outlets.filter(player=>player.pos!=='DF' && !support.includes(player.index)),player=>
    rating(player,'acceleration')*.012+rating(player,'decisions')*.006+
    (depth(side,state.players[player.index])-ballDepth)*.25+Number(player.pos==='FW')*.08,
    Math.max(1,style.runners+mentality.run+Number(counter))) : [];
  const press=attacking ? [] : ordered(outlets.filter(player=>!centralBack(player) || ballDepth<.36),player=>
    rating(player,'workRate')*.007+rating(player,'tackling')*.005-distance(state.players[player.index],ball)*1.9,mentality.press);
  return team.map(player=>{
    if (player.pos==='GK') {
      return teamPoint(side,.045+clamp(ballDepth*.093+mentality.line*.16,0,.058),clamp(mix(.5,ball[1],.46),.28,.72));
    }
    const slot=player.index%11;
    const drift=Math.sin(at/(93+slot*6)+slot*2.399+side);
    const stagger=((slot*7)%11-5)*.013;
    const lane=player.width-.5;
    const wing=Math.abs(lane)>.21;
    const link=support.indexOf(player.index);
    const run=runners.indexOf(player.index);
    const close=press.indexOf(player.index);
    let x=player.base+(ballDepth-.47)*(player.pos==='DF' ? .44 : .57)+mentality.line+stagger+drift*.035;
    let y=mix(player.width,ball[1],attacking ? .10 : .27)+Math.sign(lane)*style.width+drift*.031;
    if (link>=0) {
      const angle=style.range*.48+.075;
      x=ballDepth+[-.102,.048,-.178][link]+stagger*.6+drift*.03;
      y=ball[1]+flank*[-angle,angle*.66,-angle*.9][link];
    } else if (run>=0) {
      const stride=.11+style.advance*.075+Number(counter)*.095;
      x=Math.max(x,ballDepth+stride-run*.068+drift*.031);
      y=mix(player.width,ball[1],run%2===0 ? .25 : .06)+drift*.077;
    } else if (close>=0) {
      x=mix(x,ballDepth-[.025,.095,.157][close],.88);
      y=mix(ball[1],player.width,.12+close*.23)+flank*(close===1 ? -.063 : 0);
    } else if (!attacking) {
      const [mark]=ordered(opponents,other=>-distance(state.players[other.index],state.players[player.index])-
        Math.abs(other.width-player.width)*.27,1);
      const threat=state.players[mark];
      const attention=.13+rating(player,'positioning')*.013;
      x=mix(x,depth(side,threat)-.075-Math.abs(lane)*.078,attention);
      y=mix(y,threat[1],attention);
    } else if (wing && ballDepth>.36) {
      const sameWing=Math.sign(lane)===flank;
      x+=sameWing ? .045+Math.max(0,drift)*.085 : -.02+drift*.035;
      y+=Math.sign(lane)*.04;
    }
    if (attacking && centralBack(player)) {
      x=Math.min(x,.40+ballDepth*.17+mentality.line*.6+stagger);
    }
    return inside(teamPoint(side,x,y));
  });
}

function teamTargets(field,state,ball,side,attacking,at) {
  return field.coaching ? coachedTargets(field,state,ball,side,attacking,at) :
    previousTargets(field,state,ball,side,attacking,at);
}

function avoidCrowding(player,from,targets,index,coached) {
  const adjusted=[...from];
  targets.forEach((point,other)=>{
    if (other===index || sideOf(other)!==player.side) return;
    const gap=distance(adjusted,point);
    if (gap>=.057) return;
    if (coached && gap>.002) {
      const extra=(.057-gap)*.58/gap;
      adjusted[0]+=(adjusted[0]-point[0])*extra;
      adjusted[1]+=(adjusted[1]-point[1])*extra;
      return;
    }
    const sign=adjusted[1]===point[1] ? (index<other ? -1 : 1) : Math.sign(adjusted[1]-point[1]);
    adjusted[1]+=sign*(.057-gap)*.55;
  });
  return inside(adjusted);
}

function apply(field,state,action) {
  const {at,kind,actor,target,point}=action;
  const side=sideOf(actor);
  const owner=SHOTS.has(kind) && kind!=='save' ? null : target;
  const activeSide=owner===null ? side : sideOf(owner);
  const turnAt=state.owner!==null && sideOf(state.owner)!==activeSide ? at : state.turnAt;
  const targets=[0,1].flatMap(team=>teamTargets(field,{...state,turnAt},point,team,team===activeSide,at));
  const players=field.players.map((player,index)=>moveToward(player,state.players[index],
    avoidCrowding(player,targets[index],targets,index,field.coaching),at-state.at,at));
  if (owner!==null) players[owner]=plant(activeSide,point);
  return {at,players,ball:point,owner,kind,turnAt};
}

function risk(field,state,actor,recipient,point,random) {
  const side=actor.side;
  const midpoint=[mix(state.ball[0],point[0],.58),mix(state.ball[1],point[1],.58)];
  const opposing=field.teams[1-side].filter(player=>player.pos!=='GK');
  const nearby=ordered(opposing,player=>rating(player,'positioning')*.004+rating(player,'tackling')*.004-
    distance(state.players[player.index],midpoint)*2,1)[0];
  const defender=field.players[nearby];
  const relative=distance(state.players[nearby],midpoint);
  const quality=rating(actor,'passing')*.007+rating(actor,'vision')*.002+rating(recipient,'ballControl')*.004;
  const chance=clamp(.18+rating(defender,'tackling')*.008-quality-relative*.85,.02,.3);
  return relative<.21 && random()<chance ? {target:defender.index,point:foot(defender.side,moveToward(defender,state.players[nearby],midpoint,18,state.at))} : null;
}

function nextAction(field,state,at,random,allowShot) {
  const seconds=at-state.at;
  if (state.owner===null) {
    const side=state.ball[0]>.5 ? 1 : 0;
    const target=state.kind==='goal' ? field.teams[side].find(player=>player.pos==='MF').index : side*11;
    return {at,kind:'restart',actor:target,target,point:state.kind==='goal' ? [.5,.5] : teamPoint(side,.075,.5)};
  }
  const actor=field.players[state.owner];
  const side=actor.side;
  const d=depth(side,state.ball);
  const tactic=field.lineups[side].tactic;
  const coaching=field.coaching?.[side];
  const shotRange=.70+(coaching?.mentality.shot || 0);
  const opponents=field.teams[1-side].filter(player=>player.pos!=='GK');
  const pressing=ordered(opponents,player=>rating(player,'workRate')*.004+rating(player,'tackling')*.005-
    distance(state.players[player.index],state.ball)*2,1).map(index=>field.players[index])[0];
  const pressure=distance(state.players[pressing.index],state.ball);
  if (pressure<.13 && actor.pos!=='GK' &&
      random()<clamp(.17+rating(pressing,'tackling')*.014-rating(actor,'ballControl')*.011-pressure*.7,.03,.4)) {
    const recovered=moveToward(pressing,state.players[pressing.index],state.ball,seconds,at);
    return {at,kind:'tackle',actor:actor.index,target:pressing.index,point:foot(pressing.side,recovered)};
  }
  if (allowShot && d>shotRange && actor.pos!=='GK' && Math.abs(state.ball[1]-.5)<.28 &&
      random()<clamp(.10+(d-shotRange)*1.8+rating(actor,'finishing')*.012-pressure*.10,.17,.7)) {
    const keeper=field.teams[1-side][0];
    const goalChance=clamp(.121+(d-.74)*.6+rating(actor,'finishing')*.0076+rating(actor,'composure')*.0038-
      rating(keeper,'reflexes')*.0088-Math.abs(state.ball[1]-.5)*.3,.05,.39);
    const attempt=random();
    const kind=attempt<goalChance ? 'goal' : attempt<goalChance+.47 ? 'save' : 'wide';
    const y=kind==='wide' ? (random()<.5 ? .37 : .63) : .45+random()*.10;
    return {at,kind,actor:actor.index,target:keeper.index,point:teamPoint(side,kind==='save' ? .946 : 1,y)};
  }
  const desired=teamTargets(field,state,teamPoint(side,clamp(d+.15,.1,.9),state.ball[1]),side,true,at);
  const wide=Math.abs(state.ball[1]-.5)>.23;
  const options=field.teams[side].flatMap((recipient,index)=>{
    if (recipient.index===actor.index || recipient.pos==='GK') return [];
    const lead=moveToward(recipient,state.players[recipient.index],desired[index],seconds,at);
    const point=foot(side,lead);
    const advance=depth(side,point)-d;
    const space=opponents.reduce((min,opponent)=>Math.min(min,distance(state.players[opponent.index],point)),1);
    const length=distance(state.ball,point);
    if (length<.04 || length>.48+rating(actor,'vision')*.008) return [];
    const kind=wide && d>.58 && depth(side,point)>.68 && Math.abs(point[1]-.5)<.18 ? 'cross' :
      Math.abs(point[1]-state.ball[1])>.31 ? 'switch' :
      advance>.15 && depth(side,point)>.54 ? 'through' : 'pass';
    const preference=kind==='cross' ? rating(actor,'crossing')*.023+rating(recipient,'aerialPlay')*.009 :
      kind==='through' ? rating(actor,'vision')*.013+rating(recipient,'acceleration')*.012 :
      rating(actor,'passing')*.017-(tactic==='점유' ? length*.9 : length*.24);
    const variety=(state.kind===kind ? -.11 : .08)+(kind==='through' && tactic==='역습' ? .19 : 0);
    let direction=advance*(tactic==='역습' ? 1.46 : .92);
    if (coaching) {
      const {style,mentality}=coaching;
      const counter=tactic==='역습' && at-state.turnAt<135;
      const widthBonus=tactic==='측면' ? Math.abs(point[1]-.5)*.50+Number(kind==='cross' || kind==='switch')*.24 : 0;
      direction=advance*(style.advance+Number(counter)*.92+mentality.line*1.65)+widthBonus-
        Math.abs(length-style.range)*style.rangeWeight;
    }
    const value=preference+space*.9+direction+variety+random()*.26;
    return [{recipient,kind,point,value}];
  }).sort((a,b)=>b.value-a.value);
  const option=options[0];
  const dribble=clamp(.24+rating(actor,'ballControl')*.017+pressure*.24+(tactic==='역습' ? .09 : 0),.26,.72);
  if (!option || (actor.pos!=='GK' && random()<dribble*.42 && pressure>.036 && d<.89)) {
    const flank=state.ball[1]+(random()-.48)*.24;
    const aim=inside(teamPoint(side,Math.min(d+(tactic==='역습' ? .19 : .13),.93),flank));
    const point=foot(side,moveToward(actor,state.players[actor.index],aim,seconds,at));
    return {at,kind:'carry',actor:actor.index,target:actor.index,point};
  }
  const loss=risk(field,state,actor,option.recipient,option.point,random);
  return loss ? {at,kind:'intercept',actor:actor.index,...loss} :
    {at,kind:option.kind,actor:actor.index,target:option.recipient.index,point:option.point};
}

function pack(action) {
  return [action.at,ACTIONS.indexOf(action.kind),action.actor,action.target,...action.point.map(n=>Math.round(n*1000))];
}

function unpack([at,kind,actor,target,x,y]) {
  return {at,kind:ACTIONS[kind],actor,target,point:[x/1000,y/1000]};
}

export function simulateTactical(fixture,lineups,formations,cards,random,seconds,engine) {
  const field=pitch(lineups,formations,cards,engine);
  let state=initial(field);
  const plays=[];
  const events=[];
  const goals=[0,0], shots=[0,0];
  let homeTime=0;
  while (state.at<seconds) {
    const tactic=state.owner===null ? '' : lineups[sideOf(state.owner)].tactic;
    const quicker=field.coaching && (tactic==='점유' || (tactic==='역습' && state.at-state.turnAt<135));
    const at=Math.min(seconds,state.at+(quicker ? 22 : 26)+Math.floor(random()*35));
    const action=unpack(pack(nextAction(field,state,at,random,shots[0]+shots[1]<40)));
    const side=sideOf(action.actor);
    if (side===0) homeTime+=at-state.at;
    if (SHOTS.has(action.kind)) {
      shots[side]++;
      if (action.kind==='goal') goals[side]++;
      events.push({at,kind:action.kind==='wide' ? 'shot' : action.kind,side,
        playerId:field.players[action.kind==='save' ? action.target : action.actor].id,
        assistId:action.kind==='save' ? field.players[action.actor].id : ''});
    }
    plays.push(pack(action).join(','));
    state=apply(field,state,action);
  }
  return {home:fixture.home,away:fixture.away,kickoff:fixture.kickoff,homeLineup:lineups[0],awayLineup:lineups[1],
    engine,homeGoals:goals[0],awayGoals:goals[1],shots,homePossession:Math.round(homeTime*100/seconds),
    events,moves:plays.join(';')};
}

function routeFrame(field,from,to,action) {
  const at=Math.floor((from.at+to.at)/2);
  const fraction=(at-from.at)/(to.at-from.at);
  const halfway=(a,b)=>[mix(a[0],b[0],fraction),mix(a[1],b[1],fraction)];
  const players=from.players.map((start,index)=>{
    const end=to.players[index];
    const middle=halfway(start,end);
    if (index===action.actor || index===action.target || field.players[index].pos==='GK' || distance(start,end)<.02) return middle;
    const turn=Math.sin(at/104+index*2.399)*.28;
    return inside([middle[0]-(end[1]-start[1])*turn,middle[1]+(end[0]-start[0])*turn]);
  });
  return {at,players,ball:halfway(from.ball,to.ball)};
}

export function tacticalScene(result,formations,cards,seconds) {
  const field=pitch([result.homeLineup,result.awayLineup],formations,cards,result.engine);
  let state=initial(field);
  const frames=[state];
  const calls=[];
  const source=typeof result.moves==='string' ? result.moves.split(';') : [];
  for (const record of source) {
    const action=unpack(record.split(',').map(Number));
    if (!action.kind || !field.players[action.actor] || !field.players[action.target] ||
        !Number.isInteger(action.at) || action.at<=state.at || action.at>seconds ||
        action.point.some(n=>!Number.isFinite(n) || n<0 || n>1)) continue;
    const start=SHOTS.has(state.kind) || RECOVERY.has(state.kind) ?
      state.at+Math.min(18,Math.floor((action.at-state.at)/2)) : state.at;
    if (SHOTS.has(action.kind)) {
      calls.push({at:start,kind:'shot',actor:action.actor});
      if (action.kind!=='wide') calls.push({at:action.at,kind:action.kind,actor:action.kind==='save' ? action.target : action.actor});
    } else if (RECOVERY.has(action.kind)) {
      if (action.kind==='intercept') calls.push({at:start,kind:'pass',actor:action.actor});
      calls.push({at:action.at,kind:action.kind,actor:action.target});
    } else if (action.kind!=='restart') {
      calls.push({at:start,kind:action.kind,actor:action.actor});
    }
    const next=apply(field,state,action);
    if (field.coaching && next.at-state.at>1) frames.push(routeFrame(field,state,next,action));
    state=next;
    frames.push(state);
  }
  if (state.at<seconds) frames.push({...state,at:seconds});
  return {frames,calls,ids:field.players.map(player=>player.id)};
}
