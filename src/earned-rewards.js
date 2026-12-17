import {LIVE_MS,matchState} from './game.js';

export const isMatchReward=id=>/^m-s\d+-[rpc]\d+m\d+$/.test(id);
export const isQuizReward=id=>/^q-\d+-[0-4]$/.test(id);
export const isSupportReward=id=>/^b-s\d+-[12]$/.test(id);
export const isEarnedReward=id=>isMatchReward(id) || isQuizReward(id) || isSupportReward(id);
export function earnedStockWaiting(profile,id){
  if(!isEarnedReward(id) || profile.pendingReward===id)return false;
  const through=profile.earnedThrough ?? (profile.rewardStockLow?0:undefined);
  return through!==undefined && (profile.rewardOpened||0)>=through;
}
export const rewardDeckId=sequence=>'earned-'+sequence;

export function matchRewardIds(season,results,now,clubId,rewardsFrom) {
  if (!season || !rewardsFrom) return [];
  return season.fixtures.filter(fixture=>fixture.kickoff+LIVE_MS>=rewardsFrom &&
    (fixture.home===clubId || fixture.away===clubId) && matchState(fixture,results[fixture.id],now)==='past')
    .map(fixture=>'m-'+season.id+'-'+fixture.id);
}

export function unopenedRewards(club,season,results,now,clubId,rewardsFrom) {
  if (!rewardsFrom) return {matches:[],quizzes:[],support:[]};
  const used=new Set(club?.receiptIds);
  const matches=[...(club?.pastPacks || []).filter(isMatchReward),...matchRewardIds(season,results,now,clubId,rewardsFrom)];
  return {
    matches:[...new Set(matches)].filter(id=>!used.has(id)),
    quizzes:(club?.quizEarned || []).filter(id=>!used.has(id)),
    support:(club?.pastPacks||[]).filter(id=>isSupportReward(id) && !used.has(id)),
  };
}
