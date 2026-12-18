import {stage} from './circuit.js';
import {playoffName} from './league.js';

export function competition(f){
  if(f.cup)return ['cup','컵대회',stage(f.playoff)||''];
  if(f.playoff)return ['playoff','플레이오프',playoffName[f.playoff]||''];
  return ['league','정규시즌',Number.isInteger(f.round)&&f.round>0?f.round+'라운드':''];
}
export const roundName=f=>competition(f).slice(1).filter(Boolean).join(' ');
export function competitionBadge(f){
  const [type]=competition(f);
  return '<span class="tl-competition tl-comp-'+type+'">'+roundName(f)+'</span>';
}
