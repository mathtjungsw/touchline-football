import {playoffField} from './league.js';
import {matchState} from './game.js';
import {playerLeaders} from './player-leaders.js';

export const AWARD_NAMES={goals:'득점왕',assists:'도움왕',saves:'선방왕'};
export const supportPackIds=sid=>['b-'+sid+'-1','b-'+sid+'-2'];

const rankedLabels={r:'정규시즌 순위 보상',p:'플레이오프 순위 보상',g:'정규시즌 성장 격려',h:'플레이오프 성장 격려'};
const rankedId=/^z-s([1-9]\d{0,6})-([rpgh])-([1-9]|10)$/;
export const isRankedPack=id=>rankedId.test(id);

export function rankedPackLabel(id){
  const match=id.match(rankedId);
  return match ? '시즌 '+match[1]+' '+rankedLabels[match[2]] : '';
}

export function rankedSeason(season,first){
  return first>0 && season?.format>=2 && season.number>=first;
}

export function rankedPlacements(season,stage,first,now){
  const seeds=season?.seeds ? (stage==='playoff'?playoffField(season):season.seeds) : [];
  if(!rankedSeason(season,first) || seeds.length<2 || season.phase==='regular' || !season.regularEnd || season.regularEnd>now)return [];
  let order=seeds;
  if(stage==='playoff'){
    const final=season.byMatch?.p2m1;
    if(!season.closedAt || season.closedAt>now || season.earlyClose || !final ||
      ![final.home,final.away].includes(season.champion))return [];
    const finalists=[season.champion,season.champion===final.home?final.away:final.home];
    const contenders=['p4m1','p4m2'].flatMap(id=>{
      const match=season.byMatch[id];
      return match?[match.home,match.away]:[];
    });
    const quarterfinalists=['p8m1','p8m2','p8m3','p8m4'].flatMap(id=>{
      const match=season.byMatch[id];
      return match?[match.home,match.away]:[];
    });
    const earlier=seeds.filter(id=>!finalists.includes(id) && !contenders.includes(id));
    order=[...finalists,...seeds.filter(id=>!finalists.includes(id) && contenders.includes(id)),
      ...earlier.filter(id=>quarterfinalists.includes(id)),...earlier.filter(id=>!quarterfinalists.includes(id))];
  }
  const regular=stage==='regular';
  return order.map((id,index)=>{
    const growthPacks=index>=order.length-2?2:0;
    const rankPacks=index===0?(regular?10:6):index===1?(regular?6:4):
      growthPacks?(regular?2:1):regular?4:index<4?3:2;
    return {id,rank:index+1,rankPacks,growthPacks};
  });
}

export function rankedPackIds(season,uid,first,now){
  const numbered=(kind,count)=>Array.from({length:count},(_,index)=>'z-'+season.id+'-'+kind+'-'+(index+1));
  return ['regular','playoff'].flatMap(stage=>{
    const reward=rankedPlacements(season,stage,first,now).find(row=>row.id===uid);
    if(!reward)return [];
    const regular=stage==='regular';
    return [...numbered(regular?'r':'p',reward.rankPacks),...numbered(regular?'g':'h',reward.growthPacks)];
  });
}

export function seasonPrizes(season,results,now,rankedPacksFrom=0){
  const awards={};
  for(const [award,rows] of Object.entries(playerLeaders(season,results,now,Infinity))){
    for(const {clubId,playerId} of rows.filter(row=>row.rank===1)){
      const club=awards[clubId]||={};
      (club[playerId]||=[]).push(award);
    }
  }
  const last=season.seeds?.at(-1);
  const founders=season.founders?.length||0;
  const played=season.fixtures.filter(f=>!f.playoff && [f.home,f.away].includes(last) && matchState(f,results[f.id],now)==='past').length;
  return {awards,support:!rankedSeason(season,rankedPacksFrom) && founders>=4 && last && played>=2*(founders-1) ? last : ''};
}

