import {positionText} from './player-positions.js';
import {cardSeason} from './catalog.js';
import {loadCardSummaries,needsCardSummaries} from './card-data.js';
import {watchPortraits} from './portraits.js';
import {seasonRatings} from './player-leaders.js';
import {matchState} from './game.js';
import {writeLocal,readLocal} from './match-sync.js';
import {clubStyle,inkColour,matchKits} from './club-kits.js';
import {collectionIndex,collectionProgress,acquiredProgress,mergeProgress} from './club-collection.js';
import {clubSeason,clubName,clubRivals,clubHonours,careerHistory,careerMoments,leagueNews,
  bestEleven,goalOptions,goalResult,goalNames,resolvedSeason} from './club-records.js';

const titleNames={none:'사용 안 함',counter:'역습의 달인',defense:'수비의 귀재',korea:'코리안 리거',keeper:'철벽 수집가'};
const goalUnit={rank:'위 이내',goals:'골',streak:'연승'};
const marks={none:'',star:'★',crown:'♛',laurel:'◆'};
const lists={hall:'구단 기록',rivals:'라이벌 매치',career:'구단 경력',collection:'선수 도감',looks:'구단 꾸미기',
  goals:'내 시즌 목표',paper:'시즌 신문',best:'시즌 베스트 11',ratings:'평균 평점'};
const colourNames={'#c4f67f':'라임','#ffffff':'흰색','#163627':'진녹색','#12312b':'딥 그린','#491528':'버건디','#e74648':'빨강','#ff936b':'주황',
  '#ffd777':'골드','#3788eb':'파랑','#17294f':'남색','#6a46ae':'보라','#14aa96':'청록','#111111':'검정','#f883ba':'분홍'};
const recordLabels={appearances:'출전',goals:'골',assists:'도움',saves:'선방',mvp:'경기 MVP',titles:'우승'};
const partial='출전·평점 기록이 남지 않은 경기의 해당 항목은 제외했어요.';
const shortSeason=id=>String(id||'').replace(/^(\d{4})-(\d{2})$/,'$1–$2');

export function createClubView({root,state,store,cards,openDialog,closeDialog,openFixture,system,escape:e}){
  const q=selector=>root.querySelector(selector);
  const now=()=>store.clock();
  const selectedSeason=()=>state.archive||{season:state.season,results:state.results};
  const styleOf=id=>state.teamStyles?.[id]||(id===store.uid?state.club?.style:null);
  const playerName=id=>cards.get(id)?.nameKo||'선수';
  const action=(key,label,extra='',primary=false)=>'<button type="button" data-club-panel="'+key+'" class="tl-btn'+(primary?' tl-primary':'')+'" '+extra+'>'+label+'</button>';
  const empty=s=>'<p class="cr-empty">'+e(s)+'</p>';
  const note=s=>'<p class="cr-note">'+e(s)+'</p>';
  const teamButton=(id,n)=>'<button type="button" data-club-panel="rivals" data-rival="'+e(id)+'" class="cr-link">'+e(n)+' ›</button>';
  const replayButton=(g,text='다시 보기')=>action('replay',text+' ›','data-sid="'+e(g.sid)+'" data-mid="'+e(g.id)+'"');
  const labelGoal=(kind,value)=>goalNames[kind]+' '+value+goalUnit[kind];
  let account='',progressKey='',saveKey='',needSave='',memoryProgress,progressTimer;
  let page=0,teamsFilter={},collectionCache,summaryKey,summary,topKey,qualified=[],recordCache=new Map(),priorQuery=new Map();
  const badge=(identity,name,small=false)=>{
    const style=clubStyle(identity,name);
    return '<span aria-hidden="true" class="cr-badge '+style.shape+(small?' mini':'')+'" style="--shade:'+style.main+';--ink:'+inkColour(style.main)+';--accent:'+style.trim+'">'+
      (style.mark!=='none'?'<small>'+marks[style.mark]+'</small>':'')+'<b>'+e(style.initial)+'</b></span>';
  };
  const selectedTitle=style=>style&&titleNames[style.title]&&style.title!=='none'?'<span class="cr-title">'+titleNames[style.title]+'</span>':'';
  function updateAccount(){
    const next=state.club?(state.dataScope||'local')+':'+store.uid+':'+(state.club.squadResetId||'')+':'+(state.club.invite||''):'';
    if(next!==account){
      account=next;memoryProgress=undefined;progressKey='';saveKey='';needSave='';summaryKey=null;topKey=null;summary=null;
      recordCache.clear();priorQuery.clear();clearTimeout(progressTimer);collectionCache=null;teamsFilter={};page=0;
    }
  }
  function current(){
    const s=state.season;if(!s)return null;
    const at=now(),key=[s.id,s.phase,s.closedAt,s.earlyClose,s.regularEnd,s.teams.length,s.fixtures.length,
      ...s.fixtures.filter(f=>matchState(f,state.results[f.id],at)==='past').map(f=>f.id)].join('|');
    if(summaryKey!==key){
      summary=clubSeason(s,state.results,store.uid,at);
      summaryKey=key;
    }
    return summary;
  }
  async function archiveRecord(sid){
    if(recordCache.has(sid))return recordCache.get(sid);
    if(priorQuery.has(sid))return priorQuery.get(sid);
    const owner=account,key='touchline:club-season:v2:'+owner+':'+sid;
    const saved=readLocal(key);
    if(saved?.closed&&saved.sid===sid&&Array.isArray(saved.games)&&Array.isArray(saved.people)){
      recordCache.set(sid,saved);return saved;
    }
    const uid=store.uid;
    const work=(async()=>{
      const {season,results}=state.archive?.season?.id===sid?state.archive:
        await (store.seasonHistory?store.seasonHistory(sid):store.archive(sid));
      if(!season || owner!==account || uid!==store.uid)throw Error('구단이나 시즌이 바뀌었습니다.');
      const data=clubSeason(season,results,uid,now());
      if(data.closed){
        recordCache.set(sid,data);writeLocal(key,data);
      }
      return data;
    })().finally(()=>{if(owner===account)priorQuery.delete(sid);});
    priorQuery.set(sid,work);return work;
  }
  async function history(content){
    const owner=account,seasonId=state.season?.id,records=[],failures=[];
    for(const {id} of (state.archives||[])){
      if(!content.isConnected||owner!==account||seasonId!==state.season?.id)return null;
      try{records.push(await archiveRecord(id));}
      catch(error){failures.push(id);if(error.code==='resource-exhausted'||error.code==='unavailable')break;}
    }
    if(owner!==account||!content.isConnected||seasonId!==state.season?.id)return null;
    const joined=careerHistory([...records,current()]);
    joined.missing=failures.length>0;return joined;
  }
  function progress(){
    const club=state.club;
    const key=[club.progress?.seen,club.owned.join(',')].join('|');
    if(progressKey!==key||!collectionCache){
      collectionCache=collectionProgress(club);
      progressKey=key;
    }
    return collectionCache;
  }
  function awards(){
    return new Set([...(state.club.progress?.awards||[]),...(memoryProgress?.awards||[]),
      ...progress().awards,...clubHonours(current()).awards]);
  }
  // Acquire and preserve past unlocks even if a new season starts while offline.
  function maintainHistory(){
    if(!account||state.loading||state.cachedProfile||!store.saveClubExtras)return;
    const uid=account,club=state.club,record=current(),goal=club.goal;
    const signal=[uid,summaryKey,club.progress?.seen,club.owned.join(','),goal?.sid,goal?.at].join('|');
    if(signal===needSave)return;
    needSave=signal;
    clearTimeout(progressTimer);
    progressTimer=setTimeout(async()=>{
      if(account!==uid||state.club?.owned?.join(',')!==club.owned.join(','))return;
      const archiveIds=new Set();
      const latest=state.archives?.[0]?.id;
      // Old seasons without tactical data cannot unlock a tactics title. Open those
      // archives on demand when a manager asks to see the career/honours page.
      if(latest&&state.season?.tacticalVersion===2&&!(club.progress?.awards?.includes('counter')&&club.progress?.awards?.includes('defense')))archiveIds.add(latest);
      if(goal?.sid&&goal.sid!==record?.sid&&!club.progress?.goals?.[goal.sid])archiveIds.add(goal.sid);
      const earned=[...awards()];
      const goals={};
      const summarize=data=>{
        if(!data||data.early)return;
        earned.push(...clubHonours(data).awards);
        const result=goalResult(goal,data);
        if(data.regularOver&&result)goals[data.sid]={kind:result.kind,value:result.value,actual:result.actual||0,met:result.met};
      };
      summarize(record);
      for(const sid of archiveIds){
        try{summarize(await archiveRecord(sid));}catch{break;}
      }
      if(account!==uid||!state.club||signal!==needSave)return;
      const gathered=acquiredProgress(state.club);
      const next=mergeProgress(mergeProgress(gathered,memoryProgress),{awards:earned,goals});
      memoryProgress=next;
      const observed=JSON.stringify(mergeProgress(null,state.club.progress)),desired=JSON.stringify(next);
      if(desired===observed||saveKey===desired)return;
      saveKey=desired;
      try{await store.saveClubExtras({progress:next});}
      catch{if(account===uid){saveKey='';needSave='';}}
    },1000);
  }
  function refreshDialog(){
    if(!state.club || q('#tl-overlay')?.hidden)return;
    const intro=q('#tl-dialog [data-club-intro]');
    if(intro){
      const id=intro.dataset.clubIntro,style=styleOf(id),team=state.season?.teams?.find(t=>t.id===id);
      intro.innerHTML='<div class="cr-row">'+badge(style,team?.name||'')+
        '<span>감독 '+e(team?.owner||'')+' '+selectedTitle(style)+'</span>'+
        (id===store.uid?action('hall','구단 기록'):teamButton(id,'통산 전적'))+'</div>';
    }
    const settings=q('#tl-settings-form');
    if(settings&&!q('#tl-dialog [data-club-panel="looks"]'))settings.insertAdjacentHTML('beforebegin',action('looks','엠블럼 · 유니폼 · 칭호'));
    if(settings&&!q('#tl-dialog [data-club-panel="hall"]'))settings.insertAdjacentHTML('beforebegin',action('hall','구단 기록 · 명예의 전당'));
  }
  function opponentIntro(id){
    return '<div class="cr-row">'+selectedTitle(styleOf(id))+teamButton(id,'통산 전적 보기')+'</div>';
  }
  function addTabs(){
    const menu=q('.tl-more-menu');
    if(menu&&!menu.querySelector('[data-club-panel]'))menu.insertAdjacentHTML('afterbegin',action('hall','구단 기록 · 명예의 전당')+action('looks','구단 꾸미기 · 감독 칭호'));
    if(!q('#cr-league'))q('#tl-league-tabs')?.insertAdjacentHTML('afterend','<nav id="cr-league" aria-label="기록과 소식"></nav>');
    const tabs=q('#cr-league');
    if(tabs&&state.page==='league'){
      const s=selectedSeason().season;
      const text=s?action('goals','시즌 목표')+action('paper','시즌 신문')+action('rivals','맞대결')+action('hall','구단 기록'):'';
      if(tabs.dataset.buttons!==text){tabs.innerHTML=text;tabs.dataset.buttons=text;}
      tabs.hidden=!s;
    }
    if(!q('#cr-rank'))q('#tl-player-leaders')?.insertAdjacentHTML('afterbegin','<section class="tl-panel" id="cr-rank"></section>');
    if(state.page==='league'&&state.leagueTab==='leaders')ratingsPanel();
    if(state.page==='league'&&!state.archive){
      for(const btn of root.querySelectorAll('#tl-standings [data-action="club-detail"]')){
        const id=btn.dataset.id,style=styleOf(id);
        if(style&&!btn.querySelector('.cr-badge'))btn.insertAdjacentHTML('afterbegin',badge(style,btn.textContent,true));
      }
    }
    const avatar=q('.tl-club [data-initial]'),style=styleOf(store.uid);
    if(avatar&&style){
      const key=JSON.stringify(style);
      if(avatar.dataset.key!==key||!avatar.querySelector('.cr-badge')){
        avatar.innerHTML=badge(style,state.club.name);
        avatar.dataset.key=key;
      }
    }
    const meeting=q('#tl-phone-meeting');
    const next=state.season?.fixtures.find(f=>!f.cancelled&&f.kickoff>now()&&(f.home===store.uid||f.away===store.uid));
    if(meeting&&next&&!meeting.querySelector('[data-club-panel="rivals"]')){
      const opponent=next.home===store.uid?next.away:next.home;
      meeting.insertAdjacentHTML('beforeend',teamButton(opponent,'통산 전적'));
    }
  }
  function refresh(){
    updateAccount();if(!account)return;
    addTabs();maintainHistory();
  }
  function ratingsPanel(){
    const el=q('#cr-rank'),{season,results}=selectedSeason();
    if(!el||!season)return;
    const stamp=[season.id,...season.fixtures.filter(f=>matchState(f,results[f.id],now())==='past').map(f=>f.id)].join(',');
    if(topKey===stamp&&el.innerHTML)return;
    topKey=stamp;
    qualified=seasonRatings(season,results,now()).filter(r=>r.eligible).slice(0,5);
    const ids=qualified.map(r=>r.playerId);
    const render=()=>{
      if(topKey!==stamp)return;
      el.innerHTML='<div class="tl-panel-head"><h2>평균 평점</h2>'+action('best','베스트 11')+'</div>'+
        (qualified.length?qualified.map(r=>'<div class="cr-row cr-rank"><b>'+r.rank+'</b><span>'+e(playerName(r.playerId))+
          '<small>'+e(clubName(season,r.clubId))+' · '+shortSeason(cardSeason(cards.get(r.playerId)||{id:r.playerId}))+' · '+r.appearances+'경기</small></span>'+
          '<strong>'+r.average.toFixed(2)+'</strong></div>').join('')+
          note(qualified.some(r=>r.provisional)?'3경기 미만은 임시 순위입니다.':'평점 집계 경기의 30% 이상 및 최소 3경기 출전'):
          note('평점 적용 이후 종료된 공식 경기부터 표시합니다.'));
    };
    render();
    if(needsCardSummaries(ids))void loadCardSummaries(ids).then(render,()=>{topKey=null;});
  }
  function open(name){
    openDialog(lists[name],'<section id="cr-panel" class="cr-panel">'+note('기록을 모으고 있습니다.')+'</section>');
    const box=q('#cr-panel');q('#tl-dialog').scrollTop=0;
    return box;
  }
  const cardsReady=async(ids,box)=>{
    await loadCardSummaries([...new Set(ids.filter(id=>!!cards.get(id)))]);
    return box.isConnected&&!q('#tl-overlay').hidden;
  };
  const summaryCards=(rows)=>'<div class="cr-stats">'+rows.map(([label,value])=>'<div><span>'+e(label)+'</span><strong>'+e(value)+'</strong></div>').join('')+'</div>';
  const replayRows=games=>games.map(g=>'<div class="cr-row"><span><small>시즌 '+g.number+' · '+(g.stage?({8:'8강',4:'준결승',2:'결승'})[g.stage]:g.round+'R')+
      ' · '+(g.home?'홈':'원정')+'</small>'+e(g.name)+'　<b>'+g.scored+'–'+g.allowed+' '+g.outcome+'</b>'+
      (g.kicks?'<small>승부차기 '+g.kicks.join('–')+'</small>':'')+'</span>'+replayButton(g)+'</div>').join('');
  async function career(id,box){
    const data=await history(box);
    if(!data||!id||!await cardsReady([id],box))return;
    const card=cards.get(id),events=careerMoments(data,id),row=data.people.find(p=>p.playerId===id);
    const yearStats=data.seasons.flatMap(r=>r.people.filter(p=>p.playerId===id).map(p=>({...p,season:r.number,name:r.name}))).reverse();
    box.innerHTML='<div class="cr-hero"><small>'+e(state.club.name)+' · 구단 통산</small><h3>'+e(playerName(id))+
      '</h3><div>'+e(card?shortSeason(cardSeason(card)):'')+' · '+e(positionText(card))+'</div></div>'+
      (row?summaryCards(Object.entries(recordLabels).map(([key,label])=>[label,row[key]||((key==='mvp'||key==='appearances')&&data.partial?'–':'0')]))+
        '<h4>시즌별 출전과 기록</h4>'+yearStats.map(r=>'<div class="cr-row"><span>시즌 '+r.season+' · '+e(r.name)+
        '<small>'+(r.appearances?r.appearances+'경기':'출전 수 미집계')+' · '+r.goals+'골 · '+r.assists+'도움 · '+r.saves+'선방</small></span>'+
        (r.titles?'<b class="cr-title">우승</b>':'')+'</div>').join('')+
        (events.length?'<h4>기억에 남은 경기</h4>'+events.map(({game,label})=>'<div class="cr-row"><span><b>'+label+'</b>'+
        '<small>시즌 '+game.number+' · '+e(game.name)+'전</small></span>'+replayButton(game)+'</div>').join(''):''):
        empty('아직 이 카드로 남긴 공식 기록이 없습니다.'))+
      (data.partial?note(partial):'')+(data.missing?note('일부 지난 시즌을 불러오지 못했습니다.'):'')+
      '<div class="cr-actions">'+action('hall','명예의 전당')+action('collection','도감')+'</div>';
  }
  async function hall(box){
    const data=await history(box);if(!data)return;
    const leads=Object.keys(recordLabels).filter(key=>key!=='titles').map(key=>{
      const value=data.people.reduce((max,row)=>Math.max(max,row[key]),0);
      return {key,value,rows:value?data.people.filter(row=>row[key]===value):[]};
    });
    if(!await cardsReady(leads.flatMap(group=>group.rows.map(r=>r.playerId)),box))return;
    const recordCount=state.titleCounts?.[store.uid]||0;
    box.innerHTML='<div class="cr-hero"><div class="cr-row">'+badge(styleOf(store.uid),state.club.name)+
      '<span><h3>'+e(state.club.name)+'</h3><small>감독 '+e(state.club.owner)+'</small></span>'+selectedTitle(styleOf(store.uid))+'</div></div>'+
      summaryCards([['우승',Math.max(recordCount,data.seasons.filter(s=>s.champion).length)],['시즌',data.seasons.length],['공식 경기',data.games.length]])+
      '<div class="cr-actions">'+action('rivals','라이벌 매치')+action('looks','구단 꾸미기')+action('collection','도감')+'</div>'+
      '<h4>명예의 전당</h4>'+leads.map(({key,value,rows})=>'<div class="cr-row"><span>'+recordLabels[key]+' 최다'+
      (rows.length>1?' · 공동 '+rows.length+'명':'')+'<small>'+(rows.length?rows.map(row=>'<button type="button" class="cr-link" data-club-panel="career" data-card="'+e(row.playerId)+'">'+
      e(playerName(row.playerId))+' '+e(shortSeason(cardSeason(cards.get(row.playerId)||{id:row.playerId})))+' ›</button>').join(' '):'집계된 기록이 없습니다.')+
      '</small></span><strong>'+(value||'–')+'</strong></div>').join('')+
      '<h4>구단 역사</h4>'+[...data.seasons].reverse().map(r=>'<div class="cr-row"><span>시즌 '+r.number+' · '+e(r.name)+
      '<small>정규 '+(r.rank?r.rank+'위':'미집계')+(r.playoffs?' · '+r.playoffs:'')+' · '+r.games.length+'경기</small></span>'+
      (r.champion?'<b class="cr-title">★ 우승</b>':r.early?'조기 종료':r.closed?'종료':'진행 중')+'</div>').join('')+
      (data.missing?note('일부 시즌을 불러오지 못했습니다.'):'')+(data.partial?note(partial):'');
  }
  async function rivals(id,box){
    const data=await history(box);if(!data)return;
    const rows=clubRivals(data);
    const activeNext=state.season?.fixtures.find(f=>!f.cancelled&&f.kickoff>now()&&(f.home===store.uid||f.away===store.uid));
    const nextId=activeNext&&(activeNext.home===store.uid?activeNext.away:activeNext.home);
    const target=id||nextId||rows[0]?.id;
    const choice=rows.find(r=>r.id===target);
    const currentGames=(choice?.games||[]).filter(g=>g.sid===state.season?.id&&!g.stage);
    const outcomeCounts=games=>['승','무','패'].map(k=>games.filter(g=>g.outcome===k).length+k).join(' ');
    const summaryTitle=choice?.rival?'라이벌 매치':'맞대결';
    box.innerHTML=(target?'<div class="cr-hero"><small>'+summaryTitle+'</small><h3>'+e(state.club.name)+' <i>vs</i> '+
      e(state.season?.teams?.find(t=>t.id===target)?.name||choice?.name||'상대 구단')+'</h3><p>이번 정규시즌　'+outcomeCounts(currentGames)+'</p></div>':'')+
      (choice?summaryCards([['통산 승',choice.w],['무승부',choice.d],['통산 패',choice.l],['득점 / 실점',choice.gf+' / '+choice.ga],
        ['현재 연승',choice.streak],['최장 연승',choice.longest]])+'<h4>최근 맞대결</h4>'+replayRows(choice.games.slice(-5).reverse()):empty('아직 공식 맞대결 기록이 없습니다.'))+
      (rows.length?'<h4>통산 상대 전적</h4>'+rows.map(r=>'<div class="cr-row"><span>'+(r.rival?'<b class="cr-title">라이벌</b> ':'')+
      teamButton(r.id,r.name)+'</span><small>'+outcomeCounts(r.games)+'</small></div>').join(''):'')+
      note('정규시즌과 플레이오프를 합산합니다. 승부차기는 승패에만 포함합니다. 4회 이상 만난 상위 세 팀이 라이벌입니다.')+
      (data.missing?note('일부 지난 시즌은 통산 기록에서 누락됐습니다.'):'');
  }
  async function best(box){
    const {season,results}=selectedSeason();
    if(!season||season.earlyClose){box.innerHTML=empty('정상 진행한 시즌만 선정합니다.');return;}
    const ranked=seasonRatings(season,results,now());
    const lines=bestEleven(ranked),chosen=lines.flatMap(l=>l.players).filter(Boolean);
    if(!await cardsReady(chosen.map(p=>p.playerId),box))return;
    const final=resolvedSeason(season,results,now());
    box.innerHTML='<div class="cr-hero"><small>시즌 '+season.number+' · '+(final?'확정':'현재 후보')+'</small><h3>베스트 11　4-3-3</h3></div>'+
      '<div class="cr-pitch">'+lines.map(l=>'<div class="cr-band">'+l.players.map(r=>r?
        '<div><b>'+r.average.toFixed(2)+'</b><span>'+e(playerName(r.playerId))+'</span><small>'+e(clubName(season,r.clubId))+'</small></div>':
        '<div class="cr-muted"><b>–</b><span>'+l.pos+'</span><small>선정 보류</small></div>').join('')+'</div>').join('')+'</div>'+
      note('실제 출전 위치와 평균 평점 기준입니다. 평점 경기의 30% 이상, 최소 3경기에 출전한 선수를 선정합니다.')+
      chosen.map(r=>'<div class="cr-row"><b>'+r.position+'</b><span>'+e(playerName(r.playerId))+' · '+e(clubName(season,r.clubId))+
      '<small>'+r.appearances+'경기 · '+r.goals+'골 · '+r.assists+'도움 · '+r.saves+'선방 · MVP '+r.mvp+'회</small></span><strong>'+r.average.toFixed(2)+'</strong></div>').join('');
  }
  async function paper(box){
    const {season,results}=selectedSeason();if(!season){box.innerHTML=empty('시즌이 열리면 신문이 발행됩니다.');return;}
    const issues=leagueNews(season,results,now());
    if(!await cardsReady(issues.flatMap(i=>i.stories.map(s=>s.playerId)),box))return;
    box.innerHTML='<div class="cr-mast">터치라인 <b>리그 신문</b><small>시즌 '+season.number+'</small></div>'+
      (issues.length?issues.map(({label,stories},index)=>'<details class="cr-news" '+(!index?'open':'')+'><summary>'+e(label)+'</summary>'+
        stories.map(s=>'<article><h3>'+(s.playerId?e(playerName(s.playerId))+' · ':'')+e(s.headline)+'</h3><p>'+e(s.title)+
          '</p>'+replayButton({sid:season.id,id:s.game.id},'경기 보기')+'</article>').join('')+'</details>').join(''):
        empty('라운드의 마지막 경기 중계가 끝나면 첫 소식이 실립니다.'));
  }
  function goals(box){
    const {season,results}=selectedSeason();
    if(!season){box.innerHTML=empty('새 시즌에 참가하면 목표를 선택할 수 있습니다.');return;}
    const rec=clubSeason(season,results,store.uid,now()),goal=state.club.goal;
    const options=goalOptions(season,rec,store.uid,now(),goal);
    const status=goalResult(goal,rec)||state.club.progress?.goals?.[season.id];
    const canEdit=rec.participated&&!options.complete&&!options.locked&&!state.archive;
    const kind=status?.kind||'rank',score=status?.actual??0;
    const target=status?.value||options.defaults[kind];
    const unit=kind==='rank'?'위':goalUnit[kind];
    const percent=kind==='rank'?(score?Math.min(100,target/score*100):0):Math.min(100,score*100/target);
    box.innerHTML='<div class="cr-hero"><small>시즌 '+season.number+' · 정규시즌</small><h3>'+(status?labelGoal(kind,target):'이번 시즌의 목표를 정하세요')+'</h3>'+
      (status?'<progress max="100" value="'+percent+'"></progress><p>'+(status.met?'목표 달성':rec.early?'조기 종료':rec.regularOver?'시즌 마감':'진행 중')+
        ' · '+(kind==='streak'?'최장 ':'')+(score?score+unit:'기록 없음')+
        (kind==='goals'&&!status.met&&!rec.regularOver?' · 앞으로 '+Math.max(0,target-score)+'골':'')+
        (kind==='streak'&&Number.isFinite(status.streak)?' · 현재 '+status.streak+'연승':'')+'</p>':'')+'</div>'+
      (canEdit?'<form id="cr-target"><label>목표 유형<select name="kind">'+Object.entries(goalNames).map(([key,name])=>
        '<option value="'+key+'" '+(kind===key?'selected':'')+(options.limits[key]<2&&key==='streak'?' disabled':'')+'>'+name+'</option>').join('')+
        '</select></label><label>목표 수치<input name="value" type="number" inputmode="numeric" min="1" max="'+options.limits[kind]+'" required value="'+target+'"></label>'+
        '<p class="cr-note" id="cr-goal-info"></p><button class="tl-btn tl-primary" type="submit">목표 저장</button></form>'+
        note('정규 순위는 시즌 최종 순위로 판정합니다. 득점·연승은 선택 후 경기부터 집계해요. 다음 정규 경기 시작 전까지 수정할 수 있습니다.'):
        note(!rec.participated?'시즌 참가 후 선택할 수 있습니다.':options.locked?'목표 선택 뒤 경기가 시작되어 변경할 수 없습니다.':'다음 시즌에 새 목표를 선택하세요.'))+
      '<div id="cr-save-result" role="status"></div>';
    const form=q('#cr-target');if(!form)return;
    const type=form.elements.kind,input=form.elements.value;
    function limit(reset){
      input.min=type.value==='streak'?2:1;
      input.max=options.limits[type.value];if(reset)input.value=options.defaults[type.value];
      q('#cr-goal-info').textContent='목표 '+input.min+'~'+input.max+' '+goalUnit[type.value]+
        (type.value==='streak'?' · 부전승과 휴식은 제외합니다.':'');
    }
    limit(false);type.onchange=()=>limit(true);
    form.onsubmit=event=>{
      event.preventDefault();
      const recent=state.season;
      if(!recent||recent.id!==season.id){q('#cr-save-result').textContent='시즌이 바뀌었습니다.';return;}
      const check=goalOptions(recent,current(),store.uid,now(),state.club.goal);
      if(check.locked||check.complete||Number(input.value)>check.limits[type.value]){goals(box);return;}
      void save(box,{goal:{sid:season.id,kind:type.value,value:Number(input.value),at:Math.floor(now())}},'시즌 목표를 저장했습니다.');
    };
  }
  function looks(box){
    let value=clubStyle(styleOf(store.uid),state.club.name);
    const available=awards(),honours=clubHonours(current());
    const set=(name,label,options,selected)=>'<label>'+label+'<select name="'+name+'">'+Object.entries(options).map(([id,text])=>
      '<option value="'+id+'" '+(id===selected?'selected':'')+'>'+text+'</option>').join('')+'</select></label>';
    const colors=(name,label,selected)=>set(name,label,Object.hasOwn(colourNames,selected)?colourNames:{...colourNames,[selected]:selected},selected);
    const editor=()=>{
      box.innerHTML='<form id="cr-identity"><div id="cr-preview" class="cr-hero"></div><h4>엠블럼</h4>'+
        '<div class="cr-form-grid">'+set('shape','윤곽',{shield:'방패',disc:'원형',square:'사각'},value.shape)+
        set('mark','문양',{none:'기본',star:'별',crown:'왕관',...(available.has('laurel')?{laurel:'다이아몬드'}:{})},value.mark)+
        colors('main','주색',value.main)+colors('trim','보조색',value.trim)+'</div>'+
        '<label>이니셜 · 한글, 영문, 숫자 1~3자<input name="initial" value="'+e(value.initial)+'" required maxlength="3" pattern="[가-힣a-zA-Z0-9]{1,3}"></label>'+
        ['home','away'].map(key=>'<h4>'+(key==='home'?'홈':'원정')+' 유니폼</h4><div class="cr-form-grid">'+
          colors(key+'Main','주색',value[key].main)+colors(key+'Trim','보조색',value[key].trim)+'</div>'+
          set(key+'Pattern','패턴',{plain:'단색',stripe:'세로 줄무늬',hoop:'가로 줄무늬'},value[key].pattern)).join('')+
        '<h4>감독 칭호</h4>'+set('title','장착할 칭호',Object.fromEntries(Object.entries(titleNames).filter(([id])=>id==='none'||available.has(id))),value.title)+
        note('역습의 달인 · 역습 '+honours.played+'/5경기, '+honours.wins+'/3승　|　수비의 귀재 · 정규 '+honours.clean+'/3연속 무실점')+
        note('한국인·골키퍼 도감으로 칭호를 더 얻을 수 있어요. 꾸미기는 전력과 보상에 영향을 주지 않습니다.')+
        '<p id="cr-save-result" role="status"></p><div class="cr-actions"><button type="button" class="tl-btn" id="cr-reset">기본으로</button>'+
        '<button type="submit" class="tl-btn tl-primary">꾸미기 저장</button></div></form>';
      const form=q('#cr-identity'),target=q('#cr-preview');
      const preview=()=>{
        const data=Object.fromEntries(new FormData(form));
        const kit=key=>({main:data[key+'Main'],trim:data[key+'Trim'],pattern:data[key+'Pattern']});
        value=clubStyle({...data,home:kit('home'),away:kit('away')},state.club.name);
        const colors=matchKits(value);
        const disc=(kind,id)=>{
          const k=colors[kind];
          return '<span class="cr-kit '+k.pattern+'" style="--shade:'+k.main+';--accent:'+k.trim+';--ink:'+k.ink+'"><span>'+id+'</span></span>';
        };
        target.innerHTML='<div class="cr-row">'+badge(value,state.club.name)+'<span><b>'+e(state.club.name)+'</b> '+selectedTitle(value)+
          '<small>감독 '+e(state.club.owner)+'</small></span></div><div class="cr-kits">홈 '+disc('home',7)+'<b>vs</b>'+disc('away',10)+' 원정</div>'+
          (value.away.main!==colors.away.main?note('비슷한 유니폼을 만나면 경기 표시색을 조정합니다.'):'');
      };
      preview();form.oninput=preview;
      q('#cr-reset').onclick=()=>{value=clubStyle(null,state.club.name);editor();};
      form.onsubmit=event=>{
        event.preventDefault();preview();
        void save(box,{style:value},'구단 꾸미기를 저장했습니다.');
      };
    };
    editor();
  }
  async function save(box,change,message){
    const submit=box.querySelector('[type=submit]');
    const status=box.querySelector('#cr-save-result');
    if(submit.disabled)return;
    submit.disabled=true;
    const key=account;
    status.textContent='저장 확인 중…';
    try{
      await store.saveClubExtras(change);
      if(key!==account)return;
      if(box.isConnected&&!q('#tl-overlay').hidden)closeDialog();
      system(message,undefined,undefined,false);
    }catch(error){
      status.textContent=error.code==='resource-exhausted'?'저장 요청이 제한됐습니다. 잠시 뒤 다시 확인해 주세요.':
        '저장하지 못했습니다. 연결과 설정을 확인해 주세요.';
      submit.disabled=false;
    }
  }
  function collection(box){
    const index=collectionIndex(),earned=awards(),p=progress();
    const {rows,totals,teams,years}=index;
    const tracked=[['korea','한국인','코리안 리거 칭호',.25],['keeper','골키퍼','철벽 수집가 칭호',.25],['elite','S등급','전용 카드 테두리',.1]];
    const option=(val,label)=>'<option value="'+e(val)+'">'+e(label)+'</option>';
    const teamList=[...teams];
    const completion=teamList.filter(([id,t])=>p.countTeams.get(id)===t.total).length;
    box.innerHTML='<div class="cr-hero"><small>구단이 수집한 선수카드</small><h3>'+p.total.toLocaleString('ko-KR')+' / '+rows.length.toLocaleString('ko-KR')+'장</h3>'+
      '<progress value="'+p.total+'" max="'+rows.length+'"></progress><p>보유 '+p.owns.size+' · 과거 보유 '+Math.max(0,p.total-p.owns.size)+'</p></div>'+
      '<details class="cr-news"><summary>수집 보상 · 실제 소속 구단 '+completion+'곳 완성</summary>'+
      note('한 구단의 특정 시즌 20장 · '+(earned.has('rim')?'테두리 획득':'테두리 잠김')+'　|　한 시즌 50% · '+(earned.has('laurel')?'다이아몬드 문양 획득':'문양 잠김'))+
      tracked.map(([key,label,reward,ratio])=>'<div class="cr-row"><span>'+label+'　'+p.count[key]+' / '+totals[key]+'<small>'+
      e(reward)+'</small></span><b>'+(earned.has(key)?'획득':Math.ceil(totals[key]*ratio)+'장 필요')+'</b></div>').join('')+action('looks','구단 꾸미기')+'</details>'+
      '<div class="cr-form-grid" id="cr-filters">'+
      '<label>카드 시즌<select name="year">'+option('','시즌 전체')+[...years].map(([year,n])=>option(year,shortSeason(year)+' · '+(p.countYears.get(year)||0)+'/'+n)).join('')+'</select></label>'+
      '<label>리그<select name="league">'+option('','전체 리그')+
      [...new Set(rows.map(r=>r.league))].map(k=>option(k,({'ENG-PL':'프리미어리그','DEU-BL':'분데스리가','ESP-LL':'라리가','FRA-L1':'리그앙','ITA-SA':'세리에 A'})[k]||k)).join('')+'</select></label>'+
      '<label class="cr-wide">실제 소속 구단<select name="team"></select></label>'+
      '<label>컬렉션<select name="kind">'+option('','모든 선수')+tracked.map(([key,label])=>option(key,label)).join('')+'</select></label>'+
      '<label>보유 상태<select name="own">'+option('owned','현재 보유')+option('past','과거 보유')+option('missing','미수집')+option('any','전체')+'</select></label></div>'+
      '<div id="cr-found"></div><div id="cr-grid" class="cr-grid"></div><div class="cr-actions" id="cr-pages"></div>'+
      note('도감은 확인 가능한 보유 기록부터 복원합니다. 이전 서버의 일부 판매·소멸 기록은 포함되지 않을 수 있습니다.');
    const form=q('#cr-filters'),filters=Object.fromEntries([...form.querySelectorAll('select')].map(el=>[el.name,el]));
    for(const el of Object.values(filters))if(teamsFilter[el.name]&&el.name!=='team')el.value=teamsFilter[el.name];
    const teamsForSeason=()=>{
      const y=filters.year.value,l=filters.league.value;
      filters.team.innerHTML=option('','전체 구단')+teamList.filter(([,t])=>(!y||t.season===y)&&(!l||l===t.league))
        .map(([id,t])=>option(id,t.name+' '+(!y?t.season:'')+' · '+(p.countTeams.get(id)||0)+'/'+t.total)).join('');
      filters.team.value=teamsFilter.team||'';
      if(filters.team.selectedIndex<0)filters.team.value='';
    };
    teamsForSeason();
    const grid=q('#cr-grid'),pages=q('#cr-pages'),heading=q('#cr-found');
    let generation=0;
    async function draw(){
      const turn=++generation;
      const b=teamsFilter=Object.fromEntries(Object.entries(filters).map(([k,el])=>[k,el.value]));
      const matches=rows.filter(r=>(!b.year||b.year===r.season)&&(!b.league||b.league===r.league)&&(!b.team||b.team===r.group)&&
        (!b.kind||r[b.kind])&&(b.own==='any'||(b.own==='owned'?p.owns.has(r.id):b.own==='past'?p.known.has(r.id)&&!p.owns.has(r.id):!p.known.has(r.id))));
      const totalPages=Math.ceil(matches.length/12);
      page=Math.max(0,Math.min(page,totalPages-1));
      heading.textContent=matches.length.toLocaleString('ko-KR')+'장'+(totalPages?' · '+(page+1)+' / '+totalPages+'쪽':'');
      const target=matches.slice(page*12,(page+1)*12);
      grid.innerHTML='';pages.innerHTML='';
      if(!target.length){heading.textContent='해당하는 카드가 없습니다.';return;}
      grid.innerHTML=note('카드 정보를 불러오고 있어요.');
      try{
        if(!await cardsReady(target.map(r=>r.id),box)||turn!==generation)return;
      }catch{if(turn===generation)grid.innerHTML=note('명단을 열지 못했습니다. 연결을 확인해 주세요.');return;}
      grid.innerHTML=target.map(r=>{
        const card=cards.get(r.id),known=p.known.has(r.id),held=p.owns.has(r.id);
        const border=known&&(earned.has('elite')&&r.elite?'cr-elite':earned.has('rim')&&p.countTeams.get(r.group)===teams.get(r.group)?.total?'cr-rim':'');
        const image='<svg class="cr-jersey" viewBox="0 0 100 80" aria-hidden="true"><path fill="currentColor" d="M38 5Q50 20 62 5L81 11L96 30L80 41L73 34V76H27V34L20 41L4 30L19 11Z"/>'+
          '<path d="M38 5Q50 23 62 5 M12 24L25 33 M88 24L75 33" fill="none" stroke="#10261c" stroke-width="3"/>'+
          '<text x="50" y="51" text-anchor="middle" fill="#14291f" font-size="24" font-weight="800">'+e(card.shirtNumber||card.position)+'</text></svg>'+
          (card.photo?.file?'<img loading="lazy" alt="" data-portrait="'+e(card.photo.file)+'">':'');
        return '<button type="button" class="cr-card '+(border||'')+'" '+(known?'data-club-panel="career" data-card="'+e(r.id)+'"':'disabled')+'>'+
          '<span class="cr-photo" data-tier="'+e(r.tier)+'" aria-hidden="true">'+image+'<b>'+e(r.tier)+' · '+e(positionText(card)||r.position)+'</b></span>'+
          '<strong>'+e(card.nameKo)+'</strong><small>'+shortSeason(r.season)+' · '+e(r.team)+'</small><span>'+(held?'보유 중':known?'과거 보유':'미수집')+'</span></button>';
      }).join('');
      watchPortraits(grid);
      pages.innerHTML='<button class="tl-btn" type="button" data-move="-1" '+(page?'':'disabled')+'>이전</button><button class="tl-btn" type="button" data-move="1" '+(page<totalPages-1?'':'disabled')+'>다음</button>';
    }
    form.onchange=ev=>{
      if(['year','league'].includes(ev.target.name)){teamsFilter.team='';teamsForSeason();}
      page=0;void draw();
    };
    pages.onclick=event=>{
      const target=event.target.closest('[data-move]');if(!target)return;
      page+=Number(target.dataset.move);void draw();heading.scrollIntoView({block:'start'});
    };
    void draw();
  }
  async function route(button){
    const panel=button.dataset.clubPanel;
    if(panel==='replay'){
      const {sid,mid}=button.dataset;
      const user=store.uid,prior=sid!==state.season?.id,origin=q('#cr-panel');
      const archive=prior?(state.archive?.season?.id===sid?state.archive:await store.archive(sid)):null;
      if(store.uid!==user||!origin?.isConnected||q('#tl-overlay').hidden)return;
      state.archive=archive;closeDialog();openFixture(mid,prior);return;
    }
    const box=open(panel);
    switch(panel){
      case 'collection':return collection(box);
      case 'career':return career(button.dataset.card,box);
      case 'goals':return goals(box);
      case 'hall':return hall(box);
      case 'rivals':return rivals(button.dataset.rival,box);
      case 'paper':return paper(box);
      case 'best':return best(box);
      case 'looks':return looks(box);
    }
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('[data-club-panel]');
    if(!button||!state.club||button.disabled)return;
    event.preventDefault();
    const uid=store.uid;
    void route(button).catch(error=>{
      const b=q('#cr-panel');
      if(b&&uid===store.uid)b.innerHTML=empty(error.code==='resource-exhausted'?'현재 서버 요청이 제한되어 있습니다.':'기록을 열지 못했습니다. 연결을 확인하고 다시 열어 주세요.');
    });
  });
  return {refresh,refreshDialog,opponentIntro};
}
