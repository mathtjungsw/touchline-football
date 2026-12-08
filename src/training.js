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

export function growthAt(history,cutoff=Infinity) {
  return Object.fromEntries(Object.entries(history||{}).flatMap(([skill,times])=>{
    const count=times.filter(time=>millis(time)<cutoff).length;
    return count?[[skill,count]]:[];
  }));
}

export function improveCard(card,increases,weights,profileWeights) {
  if (!card || !increases || !Object.keys(increases).length) return card;
  const attributes={...card.attributes};
  for (const [skill,total] of Object.entries(increases)) {
    if (Object.hasOwn(attributes,skill)) attributes[skill]=Math.min(20,attributes[skill]+Math.min(3,total));
  }
  const weight=profileWeights[card.profile]||weights[card.position];
  const total=Object.values(weight).reduce((sum,value)=>sum+value,0);
  const weighted=values=>Object.entries(weight).reduce((sum,[key,value])=>sum+values[key]*value,0);
  const improved=Math.round(5*weighted(attributes)/total);
  const initial=Math.round(5*weighted(card.attributes)/total);
  return {...card,attributes,overall:Math.min(100,card.overall+improved-initial),increases};
}

export function boostedCards(cards,increases) {
  return {get(id) {
    const card=cards.get(id);
    const skills=increases?.[id];
    if (!card || !skills) return card;
    const attributes={...card.attributes};
    for (const [skill,amount] of Object.entries(skills)) {
      if (Object.hasOwn(attributes,skill)) attributes[skill]=Math.min(20,attributes[skill]+Math.min(3,amount));
    }
    return {...card,attributes};
  }};
}
