export const GRID=[
  'LW LW LF ST ST ST RF RW RW','LW LW LF CF CF CF RF RW RW',
  'LAM LAM LAM CAM CAM CAM RAM RAM RAM','LM LM LCM LCM CM RCM RCM RM RM',
  'LWB LWB LDM LDM CDM RDM RDM RWB RWB','LB LB LCB LCB CB RCB RCB RB RB',
  'LB LB LCB CB SW CB RCB RB RB'
].flatMap(row=>row.split(' ')).concat('GK');
export const cellCode=n=>n===63?'GK':'ABCDEFGHI'[n%9]+(1+Math.floor(n/9));
export const gridSlot=cell=>{
  const detail=GRID[cell],row=Math.floor(cell/9);
  const pos=cell===63?'GK':row<2?'FW':row>=5||detail.endsWith('WB')?'DF':'MF';
  return {cell,grid:2,detail,pos,x:cell===63?.5:(1+cell%9)/10,y:[.15,.24,.33,.43,.53,.63,.72,.86][row]};
};
export const PRESETS=Object.fromEntries(Object.entries({
 '4-4-2':'B6 D6 F6 H6 B4 D4 F4 H4 D1 F1',
 '4-3-3':'B6 D6 F6 H6 D4 E4 F4 B1 E1 H1',
 '4-2-3-1':'B6 D6 F6 H6 D5 F5 B3 E3 H3 E1',
 '3-5-2':'D6 E6 F6 B5 D4 E4 F4 H5 D1 F1',
 '3-4-3':'D6 E6 F6 B5 D4 F4 H5 B1 E1 H1',
 '4-1-4-1':'B6 D6 F6 H6 E5 B4 D4 F4 H4 E1',
 '4-4-2 다이아몬드':'B6 D6 F6 H6 E5 D4 F4 E3 D1 F1',
 '5-3-2':'B6 D6 E6 F6 H6 D4 E4 F4 D1 F1',
 '5-4-1':'B6 D6 E6 F6 H6 B4 D4 F4 H4 E1'
}).map(([key,str])=>[key,[63,...str.split(' ').map(s=>s.charCodeAt(0)-65+9*(Number(s[1])-1))]]));
export function allowed(origin){
  if(origin===63)return [63];
  const y=Math.floor(origin/9),x=origin%9;
  const [lo,hi]=y===0?[0,2]:y===5?[3,6]:[1,5];
  return GRID.flatMap((_,n)=>{
    const row=Math.floor(n/9);
    return row>=lo&&row<=hi&&Math.abs(row-y)<=2&&Math.abs(n%9-x)<=2?[n]:[];
  });
}
export function gridRoles(n){
  const p=GRID[n],roles=['기본'];
  if(['LB','RB','LWB','RWB'].includes(p))roles.push('오버래핑','수비 대기');
  else if(p==='SW')roles.push('수비 커버');
  else if(['LF','RF'].includes(p))roles.push('안쪽 침투','연계');
  else if(['ST','CF'].includes(p))roles.push('연계','뒷공간 침투');
  else if(['LW','RW','LM','RM','LAM','RAM'].includes(p))roles.push('바깥 유지','안쪽 침투');
  else if(n<45)roles.push('패스 지원','수비 커버');
  return roles;
}
export function upgradeGrid(draft,legacy,reset=false){
  const base=PRESETS[draft.formation],cells=[...base];
  if(!reset&&(draft.grid===2||draft.grid===3))return draft;
  if(!reset&&draft.cells){
    const desired=base.map((start,i)=>{
      const old=legacy[i],value=draft.cells[i];
      return start+value%7-old%7+9*(Math.floor(value/7)-Math.floor(old/7));
    });
    const taken=new Set();
    // Find a collision-free matching, preferring each original offset.
    const assign=(i,seen)=>{
      const cost=c=>Math.abs(c%9-desired[i]%9)+Math.abs(Math.floor(c/9)-Math.floor(desired[i]/9));
      for(const n of allowed(base[i]).sort((a,b)=>cost(a)-cost(b))){
        if(seen.has(n))continue;
        seen.add(n);
        const j=taken.has(n)?cells.indexOf(n):-1;
        if(j<0||assign(j,seen)){cells[i]=n;taken.add(n);return true;}
      }
      return false;
    };
    cells.fill(-1);
    for(let i=0;i<11;i++)if(!assign(i,new Set()))throw Error('이전 배치를 변환할 수 없습니다.');
  }
  const result={...draft,grid:2,cells};
  if(draft.roles)result.roles=cells.map((c,i)=>gridRoles(c).includes(draft.roles[i])?draft.roles[i]:'기본');
  return result;
}

// Wing-backs count by depth here. Skill suitability still comes from gridSlot.
function lines(cells){
  const counts=[0,0,0,0,0];
  for(const cell of cells.slice(1))counts[cell>=45?0:cell>=36?1:cell>=27?2:cell>=18?3:4]++;
  return counts;
}
const names=new Map(Object.entries(PRESETS).map(([name,cells])=>[lines(cells).join(','),name]));
export function shapeName(lineup){
  if(lineup?.grid!==3||!lineup.cells)return lineup?.formation||'';
  const counts=lines(lineup.cells),known=names.get(counts.join(','));
  if(known)return known;
  const [def,deep,mid,high,attack]=counts;
  const center=high?[deep,mid,high].filter(Boolean):[deep+mid];
  return [def,...center,attack].join('-');
}
export function shapeInfo(lineup){
  const name=shapeName(lineup),base=PRESETS[name];
  const custom=lineup.grid===3 && (!base||!base.every(n=>lineup.cells.includes(n)));
  const [def,,,,attack]=lineup.grid===3?lines(lineup.cells):[1,0,0,0,1];
  const warning=[!def&&'수비선 비어 있음',!attack&&'공격선 비어 있음'].filter(Boolean).join(' · ');
  return {name,custom,warning};
}
export function adjacentCell(cell,step){
  const next=cell+step;
  if(!Number.isInteger(cell)||cell>=63||next<0||next>=63||![1,9].includes(Math.abs(step)))return null;
  return Math.abs(step)===1&&Math.floor(next/9)!==Math.floor(cell/9)?null:next;
}
