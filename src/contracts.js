import {duplicateSlots} from './player-identity.js';
import {autoLineup,validateLineup} from './game.js';
import {DAY_MS} from './training.js';

export const CONTRACT_COST={C:2,B:3,A:5,S:8};
export const CONTRACT_POINTS={C:1,B:2,A:3,S:5};
export const contractEnd=(club,id,effectiveAt)=>club.contracts?.[id]??effectiveAt+90*DAY_MS;

export function quoteRenewal({club,id,materials,cards,protectedIds,effectiveAt,now}) {
  const target=cards.get(id);
  if (!target || !club.owned.includes(id)) throw new Error('보유한 선수를 선택하세요.');
  const unique=new Set(materials), used=new Set(protectedIds);
  if (!materials.length || materials.length>8 || unique.size!==materials.length ||
      materials.some(card=>!club.owned.includes(card) || !cards.has(card) || card===id || used.has(card))) {
    throw new Error('선발과 훈련 선수는 재료에서 제외하고, 같은 카드를 한 번만 선택하세요.');
  }
  const points=materials.reduce((sum,card)=>sum+CONTRACT_POINTS[cards.get(card).tier],0);
  const cost=CONTRACT_COST[target.tier];
  return {points,cost,expires:Math.max(now,contractEnd(club,id,effectiveAt))+30*DAY_MS};
}

export function contractLineup(club,lineup,cards,effectiveAt,kickoff) {
  const owned=club.owned.filter(id=>contractEnd(club,id,effectiveAt)>kickoff);
  const remaining=new Set(lineup.ids.filter(id=>owned.includes(id)));
  const draft=remaining.size===11&&!duplicateSlots(lineup.ids,cards).length?lineup:autoLineup(lineup,owned,cards,remaining);
  return validateLineup(draft,owned,cards)?draft:null;
}
