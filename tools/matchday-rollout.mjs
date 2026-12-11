import {catalogRelease} from '../src/catalog.js';
import {decemberPreparationAt,decemberUpgrade} from '../src/league.js';
import {stageCardRelease} from './card-release.mjs';
import {refillEarnedPacks,refillGiftStock} from './rewards.mjs';

// The existing season job retries incomplete work after the planned December reopening.
export async function finishMatchdayRollout(db,system,config,random,now=Date.now()){
  if(now<decemberPreparationAt || config.catalogMaintenance || !config.deviceGames ||
      config.catalogRelease!==catalogRelease || config.matchdayStockV1===true)return false;
  if(config.rewardsFrom)await refillEarnedPacks(db,system,config,random,true);
  await refillGiftStock(db,config,random);
  await stageCardRelease(db);
  await system.update({matchdayStockV1:true});
  return true;
}

export function validateDecemberTable(patch,table){
  if(table.size!==Object.keys(patch.regularGames).length ||
      table.docs.some(doc=>{
        const row=patch.regularGames[doc.id];
        return !row || row.p!==doc.get('p') || row.lastMatch!==doc.get('lastMatch');
      }))throw Error('기존 순위 장부와 확정된 경기 수가 일치하지 않습니다.');
}

export async function prepareDecemberSeason(db,ref){
  return db.runTransaction(async tx=>{
    const patch=decemberUpgrade((await tx.get(ref)).data());
    if(!patch)return false;
    const table=await tx.get(ref.collection('table').select('p','lastMatch'));
    validateDecemberTable(patch,table);
    tx.update(ref,patch);
    return true;
  },{maxAttempts:2});
}
