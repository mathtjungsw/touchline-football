// Store the actual match colours on the result. Later wardrobe changes cannot alter a replay.
const baseHome={main:'#c4f67f',trim:'#12312b',pattern:'plain'};
const baseAway={main:'#ff936b',trim:'#491528',pattern:'stripe'};
const colour=(value,fallback)=>/^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():fallback;
function rgb(hex){return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));}
function luminance(hex){
  const [r,g,b]=rgb(hex).map(value=>value/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
}
export function contrast(a,b){
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
export const inkColour=hex=>contrast(hex,'#ffffff')>=4.5?'#ffffff':'#000000';
function shirt(kit,fallback){
  const main=colour(kit?.main,fallback.main);
  let trim=colour(kit?.trim,fallback.trim);
  if(contrast(main,trim)<1.5) trim=inkColour(main);
  return {main,trim,pattern:['plain','stripe','hoop'].includes(kit?.pattern)?kit.pattern:fallback.pattern};
}
export function clubStyle(raw,name=''){
  const initial=String(raw?.initial??'').normalize('NFC').trim();
  const main=colour(raw?.main,'#c4f67f');
  return {main,trim:colour(raw?.trim,'#163627'),
    shape:['shield','disc','square'].includes(raw?.shape)?raw.shape:'shield',
    mark:['none','star','crown','laurel'].includes(raw?.mark)?raw.mark:'none',
    title:['counter','defense','korea','keeper'].includes(raw?.title)?raw.title:'none',
    initial:/^[가-힣a-zA-Z0-9]{1,3}$/.test(initial)?initial:(name.match(/[가-힣a-zA-Z0-9]/)?.[0]||'FC'),
    home:shirt(raw?.home,baseHome),away:shirt(raw?.away,baseAway)};
}
function clash(a,b){
  // Also check brightness for red/green kits. Contrast alone overrules numerals, not colours.
  const other=rgb(b);
  const distance=Math.hypot(...rgb(a).map((v,i)=>v-other[i]));
  return distance<95 || contrast(a,b)<1.45;
}
export function kitFor(styles,homeUid,awayUid){
  if(!styles?.[homeUid]?.home && !styles?.[awayUid]?.away)return undefined;
  const home=shirt(styles[homeUid]?.home,baseHome);
  let away=shirt(styles[awayUid]?.away,baseAway);
  if(clash(home.main,away.main) && styles[awayUid]?.home){
    const alternate=shirt(styles[awayUid].home,baseAway);
    if(!clash(home.main,alternate.main))away=alternate;
  }
  const {home:h,away:a}=matchKits({home,away});
  return {home:{main:h.main,trim:h.trim,pattern:h.pattern},away:{main:a.main,trim:a.trim,pattern:a.pattern}};
}
export function matchKits(kits){
  if(!kits?.home&&!kits?.away)return null;
  const home=shirt(kits.home,baseHome);
  let away=shirt(kits.away,baseAway);
  if(clash(home.main,away.main)){
    const main=inkColour(home.main);
    away={main,trim:inkColour(main),pattern:home.pattern==='stripe'?'hoop':'stripe'};
  }
  return {home:{...home,ink:inkColour(home.main)},away:{...away,ink:inkColour(away.main)}};
}
