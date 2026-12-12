export const PASS_STYLES = {
  '균형':{help:'가까운 연결과 전진 패스를 상황에 맞게 섞습니다.',range:.21,rangeWeight:1.4,advance:.83,support:2,runners:2,width:0},
  '점유':{help:'가까이 모여 짧게 주고받고, 압박이 오면 공을 돌립니다.',range:.135,rangeWeight:3.15,advance:.88,support:3,runners:1,width:-.022},
  '다이렉트':{help:'전방의 빈 공간이나 공격수에게 긴 패스를 먼저 찾습니다.',range:.32,rangeWeight:2.6,advance:1.70,support:1,runners:3,width:0},
  '역습':{help:'공을 되찾으면 전방 여러 방향으로 뛰어 빠르게 연결합니다.',range:.24,rangeWeight:1.8,advance:1.07,support:2,runners:2,width:.018},
  '측면':{help:'양쪽을 넓게 쓰고 측면 전환과 크로스를 노립니다.',range:.24,rangeWeight:1.5,advance:.75,support:2,runners:2,width:.071},
};

export const MENTALITIES = {
  '수비적':{help:'뒤에 더 많은 선수를 남기고, 가까운 선수부터 압박합니다.',line:-.095,press:1,run:-1,shot:.055},
  '균형':{help:'공의 위치에 맞춰 공격 가담과 수비 복귀를 조절합니다.',line:0,press:2,run:0,shot:0},
  '공격적':{help:'수비 라인을 올리고, 전방 압박과 문전 가담을 늘립니다.',line:.085,press:3,run:1,shot:-.042},
};

export const TEAM_INSTRUCTIONS = {
  direction:{label:'공격 방향',choices:['자동 판단','왼쪽 집중','중앙 집중','오른쪽 집중','양쪽 측면'],initial:'자동 판단'},
  transition:{label:'공을 잃은 직후',choices:['공격 성향 따름','즉시 압박','대형 복귀'],initial:'공격 성향 따름'},
  width:{label:'공격 폭',choices:['좁게','보통','넓게'],initial:'보통'},
  pressure:{label:'압박 시작 위치',choices:['전방','중원','우리 진영'],initial:'중원'},
  tempo:{label:'경기 템포',choices:['느리게','보통','빠르게'],initial:'보통'},
  corner:{label:'코너킥 전개',choices:['짧게','가까운 골대','먼 골대'],initial:'가까운 골대'},
};

export function teamInstructions(lineup,withDirection=!!lineup.instructions?.direction) {
  return Object.fromEntries(Object.entries(TEAM_INSTRUCTIONS).filter(([key])=>key!=='direction'||withDirection===true).map(([key,item])=>{
    const saved=lineup.instructions?.[key];
    return [key,item.choices.includes(saved) ? saved : item.initial];
  }));
}

export function validInstructions(lineup) {
  if (!Object.hasOwn(lineup,'instructions')) return true;
  const value=lineup.instructions;
  return !!value && typeof value==='object' && !Array.isArray(value) &&
    Object.entries(value).every(([key,choice])=>Object.hasOwn(TEAM_INSTRUCTIONS,key) && TEAM_INSTRUCTIONS[key].choices.includes(choice));
}
