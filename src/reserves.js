// Only the match lookup receives these cards. They never enter the catalog.
const temporary=new Map();
for(const [position,name,main] of [['GK','골키퍼','GK'],['DF','수비수','CB'],['MF','미드필더','CM'],['FW','공격수','ST']]){
  for(let i=1;i<=(position==='GK'?1:10);i++){
    const id='loan-'+position+i,nameKo='임시 '+name+' '+i;
    const attributes={ballControl:9,passing:9,finishing:7,tackling:7,crossing:7,aerialPlay:9,vision:8,decisions:9,composure:8,workRate:10,positioning:9,acceleration:9,speed:9,stamina:10,strength:9,
      ...({GK:{reflexes:10,handling:10,oneOnOne:9,distribution:9},DF:{tackling:10,positioning:10},MF:{passing:10,vision:10},FW:{finishing:10,acceleration:10}}[position])};
    temporary.set(id,{id,name:nameKo,nameKo,shirtNumber:60+temporary.size,position,overall:57,attributes,tier:'임시',temporary:true,positions:main+'||V',scouting:{main,foot:'오른발'}});
  }
}
export const TEMP_IDS=[...temporary.keys()];
export class MatchCards extends Map {
  get(id){return super.get(id)??temporary.get(id);}
}
