import {simulateMatch} from './game.js';
import {playoffResult} from './league.js';

export function runPreparedMatch(season,fixture,input,cards) {
  const {home,away}=input;
  return playoffResult(simulateMatch(season,fixture,home.lineup,away.lineup,cards,
    [home.abilities,away.abilities],[home.boosts,away.boosts]),fixture);
}

export function compactMatchResult(result) {
  const {homeGoals,awayGoals,shots,homePossession,events,moves,kicks,stoppage}=result;
  return JSON.stringify({homeGoals,awayGoals,shots,homePossession,events,moves,kicks,stoppage});
}
