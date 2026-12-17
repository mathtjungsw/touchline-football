import {matchState} from './game.js';
import {HOME_AWAY_LIMIT} from './league.js';

const MAX_ENUMERATED_MATCHES=8;
const MAX_GOALS=40;
const outcomes=[[[3,1,40,1,40],[0,-40,-1,0,39]],[[1,0,0,0,40],[1,0,0,0,40]],[[0,-40,-1,0,39],[3,1,40,1,40]]];
const SAME=0,UNCERTAIN=null;

function finalSchedule(season) {
  return !!season.closedAt || !season.rolling || (season.format>=2 ?
    !!season.regularEnd || season.phase!=='regular' : season.published>=season.rounds);
}

function range(row,games,usesParticipation,guaranteed=false) {
  return [[Number(usesParticipation && (row.p>0 || guaranteed && games>0)),Number(usesParticipation && (row.p>0 || games>0))],
    [row.pts,row.pts+3*games],[row.gd-MAX_GOALS*games,row.gd+MAX_GOALS*games],[row.gf,row.gf+MAX_GOALS*games]];
}

function exactAgainst(range,value) {
  return range.every(([low,high],field)=>low===value[field][0] && high===value[field][1]);
}

function compare(table,a,b,head) {
  for(let field=0;field<table[a].length;field++){
    const [low,high]=table[a][field], [otherLow,otherHigh]=table[b][field];
    if(low>otherHigh)return 1;
    if(high<otherLow)return -1;
    if(low!==high || otherLow!==otherHigh)return UNCERTAIN;
  }
  let pts=0,gd=0;
  for(let i=0;i<table.length;i++){
    const possible=table[i].every(([low,high],field)=>low<=table[a][field][0] && high>=table[a][field][0]);
    if(!possible)continue;
    if(!exactAgainst(table[i],table[a]))return UNCERTAIN;
    const first=head[a]?.[i],second=head[b]?.[i];
    pts+=(first?.pts||0)-(second?.pts||0);
    gd+=(first?.gd||0)-(second?.gd||0);
  }
  return Math.sign(pts||gd);
}

function provenRank(table,index,head) {
  let rank=1,shared=false;
  for(let rival=0;rival<table.length;rival++){
    if(rival===index)continue;
    const order=compare(table,index,rival,head);
    if(order===UNCERTAIN)return null;
    if(order<0)rank++;
    if(order===SAME)shared=true;
  }
  return {rank,shared};
}

function adjust(team,[pts,gdMin,gdMax,gfMin,gfMax],sign){
  team[1][0]+=sign*pts;team[1][1]+=sign*pts;
  team[2][0]+=sign*gdMin;team[2][1]+=sign*gdMax;
  team[3][0]+=sign*gfMin;team[3][1]+=sign*gfMax;
}

let memo;
export function confirmedRanks(season,rows,results,now) {
  const empty=new Map();
  if(rows.length<2 || !season.fixtures.length)return empty;
  const preview=season.schedulePreview?.fixtures;
  const fixed=finalSchedule(season)||!!preview?.length;
  if(!fixed && season.format<2)return empty;
  const clubs=rows.map(row=>row.id);
  const index=new Map(clubs.map((id,i)=>[id,i]));
  // The next round is also present in the online preview. Include each
  // scheduled match exactly once, and never invent unregistered clubs.
  const byId=new Map();
  for(const f of [...season.fixtures,...(preview||[])]){
    if(!byId.has(f.id))byId.set(f.id,f);
  }
  const fixtures=[...byId.values()].filter(f=>!f.cancelled&&!f.playoff&&!f.cup);
  if(fixtures.some(f=>!index.has(f.home) || !index.has(f.away)))return empty;
  const games=fixtures.map(f=>{
    const score=matchState(f,results[f.id],now)==='past'?results[f.id]:null;
    return [index.get(f.home),index.get(f.away),score?.homeGoals??null,score?.awayGoals??null];
  });
  const key=JSON.stringify([season.id,fixed,season.format,season.gamesPerVenue,rows.map(r=>[r.id,r.p,r.pts,r.gd,r.gf,r.rank]),games]);
  if(memo?.key===key)return memo.ranks;
  const ranks=calculateRanks(season,rows,games,fixed);
  memo={key,ranks};
  return ranks;
}

function calculateRanks(season,rows,games,fixed){
  const ranks=new Map();
  const open=games.filter(game=>game[2]===null);
  if(fixed && !open.length){
    if(games.length)for(const {id,rank} of rows)ranks.set(id,{rank,shared:rows.some(row=>row.id!==id && row.rank===rank)});
    return ranks;
  }
  const useParticipation=season.format>=2;
  const paired=Array.from({length:rows.length},()=>Array(rows.length).fill(0));
  const head=Array.from({length:rows.length},()=>[]);
  const remaining=rows.map(()=>0);
  for(const [a,b,h,g] of games){
    paired[a][b]++;
    if(h===null){remaining[a]++;remaining[b]++;continue;}
    const record=(i,j,scored,allowed)=>{
      const edge=head[i][j]??={pts:0,gd:0};
      edge.pts+=scored>allowed?3:Number(scored===allowed);
      edge.gd+=scored-allowed;
    };
    record(a,b,h,g);record(b,a,g,h);
  }
  const perVenue=season.gamesPerVenue??HOME_AWAY_LIMIT;
  const table=rows.map((row,i)=>{
    let gamesLeft=remaining[i];
    if(!fixed && season.format===3){
      for(let j=0;j<rows.length;j++){
        if(i!==j)gamesLeft+=Math.max(0,perVenue-paired[i][j])+Math.max(0,perVenue-paired[j][i]);
      }
    }else if(!fixed)gamesLeft=Math.max(gamesLeft,2*HOME_AWAY_LIMIT-row.p);
    return range(row,gamesLeft,useParticipation,fixed);
  });
  rows.forEach(({id},i)=>{const r=provenRank(table,i,head);if(r)ranks.set(id,r);});
  if(!fixed || open.length>MAX_ENUMERATED_MATCHES || ranks.size===rows.length)return ranks;

  const scenario=rows.map((row,i)=>range({...row,p:row.p+remaining[i]},0,useParticipation));
  const unsettled=new Map(rows.flatMap(({id},i)=>ranks.has(id)?[]:[[i,null]]));
  function visit(n){
    if(!unsettled.size)return;
    if(n===open.length){
      for(const [i,before] of unsettled){
        const r=provenRank(scenario,i,head);
        if(!r || before && (before.rank!==r.rank || before.shared!==r.shared))unsettled.delete(i);
        else if(!before)unsettled.set(i,r);
      }
      return;
    }
    const [a,b]=open[n];
    for(const [home,away] of outcomes){
      adjust(scenario[a],home,1);adjust(scenario[b],away,1);
      visit(n+1);
      adjust(scenario[a],home,-1);adjust(scenario[b],away,-1);
    }
  }
  visit(0);
  for(const [i,rank] of unsettled)ranks.set(rows[i].id,rank);
  return ranks;
}
