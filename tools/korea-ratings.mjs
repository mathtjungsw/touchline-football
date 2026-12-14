import {createHash} from 'node:crypto';
import {cardSeasons,catalogRelease} from '../src/catalog.js';
import {KOREA_RATINGS_AT} from '../src/game.js';
import {catalogBuckets} from './card-release.mjs';
import {renewalPriceTable,stageRenewalPrices} from './renewal-prices.mjs';

const hash=buckets=>createHash('sha256').update(JSON.stringify(buckets)).digest('hex');
const editions=()=>cardSeasons.map(data=>{
  const original={...data,cards:data.cards.map(card=>({...card,...card.previousRatings}))};
  const groups=catalogBuckets(data),old=catalogBuckets(original);
  const buckets=Object.fromEntries(groups.map(g=>[g.key,g.hash]));
  return {season:data.season,buckets,hash:hash(buckets),prices:renewalPriceTable(data).hash,
    previous:hash(Object.fromEntries(old.map(g=>[g.key,g.hash]))),
    changes:groups.filter((g,i)=>g.hash!==old[i].hash)};
});

// Prepare immutable blocks first. Only the final transaction switches live pointers.
export async function publishKoreaRatings(db,mode){
  if(!['stage','activate','verify'].includes(mode))throw Error('Unknown rating operation');
  const system=db.doc('system/league');
  if((await system.get()).get('catalogRelease')!==catalogRelease)throw Error('Unexpected card release');
  const list=editions().map(row=>({...row,ref:db.doc('cardRegistries/'+catalogRelease+'/seasons/'+row.season)}));
  const blocks=list.flatMap(row=>row.changes.map(g=>({...g,ref:row.ref.collection('blocks').doc(g.hash)})));
  const docs=await db.getAll(...blocks.map(g=>g.ref),{fieldMask:['hash']});
  let written=0;
  for(const [i,g] of blocks.entries()){
    if(docs[i].get('hash')===g.hash)continue;
    if(mode!=='stage'||docs[i].exists)throw Error('Rating block mismatch '+g.hash);
    await g.ref.create({cards:g.cards,hash:g.hash});
    written++;
  }
  if(mode==='stage')return {written,prices:await stageRenewalPrices(db)};
  return db.runTransaction(async tx=>{
    const [cfg,...indexes]=await tx.getAll(system,...list.map(row=>row.ref));
    const prices=await tx.getAll(...list.map(row=>row.ref.collection('blocks').doc('contract-renewals-v2')),{fieldMask:['hash']});
    if(cfg.get('catalogRelease')!==catalogRelease)throw Error('Unexpected card release');
    const live=cfg.get('koreaRatingsAt')===KOREA_RATINGS_AT;
    if(!live&&(mode==='verify'||cfg.get('koreaRatingsAt')))throw Error('Rating version mismatch');
    for(const [i,row] of list.entries()){
      if(prices[i].get('hash')!==row.prices||indexes[i].get('hash')!==(live?row.hash:row.previous))
        throw Error('Unexpected rating data '+row.season);
      if(!live)tx.update(row.ref,{hash:row.hash,buckets:row.buckets});
    }
    if(!live)tx.update(system,{koreaRatingsAt:KOREA_RATINGS_AT});
    return {seasons:list.length,blocks:blocks.length,kickoff:KOREA_RATINGS_AT};
  });
}
