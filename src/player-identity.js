const nameKey=c=>c?.nameKo?.normalize('NFC').replace(/[\s·ㆍ・]/gu,'');
export const person=c=>c?.personIndex??(nameKey(c)||c?.sourceQid||c?.id);

// Resolve aliases across the entire catalog before splitting it into league files.
export function indexPeople(cards){
  const parents=cards.map((_,i)=>i),names=new Map(),sources=new Map();
  function find(i){
    while(i!==parents[i]){parents[i]=parents[parents[i]];i=parents[i];}
    return i;
  }
  function link(map,key,i){
    if(!key)return;
    if(map.has(key))parents[find(i)]=find(map.get(key));
    else map.set(key,i);
  }
  cards.forEach((c,i)=>{link(names,nameKey(c),i);link(sources,c.sourceQid,i);});
  cards.forEach((c,i)=>{c.personIndex=find(i);});
}

export function duplicateSlots(ids,cards){
  const used=new Map(),pairs=[];
  ids.forEach((id,i)=>{
    if(!id)return;
    const key=person(cards.get(id))??id;
    if(used.has(key))pairs.push([used.get(key),i]);
    else used.set(key,i);
  });
  return pairs;
}

export function uniqueCards(ids,cards){
  const seen=new Set();
  return ids.filter(id=>{
    const key=person(cards.get(id))??id;
    if(seen.has(key))return false;
    seen.add(key);return true;
  });
}
