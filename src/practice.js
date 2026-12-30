import {TRANSITION_AT} from './tactical.js';
import {duplicateSlots} from './player-identity.js';
import {TEMP_IDS} from './reserves.js';
import {contractLineupFor} from './economy.js';
import {shapeName} from './grid.js';
import {tacticalEdit,opponentAdvice,recentStyles} from './manager-advice.js';
import {improveCard} from './training.js';
import {dataset} from './catalog.js';
import {simulateMatch,validateLineup,ENGINE_VERSION,matchState} from './game.js';
import {matchMetrics,percentages} from './match-metrics.js';
import {PASS_STYLES,TEAM_INSTRUCTIONS} from './coaching.js';
import {createViewer} from './viewer.js';
import {kitFor} from './club-kits.js';

const label=tactic=>({점유:'티키타카',다이렉트:'다이렉트 패스',측면:'측면 전개'})[tactic]||tactic;
const names=team=>team?.name||'우리 팀';
const nearby=new Map();
const pause=()=>new Promise(resolve=>setTimeout(resolve,25));

export function practiceGame({draft,rival,ownGains,opponent,cards,seed,away=false,styles,uid,id}){
  const fixture={id:'practice',home:away?id:uid,away:away?uid:id,kickoff:Date.now()>=TRANSITION_AT?TRANSITION_AT:1};
  const season={id:'practice-sandbox',practicePair:true,positionVersion:2,balanceVersion:2,seed,engine:ENGINE_VERSION,movementVersion:2,tacticalVersion:2,matchTimingAt:1};
  const bySide=(a,b)=>away?[b,a]:[a,b];
  const result=simulateMatch(season,fixture,...bySide(draft,rival),cards,bySide({},opponent.growth||{}),
    bySide(ownGains,opponent.enhancements||{}));
  const kits=kitFor(styles,fixture.home,fixture.away);
  if(kits)result.kits=kits;
  return {result,season,fixture};
}

function replayBox(root,container,game,cards,getName,uid){
  const copy=root.querySelector('#tl-matchgrid').cloneNode(true);
  copy.querySelector('#tl-highlights').replaceChildren();
  copy.querySelectorAll('.tl-rpt-full,.tl-rpt-scope,.tl-rpt-clips').forEach(el=>el.remove());
  copy.querySelector('#tl-match-stage').classList.remove('tl-view-expanded','tl-view-overlay');
  copy.querySelector('#tl-match-fullscreen').hidden=true;
  copy.querySelector('#tl-goal-effect').hidden=true;
  copy.querySelector('#tl-match-rotate').hidden=true;
  copy.querySelectorAll('[for]').forEach(el=>el.htmlFor=el.htmlFor.replace('tl-','practice-'));
  [copy,...copy.querySelectorAll('[id]')].forEach(el=>el.id=el.id.replace('tl-','practice-'));
  container.append(copy);
  const adapter={querySelector(selector){
    if(selector==='[data-page=match]')return container;
    return container.querySelector(selector.replace('#tl-','#practice-'));
  }};
  const player=createViewer(adapter,cards,()=>1e9,getName,()=>{},()=>uid);
  copy.addEventListener('click',event=>{
    event.stopPropagation();
    const control=event.target.closest('[data-action]');
    if(!control)return;
    if(control.dataset.action==='play')player.play();
    if(control.dataset.action==='speed')player.speed();
    if(control.dataset.action==='highlight')player.highlight(Number(control.dataset.index));
  });
  player.set(game.season,game.fixture,game.result);
  return player;
}

function summary(samples){
  const count=samples.length,lanes=[0,0,0];
  let w=0,d=0,g=0,against=0,p=0,shots=0,cross=0,breaks=0;
  for(const [i,game] of samples.entries()){
    const r=game.result,side=i%2,report=matchMetrics(r).charts[side];
    const scored=side?r.awayGoals:r.homeGoals,allowed=side?r.homeGoals:r.awayGoals;
    w+=Number(scored>allowed);d+=Number(scored===allowed);
    g+=scored;against+=allowed;shots+=r.shots[side];
    p+=side?100-r.homePossession:r.homePossession;cross+=report.crosses;breaks+=report.breaks.length;
    report.lanes.forEach((n,index)=>lanes[index]+=n);
  }
  const avg=n=>(n/count).toFixed(1);
  return [w+'승 '+d+'무 '+(count-w-d)+'패',avg(g)+' / '+avg(against),avg(p)+'%',avg(shots),avg(cross),
    percentages(lanes)?.join(' / ')||'—',lanes.map(avg).join(' / '),avg(breaks)];
}

function gainsFor(ids,cards,ownCard){
  return Object.fromEntries(ids.map(id=>{
    const current=ownCard(id).attributes,base=cards.get(id).attributes;
    const upgradeGains=Object.fromEntries(Object.keys(base).filter(k=>current[k]>base[k]).map(k=>[k,current[k]-base[k]]));
    return [id,{legacyLevel:0,upgradeGains}];
  }));
}

export function openPractice({root,store,state,cards,ownCard,loadDetails,openDialog,closeDialog,changeDraft,escape,dateTime,presets=[]}){
  const uid=store.uid,season=state.season,base=structuredClone(state.draft);
  const teams=season?.teams||[],opponents=teams.filter(t=>t.id!==uid);
  if(!base || !opponents.length){
    openDialog('연습 경기','<p>참가 중인 다른 구단이 있으면 연습할 수 있습니다.</p>');
    return;
  }
  const choices=presets.filter(p=>p?.lineup?.ids);
  const upcoming=season.fixtures.find(f=>!f.cancelled && f.kickoff>store.clock() && [f.home,f.away].includes(uid));
  const preferred=opponents.find(t=>[upcoming?.home,upcoming?.away].includes(t.id))?.id;
  const options=(items,selected,display=String)=>items.map(k=>'<option value="'+escape(k)+'"'+(k===selected?' selected':'')+'>'+escape(display(k))+'</option>').join('');
  openDialog('전술 연습 경기','<div class="tl-lab">'+
    '<p class="tl-rpt-tip">연습 전용 · 계약 차감, 보상, 공식 기록 반영 없음</p>'+
    (season.tacticalVersion===2?'':'<p class="tl-quiet">다음 시즌의 공격 방향과 전술 조정을 먼저 시험합니다.</p>')+
    '<div class="tl-lab-picks"><label>공개 상대<select data-rival>'+options(opponents.map(t=>t.id),preferred,id=>names(opponents.find(t=>t.id===id)))+'</select></label>'+
    '<label>B안<select data-variant><option value="-1">전개와 방향 변경</option><option value="-2">수석코치 추천</option>'+choices.map((p,i)=>'<option value="'+i+'">'+escape(p.name||'저장 전술 '+(i+1))+'</option>').join('')+'</select></label>'+
    '<label>패스 전개<select data-pass>'+options(Object.keys(PASS_STYLES),base.tactic==='균형'?'점유':'균형',label)+'</select></label>'+
    '<label>공격 방향<select data-direction>'+options(TEAM_INSTRUCTIONS.direction.choices,base.instructions?.direction||'자동 판단')+'</select></label></div>'+
    '<label>각 안의 경기 수 <select data-count><option>10</option><option>50</option><option>100</option></select></label><details class="tl-lab-preview"><summary>선발 미리보기</summary><div></div></details>'+
    '<p class="tl-quiet" data-notice role="status"></p><div class="tl-lab-run">'+
    '<button class="tl-btn" type="button" data-try="A">A 현재안 1경기</button><button class="tl-btn" type="button" data-try="B">B 변경안 1경기</button>'+
    '<button class="tl-btn tl-primary" type="button" data-try="both">A/B 각 10경기 비교</button>'+
    '<button class="tl-btn" type="button" data-abort hidden>연습 취소</button></div><div data-results></div></div>');
  const panel=root.querySelector('.tl-lab');
  const q=s=>panel.querySelector(s),notice=q('[data-notice]'),out=q('[data-results]');
  const variant=q('[data-variant]'),pass=q('[data-pass]'),direction=q('[data-direction]'),pick=q('[data-rival]');
  const controls=[...panel.querySelectorAll('select,[data-try]')],buttons=controls.filter(el=>el.dataset.try);
  let task=0,viewer,opponent;
  const current=token=>token===task && uid===store.uid && season.id===state.season?.id && panel.isConnected && !root.querySelector('#tl-overlay').hidden;
  const reset=()=>{
    ++task;
    viewer?.destroy();viewer=null;out.replaceChildren();
    controls.forEach(el=>el.disabled=false);q('[data-abort]').hidden=true;
  };
  const observer=new MutationObserver(()=>{
    if(!panel.isConnected || root.querySelector('#tl-overlay').hidden){observer.disconnect();reset();}
  });
  observer.observe(root.querySelector('#tl-overlay'),{attributes:true,attributeFilter:['hidden'],childList:true,subtree:true});
  const getName=(_,id)=>id===uid?state.club.name:names(opponents.find(t=>t.id===id));
  const alternative=()=>variant.value==='-1'?{...base,tactic:pass.value,instructions:{...base.instructions,direction:direction.value}}:
    variant.value==='-2'?(!opponent?base:tacticalEdit(opponentAdvice(opponent.lineup,base,ownCard,season.tacticalVersion===2,
      id=>improveCard(cards.get(id),opponent.growth?.[id],dataset.overallWeights,dataset.overallProfileWeights,opponent.enhancements?.[id]),recentStyles(season,state.results,pick.value,store.clock())),base,true).lineup):
    structuredClone(choices[Number(variant.value)].lineup);
  const showLineup=l=>escape([shapeName(l),label(l.tactic),l.instructions?.direction||'자동 판단'].join(' · '));
  const preview=()=>{
    const b=alternative();
    for(const select of [pass,direction])select.parentElement.hidden=variant.value!=='-1';
    const changed=b.ids.filter((id,i)=>base.ids[i]!==id).length;
    const describe=l=>l.ids.map(k=>escape(cards.get(k)?.nameKo||'빈자리')).join(' · ');
    q('.tl-lab-preview summary').textContent='선발 미리보기 · 변경 '+changed+'자리';
    q('.tl-lab-preview div').innerHTML='<p>A　'+showLineup(base)+'</p><small>'+describe(base)+'</small>'+
      '<p>B　'+showLineup(b)+'</p>'+(changed?'<small>'+describe(b)+'</small>':'')+
      (opponent?'<p>상대　'+showLineup(opponent.lineup)+'</p><small>'+describe(opponent.lineup)+'</small>':'');
  };
  async function selectRival(){
    reset();opponent=null;
    const token=task,id=pick.value,key=[uid,season.id,id].join('/');
    const team=opponents.find(t=>t.id===id);
    notice.textContent='공개된 선발을 확인하고 있습니다.';
    preview();buttons.forEach(b=>b.disabled=true);
    try{
      if(!nearby.has(key) || nearby.get(key).expiry<Date.now()){
        if(nearby.size>12)nearby.clear();
        nearby.set(key,{expiry:Date.now()+90000,promise:store.online?
          store.publicLineup(id,{withUpgradeLevels:true}):Promise.resolve({lineup:team.lineup})});
      }
      const selected=await nearby.get(key).promise;
      if(!current(token))return;
      if(!selected?.lineup?.ids)throw Error('no lineup');
      await loadDetails([...selected.lineup.ids,...base.ids.filter(Boolean)]);
      if(!current(token))return;
      const duplicates=duplicateSlots(selected.lineup.ids,cards);
      opponent=duplicates.length?{...selected,...contractLineupFor(selected.lineup,selected.lineup.ids,cards,{},TEMP_IDS)}:selected;
      notice.textContent=selected.at?'상대 선발 공개 · '+dateTime(selected.at):'상대 기본 선발 기준';
      if(duplicates.length)notice.textContent+=' · 상대 중복 선발은 임시 선수로 대체했습니다.';
      buttons.forEach(b=>b.disabled=false);preview();
    }catch{
      nearby.delete(key);
      if(current(token))notice.textContent='공개 선발을 불러오지 못했습니다. 다른 구단을 선택하세요.';
    }
  }
  pick.onchange=()=>void selectRival();
  for(const el of [pass,direction,variant])el.onchange=()=>{viewer?.destroy();viewer=null;out.replaceChildren();preview();};
  q('[data-abort]').onclick=()=>{reset();notice.textContent='연습을 취소했습니다.';};
  const valid=l=>validateLineup(l,state.club.owned,cards) && l.ids.every(id=>(state.economy?.wallet?.players?.[id]?.remaining??30)>0);
  async function run(which){
    if(!opponent)return;
    reset();
    const token=task,b=alternative(),variants=which==='both'?[base,b]:[which==='A'?base:b];
    if(variants.some(l=>duplicateSlots(l.ids,cards).length)){notice.textContent='같은 선수는 한 명만 선발할 수 있습니다.';return;}
    if(!variants.every(valid)){notice.textContent='선발 11명의 보유·계약과 위치를 먼저 확인해 주세요.';return;}
    controls.forEach(el=>el.disabled=true);q('[data-abort]').hidden=false;
    try{
      const ids=[...new Set(variants.flatMap(l=>l.ids))];
      await loadDetails(ids);
      if(!current(token))return;
      const ownGains=gainsFor(ids,cards,ownCard),seed=Math.floor(Math.random()*1e9),id=pick.value;
      const results=variants.map(()=>[]),count=which==='both'?Number(q('[data-count]').value):1;
      for(let j=0;j<count;j++){
        for(const [i,draft] of variants.entries()){
          notice.textContent='연습 중 · '+(j*variants.length+i+1)+' / '+(count*variants.length)+'경기';
          await pause();
          while(current(token) && (state.settling || document.hidden || state.season.fixtures.some(f=>
            !f.cancelled && Math.abs(f.kickoff-store.clock())<10000 && matchState(f,state.results[f.id],store.clock())==='pending'))){
            notice.textContent='공식 경기 정산 또는 화면 복귀 후 연습을 이어갑니다.';
            await new Promise(r=>setTimeout(r,450));
          }
          if(!current(token))return;
          results[i].push(practiceGame({draft,rival:opponent.lineup,opponent,ownGains,cards,seed:seed+j,away:j%2===1,uid,id,styles:state.teamStyles}));
        }
      }
      notice.textContent='연습 · 공식 기록 미반영 · '+(which==='both'?'각 '+count+'경기 · 홈과 원정 각 '+count/2+'경기 · 실제 승률과 다를 수 있어요':which+'안');
      if(which==='both'){
        const [left,right]=results.map(summary);
        if(count===10 || Math.abs(parseInt(left[0])-parseInt(right[0]))<=count*.1)notice.textContent+=' · 우열 불명';
        out.innerHTML='<div class="tl-lab-score"><b>경기당 평균</b><b>A 현재안</b><b>B 변경안</b>'+
          ['승무패 합계','득점 / 실점','점유율','슈팅','크로스','좌·중·우 진입 %','좌·중·우 횟수','역습 허용'].map((t,i)=>'<span>'+t+'</span><b>'+left[i]+'</b><b>'+right[i]+'</b>').join('')+'</div>';
      }else viewer=replayBox(root,out,results[0][0],cards,getName,uid);
      if(which!=='A'){
        const apply=document.createElement('button');apply.type='button';apply.className='tl-btn';
        const nextOnly=season.tacticalVersion!==2 && b.instructions?.direction && b.instructions.direction!=='자동 판단';
        apply.textContent='B안 편집에 적용'+(nextOnly?' · 공격 방향은 다음 시즌부터':'');
        apply.onclick=()=>{
          if(!current(token)||!valid(b)){notice.textContent='선수단이 달라졌습니다. 다시 확인해 주세요.';return;}
          const draft=structuredClone(b);
          if(season.tacticalVersion!==2 && draft.instructions)delete draft.instructions.direction;
          closeDialog();changeDraft(draft,'연습한 전술을 편집안에 적용했습니다. 제출 후 반영됩니다.');
        };
        out.prepend(apply);
      }
      out.scrollIntoView({block:'nearest'});
    }catch(error){
      if(current(token))notice.textContent='연습을 진행하지 못했습니다. 선수 정보와 선발을 다시 확인하세요.';
    }finally{
      if(current(token)){controls.forEach(el=>el.disabled=false);q('[data-abort]').hidden=true;}
    }
  }
  q('[data-count]').onchange=()=>{reset();q('[data-try=both]').textContent='A/B 각 '+q('[data-count]').value+'경기 비교';};
  for(const btn of buttons)btn.onclick=()=>void run(btn.dataset.try);
  void selectRival();
}
