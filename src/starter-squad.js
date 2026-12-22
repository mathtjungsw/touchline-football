import {person} from './player-identity.js';
import {positionsOf} from './player-positions.js';
// The first four defenders and midfielders are ordered for the initial 4-4-2.
const places={GK:['GK','GK'],DF:['LB','CB','CB','RB',null],MF:['LM','CM','CM','RM',null],FW:['ST','ST',null]};

export function drawStarterSquad(cards,random=Math.random) {
  const ids=[],names=new Set(),people=new Set();
  for(const [position,roles] of Object.entries(places)){
    const ranked=cards.filter(card=>card.tier==='C' && card.position===position)
      .sort((a,b)=>a.overall-b.overall || a.id.localeCompare(b.id));
    const cutoff=ranked[Math.max(roles.length,Math.ceil(ranked.length/5))-1]?.overall;
    const pool=ranked.filter(card=>card.overall<=cutoff);
    for(const role of roles){
      const free=pool.filter(card=>!names.has(card.name) && !people.has(person(card)));
      const main=role ? free.filter(card=>positionsOf(card).main.includes(role)) : free;
      const other=main.length || !role ? [] : free.filter(card=>positionsOf(card).other.includes(role));
      const candidates=main.length?main:other.length?other:free;
      if(!candidates.length)throw new Error('시작 선수 후보가 부족합니다. '+position);
      const card=candidates[Math.floor(random()*candidates.length)];
      ids.push(card.id);names.add(card.name);
      people.add(person(card));
    }
  }
  return ids;
}
