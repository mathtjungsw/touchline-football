import {MENTALITIES,PASS_STYLES,TEAM_INSTRUCTIONS,teamInstructions} from './coaching.js';
import {matchState} from './game.js';
import {lineupSlots} from './formation.js';

const average=(players,skill)=>{
  const values=players.map(player=>player?.attributes?.[skill]).filter(Number.isFinite);
  return values.length ? values.reduce((sum,value)=>sum+value,0)/values.length : null;
};
const rating=(value)=>value===null ? '확인 중' : value.toFixed(1)+'/20';
const passNames={균형:'균형',점유:'티키타카',다이렉트:'다이렉트 패스',역습:'역습',측면:'측면 전개'};

const risks={
  균형:'특정 지역에 숫자를 집중시키는 효과가 작아요.',
  점유:'상대가 중원을 압박하면 가까운 패스 길이 막힐 수 있어요.',
  다이렉트:'가까운 패스 지원이 줄고 긴 패스가 끊길 수 있어요.',
  역습:'상대가 낮게 지키면 전방에 달려들 공간이 줄어요.',
  측면:'중앙의 짧은 지원이 줄고 측면 복귀 거리가 길어질 수 있어요.',
};
const instructionEffects={
  transition:{'공격 성향 따름':'공격 성향에 맞춰 대응해요.','즉시 압박':'근처 선수가 공을 빼앗으러 움직여요. 압박이 풀리면 빈 공간이 생겨요.','대형 복귀':'선수들이 자리부터 지켜요. 상대가 첫 패스를 할 시간을 얻어요.'},
  width:{좁게:'선수 간 거리가 줄어요. 상대 수비가 중앙에 모이면 전개가 막힐 수 있어요.',보통:'중앙 연결과 측면 공간을 균형 있게 써요.',넓게:'측면으로 더 벌려요. 중앙 동료와 거리가 늘어요.'},
  pressure:{전방:'앞선에서 압박해 상대의 첫 패스를 방해해요. 뒤쪽 커버가 필요해요.',중원:'중앙에 들어온 상대의 패스 길을 좁혀요. 수비수의 첫 전개를 허용해요.','우리 진영':'뒤쪽 공간을 지켜요. 상대가 중원까지 공을 옮기기 쉬워요.'},
  tempo:{느리게:'공을 가진 뒤 연결할 시간을 늘려요. 상대 수비가 복귀할 시간도 늘어요.',보통:'상황에 맞춰 전개 속도를 조절해요.',빠르게:'더 빨리 공을 연결해요. 패스와 판단에 부담이 커져요.'},
  corner:{짧게:'가까운 동료에게 내줘 공을 다시 전개해요. 바로 슈팅할 기회는 줄어요.','가까운 골대':'가까운 골대 쪽 선수가 먼저 공을 노려요.','먼 골대':'먼 골대 쪽 선수를 겨냥해요. 긴 크로스와 공중볼 능력이 중요해요.'},
};

export function teamTacticalEffects(before,draft,cardFor){
  const slots=lineupSlots(draft);
  const at=positions=>draft.ids.map((id,index)=>positions.includes(slots[index].pos) ? cardFor(id) : null).filter(Boolean);
  const midfield=at(['MF']), attackers=at(['FW']), defenders=at(['DF']);
  const passing=rating(average(midfield,'passing')), speed=rating(average(attackers,'speed'));
  const defense=rating(average(defenders,'speed'));
  const passingBenefit={
    균형:'중원 패스 평균 '+passing+'를 바탕으로 짧은 연결과 전진을 섞어요.',
    점유:'중원 패스 평균 '+passing+'와 가까운 지원을 활용해요.',
    다이렉트:'중원 패스 평균 '+passing+'와 공격수 속도 평균 '+speed+'가 긴 전진과 침투를 뒷받침해요.',
    역습:'공격수 속도 평균 '+speed+'가 공을 되찾은 직후의 침투에 쓰여요.',
    측면:'공격수 크로스 평균 '+rating(average(attackers,'crossing'))+'와 넓은 공격 폭을 활용해요.',
  };
  const style=Object.hasOwn(PASS_STYLES,draft.tactic) ? draft.tactic : '균형';
  const mentality=Object.hasOwn(MENTALITIES,draft.mentality) ? draft.mentality : '균형';
  const oldStyle=passNames[before?.tactic] || '균형', oldMentality=before?.mentality || '균형';
  const tag=(oldValue,newValue)=>oldValue===newValue ? newValue : oldValue+' → '+newValue;
  const defenseSpeed=average(defenders,'speed');
  const mentalRisk=mentality==='공격적'
    ? (defenseSpeed!==null && defenseSpeed<12 ? '수비수 속도 평균 '+defense+'로 높은 라인 뒤를 따라가는 데 부담이 있어요.' : '수비수 속도 평균 '+defense+'를 확인하고 높은 라인 뒤의 침투에 대비하세요.')
    : mentality==='수비적' ? '공격에 가담하는 선수가 줄어 전방이 고립될 수 있어요.' : '공격과 수비 중 한쪽에 숫자를 집중시키는 효과가 작아요.';
  const previous=teamInstructions(before||{}), settings=teamInstructions(draft);
  return [
    {label:tag(oldStyle,passNames[style]),effect:PASS_STYLES[style].help,fit:passingBenefit[style],risk:risks[style]},
    {label:tag(oldMentality,mentality),effect:MENTALITIES[mentality].help,risk:mentalRisk},
    ...Object.entries(TEAM_INSTRUCTIONS).map(([key,item])=>({label:item.label+' · '+tag(previous[key],settings[key]),effect:instructionEffects[key][settings[key]],changed:previous[key]!==settings[key]})),
  ];
}

export function opponentAdvice(opponent,draft,cardFor){
  const opposition=lineupSlots(opponent);
  const own=lineupSlots(draft);
  const central=opposition.filter(slot=>slot.pos!=='GK' && slot.y>=.43 && slot.x>.25 && slot.x<.75).length;
  const flank=own.flatMap((slot,index)=>slot.pos!=='GK' && (slot.x<=.25 || slot.x>=.75) ? [cardFor(draft.ids[index])] : []);
  const wideThreat=(average(flank,'crossing')||0)>=11 || (average(flank,'speed')||0)>=13;
  const forwards=draft.ids.flatMap((id,index)=>own[index].pos==='FW' ? [cardFor(id)] : []);
  if (central>=4 && wideThreat) return {tactic:'측면',instructions:{width:'넓게'},title:'측면 전개와 넓은 공격 폭',
    reason:'상대가 수비·중원 중앙에 '+central+'명을 배치했고, 우리 측면에 크로스나 속도가 강한 선수가 있어요.',risk:'공을 잃으면 측면 복귀 거리가 길어져요.'};
  if (opposition.filter(slot=>slot.pos!=='GK' && slot.y<.42).length>=4 && (average(forwards,'speed')||0)>=12) {
    return {tactic:'역습',instructions:{transition:'대형 복귀'},title:'대형 복귀 후 역습',
      reason:'상대 선수가 전방에 많이 배치돼 있어 공을 되찾은 뒤 빠른 공격수로 뒷공간을 볼 수 있어요.',risk:'상대가 뒤로 물러나면 전방에 달려들 공간이 줄어요.'};
  }
  return {tactic:'균형',instructions:{width:'보통'},title:'균형 전개',
    reason:'현재 배치의 중앙과 측면 중 한쪽에 전개를 집중할 근거가 충분하지 않아요.',risk:'경기 중 드러나는 상대 수비 간격에 맞춰 전개를 조정하세요.'};
}

export function opponentForm(season,results,uid,now){
  return (season?.fixtures||[]).filter(f=>[f.home,f.away].includes(uid) && matchState(f,results[f.id],now)==='past')
    .sort((a,b)=>b.kickoff-a.kickoff).slice(0,3).map(f=>{
      const result=results[f.id], home=f.home===uid;
      const scored=home ? result.homeGoals : result.awayGoals, allowed=home ? result.awayGoals : result.homeGoals;
      const kicks=result.kicks, difference=scored-allowed || (kicks ? (home ? kicks[0]-kicks[1] : kicks[1]-kicks[0]) : 0);
      return {opponent:home ? f.away : f.home, kickoff:f.kickoff, scored,allowed, outcome:difference>0?'승':difference<0?'패':'무'};
    });
}

