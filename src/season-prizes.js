import {matchState} from './game.js';
import {playerLeaders} from './player-leaders.js';

export const AWARD_NAMES={goals:'득점왕',assists:'도움왕',saves:'선방왕'};
export const supportPackIds=sid=>['b-'+sid+'-1','b-'+sid+'-2'];

export function seasonPrizes(season,results,now){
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
  return {awards,support:founders>=4 && last && played>=2*(founders-1) ? last : ''};
}

