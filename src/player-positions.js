export const POSITION_DETAIL = {
  LF:'왼쪽 안쪽 공격수',RF:'오른쪽 안쪽 공격수',CF:'처진 공격수',SW:'스위퍼',
  LWB:'왼쪽 윙백',RWB:'오른쪽 윙백',LCB:'왼쪽 중앙 수비수',RCB:'오른쪽 중앙 수비수',
  LCM:'왼쪽 중앙 미드필더',RCM:'오른쪽 중앙 미드필더',LDM:'왼쪽 수비형 미드필더',RDM:'오른쪽 수비형 미드필더',
  LAM:'왼쪽 공격형 미드필더',RAM:'오른쪽 공격형 미드필더',
  GK:'골키퍼', LB:'왼쪽 수비수', CB:'중앙 수비수', RB:'오른쪽 수비수',
  LM:'왼쪽 미드필더', CDM:'수비형 미드필더', CM:'중앙 미드필더', CAM:'공격형 미드필더', RM:'오른쪽 미드필더',
  LW:'왼쪽 윙어', ST:'중앙 공격수', RW:'오른쪽 윙어',
};

const POSITION_SKILLS = {
  GK:['reflexes','handling','oneOnOne'], CB:['positioning','tackling','aerialPlay'],
  LB:['tackling','speed','stamina'], RB:['tackling','speed','stamina'],
  CDM:['positioning','tackling','decisions'], CM:['passing','decisions','workRate'],
  CAM:['vision','passing','ballControl'], LM:['crossing','passing','stamina'], RM:['crossing','passing','stamina'],
  LW:['speed','acceleration','crossing'], RW:['speed','acceleration','crossing'],
  ST:['finishing','positioning','composure'],
};
const ROLE_SKILL = {'오버래핑':'crossing','수비 대기':'positioning','바깥 유지':'crossing','안쪽 침투':'ballControl',
  '연계':'passing','뒷공간 침투':'acceleration','패스 지원':'vision','수비 커버':'tackling'};

export function detailPosition(slot) {
  if(slot.detail)return slot.detail;
  const flank=slot.x<=.24 ? 'L' : slot.x>=.76 ? 'R' : '';
  if (slot.pos==='GK') return 'GK';
  if (slot.pos==='DF') return flank ? flank+'B' : 'CB';
  if (slot.pos==='FW') return flank ? flank+'W' : 'ST';
  return flank ? flank+'M' : slot.y<.38 ? 'CAM' : slot.y>.49 ? 'CDM' : 'CM';
}

const family={LCM:'CM',RCM:'CM',LDM:'CDM',RDM:'CDM',LCB:'CB',RCB:'CB'};
const adjacent={LF:['LW','ST'],RF:['RW','ST'],CF:['ST','CAM'],LAM:['LM','CAM','LW'],RAM:['RM','CAM','RW'],LWB:['LB','LM'],RWB:['RB','RM'],SW:['CB']};
Object.assign(POSITION_SKILLS,{LF:['finishing','acceleration','ballControl'],RF:['finishing','acceleration','ballControl'],CF:['vision','passing','finishing'],LWB:['stamina','crossing','tackling'],RWB:['stamina','crossing','tackling'],SW:['positioning','decisions','speed'],LAM:POSITION_SKILLS.CAM,RAM:POSITION_SKILLS.CAM});
export function positionFit(card,slot) {
  const role=detailPosition(slot);
  const match=card.position===slot.pos;
  if (slot.pos==='GK') return {role,factor:1,label:'주 포지션',suitable:true};
  if (card.scouting?.main===(family[role]||role)) return {role,factor:1,label:'주 포지션',suitable:true};
  if (card.scouting?.other?.includes(family[role]||role)||adjacent[role]?.includes(card.scouting?.main)) return {role,factor:.96,label:'보조 포지션',suitable:true};
  return {role,factor:match ? (card.scouting?.complete ? .9 : 1) : .83,
    label:card.scouting?.complete?'낯선 자리':'미확인',suitable:match};
}

export function positionScore(card,slot,fit=card && positionFit(card,slot)) {
  return Number.isFinite(card?.overall) ? card.overall*fit.factor : null;
}

export function positionSkills(slot) {
  const pos=detailPosition(slot);return POSITION_SKILLS[family[pos]||pos];
}

export function roleSkill(slot) {
  return ROLE_SKILL[slot.role];
}

// Rectangular minimum-cost assignment. Rows are the vacant slots and columns are unique players.
export function bestAssignments(weights) {
  if (!weights.length) return [];
  const rows=weights.length, cols=weights[0].length;
  const left=Array(rows+1).fill(0), right=Array(cols+1).fill(0);
  const column=Array(cols+1).fill(0), previous=Array(cols+1).fill(0);
  for (let row=1;row<=rows;row++) {
    column[0]=row;
    let current=0;
    const best=Array(cols+1).fill(Infinity), visited=Array(cols+1).fill(false);
    do {
      visited[current]=true;
      const owner=column[current];
      let shift=Infinity, next=0;
      for (let j=1;j<=cols;j++) {
        if (visited[j]) continue;
        const cost=-weights[owner-1][j-1]-left[owner]-right[j];
        if (cost<best[j]) { best[j]=cost; previous[j]=current; }
        if (best[j]<shift) { shift=best[j]; next=j; }
      }
      for (let j=0;j<=cols;j++) {
        if (visited[j]) { left[column[j]]+=shift; right[j]-=shift; }
        else best[j]-=shift;
      }
      current=next;
    } while (column[current]!==0);
    do {
      const source=previous[current];
      column[current]=column[source];
      current=source;
    } while (current);
  }
  const result=Array(rows).fill(-1);
  for (let j=1;j<=cols;j++) if (column[j]) result[column[j]-1]=j-1;
  return result;
}
