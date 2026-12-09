import {cardSeason,cardSeasons,dataset} from './catalog.js';

export {dataset};
export const cards=new Map(dataset.cards.map(card=>[card.id,card]));
const requests=new Map();
const seasons=new Map(cardSeasons.map(season=>[season.season,season]));

export function needsCardDetails(ids) {
  return ids.some(id=>cards.has(id) && !cards.get(id).attributes);
}

export async function loadCardDetails(ids) {
  const missing=new Map();
  for (const id of ids) {
    const card=cards.get(id);
    if (card && !card.attributes) {
      const season=seasons.get(cardSeason(card));
      missing.set(season.detailVersion+'/'+card.league,{season,league:card.league});
    }
  }
  await Promise.all([...missing].map(([path,{season,league}])=>{
    if (!requests.has(path)) {
      const request=fetch(new URL('cards/'+path+'.json',document.baseURI))
        .then(response=>{
          if (!response.ok) throw new Error('선수 능력치를 불러오지 못했습니다.');
          return response.json();
        })
        .then(attributes=>{
          const entries=season.cards.filter(card=>card.league===league);
          if (entries.some(card=>!attributes[card.id])) {
            throw new Error('선수 능력치 자료를 확인하지 못했습니다.');
          }
          for (const card of entries) card.attributes=attributes[card.id];
        }).catch(error=>{
          requests.delete(path);
          throw error;
        });
      requests.set(path,request);
    }
    return requests.get(path);
  }));
}
