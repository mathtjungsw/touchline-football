import {duplicateSlots,person} from './player-identity.js';
import {shapeName} from './grid.js';
import {lineupSlots} from './formation.js';
import {teamInstructions} from './coaching.js';
import {matchState,standings,validateLineup,detailedAutoLineup} from './game.js';
import {matchPoints,condition} from './economy.js';
import {teamMatchResult} from './matchday.js';
import {matchRewardIds} from './earned-rewards.js';
import {contributions} from './player-leaders.js';

export function changes(before,after,directional=true){
  if(!before?.ids||!after?.ids)return {players:0,edits:0};
  const players=after.ids.filter((id,i)=>id!==before.ids[i]).length;
  const a=teamInstructions(before,directional),b=teamInstructions(after,directional);
  let edits=Number(before.tactic!==after.tactic)+Number((before.mentality||'균형')!==(after.mentality||'균형'))+
    Object.keys(a).filter(key=>a[key]!==b[key]).length;
  const old=lineupSlots(before),next=lineupSlots(after);
  if(before.grid!==after.grid||before.formation!==after.formation)edits++;
  else edits+=next.filter((slot,i)=>old[i].cell!==slot.cell).length;
  edits+=next.filter((slot,i)=>old[i].role!==slot.role).length;
  return {players,edits};
}
export function presetLineup(lineup,current,available,locked,cards,fill){
  const draft=structuredClone(lineup),kept=new Set();
  if(!Array.isArray(draft.ids)||draft.ids.length!==11)throw Error('전술 선발이 올바르지 않습니다.');
  const pinned=new Set(current.ids.filter(k=>locked.has(k)&&available.includes(k)).map(k=>person(cards.get(k))));
  const seen=new Set();
  draft.ids=draft.ids.map((id,i)=>{
    const pick=locked.has(current.ids[i])?current.ids[i]:locked.has(id)?null:id;
    if(!pick||!available.includes(pick)||kept.has(pick)||!cards.has(pick)||
      (cards.get(pick).position==='GK')!==(i===0))return null;
    const key=person(cards.get(pick))??pick;
    if(seen.has(key)||pinned.has(key)&&!locked.has(pick))return null;
    seen.add(key);kept.add(pick);return pick;
  });
  return fill&&draft.ids.includes(null)?detailedAutoLineup(draft,available,cards,kept):draft;
}
export function briefRows(season,results,uid,now,prior){
  if(!season)return [];
  const seen=new Set(prior?.ids||[]);
  return season.fixtures.filter(f=>[f.home,f.away].includes(uid)&&!f.cancelled&&
    matchState(f,results[f.id],now)==='past'&&!seen.has(f.id))
    .sort((a,b)=>b.kickoff-a.kickoff).map(f=>({f,...teamMatchResult(f,results[f.id],uid)}));
}
const memory=new Map();
function read(k){try{return JSON.parse(localStorage.getItem(k)||'null')??memory.get(k)}catch{return memory.get(k)}}
function write(k,data){memory.set(k,data);try{localStorage.setItem(k,JSON.stringify(data));return true}catch{return false}}
export function managerDesk({root,store,state,cards,ownCard,openDialog,closeDialog,changeDraft,locked,restore,escape,dateTime,loadCardSummaries,openFixture}){
  const q=sel=>root.querySelector(sel);
  const scope=()=>['tl-desk-2',state.dataScope||'practice',store.uid,state.club?.squadResetId||''].join('/');
  const presetKey=()=>scope()+'/presets';
  const briefKey=()=>scope()+'/seen/'+state.season?.id;
  const slots=()=>{const v=read(presetKey());return [0,1,2].map(i=>v?.[i]||null)};
  const button=(verb,title,i='',cls='')=>'<button type="button" class="tl-btn '+cls+'" data-desk="'+verb+'" data-slot="'+i+'">'+title+'</button>';
  let recap,preview,archiveKey='',archiveSummary,check=0;
  function menu(message=''){
    const rows=slots();
    openDialog('저장한 전술','<p class="tl-quiet">이 기기에 3개까지 보관합니다. 편집 후 직접 제출해 주세요.</p>'+
      (message?'<p role="status" class="tl-desk-success">'+escape(message)+'</p>':'')+
      rows.map((row,i)=>'<section class="tl-save-slot"><label>전술 '+(i+1)+'<input id="tl-preset-'+i+'" maxlength="16" value="'+escape(row?.name||['주력','강팀 상대','약팀 상대'][i])+'"></label>'+
        (row?'<p>'+escape(shapeName(row.lineup)+' · '+row.lineup.tactic+' · '+dateTime(row.at))+'</p>':'')+
        '<div class="tl-desk-buttons">'+(row?button('preview','불러오기',i,'tl-primary'):'')+
        button('save',row?'덮어쓰기':'현재 전술 저장',i)+(row?button('delete','삭제',i):'')+'</div></section>').join(''));
  }
  function showPreview(i,fill){
    const row=slots()[i];if(!row)return menu();
    const available=state.club.owned.filter(id=>condition(state.economy?.wallet,id).remaining>0);
    if(duplicateSlots(state.draft.ids.map(id=>locked().has(id)?id:null),cards).length)return menu('같은 선수 한 명만 고정해 주세요.');
    const next=presetLineup(row.lineup,state.draft,available,locked(),{get:ownCard,has:id=>cards.has(id)},fill);
    if(state.season?.tacticalVersion!==2&&next.instructions)delete next.instructions.direction;
    const {players,edits}=changes(state.draft,next);
    const conflicts=state.draft.ids.filter((id,index)=>locked().has(id)&&row.lineup.ids[index]!==id).length;
    const missing=next.ids.filter(id=>!id).length;
    preview={lineup:next,scope:scope()};
    openDialog(escape(row.name)+' · 미리보기',(conflicts?'<p>고정 선수 '+conflicts+'명을 우선 배치했습니다.</p>':'')+'<p>'+escape(shapeName(next)+' · '+next.tactic)+' · 선수 '+players+'자리 · 전술 '+edits+'건 변경</p>'+
      '<p class="tl-quiet">현재 고정 선수와 자리를 우선합니다. 중복 선수와 보유·계약 조건이 맞지 않는 선수는 빈 자리로 표시합니다.</p>'+
      '<ol class="tl-presets-list">'+lineupSlots(next).map((slot,j)=>'<li>'+(slot.detail||slot.pos)+'　'+escape(cards.get(next.ids[j])?.nameKo||'빈 자리')+
      (locked().has(next.ids[j])?' · 고정':next.ids[j]!==state.draft.ids[j]?' · 변경':'')+'</li>').join('')+'</ol>'+
      '<div class="tl-desk-buttons">'+button('menu','목록')+(missing?button('fill','빈 '+missing+'자리 추천',i,'tl-primary'):button('apply','편집에 적용',i,'tl-primary'))+'</div>');
  }
  function mark(){
    if(!recap||briefKey()!==recap.key)return;
    const old=read(recap.key);
    write(recap.key,{ids:[...new Set([...(old?.ids||[]),...recap.ids])],rank:recap.rank,previous:recap.previous||old?.previous});
    q('#tl-brief').hidden=true;
  }
  function refresh(){
    const box=q('#tl-brief'),{season,results,club}=state,uid=store.uid;
    box.hidden=true;
    if(!club||!season||!uid||state.loading)return;
    const now=store.clock(),prior=read(briefKey()),rows=briefRows(season,results,uid,now,prior);
    const prev=state.archives?.[0]?.id;
    if(archiveKey!==briefKey()){
      const key=archiveKey=briefKey();archiveSummary='';
      if(prev&&!prior?.previous&&store.seasonHistory&&read(scope()+'/seen/'+prev)){
        store.seasonHistory(prev).then(({season:s,results:r})=>{
          if(archiveKey!==key||briefKey()!==key||!s?.teams)return;
          const row=standings(s,r,now).find(t=>t.id===uid);
          if(row){archiveSummary='지난 시즌 정규 '+row.rank+'위'+(s.champion===uid?' · 우승':'')+' · 시즌 보상은 팩 보관함에서 확인';refresh();}
        }).catch(()=>{});
      }
    }
    if(!rows.length&&(!archiveSummary||prior?.previous))return;
    const rank=standings(season,results,now).find(r=>r.id===uid&&r.p)?.rank;
    const stats=new Map(),total={승:0,무:0,패:0},wallet=state.economy?.wallet;
    const rights=new Set(matchRewardIds(season,results,now,uid,state.rewardsFrom||0));
    let points=0,packs=0,credited=0;
    for(const row of rows){
      const match=results[row.id];total[row.outcome]++;
      if(rights.has('m-'+season.id+'-'+row.id))packs++;
      const gate=season.gates?.[row.id];
      const value=matchPoints(match,uid)+(gate?((row.home?gate.fee:0)+(gate.w===uid?2:0)):0);points+=value;
      if(!store.online||wallet?.ledger?.some(r=>r.id===season.id+'-'+row.id&&r.kind==='match'))credited+=value;
      for(const c of contributions(match)){
        if(c.side!==(row.home?0:1)||!['goals','assists'].includes(c.stat))continue;
        const tally=stats.get(c.playerId)||{goals:0,assists:0};
        tally[c.stat]++;stats.set(c.playerId,tally);
      }
    }
    const leader=[...stats].sort((a,b)=>b[1].goals+b[1].assists-a[1].goals-a[1].assists)[0];
    const record=['승','무','패'].filter(k=>total[k]).map(k=>total[k]+k).join(' ');
    const label=prior?'지난 확인 후':'최근 경기';
    const position=rank?((prior?.rank&&prior.rank!==rank?prior.rank+'위 → ':'')+rank+'위'):'';
    const summary=label+'　'+record+(position?' · '+position:'');
    recap={key:briefKey(),rows,rank,ids:rows.map(r=>r.id),previous:!!archiveSummary,summary,leader,points,credited,packs};
    box.hidden=false;
    box.innerHTML='<button type="button" data-desk="recent">'+escape(rows.length?summary:'지난 시즌 결과')+'　›</button>'+button('dismiss','접기');
  }
  async function review(){
    const ref=recap; if(!ref)return;
    const {leader,credited,packs,points,rows}=ref;
    const n=++check;
    if(leader)await loadCardSummaries([leader[0]]).catch(()=>{});
    if(n!==check||ref.key!==briefKey())return;
    openDialog(escape(ref.summary),'<div class="tl-recap">'+(archiveSummary?'<p>'+escape(archiveSummary)+'</p>':'')+
      (leader?'<h3>'+escape(cards.get(leader[0])?.nameKo||'주요 선수')+' · '+leader[1].goals+'골 '+leader[1].assists+'도움</h3>':'')+
      '<p>경기 보상 팩 '+packs+'개'+(state.economy?' · '+points+'P'+(points>credited?' (지갑 반영 확인 중 '+(points-credited)+'P)':''):'')+'</p>'+
      rows.map(row=>button('watch',escape(dateTime(row.f.kickoff)+'　'+(state.season.teams.find(t=>t.id===row.opponent)?.name||'상대')+'　'+row.scored+'–'+row.allowed+' '+row.outcome+'　›'),row.id)).join('')+'</div>');
    mark();
  }
  root.addEventListener('click',event=>{
    const el=event.target.closest('[data-desk]');if(!el)return;
    const i=Number(el.dataset.slot),rows=slots();
    switch(el.dataset.desk){
      case 'recent':void review();return;
      case 'dismiss':mark();return;
      case 'watch':closeDialog();openFixture(el.dataset.slot);return;
      case 'menu':return menu();
      case 'save':{
        if(duplicateSlots(state.draft.ids,cards).length)return menu('같은 선수는 시즌이 달라도 한 명만 선발할 수 있습니다.');
        if(!validateLineup(state.draft,state.club.owned,cards))return menu('선발 11명을 먼저 채워 주세요.');
        const name=q('#tl-preset-'+i).value.trim().slice(0,16)||'전술 '+(i+1);
        if(rows[i]&&!confirm('기존 전술을 현재 편집안으로 바꿀까요?'))return;
        rows[i]={name,at:Date.now(),lineup:structuredClone(state.draft)};break;
      }
      case 'delete':if(!confirm('이 전술을 삭제할까요?'))return;rows[i]=null;break;
      case 'preview':case 'fill':try{return showPreview(i,el.dataset.desk==='fill')}catch{return menu('전술을 불러오지 못했습니다. 이 슬롯만 다시 저장해 주세요.')}
      case 'apply':{
        const next=preview?.lineup;
        if(preview?.scope!==scope()||!validateLineup(next,state.club.owned,cards)||
          next.ids.some(id=>!condition(state.economy?.wallet,id).remaining))return menu('선수단이 바뀌었습니다. 다시 확인해 주세요.');
        closeDialog();changeDraft(next,'전술을 불러왔습니다. 적용하려면 제출하세요.');return;
      }
      default:return;
    }
    menu(write(presetKey(),rows)?'저장한 전술을 업데이트했습니다.':'이 탭에서만 유지됩니다. 기기 저장 공간을 확인하세요.');
  });
  return {menu,refresh,presets:()=>slots().filter(Boolean)};
}
