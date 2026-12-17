// The closing season retains its original teams.
export function nextMembers(members,visits,end){
  if(!visits)return members;
  return Object.fromEntries(Object.entries(members).filter(([id,m])=>{
    const at=visits[id]?.toMillis?.()??visits[id];
    return (Number.isFinite(at)&&at<end)||m.at.toMillis()>=end;
  }));
}
export function retainedLineups(lineups,members){
  return Object.fromEntries(Object.entries(lineups||{}).filter(([id])=>Object.hasOwn(members,id)));
}
export const tracking=(config,s)=>!!config?.attendanceFrom&&s?.number>=config.attendanceFrom;
