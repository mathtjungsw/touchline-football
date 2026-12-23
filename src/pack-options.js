export function packOptions(saved){
  return {fast:saved?.fast===true,B:saved?.B===true,C:saved?.C===true};
}
export function saleCandidates(pack,options,cards,locked){
  if(pack.alreadyRedeemed||!pack.fresh||pack.fresh.length!==pack.cards.length)return [];
  const seen=new Set();
  return pack.cards.filter((id,i)=>{
    if(seen.has(id))return false;
    seen.add(id);
    const tier=cards.get(id)?.tier;
    return pack.fresh[i]===true&&!locked.has(id)&&(tier==='B'||tier==='C')&&options[tier]===true;
  });
}
export function saleLabel(pack,index){
  if(!pack.fresh)return '';
  if(!pack.fresh[index])return '중복 · 교환권';
  const sale=pack.sale;
  if(!sale)return '보유';
  const at=sale.keys.indexOf(pack.cards[index]);
  if(at<0)return '보유';
  if(at<sale.processed)return '판매 완료';
  return sale.status==='pending'?'판매 중':'판매 보류';
}
export function updatePackSale(pack,request){
  const sale=pack?.sale;
  if(!sale||!request||request.id!==sale.id||request.kind!=='sell'||!Array.isArray(request.keys))return;
  if(request.keys.length!==sale.keys.length||!request.keys.every(k=>sale.keys.includes(k)))return;
  if(request.processed<sale.processed||sale.status==='complete')return;
  Object.assign(sale,{keys:request.keys,processed:request.processed,awarded:request.awarded,status:request.status});
}
