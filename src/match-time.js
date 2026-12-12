export const LIVE_MS=120_000;
export const HALF_SECONDS=45*60;
export const MATCH_SECONDS=2*HALF_SECONDS;
const HALFTIME_SECONDS=90;

export function timedKickoff(cutoff,kickoff) {
  return Number.isFinite(cutoff) && cutoff>0 && kickoff>=cutoff;
}

export function matchTimeline({stoppage}={}) {
  if(!stoppage)return {end:MATCH_SECONDS};
  const [first,second]=stoppage;
  const halfEnd=HALF_SECONDS+first*60;
  const restart=halfEnd+HALFTIME_SECONDS;
  const regulationEnd=restart+HALF_SECONDS;
  return {first,second,halfEnd,restart,regulationEnd,end:regulationEnd+second*60};
}

export function matchClock(timeline,at) {
  if(timeline.restart){
    if(at>=timeline.regulationEnd)return {minute:90,seconds:at-timeline.regulationEnd,added:timeline.second};
    if(at>=timeline.restart)return {seconds:HALF_SECONDS+at-timeline.restart};
    if(at>=timeline.halfEnd)return {seconds:HALF_SECONDS,halftime:true};
    if(at>=HALF_SECONDS)return {minute:45,seconds:at-HALF_SECONDS,added:timeline.first};
  }
  return {seconds:at};
}

export function matchTimeLabel(timeline,at,detail=false) {
  const {seconds,minute,halftime}=matchClock(timeline,at);
  if(minute)return minute+'+'+Math.max(1,Math.ceil(seconds/60))+'′';
  if(halftime)return detail?'45+'+timeline.first+'′':'하프타임';
  if(!detail)return Math.ceil(seconds/60)+'′';
  const pad=n=>String(Math.floor(n)).padStart(2,'0');
  return pad(seconds/60)+':'+pad(seconds%60);
}
