import dataset from '../data/players-2010-11.json';

export {dataset};
export const cards=new Map(dataset.cards.map(card=>[card.id,card]));
const requests=new Map();

export function needsCardDetails(ids) {
  return ids.some(id=>cards.has(id) && !cards.get(id).attributes);
}

export async function loadCardDetails(ids) {
  const missing=new Set(ids.flatMap(id=>{
    const card=cards.get(id);
    return card && !card.attributes?[card.league]:[];
  }));
  await Promise.all([...missing].map(league=>{
    if (!requests.has(league)) {
      const request=fetch(new URL('cards/'+dataset.detailVersion+'/'+league+'.json',document.baseURI))
        .then(response=>{
          if (!response.ok) throw new Error('선수 능력치를 불러오지 못했습니다.');
          return response.json();
        })
        .then(attributes=>{
          for (const [id,entry] of Object.entries(attributes)) cards.get(id).attributes=entry;
          if (dataset.cards.some(card=>card.league===league && !card.attributes)) {
            throw new Error('선수 능력치 자료를 확인하지 못했습니다.');
          }
        }).catch(error=>{
          requests.delete(league);
          throw error;
        });
      requests.set(league,request);
    }
    return requests.get(league);
  }));
}
