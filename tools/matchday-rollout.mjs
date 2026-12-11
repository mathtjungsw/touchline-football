import {catalogRelease} from '../src/catalog.js';
import {decemberResumeAt} from '../src/league.js';
import {stageCardRelease} from './card-release.mjs';
import {refillEarnedPacks,refillGiftStock} from './rewards.mjs';

// The existing season job retries incomplete work after the planned December reopening.
export async function finishMatchdayRollout(db,system,config,random,now=Date.now()){
  if(now<decemberResumeAt || config.catalogMaintenance || !config.deviceGames ||
      config.catalogRelease!==catalogRelease || config.matchdayStockV1===true)return false;
  if(config.rewardsFrom)await refillEarnedPacks(db,system,config,random,true);
  await refillGiftStock(db,config,random);
  await stageCardRelease(db);
  await system.update({matchdayStockV1:true});
  return true;
}
