import {lineupSlots} from './formation.js';

const average=values=>values.length ? (values.reduce((total,value)=>total+value,0)/values.length).toFixed(1) : '—';

export function lineupStrength(lineup,cardFor) {
  const players=lineupSlots(lineup).map((slot,index)=>({slot,card:cardFor(lineup.ids[index])}));
  const scores=players.filter(({card})=>card).map(({card})=>card.overall);
  const lines=Object.fromEntries(['GK','DF','MF','FW'].map(position=>[
    position,average(players.flatMap(({slot,card})=>slot.pos===position && card ? [card.overall]:[])),
  ]));
  return {players,lines,total:scores.length===11?average(scores):'—'};
}
