export const DAY_MS=86_400_000;
export const TRAIN_MS=14*DAY_MS;
export const COACH_NAMES={
  head:'수석코치', GK:'골키퍼 코치', DF:'수비수 코치', MF:'미드필더 코치', FW:'공격수 코치',
};
export const emptyWorkshop=()=>({coaches:[],slots:['','','']});

export function discountFor(coaches,position) {
  return (coaches.includes('head')?10:0)+(coaches.includes(position)?15:0);
}
const millis=time=>typeof time==='number'?time:time?.toMillis();
export function trainingEnds(session) {
  return millis(session.started)+TRAIN_MS*(100-session.discount)/100;
}

export function trainingTarget(profile,skill,discount) {
  const grown=Object.keys(profile?.stamps?.[skill]||{}).length;
  const trained=grown-(profile?.awardCounts?.[skill]||0);
  return Math.ceil([10,15,20][Math.min(2,Math.max(0,trained))]*(100-discount)/100);
}

export function matchTrainingStatus(session,games,now) {
  const start=millis(session.started);
  const finished=games.filter(game=>game.kickoff>start && game.ready<=now);
  const target=session.matchTarget;
  return {played:Math.min(finished.length,target),target,first:finished[0]?.seq,ready:finished.length>=target};
}

export function addGrowthStamp(profile,skill,stamp) {
  const stamps=profile?.stamps||{}, previous=stamps[skill]||{};
  const key=['first','second','third'][Object.keys(previous).length];
  return {...stamps,[skill]:{...previous,[key]:stamp}};
}

export function growthAt(history,cutoff=Infinity) {
  return Object.fromEntries(Object.entries(history||{}).flatMap(([skill,times])=>{
    const count=times.filter(time=>millis(time)<cutoff).length;
    return count?[[skill,count]]:[];
  }));
}

export function cardEnhancement(state) {
  return state.upgradeGains ? {legacyLevel:state.legacyLevel,upgradeGains:state.upgradeGains} : state.level||0;
}

export function upgradedAttributes(card,increases,enhancement) {
  const legacyLevel=typeof enhancement==='number'?enhancement:enhancement.legacyLevel;
  const attributes={...card.attributes};
  const upgradeGains={};
  for(const [skill,base] of Object.entries(attributes)){
    const gain=Math.min(20-base,legacyLevel)+(enhancement.upgradeGains?.[skill]||0);
    if(gain>0)upgradeGains[skill]=gain;
    attributes[skill]=Math.min(20,base+gain+Math.min(3,increases?.[skill]||0));
  }
  return {attributes,upgradeGains};
}

export function improveCard(card,increases,weights,profileWeights,enhancement=0) {
  if (!card?.attributes || (!enhancement && !Object.keys(increases||{}).length)) return card;
  const {attributes,upgradeGains}=upgradedAttributes(card,increases,enhancement);
  const weight=profileWeights[card.profile]||weights[card.position];
  const total=Object.values(weight).reduce((sum,value)=>sum+value,0);
  const weighted=values=>Object.entries(weight).reduce((sum,[key,value])=>sum+values[key]*value,0);
  const improved=Math.round(5*weighted(attributes)/total);
  const initial=Math.round(5*weighted(card.attributes)/total);
  return {...card,attributes,overall:Math.min(100,card.overall+improved-initial),increases,upgradeGains};
}

export function boostedCards(cards,increases,enhancements) {
  return {get(id) {
    const card=cards.get(id);
    const skills=increases?.[id];
    const enhancement=enhancements?.[id]||0;
    if (!card || (!skills && !enhancement)) return card;
    const {attributes}=upgradedAttributes(card,skills,enhancement);
    return {...card,attributes};
  }};
}
