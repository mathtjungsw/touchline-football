export const factorFor=gap=>gap<=5?1:.45+2.75/gap;
export const teamRoll=x=>x<.1?5:x<.3?2:x<.7?0:x<.9?-2:-5;
export const playerRoll=x=>x<.05?8:x<.25?4:x<.75?0:x<.95?-4:-8;
export const multiplier=(a,b)=>1+Math.max(-10,Math.min(10,a+b))/100;
export function applyForm(field,fixture,settings){
  const means=field.teams.map((team,i)=>{
    const prefix=settings.key+'|'+(i?fixture.away:fixture.home);
    const teamValue=settings.mode>=3?teamRoll(settings.roll(prefix+'|team')):0;
    let sum=0;
    for(const p of team){
      const personal=settings.mode>=2?playerRoll(settings.roll(prefix+'|card|'+p.id)):0;
      p.form=multiplier(teamValue,personal);
      sum+=(settings.overalls?.[i]?.[p.index%11]??p.overall)*p.fit;
    }
    return sum/team.length;
  });
  const gap=Math.abs(means[0]-means[1]);
  field.edge=factorFor(gap);
  const weight=.5+.5*Math.min(1,Math.max(0,(gap-5)/4));
  for(const p of field.players)p.form=1+(p.form-1)*weight;
}
