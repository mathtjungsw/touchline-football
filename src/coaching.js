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
