import {applyForm} from './form.js';
import {MENTALITIES,PASS_STYLES,teamInstructions} from './coaching.js';
import {boostedCards} from './training.js';
import {legacyPositionFit,positionFit} from './player-positions.js';
import {matchTimeline} from './match-time.js';

export function lineCoverage(slots){
  const out=slots.slice(1);
  if(out.length!==10||new Set(out.map(s=>s.cell)).size!==10||
    out.some(s=>!Number.isInteger(s.cell)||s.cell<0||s.cell>=(s.grid===2?63:35)))return {};
  const rows=out.map(s=>s.grid===2?Math.floor(s.cell/9):[0,2,3,4,5][Math.floor(s.cell/7)]);
  const front=rows.filter(r=>r<2).length,back=rows.filter(r=>r>=5).length;
  return {deep:back+Math.min(1,rows.filter(r=>r===4).length*.5)<2,
    link:front+back===10,high:front>=6};
}
const ACTIONS = ['carry','pass','switch','through','cross','intercept','tackle','goal','save','wide','restart',
  'deflect','cornerSetup','corner','cornerClear','goalKick'];
const SHOTS = new Set(['goal','save','wide','deflect']);
const RECOVERY = new Set(['intercept','tackle']);
const PRESS_FROM = {'전방':1,'중원':.68,'우리 진영':.35};
const WIDTH_CHANGE = {'좁게':-.085,'보통':0,'넓게':.088};
const TEMPO_CHANGE = {'느리게':10,'보통':0,'빠르게':-6};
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

// Simulation coordinates never flip at half-time. Only the replay camera does.
export function attackWidth(side,y){return side===1 ? 1-y : y;}
function preferredLane(aim,side,y) {
  const lane=attackWidth(side,y)-.5;
  switch(aim){
    case '왼쪽 집중': return clamp(-lane*3,0,1);
    case '오른쪽 집중': return clamp(lane*3,0,1);
    case '양쪽 측면': return clamp(Math.abs(lane)*3,0,1);
    case '중앙 집중': return clamp(1-Math.abs(lane)*3,0,1);
    default:return 0;
  }
}

function pitch(lineups,formations,cards,engine,growth,enhancements,movementVersion,tacticalVersion,balanceVersion,positionVersion) {
  const advanced=engine==='5';
  const modern=advanced && tacticalVersion===2;
  const bySide=[0,1].map(side=>boostedCards(cards,growth?.[side],advanced?enhancements?.[side]:null));
  const players = formations.flatMap((slots,side)=>slots.map((slot,index)=>{
    const id=lineups[side].ids[index];
    const card=bySide[side].get(id);
    return {id,side,load:0,detail:slot.detail,pos:slot.pos,index:side*11+index,width:modern?attackWidth(side,slot.x):slot.x,base:.09+(1-slot.y)*.59,role:slot.role,
      fit:advanced && card ? (positionVersion===2?positionFit:legacyPositionFit)(card,slot).factor : card?.position===slot.pos ? 1 : .83,
      overall:card?.overall??0,skills:card?.attributes,trait:advanced ? card?.scouting?.trait : null};
  }));
  const coaching=engine==='3' || engine==='4' || advanced ? lineups.map(lineup=>({style:PASS_STYLES[lineup.tactic],
    mentality:MENTALITIES[lineup.mentality || '균형']})) : null;
  const instructions=engine==='4' || advanced ? lineups.map(lineup=>teamInstructions(lineup,modern)) : null;
  return {balanced:balanceVersion===2,players,lineups,movementVersion,modern,teams:[players.slice(0,11),players.slice(11)],coaching,instructions};
}

function kickoffPlayer(field,side) {
  const players=field.teams[side];
  return (players.find(player=>player.pos==='MF') || players[1]).index;
}

function initial(field,at=0,side=0) {
  const players=field.players.map(player=>teamPoint(player.side,player.base,player.width));
  const owner=kickoffPlayer(field,side);
  players[owner]=teamPoint(side,.486,.5);
  return {players,owner,ball:[.5,.5],at,kind:'restart',turnAt:-Infinity};
}

function moveToward(field,player,from,to,seconds,time) {
  if(field.restart && time>=field.restart)time-=field.restart-field.halfEnd;
  const remaining=clamp(1-(time/5400)*(.26-rating(player,'stamina')*.008),.72,1);
  const fatigue=field.balanced?1-clamp((time-2600)/2900,0,1)*clamp((18-rating(player,"stamina"))*.016+(field.instructions?.[player.side]?.pressure==="전방"?.045:0)+player.load*.006,0,.26):1;
  const maximum=seconds*(.0044+rating(player,'speed')*.00026+rating(player,'acceleration')*.00017)*
    remaining*player.fit*fatigue*(field.transitions&&player.recovering?1.16:1);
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

export const TRANSITION_AT=Date.parse('2026-12-30T15:00:00+09:00');
function configureTransitions(field,kickoff){
  field.transitions=field.modern&&field.balanced&&kickoff>=TRANSITION_AT;
  if(!field.transitions)return;
  for(const coach of field.coaching){
    const m=coach.mentality;
    coach.mentality={...m,line:m.line*.55,shot:m.shot*.42};
  }
}
export function shotPressure(ball,defenders,positions,side){
  let block=0;
  for(const defender of defenders){
    if(defender.pos==='GK')continue;
    const p=positions[defender.index],gap=distance(ball,p);
    if(gap>=.17)continue;
    const ahead=depth(side,p)-depth(side,ball);
    const facing=clamp(.55+ahead/Math.max(.02,gap)*.45,.12,1);
    block=Math.max(block,(1-gap/.17)*facing*clamp(rating(defender,'positioning')/15,.6,1.2));
  }
  return block;
}
function pressureCount(field,state,side,ballDepth,at) {
  const {mentality}=field.coaching[side];
  const instructions=field.instructions?.[side];
  if (!instructions) return mentality.press;
  if (at-state.turnAt<85) {
    if (instructions.transition==='대형 복귀') return field.transitions&&ballDepth<.44?1:0;
    if (instructions.transition==='즉시 압박') return Math.max(2,mentality.press);
  }
  return ballDepth<=PRESS_FROM[instructions.pressure] ? mentality.press : 0;
}

function roleMovement(player,x,y,ballDepth,flank,ballY,attacking) {
  const lane=Math.sign(player.width-.5);
  switch (player.role) {
    case '오버래핑':
      if (attacking && lane===flank && ballDepth>.38) return [Math.max(x,Math.min(.88,ballDepth+.14)),lane<0?.09:.91];
      break;
    case '수비 대기':
      return [Math.min(x,player.base+(ballDepth-.40)*.16-.028),mix(y,player.width,.55)];
    case '수비 커버':
      return [Math.min(x,Math.max(.10,ballDepth-.23)),mix(y,ballY,.35)];
    case '바깥 유지':
      if (attacking) return [x,mix(y,lane<0?.07:.93,.73)];
      break;
    case '안쪽 침투':
      if (attacking && ballDepth>.40) return [Math.max(x,ballDepth+.12),mix(y,.50,.61)];
      break;
    case '연계':
      if (attacking) return [mix(x,ballDepth-.04,.58),mix(y,ballY,.28)];
      break;
    case '뒷공간 침투':
      if (attacking) return [Math.max(x,ballDepth+.20),mix(y,ballY,.15)];
      break;
  }
  return [x,y];
}

function coachedTargets(field,state,ball,side,attacking,at) {
  const {style,mentality}=field.coaching[side];
  const tactic=field.lineups[side].tactic;
  const ballDepth=depth(side,ball);
  const flank=ball[1]<.5 ? -1 : 1;
  const team=field.teams[side];
  const opponents=field.teams[1-side].slice(1);
  const outlets=team.slice(1).filter(player=>player.index!==state.owner);
  const counter=tactic==='역습' && at-state.turnAt<135 && (!field.modern || ballDepth<.71);
  const setup=field.instructions?.[side];
  const width=setup && attacking ? WIDTH_CHANGE[setup.width] : 0;
  const advance=player=>player.role!=='수비 대기' && player.role!=='수비 커버';
  const centralBack=player=>player.pos==='DF' && Math.abs(player.width-.5)<.25;
  const support=attacking ? ordered(outlets.filter(player=>advance(player) && (!centralBack(player) || ballDepth<.37)),player=>
    rating(player,'workRate')*.009+rating(player,'passing')*.006-distance(state.players[player.index],ball)*1.4+
    Number(player.pos==='MF')*.09+Number(player.role==='패스 지원' || player.role==='연계')*.25+
    (player.trait==='quick-support' && distance(state.players[player.index],ball)<=.18 ? .06 : 0),style.support) : [];
  const runners=attacking ? ordered(outlets.filter(player=>advance(player) && player.pos!=='DF' && !support.includes(player.index)),player=>
    rating(player,'acceleration')*.012+rating(player,'decisions')*.006+
    (depth(side,state.players[player.index])-ballDepth)*.25+Number(player.pos==='FW')*.08+
    Number(player.role==='안쪽 침투' || player.role==='뒷공간 침투')*.22,
    Math.max(1,style.runners+mentality.run+Number(counter))) : [];
  const canPress=player=>(!centralBack(player) && advance(player)) || ballDepth<.36;
  const pressScore=player=>rating(player,'workRate')*.007+rating(player,'tackling')*.005-distance(state.players[player.index],ball)*1.9;
  const traitPress=player=>player.trait==='two-hearts' && advance(player) && at-state.turnAt<=10 &&
    distance(state.players[player.index],ball)<=.13;
  const press=attacking ? [] : ordered(outlets.filter(canPress),player=>pressScore(player)+(traitPress(player) ? .09 : 0),
    pressureCount(field,state,side,ballDepth,at));
  if(field.balanced && attacking)field.supportTrait=support.find(i=>field.players[i].trait==='quick-support' && distance(state.players[i],ball)<=.18);
  const featured=field.players[press[0]];
  if (featured && traitPress(featured)) field.pressTrait=featured.index;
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
    if(field.balanced){
      if(player.detail==='SW')x-=.055;
      if(attacking && ['LF','RF'].includes(player.detail))y=mix(y,.5,.26);
      if(player.detail==='CF')x-=.045;
      if(attacking && ['LWB','RWB'].includes(player.detail) && advance(player))x+=.09;
    }
    if (link>=0) {
      const angle=style.range*.48+.075+width*.35;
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
    if(field.movementVersion===2 && attacking && advance(player)){
      if(state.owner===side*11){
        if(wing && player.pos==='DF')y=mix(y,player.width<.5?.08:.92,.72);
        if(player.pos==='MF')x+=.055*player.fit;
      } else if(tactic==='측면' && wing){
        const outside=player.pos==='DF';
        y=mix(y,outside?(lane<0?.065:.935):.5,outside?.57:.16);
        x+=(outside?.067:.04)*player.fit;
      } else if(tactic==='점유' && link>=0){
        y+=Math.sign(lane||drift)*.05;
        x+=field.modern ? (link===1?.068:link===2?.145:.033) : link%2?.035:-.035;
      } else if((tactic==='다이렉트' || tactic==='역습') && player.pos==='MF' && run<0){
        x+=clamp(ballDepth+.09-x,0,.10);
      }
    }
    if (attacking && centralBack(player)) {
      x=Math.min(x,.40+ballDepth*.17+mentality.line*.6+stagger);
    }
    if (setup) {
      y+=Math.sign(lane)*width;
      if(field.modern && attacking && advance(player) && !centralBack(player)){
        const preferred=preferredLane(setup.direction,side,player.width);
        x+=preferred*.061*player.fit;
        y=mix(y,player.width,preferred*.38);
        if(tactic==='점유' && run>=0 && ballDepth>.4){
          x+=.055*player.fit;
          y=mix(y,.5,.16);
        }
      }
      [x,y]=roleMovement(player,x,y,ballDepth,flank,ball[1],attacking);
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

function cornerOptions(field,side,taker) {
  const short=field.instructions[side].corner==='짧게';
  const available=field.teams[side].slice(1).filter(player=>player.index!==taker);
  return ordered(available,player=>short ? rating(player,'ballControl')+rating(player,'passing') :
    rating(player,'aerialPlay')*1.7+rating(player,'positioning')+rating(player,'strength')*.6,3);
}

function cornerTargets(field,targets,side,taker,point) {
  const routine=field.instructions[side].corner;
  const left=point[1]<.5;
  const yLeft=routine==='짧게' ? .12 : routine==='가까운 골대' ? .37 : .63;
  const y=left ? yLeft : 1-yLeft;
  const players=cornerOptions(field,side,taker);
  targets[players[0]]=teamPoint(side,routine==='짧게' ? .86 : .88,y);
  targets[players[1]]=teamPoint(side,.83,left ? .57 : .43);
  targets[players[2]]=teamPoint(side,.77,left ? .41 : .59);
  const defending=field.teams[1-side].filter(player=>player.pos==='DF');
  defending.forEach((player,index)=>{ targets[player.index]=teamPoint(1-side,.13+index*.018,.31+index*.085); });
  targets[(1-side)*11]=teamPoint(1-side,.065,left?.44:.56);
}

function apply(field,state,action) {
  const {at,kind,actor,target,point}=action;
  const side=sideOf(actor);
  const owner=SHOTS.has(kind) && kind!=='save' ? null : target;
  const activeSide=owner===null ? side : sideOf(owner);
  const turnAt=state.owner!==null && sideOf(state.owner)!==activeSide ? at : state.turnAt;
  field.pressTrait=undefined;field.supportTrait=undefined;
  const targets=[0,1].flatMap(team=>teamTargets(field,{...state,turnAt},point,team,team===activeSide,at));
  if (kind==='cornerSetup') cornerTargets(field,targets,side,actor,point);
  if(field.transitions)for(const p of field.players){
    const chasing=p.side!==activeSide&&p.pos!=='GK'&&at-turnAt<85;
    const mode=field.instructions[p.side].transition;
    p.recovering=chasing&&mode==='대형 복귀';
    if(chasing&&mode==='즉시 압박'&&distance(state.players[p.index],point)<.25)
      p.load+=.4*clamp((22-rating(p,'stamina'))/8,.4,1.6);
  }
  const players=field.players.map((player,index)=>moveToward(field,player,state.players[index],
    avoidCrowding(player,targets[index],targets,index,field.coaching),at-state.at,at));
  if (owner!==null) players[owner]=plant(activeSide,point);
  if(field.balanced)field.players.forEach((p,i)=>{
    const run=distance(players[i],state.players[i]);
    if(run>.15)p.load+=run;
  });
  return {at,players,ball:point,owner,kind,turnAt,previousOwner:actor,lastKeeper:target===side*11 && actor!==target?at:state.lastKeeper,pressTrait:field.pressTrait,supportTrait:field.supportTrait};
}

const effective=(p,key)=>rating(p,key)*(p.form??1);
const duelValue=(a,b,r)=>r(a,'strength')+r(a,'tackling')+r(a,'positioning')-r(b,'strength')-r(b,'ballControl')-r(b,'acceleration');
const finishValue=(a,b,d,r)=>(r(a,'finishing')*2+r(a,'composure')+r(a,'decisions'))/4-
  (r(b,'reflexes')*2+r(b,d>.84?'oneOnOne':'handling')+r(b,'positioning'))/4;
function risk(field,state,actor,recipient,point,random) {
  const side=actor.side;
  const midpoint=[mix(state.ball[0],point[0],.58),mix(state.ball[1],point[1],.58)];
  const opposing=field.teams[1-side].filter(player=>player.pos!=='GK');
  const nearby=ordered(opposing,player=>rating(player,'positioning')*.004+rating(player,'tackling')*.004-
    distance(state.players[player.index],midpoint)*2,1)[0];
  const defender=field.players[nearby];
  const relative=distance(state.players[nearby],midpoint);
  const quality=effective(actor,'passing')*.007+effective(actor,'vision')*.002+effective(recipient,'ballControl')*.004;
  let chance=clamp(.18+effective(defender,'tackling')*.008-quality-relative*.85,.02,.3);
  if(field.modern){
    const length=distance(state.ball,point);
    const delivery=effective(actor,'passing')+effective(recipient,'ballControl')+effective(recipient,'aerialPlay');
    const contest=effective(defender,'aerialPlay')+effective(defender,'positioning');
    const extra=clamp((length-.235)*1.0,0,.32)*clamp(1+(contest*1.5-delivery)*.035,.4,1.6);
    const deliveryFromWide=depth(side,state.ball)>.58 && Math.abs(state.ball[1]-.5)>.23 && Math.abs(point[1]-.5)<.18;
    // A lofted cross is contested at the far end, not cut out like a flat vertical pass.
    const flight=deliveryFromWide?clamp(.52-(effective(actor,'crossing')+effective(recipient,'aerialPlay'))*.013,.1,.45):
      clamp(1+(depth(side,point)-depth(side,state.ball)-.2)*1.7,.35,1.6);
    chance=clamp(chance+extra*flight,.02,.53);
  }
  if(field.balanced){
    const wide=Math.abs(state.ball[1]-.5)>.22 && depth(side,state.ball)>.57 && Math.abs(point[1]-.5)<.19;
    const attack=wide?(effective(actor,'crossing')+effective(recipient,'aerialPlay')+effective(recipient,'strength'))/3:
      (effective(actor,'passing')*2+effective(actor,'vision')+effective(actor,'decisions')+effective(recipient,'ballControl'))/5;
    const guard=(effective(defender,wide?'aerialPlay':'tackling')+effective(defender,'positioning')+effective(defender,wide?'strength':'decisions'))/3;
    chance=clamp(chance+(guard-attack)*.011,.012,.6);
  }
  if(field.transitions){
    const mode=field.instructions[1-side].transition,short=distance(state.ball,point)<.22;
    const retreat=mode==='대형 복귀',rush=mode==='즉시 압박'&&state.at-state.turnAt<85;
    const style=field.lineups[side].tactic;
    const cover=clamp((effective(defender,'positioning')+effective(defender,'decisions'))/30,.65,1.2);
    if(retreat&&depth(side,point)>.5)chance+=cover*(style==='역습'?.028:.013);
    if(rush)chance+=short?.014:-.023;
    if(style==='점유'&&short&&!rush)chance-=effective(actor,'passing')*.001;
    if(style==='다이렉트'&&!short&&rush)chance-=effective(actor,'vision')*.001;
    if(style==='측면'&&Math.abs(point[1]-.5)>.3)chance-=effective(actor,'crossing')*.0008;
    chance=clamp(chance,.01,.60);
  }
  if(field.lines?.[side].link && depth(side,point)>depth(side,state.ball))
    chance+=(1-chance)*(actor.fit<.95?.032:.064);
  if(actor.trait==='assist' && depth(side,point)-depth(side,state.ball)>.15 ||
     actor.trait==='control' && Math.abs(depth(side,state.ball)-.5)<.2 && relative<.14)
    chance=Math.max(0,chance-.015);
  return relative<.21 && random()<chance ? {target:defender.index,point:foot(defender.side,moveToward(field,defender,state.players[nearby],midpoint,18,state.at))} : null;
}

function nextAction(field,state,at,random,allowShot) {
  const seconds=at-state.at;
  if (state.owner===null) {
    const side=state.ball[0]>.5 ? 1 : 0;
    if (state.kind==='deflect') {
      const [taker]=ordered(field.teams[1-side].slice(1),player=>rating(player,'crossing')*2+rating(player,'passing'),1);
      return {at,kind:'cornerSetup',actor:taker,target:taker,point:state.ball};
    }
    const scored=state.kind==='goal';
    const target=scored ? kickoffPlayer(field,side) : side*11;
    const kind=field.instructions && !scored ? 'goalKick' : 'restart';
    return {at,kind,actor:target,target,point:scored ? [.5,.5] : teamPoint(side,.075,.5)};
  }
  const actor=field.players[state.owner];
  const side=actor.side;
  const d=depth(side,state.ball);
  const tactic=field.lineups[side].tactic;
  const coaching=field.coaching?.[side];
  const shotRange=.70+(coaching?.mentality.shot || 0);
  const opponents=field.teams[1-side].filter(player=>player.pos!=='GK');
  if (state.kind==='cornerSetup') {
    const [receiver]=cornerOptions(field,side,actor.index);
    const point=foot(side,state.players[receiver]);
    const [marker]=ordered(opponents,player=>effective(player,'aerialPlay')*.02-distance(state.players[player.index],point)*1.6,1);
    const short=field.instructions[side].corner==='짧게';
    const quality=effective(actor,'crossing')*.012+effective(field.players[receiver],'aerialPlay')*.009;
    if (!short && random()<clamp(.49+effective(field.players[marker],'aerialPlay')*.012-quality,.12,.68)) {
      const arrival=moveToward(field,field.players[marker],state.players[marker],point,seconds,at);
      return {at,kind:'cornerClear',actor:actor.index,target:marker,point:foot(1-side,arrival)};
    }
    return {at,kind:'corner',actor:actor.index,target:receiver,point};
  }
  const pressing=ordered(opponents,player=>effective(player,'workRate')*.004+effective(player,'tackling')*.005-
    distance(state.players[player.index],state.ball)*2,1).map(index=>field.players[index])[0];
  const pressure=distance(state.players[pressing.index],state.ball);
  const duel=field.balanced?(duelValue(pressing,actor,effective)+(field.edge? (field.edge-1)*duelValue(pressing,actor,rating):0))*.003:0;
  const canPress=!field.instructions || pressureCount(field,state,1-side,1-d,at)>0;
  const cover=field.lines?.[1-side];
  const exposed=cover && ((cover.deep && d>.45)||(cover.high && at-state.turnAt<160));
  const cost=cover?.high && !cover.deep ? .088 : .03;
  const recovery=exposed?1-cost*(pressing.fit<.95?.5:1):1;
  const closing=field.transitions&&pressure<.105&&d>.42;
  const pressCost=field.transitions&&field.instructions[1-side].transition==='즉시 압박'?
    clamp(pressing.load*.005,0,.16):0;
  if (pressure<.13 && (canPress||closing) && actor.pos!=='GK' &&
      random()<recovery*(1-pressCost)*clamp(.17+effective(pressing,'tackling')*.014-effective(actor,'ballControl')*.011-pressure*.7+duel-(actor.trait==='carry'?.015:0),.03,.4)) {
    const recovered=moveToward(field,pressing,state.players[pressing.index],state.ball,seconds,at);
    return {at,kind:'tackle',actor:actor.index,target:pressing.index,point:foot(pressing.side,recovered)};
  }
  const block=field.transitions&&d>shotRange?shotPressure(state.ball,opponents,state.players,side):0;
  if (allowShot && d>shotRange && actor.pos!=='GK' && Math.abs(state.ball[1]-.5)<.28 &&
      random()<clamp(.10+(d-shotRange)*1.8+effective(actor,'finishing')*.012-(field.transitions?block*.085:pressure*.10),.17,.7)) {
    const keeper=field.teams[1-side][0];
    const finish=field.balanced?(finishValue(actor,keeper,d,effective)+(field.edge?(field.edge-1)*finishValue(actor,keeper,d,rating):0))*.013:0;
    let goalChance=clamp(.121+finish+(d-.74)*.6+effective(actor,'finishing')*.0076+effective(actor,'composure')*.0038-
      effective(keeper,'reflexes')*.0088-Math.abs(state.ball[1]-.5)*.3,.05,.39);
    if(field.transitions){
      const them=1-side,mode=field.instructions[them].transition;
      const breakaway=at-state.turnAt<135;
      const open=breakaway&&mode==='즉시 압박'&&pressure>.08;
      const cover=field.coaching[them].mentality.run;
      const burst=breakaway&&coaching.mentality.run<0?effective(actor,'acceleration')*.0008:0;
      goalChance=clamp(goalChance+.012-block*.060+cover*.012+(open?.033:0)+burst,.04,.43);
    }
    const late=actor.trait==='late' && at>=4500 && [0,1].includes(field.goals[1-side]-field.goals[side]);
    const boost=late || actor.trait==='boot' && d>=.84 && Math.abs(state.ball[1]-.5)<.3;
    const stop=keeper.trait==='keeper' && pressure>.13 && d>.8 ? .015 :
      pressing.trait==='wall' && pressure<.09 ? .01 : 0;
    if(boost||stop)goalChance=clamp(goalChance+(boost?.01:0)-stop,.01,.46);
    if(exposed)goalChance+=(1-recovery)*(1-goalChance);
    const attempt=random();
    let kind=attempt<goalChance ? 'goal' : attempt<goalChance+.47 ? 'save' : 'wide';
    if (field.instructions && kind!=='goal' && random()<(kind==='save'?.16:.32)) kind='deflect';
    const y=kind==='deflect' ? (state.ball[1]<.5?.025:.975) : kind==='wide' ? (random()<.5 ? .37 : .63) : .45+random()*.10;
    return {at,kind,actor:actor.index,target:keeper.index,point:teamPoint(side,kind==='save' ? .946 : 1,y)};
  }
  const desired=teamTargets(field,state,teamPoint(side,clamp(d+.15,.1,.9),state.ball[1]),side,true,at);
  const wide=Math.abs(state.ball[1]-.5)>.23;
  const counterSpace=field.modern && tactic==='역습' ?
    clamp((1-Math.max(...opponents.map(other=>depth(side,state.players[other.index])))-.10)*3.7,0,1) : 0;
  const outlet=field.movementVersion===2 && actor.pos==='DF' && Math.abs(actor.width-.5)<.27 && d<.47 &&
    pressure<.17 && at-(state.lastKeeper??-1000)>145 &&
    !field.teams[side].some(p=>p.pos==='MF' && depth(side,state.players[p.index])-d>.025 &&
      distance(state.players[p.index],state.ball)<.29 &&
      opponents.every(o=>distance(state.players[o.index],state.players[p.index])>.115));
  const options=field.teams[side].flatMap((recipient,index)=>{
    if (recipient.index===actor.index || (recipient.pos==='GK' && !outlet)) return [];
    const lead=moveToward(field,recipient,state.players[recipient.index],desired[index],seconds,at);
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
      if(field.modern){
        const access=clamp((space-.045)*6,0,1);
        if(field.balanced){
          const cover=ordered(opponents,p=>-distance(point,state.players[p.index]),1)[0];
          const marker=field.players[cover];
          const edge=kind==='cross'?rating(recipient,'aerialPlay')-rating(marker,'aerialPlay'):
            rating(recipient,'speed')-rating(marker,'speed');
          if(kind==='through'||kind==='cross')direction+=clamp(edge*.035,-.21,.21)*access;
          if(tactic==='점유' && pressure<.14 && length<.19)direction+=.14;
          if(advance>0)direction+=preferredLane(field.instructions[side].direction,side,point[1])*.18*access;
        }
        if(recipient.pos!=='GK' && advance>-.045 && d<.8){
          direction+=preferredLane(field.instructions[side].direction,side,point[1])*.42*access;
        }
        if(tactic==='점유'){
          const penetration=clamp((d-.27)*2.4,0,1);
          // Keep close triangles but reward the forward outlet after breaking the press.
          direction+=Math.abs(length-style.range)*(.50+penetration*.95)+advance*(.18+penetration*.48);
          if(recipient.index===state.previousOwner && pressure>.14)direction-=.15;
          if(advance>.02 && length<.23)direction+=access*.135;
        } else if(tactic==='다이렉트'){
          direction+=clamp((length-.21)*4,0,1)*((rating(recipient,'aerialPlay')+rating(recipient,'ballControl')-26)*.018+(access-1)*.26);
        } else if(tactic==='역습'){
          direction-=advance*(counter?.92:0)*(1-counterSpace);
          if(kind==='through')direction-=(1-counterSpace)*.22;
        } else if(tactic==='측면'){
          direction+=kind==='cross' ? .17*access : (kind==='switch'?-.056:advance*.28);
        }
      }
    }
    const recycling=recipient.pos==='GK'? .63+(rating(recipient,'distribution')+rating(actor,'decisions')+rating(actor,'passing'))*.008 : 0;
    const value=preference+space*.9+direction+variety+recycling+random()*.26;
    return [{recipient,kind,point,value}];
  }).sort((a,b)=>b.value-a.value);
  const option=options[0];
  const breakaway=tactic==='역습' && (!field.modern || (counterSpace>.24 && at-state.turnAt<135));
  const dribble=clamp(.24+effective(actor,'ballControl')*.017+pressure*.24+(breakaway ? .09 : 0),.26,.72);
  if (!option || (actor.pos!=='GK' && random()<dribble*.42 && pressure>.036 && d<.89)) {
    const flank=state.ball[1]+(random()-.48)*.24;
    const aim=inside(teamPoint(side,Math.min(d+(breakaway ? .19 : .13),.93),flank));
    const point=foot(side,moveToward(field,actor,state.players[actor.index],aim,seconds,at));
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

export function* tacticalActions(result,seconds) {
  if (typeof result.moves!=='string') return;
  const limit=['4','5'].includes(result.engine) ? ACTIONS.length : 11;
  let previousAt=0;
  for (const record of result.moves.split(';')) {
    const encoded=record.split(',').map(Number);
    const action=unpack(encoded);
    if (!action.kind || encoded[1]>=limit ||
        ![action.actor,action.target].every(index=>Number.isInteger(index) && index>=0 && index<22) ||
        !Number.isInteger(action.at) || action.at<=previousAt || action.at>seconds ||
        action.point.some(n=>!Number.isFinite(n) || n<0 || n>1)) continue;
    previousAt=action.at;
    yield action;
  }
}

export function simulateTactical(fixture,lineups,formations,cards,random,engine,growth,enhancements,movementVersion,stoppage,tacticalVersion,balanceVersion,positionVersion,form) {
  const field=pitch(lineups,formations,cards,engine,growth,enhancements,movementVersion,tacticalVersion,balanceVersion,positionVersion);
  configureTransitions(field,fixture.kickoff);
  if(form)applyForm(field,fixture,form);
  if(form?.revision===3)field.lines=formations.map(lineCoverage);
  const {end,restart,halfEnd}=matchTimeline({stoppage});
  Object.assign(field,{restart,halfEnd});
  let state=initial(field);
  const plays=[];
  const events=[];
  const goals=[0,0], shots=[0,0];
  field.goals=goals;
  let homeTime=0;
  while (state.at<end) {
    if(restart && state.at===halfEnd)state=initial(field,restart,1);
    const limit=restart && state.at<halfEnd ? halfEnd : end;
    const possessor=state.owner===null ? null : sideOf(state.owner);
    const tactic=possessor===null ? '' : lineups[possessor].tactic;
    const quicker=field.coaching && (tactic==='점유' || (tactic==='역습' && state.at-state.turnAt<135));
    const tempo=field.instructions && possessor!==null ? TEMPO_CHANGE[field.instructions[possessor].tempo] : 0;
    const rush=field.modern && RECOVERY.has(state.kind) && depth(possessor,state.ball)>.7;
    const interval=state.kind==='deflect' ? 78 : (quicker ? 22 : 26)+tempo;
    const at=Math.min(limit,state.at+(rush?10+Math.floor(random()*6):interval+Math.floor(random()*35)));
    const action=unpack(pack(nextAction(field,state,at,random,shots[0]+shots[1]<40)));
    const side=sideOf(action.actor);
    if (side===0) homeTime+=at-state.at;
    if (SHOTS.has(action.kind)) {
      shots[side]++;
      if (action.kind==='goal') goals[side]++;
      events.push({at,kind:action.kind==='wide' || action.kind==='deflect' ? 'shot' : action.kind,side,
        playerId:field.players[action.kind==='save' ? action.target : action.actor].id,
        assistId:action.kind==='save' ? field.players[action.actor].id : ''});
    }
    plays.push(pack(action).join(','));
    state=apply(field,state,action);
  }
  return {home:fixture.home,away:fixture.away,kickoff:fixture.kickoff,homeLineup:lineups[0],awayLineup:lineups[1],
    engine,...(positionVersion===2?{positionVersion}:{}),...(field.balanced?{balanceVersion:2}:{}),...(field.modern?{tacticalVersion:2}:{}),...(movementVersion===2?{movementVersion}:{}),...(stoppage?{stoppage}:{}),homeGoals:goals[0],awayGoals:goals[1],
    shots,homePossession:Math.round(homeTime*100/(end-(restart?restart-halfEnd:0))),
    events,moves:plays.join(';'),...(growth?.some(side=>Object.keys(side).length)?{growth}:{}),
    ...(enhancements?.some(side=>Object.keys(side).length)?{enhancements}:{})};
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
  let ball=halfway(from.ball,to.ball);
  if (action.kind==='deflect') {
    const side=sideOf(action.actor);
    ball=teamPoint(side,.956,clamp(from.ball[1],.40,.60));
    players[action.target]=plant(1-side,ball);
  }
  return {at,players,ball,owner:from.owner};
}

export function tacticalScene(result,formations,cards) {
  const field=pitch([result.homeLineup,result.awayLineup],formations,cards,result.engine,result.growth,result.enhancements,result.movementVersion,result.tacticalVersion,result.balanceVersion,result.positionVersion);
  configureTransitions(field,result.kickoff);
  const {end,restart,halfEnd}=matchTimeline(result);
  Object.assign(field,{restart,halfEnd});
  const reverse=point=>point.map(value=>1-value);
  function frame(state){
    return restart && state.at>=restart ? {...state,players:state.players.map(reverse),ball:reverse(state.ball)} : state;
  }
  let state=initial(field);
  const frames=[state];
  const calls=[];
  for (const action of tacticalActions(result,end)) {
    if(restart && state.at<restart && action.at>restart){
      if(state.at<halfEnd)frames.push({...state,at:halfEnd});
      state=initial(field,restart,1);
      frames.push(frame(state));
      calls.push({at:restart,kind:'secondKickoff',actor:state.owner});
    }
    const start=state.at===restart ? Math.min(action.at,state.at+12) :
      SHOTS.has(state.kind) || RECOVERY.has(state.kind) || state.kind==='cornerClear' ?
      state.at+Math.min(18,Math.floor((action.at-state.at)/2)) : state.at;
    if (SHOTS.has(action.kind)) {
      calls.push({at:start,until:action.at,kind:'shot',actor:action.actor});
      if (action.kind!=='wide') calls.push({at:action.at,kind:action.kind,actor:['save','deflect'].includes(action.kind) ? action.target : action.actor});
    } else if (action.kind==='cornerSetup') {
      calls.push({at:action.at,kind:'cornerSetup',actor:action.actor});
    } else if (action.kind==='cornerClear') {
      calls.push({at:start,until:action.at,kind:'corner',actor:action.actor});
      calls.push({at:action.at,kind:action.kind,actor:action.target});
    } else if (RECOVERY.has(action.kind)) {
      if (action.kind==='intercept') calls.push({at:start,until:action.at,kind:'pass',actor:action.actor});
      calls.push({at:action.at,kind:action.kind,actor:action.target});
    } else if (action.kind!=='restart') {
      calls.push({at:start,until:action.at,kind:action.kind,actor:action.actor,...(['pass','through','cross','switch','corner'].includes(action.kind)?{target:action.target}:{})});
    }
    const next=apply(field,state,action);
    if(Number.isInteger(next.supportTrait))calls.push({at:next.at,kind:'traitSupport',actor:next.supportTrait});
    if (Number.isInteger(next.pressTrait)) calls.push({at:next.at,kind:'traitPress',actor:next.pressTrait});
    if (field.coaching && next.at-state.at>1) frames.push(frame(routeFrame(field,state,next,action)));
    state=next;
    frames.push(frame(state));
  }
  if (state.at<end) frames.push(frame({...state,at:end}));
  return {frames,calls,end,restart,ids:field.players.map(player=>player.id)};
}
