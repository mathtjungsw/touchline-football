import {lineupSlots} from './formation.js';
import {matchTimeline} from './match-time.js';
import {tacticalActions,attackWidth} from './tactical.js';
import {contributions} from './player-leaders.js';

const cache=new WeakMap();
const completePass=new Set(['pass','through','switch','cross','corner']);
const shots=new Set(['goal','save','wide','deflect']);
const losses=new Set(['intercept','tackle','cornerClear']);
const restartKinds=new Set(['restart','goalKick','cornerSetup']);
const sideOf=i=>Number(i>=11);
const third=(side,point)=> (side?1-point[0]:point[0])>=2/3;
const slot=(side,y)=>Math.min(2,Math.floor(3*attackWidth(side,y)));

function chart(){
  return {lanes:[0,0,0],crosses:0,connected:0,passes:0,losses:0,shots:0,breaks:[],chances:[],sequences:[]};
}

export function playerGrade(row){
  const {position,goals,assists,passes,recoveries,targets,saves,losses,conceded}=row;
  const completions=Math.min(60,passes*(position==='MF'?3:2));
  const recoveriesScore=Math.min(150,recoveries*(position==='DF'?18:position==='MF'?13:10));
  const shooting=Math.min(60,targets*(position==='FW'?15:10));
  const stopping=Math.min(250,saves*28);
  const penalty=conceded*(position==='GK'?25:position==='DF'?10:0)+Math.min(100,losses*8);
  const exact=Math.min(1000,Math.max(100,600+goals*100+assists*60+completions+recoveriesScore+shooting+stopping-penalty));
  const role=position==='GK'?stopping:position==='DF'?recoveriesScore:position==='MF'?completions+assists*60:shooting+goals*100;
  return {exact,score:Math.round(exact/10),role};
}

function tieKey(result,entry){
  let n=2166136261;
  for(const ch of [result.kickoff,entry.side?result.away:result.home,entry.id].join('/'))n=Math.imul(n^ch.charCodeAt(0),16777619);
  return n>>>0;
}

// The simulation stores attacking coordinates. Never analyse mirrored replay frames.
export function matchMetrics(result){
  if(cache.has(result))return cache.get(result);
  if(!result.homeLineup || !result.awayLineup || typeof result.moves!=='string')return null;
  const teams=[result.homeLineup,result.awayLineup];
  const rows=teams.flatMap((lineup,side)=>lineupSlots(lineup).map(({pos},i)=>({
    index:i+11*side,side,id:lineup.ids[i],position:pos,passes:0,recoveries:0,targets:0,losses:0,
    goals:0,assists:0,saves:0,conceded:side?result.homeGoals:result.awayGoals
  })));
  for(const credit of contributions(result)){
    const row=rows.find(r=>r.side===credit.side && r.id===credit.playerId);
    if(row)row[credit.stat]++;
  }
  const {end,restart}=matchTimeline(result),charts=[chart(),chart()];
  let lastPoint=[.5,.5],previous=0,owner=-1,entered=false,cross=-10,turnover=-Infinity,step=0,from=0;
  for(const a of tacticalActions(result,end)){
    const {actor,target,kind,at,point}=a;
    const half=restart && at>=restart ? restart : 0;
    const side=sideOf(actor),team=charts[side];
    if(half>previous || restartKinds.has(kind) || owner!==side){
      owner=side;entered=false;cross=-10;turnover=-Infinity;from=Math.max(half,previous);
    }
    if(losses.has(kind)){
      rows[actor].losses++;rows[target].recoveries++;team.losses++;
      owner=sideOf(target);entered=false;cross=-10;turnover=at;from=Math.max(half,previous);
    } else if(completePass.has(kind) && actor!==target && side===sideOf(target)){
      rows[actor].passes++;team.passes++;
      if(kind==='cross'){cross=step;team.crosses++;}
    }
    if(shots.has(kind)){
      team.shots++;
      if(kind==='save')rows[actor].targets++;
      const linked=step-cross<=5;
      if(linked)team.connected++;
      const chance={at,actor,kind,side,lane:slot(side,lastPoint[1]),start:Math.max(half,from,at-195),linked,turnover};
      team.chances.push(chance);
      if(at-turnover<=15)charts[1-side].breaks.push(chance);
      owner=-1;cross=-10;
    } else if(!entered && !restartKinds.has(kind) && third(owner,point)){
      const lane=slot(owner,point[1]);
      charts[owner].lanes[lane]++;
      charts[owner].sequences.push({side:owner,actor:losses.has(kind)?target:actor,at,start:Math.max(half,from,at-185),lane});
      entered=true;
    }
    lastPoint=point;step++;previous=at;
  }
  for(const row of rows)Object.assign(row,playerGrade(row));
  const mvp=rows.slice().sort((a,b)=>b.exact-a.exact||b.role-a.role||tieKey(result,a)-tieKey(result,b))[0].index;
  const report={charts,rows,mvp};
  cache.set(result,report);
  return report;
}

export function ratingSummary(result,loans=result.loans){
  const metrics=matchMetrics(result);
  if(!metrics)return undefined;
  const {rows,mvp}=metrics;
  return {ids:rows.map(r=>r.id),positions:rows.map(r=>r.position),scores:rows.map(r=>r.score),mvp,
    loans:rows.filter(r=>loans?.[r.side?'away':'home']?.includes(r.id)).map(r=>r.index),
    tactics:[result.homeLineup.tactic,result.awayLineup.tactic]};
}

export function percentages(lanes){
  const count=lanes.reduce((a,b)=>a+b,0);
  if(!count)return null;
  const raw=lanes.map(n=>n*100/count),parts=raw.map(Math.floor);
  const order=[0,1,2].sort((a,b)=>(raw[b]-parts[b])-(raw[a]-parts[a]));
  for(let i=0,rest=100-parts[0]-parts[1]-parts[2];i<rest;i++)parts[order[i]]++;
  return parts;
}
