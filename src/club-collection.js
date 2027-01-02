import {cardSeasons} from './catalog.js';

// v1 assigns each card one bit, sorted inside immutable season blocks. Append new
// seasons after the existing blocks; never reorder old IDs in a published index.
let offsets,editionCount;
function index(){
  if(!offsets || editionCount!==cardSeasons.length){
    editionCount=cardSeasons.length;
    offsets=new Map();
    for(const edition of cardSeasons){
      for(const id of edition.cards.map(c=>c.id).sort())offsets.set(id,offsets.size);
    }
  }
  return offsets;
}
function unpack(value){
  if(!value||typeof value!=='string'||value.length>9000)return new Uint8Array();
  try{return Uint8Array.from(atob(value),ch=>ch.charCodeAt(0));}catch{return new Uint8Array();}
}
function pack(bytes){
  let end=bytes.length;
  while(end && bytes[end-1]===0)end--;
  return btoa(String.fromCharCode(...bytes.subarray(0,end)));
}
export function knownCards(profile){
  const set=new Set(profile?.owned||[]);
  const bytes=unpack(profile?.progress?.seen);
  if(bytes.length)for(const [id,bit] of index())if(bytes[bit>>3]&(1<<(bit&7)))set.add(id);
  return set;
}
const rewardKeys=['rim','laurel','korea','keeper','elite','counter','defense'];
export function mergeProgress(current,proposed){
  const older=unpack(current?.seen),newer=unpack(proposed?.seen);
  const all=new Uint8Array(Math.max(older.length,newer.length));
  for(let i=0;i<all.length;i++)all[i]=older[i]|newer[i];
  const awards=rewardKeys.filter(key=>current?.awards?.includes?.(key)||proposed?.awards?.includes?.(key));
  // Closed season goals are immutable. Keep at most a hundred personal recaps.
  const goals=Object.fromEntries(Object.entries({...proposed?.goals,...current?.goals})
    .filter(([sid])=>/^s[0-9]+$/.test(sid)).sort(([a],[b])=>Number(b.slice(1))-Number(a.slice(1))).slice(0,100));
  return {v:1,seen:pack(all),awards,goals};
}
export function acquiredProgress(profile,ids=[]){
  const data=unpack(profile?.progress?.seen);
  const bits=new Uint8Array(Math.max(data.length,Math.ceil(index().size/8)));
  bits.set(data);
  for(const id of [...(profile?.owned||[]),...ids]){
    const bit=index().get(id);
    if(bit!==undefined)bits[bit>>3]|=1<<(bit&7);
  }
  return mergeProgress(profile?.progress,{seen:pack(bits)});
}
let catalog;
export function collectionIndex(){
  if(catalog?.years.size===cardSeasons.length)return catalog;
  const rows=[],teams=new Map(),totals={korea:0,keeper:0,elite:0},years=new Map(),byId=new Map();
  for(const edition of cardSeasons){
    years.set(edition.season,edition.cards.length);
    const names=new Map(edition.clubs.map(c=>[c.id,c.nameKo]));
    for(const c of edition.cards){
      const team=c.clubId||c.extraTeam,group=edition.season+'/'+team;
      const tier=c.tier||c.extraTier,korean=c.extraKorean||c.country==='KR'||c.scouting?.country==='KR';
      const row={id:c.id,season:edition.season,league:c.league,position:c.position,group,tier,
        korea:!!korean,keeper:c.position==='GK',elite:['SS','S'].includes(tier),team:names.get(team)||''};
      if(!teams.has(group))teams.set(group,{name:row.team,season:edition.season,league:c.league,total:0});
      teams.get(group).total++;
      for(const key in totals)totals[key]+=Number(row[key]);
      rows.push(row);byId.set(c.id,row);
    }
  }
  return catalog={rows,teams,totals,years,byId};
}
export function collectionProgress(profile){
  const known=knownCards(profile),owns=new Set(profile?.owned||[]);
  const {byId,teams,totals,years}=collectionIndex();
  const countTeams=new Map(),countYears=new Map(),count={korea:0,keeper:0,elite:0};
  let total=0;
  for(const id of known){
    const row=byId.get(id);
    if(!row)continue;
    total++;
    countTeams.set(row.group,1+(countTeams.get(row.group)||0));
    countYears.set(row.season,1+(countYears.get(row.season)||0));
    for(const key in count)count[key]+=Number(row[key]);
  }
  const awards=[];
  if([...countTeams].some(([key,n])=>n===teams.get(key).total))awards.push('rim');
  if([...countYears].some(([key,n])=>n*2>=years.get(key)))awards.push('laurel');
  for(const key in count){
    if(totals[key]&&count[key]>=Math.ceil(totals[key]*(key==='elite'?.1:.25)))awards.push(key);
  }
  return {known,owns,total,countTeams,countYears,count,awards};
}
