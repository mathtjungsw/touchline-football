import {lineupRating,positionFit,positionSkills,detailPosition,positionsOf,positionText,secondaryRoles,matchesPosition,POSITION_DETAIL} from './player-positions.js';
import {contractQuote,contractCost,SALE_PRICE} from './economy.js';
import {liveBadge} from './live-edition.js';
import {cardSeason} from './catalog.js';

const field=[['공격','finishing','composure'],['기술','ballControl','crossing'],['패스','passing','vision'],
 ['수비','tackling','positioning'],['피지컬','acceleration','speed','stamina','strength','aerialPlay'],['정신력','decisions','workRate']];
const keeper=[['반사 신경','reflexes'],['볼 처리','handling'],['일대일','oneOnOne'],['배급','distribution'],['위치 선정','positioning'],['판단력','decisions']];
export function axes(card){
 return (card.position==='GK'?keeper:field).map(([label,...keys])=>{
   const sum=keys.reduce((v,k)=>v+card.attributes[k],0);
   return [label,Number.isFinite(sum)?Math.round(sum*10/keys.length)/10:null];
 });
}
export function advantage(a,b,invert=false){
 return Number.isFinite(a)&&Number.isFinite(b)?(a-b)*(invert?-1:1):0;
}
export function quote(card,player){
 if(!player||!Number.isInteger(player.renewalCount??0))return null;
 try{return contractQuote(contractCost(card),player).amount;}catch{return null;}
}
function graph(pair){
 if((pair[0].position==='GK')!==(pair[1].position==='GK'))return '<p>골키퍼와 필드 선수는 공통 능력치만 비교합니다.</p>';
 const sets=pair.map(axes);
 if(sets.some(s=>s.some(([,v])=>v===null)))return '';
 const point=(i,r)=>[156+r*Math.sin(i*Math.PI/3),119-r*Math.cos(i*Math.PI/3)];
 const polygon=(data,style)=>'<polygon points="'+data.map((v,i)=>point(i,v*4).join(',')).join(' ')+'" '+style+'/>';
 return '<svg viewBox="0 0 312 244" role="img" aria-label="왼쪽 선수는 연두색 실선, 오른쪽 선수는 하늘색 점선">'+
 [5,10,15,20].map(v=>polygon(Array(6).fill(v),'fill="none" stroke="currentColor" opacity=".23"')).join('')+
 polygon(sets[0].map(x=>x[1]),'stroke="#bdf677" stroke-width="2" fill="#bdf67724"')+
 polygon(sets[1].map(x=>x[1]),'stroke="#80d7ff" stroke-dasharray="5 3" stroke-width="2.5" fill="#80d7ff24"')+
 sets[0].map(([k,v],i)=>{const [x,y]=point(i,i%3?125:103);
 return '<g text-anchor="middle" font-size="13" transform="translate('+x+' '+y+')"><text fill="currentColor">'+k+'</text><text y="16"><tspan fill="#bdf677">'+v+'</tspan><tspan fill="currentColor"> / </tspan><tspan fill="#80d7ff">'+sets[1][i][1]+'</tspan></text></g>';}).join('')+'</svg>';
}
export function advice(pair,slot,tactic,labels){
 const scores=pair.map(c=>lineupRating(c,slot).value);
 if(scores.includes(null))return '이 자리에 배치할 수 없는 선수가 있어 추천을 보류합니다.';
 const delta=scores[0]-scores[1], role=detailPosition(slot);
 const who=i=>pair[i].nameKo+'('+cardSeason(pair[i])+')';
 const first=role+' 적용 능력치는 '+(delta?who(delta>0?0:1)+' 쪽이 '+Math.abs(delta)+'점 높습니다.':'두 선수가 같습니다.');
 const extra={점유:['passing','ballControl'],다이렉트:['speed','finishing'],역습:['acceleration','speed'],측면:['crossing','speed']};
 const main=positionSkills(slot)||[], keys=role==='GK'?main:[...(extra[tactic]||[]).filter(k=>main.includes(k)),...main];
 const rows=[...new Set(keys)].map(k=>[k,pair[0].attributes[k]-pair[1].attributes[k]]).filter(([,d])=>Number.isFinite(d)&&d);
 const best=rows.find(([,d])=>d*delta<0)||rows[0];
 return first+(best?' '+tactic+ ' 전술에서 '+role+'의 '+labels[best[0]]+' 수치는 '+who(best[1]>0?0:1)+' 쪽이 '+Math.abs(best[1])+'점 높습니다.':'');
}

export function compareView(ctx){
 const {state,cards,ownCard,progress,escape:e,portrait,watchPortraits,loadCardDetails,labels,ability,traitLabel,photoCredits,host,spots,external,remember,review}=ctx;
 const $=s=>host.querySelector(s),ids=ctx.ids.slice(), starters=state.draft?.ids||[];
 const initial=external?.card||cards.get(ids[0]);
 let index=ctx.index??starters.indexOf(ids[0]),role=spots[index]?detailPosition(spots[index]):positionsOf(initial).main[0]||'CM';
 let tab=0,large=false,seq=0;
 const auto=ctx.auto;
 const dialog=host.closest('#tl-dialog');
 dialog.addEventListener('scroll',function compact(){
   if(!host.isConnected){dialog.removeEventListener('scroll',compact);return;}
   const pin=$('.cmp-pin');
   if(dialog.scrollTop>72)pin?.classList.add('compact');
   if(dialog.scrollTop<10)pin?.classList.remove('compact');
 });
 if(auto){
   index=spots.map((s,i)=>({i,fit:positionFit(initial,s)})).filter(x=>x.fit.suitable&&starters[x.i]!==ids[0]&&starters[x.i])
     .sort((a,b)=>b.fit.factor-a.fit.factor)[0]?.i??-1;
   if(index>=0){role=detailPosition(spots[index]);ids[1]=starters[index];}
 }
 const options=Object.keys(POSITION_DETAIL).map(r=>'<option value="'+r+'">'+r+' · '+POSITION_DETAIL[r]+'</option>').join('');
 const button=(key,text)=>'<button type="button" class="tl-btn" data-cmp="'+key+'">'+text+'</button>';
 const player=i=>i===0&&external?external.sale?.player:state.economy?.wallet?progress(ids[i]):null;
 const title=(c,i)=>e(c.nameKo)+'<small>'+(liveBadge(c)||cardSeason(c))+' · '+c.tier+(player(i)?.level?' · '+player(i).level+'강':'')+'</small>';
 const owned=id=>state.club?.owned.includes(id);
 function choose(i){
   ++seq;dialog.scrollTop=0;
   host.innerHTML='<p>'+(i===1&&initial?e((external?.card||cards.get(ids[0]))?.nameKo)+' · ':'')+'비교할 선수 선택</p><div class="cmp-search"><input type="search" placeholder="선수 이름 검색" aria-label="선수 이름"><select aria-label="포지션"><option value="">전체 위치</option>'+options+'</select><select aria-label="티어"><option value="">티어 전체</option>'+['SS','S','A','B','C'].map(t=>'<option>'+t+'</option>').join('')+'</select><label><input type="checkbox"> 주전만</label>'+button('reset','초기화')+button('return','돌아가기')+'</div><div class="cmp-list"></div>';
   const [name,pos,tier,only]=host.querySelectorAll('input,select');
   function list(){
     const found=state.club.owned.filter(id=>id!==ids[1-i]).map(id=>cards.get(id)).filter(c=>c&&c.nameKo.includes(name.value.trim())&&
       matchesPosition(c,pos.value)&&(!tier.value||c.tier===tier.value)&&(!only.checked||starters.includes(c.id))).map(c=>ownCard(c.id)).sort((a,b)=>b.overall-a.overall);
     $('.cmp-list').innerHTML=found.map(c=>'<button type="button" data-pick="'+e(c.id)+'">'+portrait(c)+'<span>'+e(c.nameKo)+' '+(starters.includes(c.id)?'· 주전':'')+'<small>'+(liveBadge(c)||cardSeason(c))+' · '+c.tier+' · '+(progress(c.id).level||0)+'강 · '+e(positionText(c,true))+'</small></span><b>'+c.overall+'</b></button>').join('')||'<p>비교할 다른 선수가 없습니다. 필터를 초기화하거나 돌아가세요.</p>';
     watchPortraits(host);
   }
   host.oninput=list;
   host.onclick=ev=>{
     const b=ev.target.closest('button');if(!b)return;
     if(b.dataset.pick){
       ids[i]=b.dataset.pick;
       if(!i&&!ctx.fixed){
         index=starters.indexOf(ids[0]);
         role=spots[index]?detailPosition(spots[index]):positionsOf(cards.get(ids[0])).main[0]||role;
       }
       render();
     }
     else if(b.dataset.cmp==='reset')choose(i);
     else render();
   };
   list();
 }
 async function render(){
   const ticket=++seq;dialog.scrollTop=0;
   host.oninput=host.onclick=null;
   const valid=(id,i)=>id&&(i===0&&external||owned(id));
   if(!ids.every(valid)||ids[0]===ids[1]){
     const i=valid(ids[0],0)?1:0;
     host.innerHTML='<p>'+e((external?.card||cards.get(ids[0]))?.nameKo||'선수')+' · 비교할 선수를 선택해 주세요.</p>'+button('pick','선수 선택');
     host.onclick=()=>choose(i);return;
   }
   try{await loadCardDetails(ids.slice());}catch{
     if(ticket===seq){host.innerHTML=button('retry','선수 정보를 다시 불러오기');host.onclick=render;}return;
   }
   if(!host.isConnected||ticket!==seq||!state.club)return;
   if(!ids.every(valid))return render();
   if(!external)remember(ids.slice());
   const pair=[external?.card||ownCard(ids[0]),ownCard(ids[1])],slot=spots[index]||{detail:role,pos:role==='GK'?'GK':'MF'};
   const stats=pair.map(c=>lineupRating(c,slot)),core=positionSkills(slot)||[];
   const row=(label,values,invert=false,unit='',numeric=true)=>{
     const diff=numeric?advantage(...values,invert):0;
     return '<tr><th scope="row">'+e(label)+'</th>'+values.map((v,i)=>{
       const win=i?-diff:diff;
       return '<td class="'+(win>0?'better':win<0?'lower':'')+'">'+(v==null?'—':e(String(v))+unit)+(win>0?'<small>'+(invert?'▼ ':'▲ ')+win+'</small>':'')+'</td>';
     }).join('')+'</tr>';
   };
   const line=(k,f,...args)=>row(k,pair.map(f),...args);
   const table=html=>'<table><tbody>'+html+'</tbody></table>';
   let body='';
   if(tab===0){
     body='<aside><b>수석코치 분석</b><br>'+e(advice(pair,slot,state.draft?.tactic||'균형',labels))+'</aside>'+graph(pair)+table(
       line('종합',c=>c.overall)+row(role+' 적용',stats.map(s=>s.value??'배치 불가'))+
       line('적응도',c=>{const f=positionFit(c,slot);return f.label+' '+Math.round(f.factor*100)+'%';})+
       line('주 포지션',c=>positionText(c,true))+line('보조 위치',c=>secondaryRoles(c).join(', ')||'—')+
       line('주발',c=>c.scouting?.foot||'—')+line('고유 특성',c=>traitLabel(c)||'—'));
   }else if(tab===1){
     const keys=[...new Set([...core,...Object.keys(labels)])].filter(k=>pair.every(c=>Number.isFinite(c.attributes[k])));
     const shown=keys.filter(k=>!large||Math.abs(pair[0].attributes[k]-pair[1].attributes[k])>=3);
     body='<label><input type="checkbox" '+(large?'checked':'')+'> 3점 이상 차이만 보기</label>'+
       (shown.length?table(shown.map(k=>line((core.includes(k)?'★ ':'')+labels[k],c=>c.attributes[k])).join('')):'<p>3점 이상 차이 나는 항목이 없습니다.</p>')+
       '<details><summary>훈련·강화 상승 내역</summary>'+table(keys.filter(k=>pair.some(c=>c.increases?.[k]||c.upgradeGains?.[k])).map(k=>line(labels[k],c=>ability(c,k))).join('')||'<tr><td>상승 내역 없음</td></tr>')+'</details>';
   }else{
     const p=pair.map((_,i)=>player(i));
     const pending=state.economy?.pendingWear||state.economy?.renewing;
     const contract=(k,f,...args)=>line(k,(c,i)=>p[i]?f(p[i],c,i):null,...args);
     body=(pending?'<p>계약 정산 중 · 현재 기기에 표시된 값입니다.</p>':'')+table(contract('잔여 계약',(s,c,i)=>i===0&&external?external.sale?.remaining:s.remaining,false,'경기')+
       contract('연장 횟수',(s,c,i)=>!i&&external?s.renewalCount:s.renewalCount??0,false,'회',false)+
       contract('다음 10경기',(s,c,i)=>!i&&external&&s.renewalCount==null?null:quote(c,s),true,'P')+
       contract('강화',s=>s.level,false,'강')+contract('누적 실패',s=>s.failures,true,'회')+
       line('즉시 판매가',c=>SALE_PRICE[c.tier],false,'P')+
       (external?.sale?row('등록가',[external.sale.amount,null],false,'P'):''))+'<small>— 확인할 수 없는 정보 · 판매가는 등급 기준</small>';
   }
   if(external?.ended())body='<p>거래가 종료되었습니다. 마지막 공개 정보입니다.</p>'+body;
   host.innerHTML='<div class="cmp-pin"><div class="cmp-top">'+pair.map((c,i)=>'<button type="button" data-cmp="'+i+'" '+(!i&&ctx.fixed?'disabled':'')+'>'+portrait(c)+'<span>'+title(c,i)+'</span><b>'+ (stats[i].value??'불가')+'</b></button>').join('')+'</div>'+
    '<select aria-label="비교할 자리">'+spots.map((s,i)=>'<option value="'+i+'">'+detailPosition(s)+' · '+e(cards.get(starters[i])?.nameKo||'빈자리')+'</option>').join('')+'<optgroup label="다른 포지션">'+options+'</optgroup></select>'+
    '<div class="cmp-tabs">'+['종합','세부 능력','계약'].map((n,i)=>'<button type="button" data-tab="'+i+'" aria-pressed="'+(i===tab)+'">'+n+'</button>').join('')+'</div></div>'+
    '<div class="cmp-body">'+(tab===0&&ctx.locked.has(starters[index])?'<p>이 자리의 선발은 고정되어 있습니다.</p>':'')+body+(!external&&index>=0?button('review','라인업에서 검토'):'')+photoCredits(pair)+'</div>';
   $('.cmp-top button:last-child').setAttribute('aria-label','두 번째 선수 변경');
   if(!ctx.fixed)$('.cmp-top button:first-child').setAttribute('aria-label','첫 번째 선수 변경');
   const select=$('select');select.value=index>=0?String(index):role;
   select.onchange=()=>{
     index=Number.isInteger(Number(select.value))?Number(select.value):-1;
     role=index>=0?detailPosition(spots[index]):select.value;
     if(auto&&index>=0)ids[1]=starters[index];
     render();
   };
   host.oninput=ev=>{if(ev.target.type==='checkbox'){large=ev.target.checked;render();}};
   host.onclick=ev=>{
     const b=ev.target.closest('button');if(!b)return;
     if(b.dataset.tab!=null){tab=Number(b.dataset.tab);render();}
     else if(b.dataset.cmp==='review')review(index);
     else if(b.dataset.cmp!=null)choose(Number(b.dataset.cmp));
   };
   watchPortraits(host);
 }
 if(!ids[1]&&ids[0])choose(1);else render();
}
