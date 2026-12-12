import {simulateMatch} from './game.js';
import {playoffResult} from './league.js';

export function runPreparedMatch(season,fixture,input,cards) {
  const {home,away}=input;
  const result=playoffResult(simulateMatch(season,fixture,home.lineup,away.lineup,cards,
    [home.abilities||{},away.abilities||{}],[home.boosts||{},away.boosts||{}]),fixture);
  if(result.ratings)result.ratings.loans=result.ratings.ids.flatMap((id,i)=>
    (i<11?home:away).loans?.includes(id)?[i]:[]);
  return result;
}

export function compactMatchResult(result) {
  const {homeGoals,awayGoals,shots,homePossession,events,moves,kicks,stoppage}=result;
  return JSON.stringify({homeGoals,awayGoals,shots,homePossession,events,moves,kicks,stoppage});
}
