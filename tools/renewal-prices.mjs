import {createHash} from 'node:crypto';
import {cardSeasons,catalogRelease,dataset} from '../src/catalog.js';
import {contractBaseCost} from '../src/economy.js';

export function renewalPriceTable(season) {
  const profiles=Object.fromEntries(Object.entries({...dataset.overallWeights,...dataset.overallProfileWeights}).map(([key,map])=>{
    const weights=Object.values(map);
    return [key,{keys:Object.keys(map),weights,total:weights.reduce((sum,n)=>sum+n,0)}];
  }));
  const cards=Object.fromEntries(season.cards.map(card=>{
    const profile=profiles[card.profile]?card.profile:card.position;
    const {keys,weights,total}=profiles[profile];
    const ratings=keys.map(key=>card.attributes[key]);
    const cost=contractBaseCost(card);
    if(!Number.isInteger(cost) || ratings.some(n=>!Number.isInteger(n)))throw Error('계약 검증 자료가 없는 선수 '+card.id);
    const original=Math.round(5*ratings.reduce((sum,n,i)=>sum+n*weights[i],0)/total);
    return [card.id,[profile,cost,card.overall,original,...ratings]];
  }));
  const schema={format:1,profiles,cards};
  return {...schema,hash:createHash('sha256').update(JSON.stringify(schema)).digest('hex')};
}

export async function stageRenewalPrices(db,table='contract-renewals-v2') {
  const base=db.collection('cardRegistries').doc(catalogRelease).collection('seasons');
  let written=0;
  for(const season of cardSeasons){
    const doc=base.doc(season.season).collection('blocks').doc(table);
    const data=renewalPriceTable(season);
    if((await doc.get()).get('hash')===data.hash)continue;
    await doc.set(data);
    written++;
  }
  return written;
}
