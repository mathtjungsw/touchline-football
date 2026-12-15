import {contractLineupFor,condition} from './economy.js';
import {applyRecordedWear} from './squad-contracts.js';
import {dataset} from './catalog.js';
import {cardEnhancement,improveCard} from './training.js';

export function gameSide(lineup,projection,outstanding,cards,starterIds,positionVersion=2) {
  const wallet={players:structuredClone(projection.players||{})};
  const owned=new Set(projection.owned);
  for (const receipt of outstanding) applyRecordedWear(wallet,receipt,owned);
  const selection=starterIds[0]?.startsWith('loan-')?{get(id){
    const card=cards.get(id),state=wallet.players[id];
    return state?.level?improveCard(card,{},dataset.overallWeights,dataset.overallProfileWeights,cardEnhancement(state)):card;
  }}:cards;
  const pool=positionVersion===2?selection:{get(id){
    const card=selection.get(id);
    return card?.positions?{...card,positions:undefined}:card;
  }};
  const side=contractLineupFor(lineup,projection.owned,pool,wallet,starterIds);
  side.boosts=Object.fromEntries(side.lineup.ids.filter(id=>!side.loans.includes(id) && condition(wallet,id).level)
    .map(id=>[id,cardEnhancement(condition(wallet,id))]));
  return side;
}

export function matchReceipt(result,uid,seq,sid,mid,contractIds) {
  const home=result.home===uid;
  const lineup=home ? result.homeLineup : result.awayLineup;
  return {seq,sid,mid,used:lineup.ids.filter(id=>!result.loans[home?'home':'away'].includes(id)),kickoff:result.kickoff,
    ready:result.broadcastAt+120000,...(contractIds?{contractIds}:{})};
}
