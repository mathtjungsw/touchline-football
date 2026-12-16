import {gridSlot,gridRoles,allowed,PRESETS} from './grid.js';
export const KEEPER_CELL = 35;
const LANES = [.14,.23,.37,.50,.63,.77,.86];
const DEPTHS = [.18,.32,.43,.54,.67];
const GROUPS = ['FW','MF','MF','MF','DF'];
const LANES_KO = ['왼쪽 바깥','왼쪽 측면','왼쪽 안쪽','중앙','오른쪽 안쪽','오른쪽 측면','오른쪽 바깥'];
const DEPTHS_KO = ['공격','공격형 미드필드','미드필드','수비형 미드필드','수비'];

export const FORMATIONS = {
  '4-4-2':[35,28,30,32,34,14,16,18,20,2,4],
  '4-3-3':[35,28,30,32,34,15,17,19,1,3,5],
  '4-2-3-1':[35,28,30,32,34,23,25,8,10,12,3],
  '3-5-2':[35,30,31,32,21,16,18,27,24,2,4],
  '3-4-3':[35,30,31,32,21,16,18,27,1,3,5],
  '4-1-4-1':[35,28,30,32,34,24,14,16,18,20,3],
  '4-4-2 다이아몬드':[35,28,30,32,34,24,16,18,10,2,4],
  '5-3-2':[35,28,30,31,32,34,15,17,19,2,4],
  '5-4-1':[35,28,30,31,32,34,14,16,18,20,3],
};

// These coordinates remain part of the first three replay formats.
const LEGACY_SHAPES = {
  '4-4-2':[['GK',.85,[.5]],['DF',.65,[.18,.39,.61,.82]],['MF',.43,[.18,.39,.61,.82]],['FW',.20,[.38,.62]]],
  '4-3-3':[['GK',.85,[.5]],['DF',.65,[.18,.39,.61,.82]],['MF',.43,[.26,.50,.74]],['FW',.20,[.23,.50,.77]]],
  '4-2-3-1':[['GK',.87,[.5]],['DF',.68,[.18,.39,.61,.82]],['MF',.50,[.37,.63]],['MF',.34,[.23,.50,.77]],['FW',.15,[.50]]],
};
export const LEGACY_FORMATIONS = Object.keys(LEGACY_SHAPES);

export function cellSlot(cell) {
  if (cell===KEEPER_CELL) return {pos:'GK',x:.5,y:.86,cell};
  const row=Math.floor(cell/7), lane=cell%7;
  return {pos:GROUPS[row],x:LANES[lane],y:DEPTHS[row],cell};
}

export function cellName(cell) {
  return cell===KEEPER_CELL ? '골키퍼' : LANES_KO[cell%7]+' '+DEPTHS_KO[Math.floor(cell/7)];
}

export function slots(formation) {
  const legacy=LEGACY_SHAPES[formation];
  return legacy ? legacy.flatMap(([pos,y,xs])=>xs.map(x=>({pos,x,y}))) : FORMATIONS[formation].map(cellSlot);
}

export function lineupSlots(lineup) {
  const cells=validCells(lineup) ? lineup.cells : FORMATIONS[lineup.formation];
  return cells.map((cell,index)=>{
    const role=lineup.roles?.[index];
    if(lineup.grid===2||lineup.grid===3)return {...gridSlot(cell),role:gridRoles(cell).includes(role)?role:'기본'};
    return {...cellSlot(cell),role:role && rolesAt(cell).includes(role) ? role : '기본'};
  });
}

export function nearbyCells(origin) {
  if (origin===KEEPER_CELL) return [origin];
  const cells=[origin];
  if (origin>=7) cells.push(origin-7);
  if (origin<28) cells.push(origin+7);
  if (origin%7>0) cells.push(origin-1);
  if (origin%7<6) cells.push(origin+1);
  return cells;
}

export function rolesAt(cell) {
  if (cell===KEEPER_CELL) return ['기본'];
  const wide=cell%7<=1 || cell%7>=5;
  if (cell>=21 && wide) return ['기본','오버래핑','수비 대기'];
  if (cell>=28) return ['기본'];
  if (wide) return ['기본','바깥 유지','안쪽 침투'];
  return cell<7 ? ['기본','연계','뒷공간 침투'] : ['기본','패스 지원','수비 커버'];
}

export function legalCells(lineup,index) {
  if(lineup.grid===3)return Number.isInteger(index)&&index>0&&index<11?Array.from({length:63},(_,i)=>i):[];
  const base=FORMATIONS[lineup.formation];
  if (!Number.isInteger(index) || index<0 || index>=base.length) return [];
  const cells=lineup.cells || base;
  return (lineup.grid===2?allowed(PRESETS[lineup.formation][index]):nearbyCells(base[index])).filter(cell=>cell===cells[index] || !cells.includes(cell));
}

export function moveLineupSlot(lineup,index,cell) {
  if (!legalCells(lineup,index).includes(cell)) return null;
  const cells=[...(lineup.cells || FORMATIONS[lineup.formation])];
  const roles=lineup.roles ? [...lineup.roles] : undefined;
  if(lineup.grid===3){
    const other=cells.indexOf(cell);
    if(other===index)return null;
    if(other>0){
      cells[other]=cells[index];
      if(roles&&!gridRoles(cells[other]).includes(roles[other]))roles[other]='기본';
    }
  }
  cells[index]=cell;
  if (roles && !(lineup.grid>=2?gridRoles:rolesAt)(cell).includes(roles[index])) roles[index]='기본';
  return roles ? {...lineup,cells,roles} : {...lineup,cells};
}

function validCells(lineup) {
  const base=FORMATIONS[lineup.formation];
  const cells=lineup.cells;
  if(lineup.grid===3)return !!base && Array.isArray(cells) && cells.length===11 && cells[0]===63 &&
    new Set(cells).size===11 && Array.from(cells).every(n=>Number.isInteger(n)&&n>=0&&n<=63);
  return Array.isArray(cells) && cells.length===11 && new Set(cells).size===11 &&
    base.every((origin,index)=>(lineup.grid===2?allowed(PRESETS[lineup.formation][index]):nearbyCells(origin)).includes(cells[index]));
}

export function validLayout(lineup) {
  if('grid' in lineup&&(![2,3].includes(lineup.grid)||!lineup.cells||!PRESETS[lineup.formation]))return false;
  if (Object.hasOwn(lineup,'cells') && !validCells(lineup)) return false;
  if (!Object.hasOwn(lineup,'roles')) return true;
  const cells=lineup.cells || FORMATIONS[lineup.formation];
  return Array.isArray(lineup.roles) && lineup.roles.length===11 &&
    cells.every((cell,index)=>(lineup.grid>=2?gridRoles:rolesAt)(cell).includes(lineup.roles[index]));
}
