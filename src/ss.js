export const awardNames={xi:'시즌 베스트팀',goal:'득점왕',assist:'도움왕',gk:'최우수 골키퍼',mvp:'올해의 선수'};
export const signature={
  boot:'골든 부트 · 박스 안 득점 확률 +1%p',
  assist:'마스터 패서 · 침투 패스 성공률 +1.5%p',
  carry:'폭풍 돌파 · 일대일 태클 회피 +1.5%p',
  wall:'철벽 · 밀착 마크 시 상대 득점 확률 −1%p',
  keeper:'수호신 · 일대일 실점 확률 −1.5%p',
  late:'해결사 · 75분 이후 동점·한 골 열세 시 득점 확률 +1%p',
  control:'경기 지배자 · 중원 압박 시 패스 성공률 +1.5%p'
};
export function promote(card,honors,weights){
  if(!honors||card.ssBefore)return;
  const awards=Object.keys(honors),overall=94+Math.min(3,awards.length);
  const attributes=raiseTo(card,weights,overall);
  const trait=card.position==='GK'?'keeper':awards.includes('goal')?'boot':awards.includes('assist')?'assist':
    card.position==='DF'?'wall':card.position==='MF'?'control':/LW|RW/.test(card.positions)?'carry':'late';
  card.ssBefore=snapshot(card);
  Object.assign(card,{tier:'SS',overall,attributes,awards,scouting:{...card.scouting,trait}});
}
function snapshot({tier,overall,attributes,scouting}){return {tier,overall,attributes,scouting};}
function raiseTo(card,weights,overall){
  const attributes={...card.attributes};
  const keys=Object.keys(weights).sort((a,b)=>weights[b]-weights[a]);
  const total=keys.reduce((n,k)=>n+weights[k],0);
  const score=()=>Math.round(keys.reduce((n,k)=>n+weights[k]*attributes[k],0)*5/total);
  while(score()<overall){
    const k=keys.find(k=>{
      if(attributes[k]>=20)return false;
      attributes[k]++;
      const fits=score()<=overall;
      attributes[k]--;
      return fits;
    });
    if(!k)break;
    attributes[k]++;
    keys.push(keys.shift());
  }
  return attributes;
}

// Freeze both lists before applying either change, independent of how assets are split.
export function promoteGrades(season,dataset){
  if(season.detailVersion||season.cards.some(c=>c.gradeBefore)||!season.cards.every(c=>c.attributes))return;
  // Keep the strongest remaining A keeper of each season in the promotion quota.
  const keeper=season.cards.filter(c=>c.tier==='A'&&c.position==='GK').sort((a,b)=>b.overall-a.overall||a.id.localeCompare(b.id,'en'))[0];
  for(const league of Object.keys(season.leagues)){
    const pool=season.cards.filter(c=>c.league===league);
    for(const tier of ['A','B']){
      const ranked=pool.filter(c=>c.tier===tier).sort((a,b)=>Number(b===keeper)-Number(a===keeper)||b.overall-a.overall||
        Number(b.position==='GK')-Number(a.position==='GK')||a.id.localeCompare(b.id,'en'));
      for(const card of ranked.slice(0,Math.round(ranked.length*.05))){
        const weights=dataset.overallProfileWeights[card.profile]||dataset.overallWeights[card.position];
        card.gradeBefore=snapshot(card);
        card.tier=tier==='A'?'S':'A';
        card.overall=Math.max(card.overall,tier==='A'?85:78);
        card.attributes=raiseTo(card,weights,card.overall);
      }
    }
  }
}
