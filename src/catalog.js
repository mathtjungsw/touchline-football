import original from '../data/players-2010-11.json' with {type:'json'};
import season2011 from '../data/players-2011-12.json' with {type:'json'};
import season2012 from '../data/players-2012-13.json' with {type:'json'};
import scouting from '../data/scouting.json' with {type:'json'};

export const originalSeason=original.season;
export const cardSeasons=[original,season2011,season2012];
for (const season of cardSeasons) {
  for (const card of season.cards) {
    const profile=scouting[card.id];
    if (!profile) continue;
    card.scouting={...profile};
    if (profile.country==='KR' && card.tier==='S') card.scouting.trait=card.sourceQid==='Q50603' ? 'two-hearts' : 'quick-support';
    else if (card.tier!=='S') delete card.scouting.trait;
  }
}
export const cardSeason=card=>card.season || originalSeason;
export const dataset={...original,
  clubs:cardSeasons.flatMap(season=>season.clubs),
  cards:cardSeasons.flatMap(season=>season.cards),
};

export function availableCards(config) {
  const enabled=config?.cardSeasons || [originalSeason];
  return cardSeasons.filter(season=>enabled.includes(season.season)).flatMap(season=>season.cards);
}
