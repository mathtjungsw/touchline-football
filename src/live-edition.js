import status from '../data/live-status.json' with {type:'json'};
export const liveStatus=status;
export function liveBadge(card,details=false){
  if(!card.id.startsWith('euro-2026-27-'))return '';
  const final=status.phase==='final',delta=card.liveDelta||0;
  const change=delta?'<b class="tl-live-'+(delta>0?'up':'down')+'">'+(delta>0?'▲':'▼')+Math.abs(delta)+'</b>':'';
  if(final&&!details)return '';
  const phase=final?'최종 확정':'<span class="tl-live-tag">LIVE</span>';
  if(!details)return '26–27 '+phase+' '+change;
  const reason={winter:'전반기 활약',spring:'3월까지의 활약',final:'시즌 성적 및 수상 기록'}[status.phase];
  return '<small class="tl-live-summary">'+phase+' '+status.asOf+' 기준 · '+reason+' 반영 · 기본 종합 '+(change||'변동 없음')+'</small>';
}
