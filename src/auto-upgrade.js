import {FAILURE_LIMIT,UPGRADE_COST,upgradePrice} from './economy.js';

export const autoLimit=tier=>Math.min(4,(FAILURE_LIMIT[tier]??1)-1);

export function stopReason({tier,level,failures,available,blocked}){
  if(level>=UPGRADE_COST.length)return '최대 5강 달성';
  if(failures>=autoLimit(tier))return '누적 실패 '+autoLimit(tier)+'회 도달 · 카드 보호';
  if(blocked)return blocked;
  if(!(available>=upgradePrice(tier,level)))return '사용 가능 포인트 부족';
  return '';
}

// The depth is bounded by five levels and four cumulative failures.
export function maxSpend(state){
  if(stopReason(state))return 0;
  const cost=upgradePrice(state.tier,state.level),next={...state,available:state.available-cost};
  return cost+Math.max(maxSpend({...next,level:state.level+1}),maxSpend({...next,failures:state.failures+1}));
}

export async function runAutoUpgrade({id,start,read,attempt,cancelled,render,wait}){
  const rows=[],seen=new Set(),gains={};
  const run={rows,gains,spent:0,success:0,level:start.level,failures:start.failures,available:start.available};
  const finish=reason=>({...run,reason});
  const limit=maxSpend(start);
  for(;;){
    if(cancelled())return finish('자동 강화 중지');
    const current=read();
    if(!current||current.tier!==start.tier||current.level!==run.level||current.failures!==run.failures)
      return finish('선수 상태가 변경되어 중지했습니다.');
    run.available=current.available;
    const reason=stopReason(current);
    if(reason)return finish(reason);
    const cost=upgradePrice(start.tier,run.level);
    if(run.spent+cost>limit)return finish('시작 시 안내한 지출 한도 도달');
    render(run);
    let row;
    try{row=await attempt({kind:'upgrade',auto:true,key:id,amount:run.level,failures:run.failures,confirmed:false});}
    catch(error){return finish(error.message||'강화 결과 확인 필요');}
    if(!row?.outcome)return finish(typeof row==='string'&&row?row:'강화 결과 확인 필요');
    if(!row.id||seen.has(row.id)||row.card!==id||row.level!==run.level||row.failures!==run.failures||
      row.delta!==-cost||!['success','failure'].includes(row.outcome))return finish('강화 기록을 다시 확인해 주세요.');
    rows.push(row);seen.add(row.id);
    run.spent+=cost;
    run.available=row.available;
    if(row.outcome==='success'){
      run.success++;run.level++;
      for(const key of row.skills||[])gains[key]=(gains[key]||0)+1;
    }else run.failures++;
    if(cancelled())return finish('자동 강화 중지');
    const done=stopReason({...start,...run});
    if(done)return finish(done);
    render(run);
    await wait(run);
  }
}
