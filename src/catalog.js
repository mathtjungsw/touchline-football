import awards from '../data/awards.json' with {type:'json'};
import {promote,promoteGrades} from './ss.js';
import {indexPeople} from './player-identity.js';
import koreaRatings from '../data/korea-ratings.json' with {type:'json'};
import original from '../data/players-2010-11.json' with {type:'json'};
import season2011 from '../data/players-2011-12.json' with {type:'json'};
import season2012 from '../data/players-2012-13.json' with {type:'json'};
import season2013 from '../data/players-2013-14.json' with {type:'json'};
import season2014 from '../data/players-2014-15.json' with {type:'json'};
import season2015 from '../data/players-2015-16.json' with {type:'json'};
import season2016 from '../data/players-2016-17.json' with {type:'json'};
import season2017 from '../data/players-2017-18.json' with {type:'json'};
import season2018 from '../data/players-2018-19.json' with {type:'json'};
import season2019 from '../data/players-2019-20.json' with {type:'json'};
import season2020 from '../data/players-2020-21.json' with {type:'json'};
import season2021 from '../data/players-2021-22.json' with {type:'json'};
import season2022 from '../data/players-2022-23.json' with {type:'json'};
import season2023 from '../data/players-2023-24.json' with {type:'json'};
import season2024 from '../data/players-2024-25.json' with {type:'json'};
import season2026 from '../data/players-2026-27.json' with {type:'json'};
import season2009 from '../data/players-2009-10.json' with {type:'json'};
import season2008 from '../data/players-2008-09.json' with {type:'json'};
import season2007 from '../data/players-2007-08.json' with {type:'json'};
import season2006 from '../data/players-2006-07.json' with {type:'json'};
import season2005 from '../data/players-2005-06.json' with {type:'json'};
import season2004 from '../data/players-2004-05.json' with {type:'json'};
import season2003 from '../data/players-2003-04.json' with {type:'json'};
import season2002 from '../data/players-2002-03.json' with {type:'json'};
import season2001 from '../data/players-2001-02.json' with {type:'json'};
import season2000 from '../data/players-2000-01.json' with {type:'json'};
import season2025 from '../data/players-2025-26.json' with {type:'json'};
import positions from '../data/positions-v2.json' with {type:'json'};
import scouting from '../data/scouting.json' with {type:'json'};

export const originalSeason=original.season;
export const cardSeasons=[original,season2011,season2012,season2013,season2014,season2015,season2016,season2017,season2018];
export const allCardSeasons=[...cardSeasons,season2019,season2020,season2021,season2022,season2023,season2024,season2025,season2026,season2009,season2008,season2007,season2006,season2005,season2004,season2003,season2002,season2001,season2000];
// Stable registry namespace used by existing gifts and live rules. cardSeasons controls availability.
export const expandedCardSeasons=cardSeasons.map(season=>season.season);
export const catalogRelease='cards-2017-18';
const feet=new Map();
for (const season of allCardSeasons) {
  for (const card of season.cards) {
    if (!card.nameKo || card.ssBefore) continue;
    if(positions[card.id])card.positions=positions[card.id];
    card.scouting={...scouting[card.id],...card.scouting};
    if(card.sourceQid&&card.scouting.foot)feet.set(card.sourceQid,card.scouting.foot);
    if((season.season>='2019-20'||season.season<'2010-11')&&!card.scouting.foot){
      const known=feet.get(card.sourceQid);
      card.scouting.foot=known||(/^(LB|LWB|LM|LW)[,|]/.test(card.positions)?'왼발':'오른발')+' (추정)';
    }
    if (card.country==='KR' || card.scouting.country==='KR') {
      card.scouting.country='KR';
      if(!Object.hasOwn(card,'legacyTrait')){
        card.legacyTrait=card.tier==='S' ? (card.sourceQid==='Q50603'?'two-hearts':'quick-support') : null;
        if(card.tier!=='S')card.legacyTier=card.tier;
      }
      const rating=koreaRatings[card.id];
      if(rating && !card.previousRatings){
        card.previousRatings={overall:card.overall,attributes:card.attributes};
        card.overall=rating.overall;
        card.attributes={...card.attributes,...rating.skills};
      }
      card.tier='S';
      card.scouting.trait=card.sourceQid==='Q50603' ? 'two-hearts' : 'quick-support';
    }
    else if (card.tier!=='S') delete card.scouting.trait;
    promote(card,awards.cards[card.id],original.overallProfileWeights[card.profile]||original.overallWeights[card.position]);
  }
  promoteGrades(season,original);
}
export const cardSeason=card=>card.season || card.id.slice(card.id.indexOf('-')+1,card.id.indexOf('-')+8) || originalSeason;
export const dataset={...original,
  clubs:cardSeasons.flatMap(season=>season.clubs),
  cards:cardSeasons.flatMap(season=>season.cards),
};

export const allCards=allCardSeasons.flatMap(s=>s.cards);
if(allCards.every(c=>c.nameKo))indexPeople(allCards);

export function activateEditions(enabled=[]){
  const added=[];
  for(const edition of allCardSeasons.slice(cardSeasons.length)){
    if(!enabled.includes(edition.season))break;
    cardSeasons.push(edition);
    dataset.cards.push(...edition.cards);
    dataset.clubs.push(...edition.clubs);
    added.push(edition);
  }
  return added;
}

export function availableCards(config) {
  const enabled=config?.cardSeasons || [originalSeason];
  return allCardSeasons.filter(season=>enabled.includes(season.season)).flatMap(season=>season.cards);
}
