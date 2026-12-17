export const factorFor=gap=>gap<=5?1:.45+2.75/gap;
export const preference=gap=>Math.max(0,Math.min(1,(gap-5)/10));
export const teamRoll=(x,t=0)=>x<.10+.05*t?5:x<.30+.15*t?2:x<.70+.15*t?0:x<.90+.05*t?-2:-5;
export const playerRoll=(x,t=0)=>x<.05+.02*t?8:x<.25+.05*t?4:x<.75+.05*t?0:x<.95+.02*t?-4:-8;
export const multiplier=(a,b)=>1+Math.max(-10,Math.min(10,a+b))/100;
export function applyForm(field,fixture,settings){
  const means=field.teams.map((team,i)=>team.reduce((sum,p)=>
    sum+(settings.overalls?.[i]?.[p.index%11]??p.overall)*p.fit,0)/team.length);
  const gap=Math.abs(means[0]-means[1]);
  field.teams.forEach((team,i)=>{
    const prefix=settings.key+'|'+(i?fixture.away:fixture.home);
    const t=settings.mode>=4 && means[i]<means[1-i]?preference(gap):0;
    const teamValue=settings.mode>=3?teamRoll(settings.roll(prefix+'|team'),t):0;
    for(const p of team){
      const personal=settings.mode>=2?playerRoll(settings.roll(prefix+'|card|'+p.id),t):0;
      p.form=multiplier(teamValue,personal);
    }
  });
  field.edge=factorFor(gap);
  const weight=.5+.5*Math.min(1,Math.max(0,(gap-5)/4));
  for(const p of field.players)p.form=1+(p.form-1)*weight;
}
