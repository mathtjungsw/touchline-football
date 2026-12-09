import original from '../data/players-2010-11.json' with {type:'json'};
import next from '../data/players-2011-12.json' with {type:'json'};

export const originalSeason=original.season;
export const cardSeasons=[original,next];
export const cardSeason=card=>card.season || originalSeason;
export const dataset={...original,
  clubs:cardSeasons.flatMap(season=>season.clubs),
  cards:cardSeasons.flatMap(season=>season.cards),
};

export function availableCards(config) {
  const enabled=config?.cardSeasons || [originalSeason];
  return cardSeasons.filter(season=>enabled.includes(season.season)).flatMap(season=>season.cards);
}
