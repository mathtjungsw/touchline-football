import {contractLineupFor,condition,wearContracts} from './economy.js';
import {cardEnhancement} from './training.js';

export function gameSide(lineup,projection,outstanding,cards,starterIds) {
  const wallet={players:structuredClone(projection.players||{})};
  for (const receipt of outstanding) wearContracts(wallet,receipt.used,[]);
  const side=contractLineupFor(lineup,projection.owned,cards,wallet,starterIds);
  side.boosts=Object.fromEntries(side.lineup.ids.filter(id=>!side.loans.includes(id) && condition(wallet,id).level)
    .map(id=>[id,cardEnhancement(condition(wallet,id))]));
  return side;
}

export function matchReceipt(result,uid,seq,sid,mid) {
  const home=result.home===uid;
  const lineup=home ? result.homeLineup : result.awayLineup;
  return {seq,sid,mid,used:lineup.ids.filter(id=>!result.loans[home?'home':'away'].includes(id)),kickoff:result.kickoff,
    ready:result.broadcastAt+120000};
}
