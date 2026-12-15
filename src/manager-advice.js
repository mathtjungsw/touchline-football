import {MENTALITIES,PASS_STYLES,TEAM_INSTRUCTIONS,teamInstructions} from './coaching.js';
import {lineupSlots} from './formation.js';
import {detailPosition,positionFit} from './player-positions.js';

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
  direction:{'자동 판단':'압박과 빈 공간을 살펴 공격할 곳을 골라요.','왼쪽 집중':'왼쪽 침투와 지원을 늘려요. 길이 막히면 다른 방향으로 돌립니다.','오른쪽 집중':'오른쪽 침투와 지원을 늘려요. 길이 막히면 다른 방향으로 돌립니다.','중앙 집중':'중앙에서 연결과 전진을 늘려요. 중앙이 밀집하면 측면으로 돌립니다.','양쪽 측면':'두 측면의 전진을 우선해요. 수비 전환 때 중앙 지원이 늦어질 수 있어요.'},
  transition:{'공격 성향 따름':'공격 성향에 맞춰 대응해요.','즉시 압박':'근처 선수가 공을 빼앗으러 움직여요. 압박이 풀리면 빈 공간이 생겨요.','대형 복귀':'선수들이 자리부터 지켜요. 상대가 첫 패스를 할 시간을 얻어요.'},
  width:{좁게:'선수 간 거리가 줄어요. 상대 수비가 중앙에 모이면 전개가 막힐 수 있어요.',보통:'중앙 연결과 측면 공간을 균형 있게 써요.',넓게:'측면으로 더 벌려요. 중앙 동료와 거리가 늘어요.'},
  pressure:{전방:'앞선에서 압박해 상대의 첫 패스를 방해해요. 뒤쪽 커버가 필요해요.',중원:'중앙에 들어온 상대의 패스 길을 좁혀요. 수비수의 첫 전개를 허용해요.','우리 진영':'뒤쪽 공간을 지켜요. 상대가 중원까지 공을 옮기기 쉬워요.'},
  tempo:{느리게:'공을 가진 뒤 연결할 시간을 늘려요. 상대 수비가 복귀할 시간도 늘어요.',보통:'상황에 맞춰 전개 속도를 조절해요.',빠르게:'더 빨리 공을 연결해요. 패스와 판단에 부담이 커져요.'},
  corner:{짧게:'가까운 동료에게 내줘 공을 다시 전개해요. 바로 슈팅할 기회는 줄어요.','가까운 골대':'가까운 골대 쪽 선수가 먼저 공을 노려요.','먼 골대':'먼 골대 쪽 선수를 겨냥해요. 긴 크로스와 공중볼 능력이 중요해요.'},
};

export function teamTacticalEffects(before,draft,cardFor,withDirection=false){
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
  const previous=teamInstructions(before||{},withDirection), settings=teamInstructions(draft,withDirection);
  const wings=slots.filter(s=>['LWB','RWB'].includes(s.detail)&&s.role!=='수비 대기');
  return [
    {label:tag(oldStyle,passNames[style]),effect:PASS_STYLES[style].help,fit:passingBenefit[style],risk:risks[style]},
    {label:tag(oldMentality,mentality),effect:MENTALITIES[mentality].help,risk:mentalRisk},
    ...wings.map(s=>({label:s.detail+' 전진',effect:'측면에서 전진 패스를 받을 선수가 늘어요.',risk:'공을 잃으면 '+(s.x<.5?'왼쪽':'오른쪽')+' 수비 뒤를 내줄 수 있어요.'})),
    ...Object.entries(TEAM_INSTRUCTIONS).filter(([key])=>key in settings).map(([key,item])=>({label:item.label+' · '+tag(previous[key],settings[key]),effect:instructionEffects[key][settings[key]],changed:previous[key]!==settings[key]})),
  ];
}

export function opponentAdvice(opponent,draft,cardFor,withDirection=false,rivalFor,recent=[]){
  const opposition=lineupSlots(opponent);
  const own=lineupSlots(draft);
  const assigned=(card,slot)=>{
    if(!card?.positions||!card.attributes)return card;
    const factor=positionFit(card,slot).factor;
    if(factor===1)return card;
    return {...card,attributes:Object.fromEntries(Object.entries(card.attributes).map(([k,v])=>[k,Math.round(v*factor*10)/10]))};
  };
  const players=own.map((slot,index)=>({slot,card:assigned(cardFor(draft.ids[index]),slot)}));
  const central=opposition.filter(slot=>slot.pos!=='GK' && slot.y>=.43 && !flankOf(slot)).length;
  const choices=[];

  for(const side of [-1,1]){
    const sideName=side===-1?'왼쪽':'오른쪽', rivalSide=side===-1?'오른쪽':'왼쪽';
    const cover=opposition.filter(slot=>flankOf(slot)===-side && slot.y>=.32).reduce((sum,slot)=>
      sum+(slot.role==='오버래핑'?.4:slot.role==='수비 대기'?1.25:slot.pos==='DF'?1:.65),0);
    if(cover>=1.5 || (!central && cover>=1))continue;
    const attackers=players.filter(({slot,card})=>card?.attributes && flankOf(slot)===side && slot.role!=='수비 대기');
    for(const {card} of attackers){
      const {crossing=0,speed=0}=card.attributes;
      const advantage=Math.max(crossing-12,speed-13);
      if(advantage<0)continue;
      const skill=crossing-12>=speed-13?'크로스 '+crossing:'스피드 '+speed;
      choices.push({weight:2+advantage/2+(1.5-cover)+central*.18,tactic:'측면',instructions:{width:'넓게',...(withDirection?{direction:sideName+' 집중'}:{})},
        title:sideName+' 측면 전개와 넓은 공격 폭',
        reason:'상대 '+rivalSide+'의 수비 지원이 적어요. 우리 '+sideName+'의 '+(card.nameKo||'측면 선수')+'('+skill+')를 활용할 수 있어요.',
        risk:'공을 잃으면 측면 복귀 거리가 길어져요.'});
    }
  }

  const front=opposition.filter(slot=>slot.y<.42).length;
  const highLine=opponent.mentality==='공격적';
  const speed=average(players.filter(({slot})=>slot.pos==='FW').map(({card})=>card),'speed');
  if ((front>=4 || highLine) && speed>=12) {
    const defenders=players.filter(({slot})=>slot.pos==='DF').map(({card})=>card);
    const recovery=average(defenders,'speed');
    const defensive=front>=4 && (defenders.length<5 || (recovery!==null && recovery<12));
    choices.push({weight:2+Math.max(0,front-3)*.75+(highLine?1:0)+(speed-12)/2,tactic:'역습',
      ...(defensive?{mentality:'수비적'}:{}),instructions:{transition:'대형 복귀'},
      title:defensive?'수비적 대형 복귀 후 역습':'대형 복귀 후 역습',
      reason:(highLine?'상대가 공격적으로 수비 라인을 올려요.':'상대가 앞쪽에 '+front+'명을 배치했어요.')+
        ' 공을 되찾으면 공격수의 스피드 평균 '+rating(speed)+'로 뒷공간을 노릴 수 있어요.',
      risk:'상대가 뒤로 물러나면 전방에서 달려들 공간이 줄어요.'});
  }

  const midfield=players.filter(({slot,card})=>slot.pos==='MF' && !flankOf(slot) && card?.attributes).map(({card})=>card);
  const passing=average(midfield,'passing'), decision=average(midfield,'decisions');
  if(teamInstructions(opponent).pressure==='전방' && midfield.length>=2 && passing>=13 && decision>=12){
    choices.push({weight:3+(passing-13+decision-12)/2,tactic:'점유',instructions:{tempo:'보통'},
      title:'티키타카로 전방 압박 통과',
      reason:'상대가 전방부터 압박해요. 우리 중앙의 패스 '+rating(passing)+' · 판단력 '+rating(decision)+'으로 짧게 연결할 수 있어요.',
      risk:'가까운 지원이 줄면 압박 속에서 패스가 끊길 수 있어요.'});
  }
  if(rivalFor){
    const rivals=opposition.map((slot,i)=>({slot,card:assigned(rivalFor(opponent.ids[i]),slot)})).filter(p=>p.card?.attributes);
    const line=rivals.filter(p=>p.slot.pos==='DF').map(p=>p.card);
    const pace=average(line,'speed'),air=average(line,'aerialPlay');
    const forwards=players.filter(p=>p.slot.pos==='FW'&&p.card?.attributes).map(p=>p.card);
    const target=average(forwards,'aerialPlay');
    if(pace && speed>=pace+2 && (highLine||front>=4||opposition.filter(s=>s.pos==='DF').every(s=>s.y<.62)))
      choices.push({weight:4+(speed-pace)/2,title:'다이렉트 패스로 뒷공간 침투',tactic:'다이렉트',instructions:{tempo:'빠르게'},reason:'우리 공격 속도 '+rating(speed)+' · 상대 수비 속도 '+rating(pace)+'입니다. 올라온 수비 뒤를 노려요.',risk:'상대가 내려서면 긴 패스를 잃기 쉬워요.'});
    if(air&&target>=air+2&&players.some(p=>flankOf(p.slot)&&p.card?.attributes?.crossing>=12))
      choices.push({weight:3+(target-air)/2,title:'측면 크로스와 공중볼 경합',tactic:'측면',instructions:{width:'넓게',...(withDirection?{direction:'양쪽 측면'}:{})},reason:'공중볼 평균이 우리 공격 '+rating(target)+' · 상대 수비 '+rating(air)+'입니다.',risk:'크로스가 차단되면 역습을 허용할 수 있어요.'});
    const stamina=a=>average(a.filter(p=>p.slot.pos!=='GK'&&p.card?.attributes).map(p=>p.card),'stamina');
    if(stamina(rivals)&&stamina(players)>=stamina(rivals)+2)
      choices.push({weight:2.6,title:'빠른 템포로 후반 공략',tactic:draft.tactic,instructions:{tempo:'빠르게'},reason:'우리 체력 '+rating(stamina(players))+' · 상대 '+rating(stamina(rivals))+'입니다. 후반 복귀 지연을 노려요.',risk:'우리 선수도 빨리 지쳐요.'});
    for(const option of choices){
      const wing=option.instructions.direction;
      if(!['왼쪽 집중','오른쪽 집중'].includes(wing))continue;
      const side=wing==='왼쪽 집중'?-1:1;
      const paceOf=(a,s)=>average(a.filter(p=>flankOf(p.slot)===s&&p.card?.attributes).map(p=>p.card),'speed');
      const cover=paceOf(rivals,-side);
      if(cover)option.weight+=(paceOf(players,side)-cover)*.3;
    }
  }
  if(rivalFor){
    const advanced=recent.filter(t=>t==='측면'||t==='다이렉트').length;
    const closeSupport=own.filter(s=>s.pos==='MF'&&own.some(o=>o!==s&&o.pos!=='GK'&&Math.hypot(o.x-s.x,o.y-s.y)<.22)).length;
    for(const option of choices){
      if(option.tactic==='역습'&&advanced>=2)option.weight+=.5;
      if(option.tactic==='점유')option.weight+=closeSupport>=2?.6:-1;
    }
  }
  const recommendation=choices.sort((a,b)=>b.weight-a.weight)[0];
  if(withDirection && recommendation){
    if(['왼쪽 집중','오른쪽 집중'].includes(recommendation.instructions.direction) && recommendation.tactic==='측면' && choices.some(c=>c.tactic==='측면' && c.instructions.direction!==recommendation.instructions.direction && recommendation.weight-c.weight<.35)){
      recommendation.instructions.direction='양쪽 측면';
      recommendation.title='양쪽 측면 전개와 넓은 공격 폭';
      recommendation.reason='양쪽의 수비 지원이 부족해요. 빈 측면으로 번갈아 전진할 수 있어요.';
    } else recommendation.instructions.direction??='자동 판단';
  }
  if(rivalFor){
    if(!recommendation)return {tactic:draft.tactic,instructions:{},title:'현재 전술 유지',reason:'뚜렷한 우세가 없어요.',risk:'상대의 최종 배치가 달라질 수 있어요.'};
    recommendation.alternative=choices.find(c=>c.title!==recommendation.title)?.title||'현재 전술 유지';
  }
  return recommendation || {tactic:'균형',instructions:{width:'보통',...(withDirection?{direction:'자동 판단'}:{})},title:'균형 전개',
    reason:'현재 배치의 중앙과 측면 중 한쪽에 전개를 집중할 근거가 충분하지 않아요.',risk:'경기 중 드러나는 상대 수비 간격에 맞춰 전개를 조정하세요.'};
}

const flankOf=slot=>slot.x<=.25?-1:slot.x>=.75?1:0;

export function tacticalEdit(advice,draft,expanded=true){
  const lineup={...draft}, changes=[];
  if(draft.tactic!==advice.tactic){
    lineup.tactic=advice.tactic;
    changes.push('패스 전개 '+passNames[advice.tactic]);
  }
  if(advice.mentality && (draft.mentality||'균형')!==advice.mentality){
    lineup.mentality=advice.mentality;
    changes.push('공격 성향 '+advice.mentality);
  }
  const previous=teamInstructions(draft,!!advice.instructions.direction);
  if(expanded)for(const [key,value] of Object.entries(advice.instructions)){
    if(previous[key]===value)continue;
    lineup.instructions={...lineup.instructions,[key]:value};
    changes.push(TEAM_INSTRUCTIONS[key].label+' '+value);
  }
  return {lineup,changes};
}

export function teamAnalysis(draft,cardFor){
  const players=lineupSlots(draft).map((slot,index)=>({slot,card:cardFor(draft.ids[index])}));
  const insight=(label,unit,include,skill)=>{
    const group=players.filter(({slot})=>include(slot)).map(({card})=>card);
    const value=average(group,skill);
    return {label,unit,skill,value};
  };
  return [
    insight('중원 연결','CM·CDM',slot=>['CM','CDM'].includes(detailPosition(slot)),'passing'),
    insight('측면 전개','측면 선수',slot=>!!flankOf(slot) && slot.role!=='수비 대기','crossing'),
    insight('수비 복귀','수비수',slot=>slot.pos==='DF','speed'),
    insight('전방 마무리','공격수',slot=>slot.pos==='FW','finishing'),
  ];
}


export function recentStyles(season,results,id,now){
  return (season?.fixtures||[]).filter(f=>!f.cancelled&&[f.home,f.away].includes(id)&&results[f.id]?.ratings&&
    (results[f.id].broadcastAt??f.kickoff)+120000<=now).sort((a,b)=>b.kickoff-a.kickoff)
    .slice(0,5).map(f=>results[f.id].ratings.tactics?.[Number(f.away===id)]).filter(Boolean);
}
