import {liveStatus,liveBadge} from './live-edition.js';
import {titleStars,cupTrophies} from './title-stars.js';
import {arrangeLabels} from './pitch-labels.js';
import {compareView} from './comparison.js';
import {duplicateSlots,person} from './player-identity.js';
import {rosterMemory} from './roster-memory.js';
import {ratingDisplay,loadWithRetry} from './lineup-display.js';
import {cards,dataset,loadCardDetails,loadCardSummaries,needsCardDetails,needsCardSummaries,useCardRelease} from './card-data.js';
import {createClubView} from './club-view.js';
import {openPractice} from './practice.js';
import {rememberAdvice,markAdvice} from './match-report.js';
import {managerDesk,changes} from './manager-desk.js';
import {welcomeOptions,CHOICES,ticketInfo} from './squad-rewards.js';
import {availableCards,cardSeason} from './catalog.js';
import {starterContracts} from './squad-model.js';
import {
  autoLineup, broadcastStart, createStarter, defaultLineup, detailedAutoLineup, editFormation, expandedEngine, LEGACY_ODDS, LIVE_MS, matchState, ODDS, POSITION_NAMES, seasonFinished, slots, standings, swapStarters, validateLineup
} from './game.js';
import {MENTALITIES,PASS_STYLES,TEAM_INSTRUCTIONS,teamInstructions} from './coaching.js';
import {resetShape} from './game.js';
import {shapeName,shapeInfo,adjacentCell,gridSlot,gridRoles,cellCode,upgradeGrid,PRESETS} from './grid.js';
import {cellName,cellSlot,FORMATIONS,legalCells,LEGACY_FORMATIONS,lineupSlots,moveLineupSlot,rolesAt} from './formation.js';
import {roundName,competitionBadge} from './fixture-label.js';
import {tournamentTree,cupView,gateText,groundView} from './circuit-view.js';
import {playoffField,bracketRounds,HOME_AWAY_LIMIT,nextSeasonOpening,playoffName,seasonTitleWinners} from './league.js';
import {createLocalStore, packOptions} from './local.js';
import {createOnlineStore, onlineEnabled} from './online.js';
import {headToHead,recentTeamResults,seedOutlook,teamMatchResult} from './matchday.js';
import {confirmedRanks} from './rank-certainty.js';
import {scoreAt,liveSeconds} from './game.js';
import {matchTimeLabel,matchTimeline} from './match-time.js';
import {createViewer} from './viewer.js';
import {createMatchFullscreen} from './match-fullscreen.js';
import {initInstall} from './install.js';
import {mobileLayout} from './mobile.js';
import {createFeedbackBoard} from './feedback-board.js';
import {watchPortraits} from './portraits.js';
import {cardEnhancement,discountFor,growthAt,improveCard,matchTrainingStatus,trainingEnds,trainingTarget} from './training.js';
import {completedHistory} from './workshop-store.js';
import {CONTRACT_COST,CONTRACT_POINTS,contractEnd,quoteRenewal} from './contracts.js';
import {lineupStrength} from './lineup-strength.js';
import {openPackShop} from './pack-shop.js';
import {playerLeaders} from './player-leaders.js';
import {earnedStockWaiting,unopenedRewards} from './earned-rewards.js';
import {QUIZ_TOPICS,quizDay,quizQuestion,quizRewardId} from './daily-quiz.js';
import {TEMP_IDS} from './reserves.js';
import {fixtureCards} from './game.js';
import {packOptions as revealOptions,saleCandidates,saleLabel,updatePackSale} from './pack-options.js';
import {SALE_PRICE,condition,contractLineupFor} from './economy.js';
import {secondaryRoles,positionsOf,positionText,matchesPosition,legacyPositionFit,detailPosition,positionFit,positionScore,lineupRating,positionSkills,roleSkill,POSITION_DETAIL} from './player-positions.js';
import {createEconomyView} from './economy-view.js';
import {GRANT_NOTICE_PAGE_SIZE} from './card-grant-notices.js';
import {recentStyles,opponentAdvice,tacticalEdit,teamAnalysis,teamTacticalEffects} from './manager-advice.js';
import {AWARD_NAMES,isRankedPack,rankedPlacements} from './season-prizes.js';
import {firstServerKickoff} from './firebase-settings.js';

const root = document.getElementById('touchline');
const q = selector => root.querySelector(selector);
const qa = selector => [...root.querySelectorAll(selector)];
const clubs = new Map(dataset.clubs.map(club=>[club.id,club.nameKo]));
const store = onlineEnabled ? createOnlineStore(cards,loadCardDetails,loadCardSummaries) :
  createLocalStore(dataset.cards,createStarter(availableCards()),{loadDetails:loadCardDetails,earnedRewards:true,economy:true});
const qDate = new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'short',day:'numeric'});
const qTime = new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dateTime = ms=>qDate.format(ms)+' '+qTime.format(ms);
const teamName = (season,id) => season?.teams.find(team=>team.id===id)?.name || '구단';
const state = {
  page:'start',draft:null,club:null,season:null,results:{},archives:[],archive:null,privateKey:'',
  match:null,selected:0,editingPositions:false,dirty:false,pack:null,busy:false,settling:false,scheduleAll:false,leagueTab:'regular',bracketLevel:0,
  packTab:'inventory',scheduleUpcoming:false,
};
let timelineKey = '', statusTimer=0, lastSettleAttempt=-Infinity, settleRetryAt=0, settleFailures=0, handoverTimer, dialogOpener, draggedSlot=null;
let locked = new Set(), lockUid = '', swapFrom = null;
const displayRatings=ratingDisplay(),infoLoads=loadWithRetry();
window.addEventListener('online',()=>infoLoads.resume());
const walletKnown=()=>state.economy?.walletLoaded!==false;
const growthReady=()=>walletKnown()&&(!state.trainingEnabled||!!workshop);
function ensureDetails(){
  const owned=state.club?.owned||[];
  if(needsCardDetails(owned))infoLoads.run('details',()=>loadCardDetails(owned),draw);
}
let workshopUid='', trainingResetId, workshop, trainingPlayer='', trainingSkill='';
let contractRequest, benchSort='recommended', trainingSeq=0, managerRequest, managerCache;
let matchDetails;
let replayRequest,loadedReplay,workshopRequest=0;
let grantNoticeSession;
let rosterView='cards', compareIds=[], shownPack, revealTimer, rosterScoreRequest, bracketView='tree', browserClub;
import {packQueue,totalPacks,jobKey,addPack} from './all-packs.js';
import {signature,awardNames} from './ss.js';
let openingPack,unshownPack,packOpenError='';
const quizFeedback=new Map();
const label = card => card.nameKo;
const short = card => card.nameKo.length<=8 ? card.nameKo : card.nameKo.split(' ').at(-1);
const escape = input => String(input).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const ownFixtures = (season=state.season) => season?.fixtures.filter(f=>f.home===store.uid || f.away===store.uid) || [];
const nextOwn = () => ownFixtures().find(f=>!f.cancelled && f.kickoff>store.clock());
const ownRest = season => (season?.byeSlots || []).filter(rest=>rest.id===store.uid);
const gameWord = {scheduled:'예정',pending:'처리 대기',live:'경기 중',past:'종료',cancelled:'취소'};

const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const refreshRouteKey=()=> 'touchline:refresh:'+location.pathname+':'+store.uid;
function pageAfterRefresh() {
  try {
    const key=refreshRouteKey(),saved=JSON.parse(sessionStorage.getItem(key));
    sessionStorage.removeItem(key);
    if(!saved && memory.resume())return 'roster';
    if(!saved || !q('[data-page="'+saved.page+'"]'))return 'lineup';
    if(saved.page==='more' ? !matchMedia('(max-width:720px), (max-height:540px) and (pointer:coarse)').matches :
      q('.tl-nav [data-view="'+saved.page+'"]')?.hidden!==false)return 'lineup';
    if(['quests','inventory'].includes(saved.packTab))state.packTab=saved.packTab;
    if(['regular','playoffs','leaders','cup'].includes(saved.leagueTab))state.leagueTab=saved.leagueTab;
    return saved.page;
  } catch {return 'lineup';}
}
const directionOn=()=>state.season?.tacticalVersion===2;
let gridSession=null,armed=false;
let editSnapshot,baseLineup,externalChange=false;
const expandedTactics = () => !store.online || expandedEngine(state.season?.engine);
const option = label=>'<option>'+escape(label)+'</option>';
const seasonLabel=season=>String(season).replace(/^(\d{4})-(\d{2})$/,'$1–$2')+' 시즌'+(season==='2026-27'&&liveStatus.phase!=='final'?' 🟢 LIVE':'');
const tierBadge=tier=>'<span class="tl-pill tl-tier" data-tier="'+tier+'">'+tier+' 티어</span>';
const starterBadge='<span class="tl-starter-badge">주전</span>';
const clubButton=(id,name)=>'<button type="button" class="tl-text-btn" data-action="club-detail" data-id="'+escape(id)+'">'+escape(name)+'</button>';
function titleBadge(teamId,currentWinners,season=state.season) {
  const count=(state.titleCounts?.[teamId]||0)+Number(currentWinners.includes(teamId));
  return titleStars(count)+cupTrophies(season,teamId,store.clock());
}
function renderPackOdds(odds) {
  q('#tl-odds').innerHTML=odds.map(([tier,chance])=>
    '<div class="tl-split">'+tierBadge(tier)+'<strong>'+chance+'%</strong></div>').join('');
}
renderPackOdds(store.online?LEGACY_ODDS:ODDS);
q('#tl-roster-league').innerHTML+=Object.entries(dataset.leagues).map(([value,name])=>
  '<option value="'+escape(value)+'">'+escape(name)+'</option>').join('');
q('#tl-roster-season').innerHTML+=[...new Set(dataset.cards.map(cardSeason))].sort().reverse().map(season=>
  '<option value="'+escape(season)+'">'+escape(seasonLabel(season))+'</option>').join('');
q('#tl-roster-position').innerHTML+='<optgroup label="세부 포지션">'+Object.entries(POSITION_DETAIL).filter(([key])=>key!=='GK')
  .map(([key,name])=>'<option value="'+key+'">'+key+' · '+name+'</option>').join('')+'</optgroup>';
q('#tl-roster-position').innerHTML+='<optgroup label="주 포지션만">'+Object.entries(POSITION_DETAIL)
  .map(([key,name])=>'<option value="main-'+key+'">주 · '+key+' '+name+'</option>').join('')+'</optgroup>';
q('#tl-bench-position').innerHTML=q('#tl-roster-position').innerHTML;
const abilityOptions=Object.entries(dataset.ratingLabelsKo).map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join('');
q('#tl-roster-first').innerHTML=abilityOptions;
q('#tl-roster-first').value='workRate';
q('#tl-roster-second').innerHTML='<option value="">사용 안 함</option>'+abilityOptions;
q('#tl-team-instructions').innerHTML=Object.entries(TEAM_INSTRUCTIONS).map(([key,setting])=>
  '<label class="tl-select">'+escape(setting.label)+' <select data-team-instruction="'+key+'">'+setting.choices.map(option).join('')+'</select></label>').join('');
const viewer = createViewer(root,cards,store.clock,teamName,()=>{
  if (state.match && !state.match.archived) {
    updateMatchPanel();
  }
},()=>store.uid,s=>s?.id===state.season?.id?state.results:{});
const matchFullscreen=createMatchFullscreen(root);
const feedback = store.online ? createFeedbackBoard(root,store,{openDialog,closeDialog,escape}) : null;
import {marketView} from './fa-view.js';
const faView=marketView({comparePlayers,q,state,store,cards,cardBack,loadCardSummaries,loadCardDetails,ownCard,escape,show,openDialog,closeDialog,portrait,seasonLabel,dateTime,watchPortraits,locks:()=>locked,draw,system,dataset});
root.addEventListener('input',event=>faView.input(event.target));
root.addEventListener('change',event=>faView.input(event.target));
const economyView=createEconomyView({root,store,state,cards,ownCard,loadDetails:loadCardDetails,loadSummaries:loadCardSummaries,openDialog,closeDialog,perform,system,
  escape,dateTime,seasonLabel,cardSeason,tierBadge,clubs,positionNames:POSITION_NAMES,protectedIds:contractProtection,
  lineup:rosterLineup,
  refresh:()=>{if(state.page==='roster')renderRoster();},ratingLabels:dataset.ratingLabelsKo,
  weights:card=>dataset.overallProfileWeights[card.profile]||dataset.overallWeights[card.position]});
const memory=rosterMemory(root);
const squad={mode:'all',selecting:false,selected:new Set(),visible:[]};
let rosterLoadFailed=false, lastEconomyResult='',lastContractSale='';
const progress=id=>condition(state.economy?.wallet,id);
const renewalPendingFor=id=>state.economy?.renewalCards?.includes(id)||state.economy?.renewalCard===id;
const contractSaleNote=id=>state.squadContractsAt && progress(id).remaining===1 ? ' · 다음 경기 후 자동 판매' : '';
const traitLabel=card=>signature[card.scouting?.trait]||({'two-hearts':'두 개의 심장','quick-support':'빠른 지원'})[card.scouting?.trait] || '';
const positionLabel=card=>positionText(card);
const strengthBadge=card=>state.economy && progress(card.id).level ? ' · '+progress(card.id).level+'강' : '';
const contractLabel=id=>(progress(id).remaining ? '계약 '+progress(id).remaining+'경기' : '계약 만료')+
  (renewalPendingFor(id)?' · 확인 중':contractSaleNote(id));
function scoutingInfo(card,market=false) {
  const data=card.scouting;
  const name=traitLabel(card);
  const notes=card.awards?' · 🏆 '+card.awards.map(k=>awardNames[k]).join(' · ')+' · '+signature[data.trait]:name ? (market?' · 고유 특성 ':' · ')+name+(data.trait==='two-hearts'?' · 공을 빼앗긴 직후 근처 상대를 먼저 압박':' · 가까운 동료의 패스를 지원') : market?' · 고유 특성 없음':'';
  const profile=positionsOf(card);
  const adjacent=secondaryRoles(card).filter(p=>!profile.other.includes(p));
  return '<span class="tl-quiet tl-scout-line">주발 '+(data?.foot||'미확인')+notes+'</span>'+
    '<span class="tl-scout-line tl-main-role">주 100% · '+positionText(card,true)+'</span>'+
    (profile.other.length?'<span class="tl-scout-line tl-other-role">보조 96% · '+profile.other.join(' · ')+'</span>':'')+
    (adjacent.length?'<span class="tl-scout-line tl-other-role">인접 96% · '+adjacent.join(' · ')+'</span>':'')+
    '<span class="tl-quiet tl-scout-line">포지션 근거 · '+(profile.origin||'자료 로딩 중')+(profile.starts?' · 선발 '+profile.starts+'회':'')+'</span>'+
    (!market&&state.economy?'<span class="tl-quiet tl-scout-line">'+contractLabel(card.id)+strengthBadge(card)+'</span>':'');
}

function system(message='',done,max,persist=true) {
  clearTimeout(statusTimer);
  q('#tl-system').hidden=!message;
  if (q('#tl-system-message').textContent!==message) q('#tl-system-message').textContent=message;
  const meter=q('#tl-system-progress');
  meter.hidden=!max;
  if (max) { meter.max=max; meter.value=done; }
  if (!persist && message) statusTimer=setTimeout(()=>system(),3400);
}
async function perform(fn) {
  if (state.busy) return;
  state.busy=true;
  try { await fn(); }
  catch (error) {
    system(error.code?.startsWith('auth/') ? '로그인하지 못했습니다. 다시 시도해 주세요.' :
      error.code==='permission-denied' ? '요청이 반영되지 않았습니다. 경기 상태나 권한을 확인해 주세요.' : error.message,undefined,undefined,false);
  } finally { state.busy=false; }
}
function show(page) {
  if(page!==state.page)economyView.stopAuto();
  const previous=state.page;
  if(previous==='roster'&&page!==previous)memory.leave();
  if (previous!==page) phone.beforePage();
  if (previous==='packs' && page!=='packs' && shownPack) revealPackCards(true);
  if (state.page==='match' && page!=='match') {
    matchFullscreen.close(false);
    viewer.stop();
  }
  state.page=page;store.setView?.(page);
  qa('[data-page]').forEach(el=>el.hidden=el.dataset.page!==page);
  qa('.tl-nav [data-view]').forEach(button=>{
    if (button.dataset.view===page) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  if (page==='feedback') feedback?.enter();
  draw();
  phone.pageChanged(previous);
  if(page==='roster'&&previous!==page)memory.enter();
}

const scoreLine=r=>(r.home===store.uid?[r.homeGoals,r.awayGoals]:[r.awayGoals,r.homeGoals]).join(' – ');
const signed=value=>(value>0?'+':'')+value;
const resultBadge=(outcome,label=outcome)=>'<span class="tl-result-badge" data-outcome="'+outcome+'">'+label+'</span>';
const kicksLabel=kicks=>kicks?'승부차기 '+kicks.join('–'):'';
function fixtureOutcome(fixture,result){
  const uid=store.uid, mine=fixture.home===uid || fixture.away===uid;
  const {outcome}=teamMatchResult(fixture,result,mine?uid:fixture.home);
  if(mine || outcome==='무')return [outcome,outcome];
  return ['승',outcome==='승'?'홈 승':'원정 승'];
}
function renderIdentity() {
  q('.tl-nav').hidden=!state.club;
  q('.tl-club').hidden=!state.club;
  q('[data-view=feedback]').hidden=!feedback;
  if (!state.club) return;
  qa('[data-club]').forEach(el=>el.textContent=state.club.name);
  q('#tl-club-titles').innerHTML=titleBadge(store.uid,seasonTitleWinners(state.season,state.results,store.clock()));
  qa('[data-owner]').forEach(el=>el.textContent='감독 '+state.club.owner);
  qa('[data-initial]').forEach(el=>el.textContent=Array.from(state.club.name)[0]);
}
function renderStart() {
  q('#tl-start-mode').textContent=store.online ? '온라인 리그' : '내 컴퓨터 · 연습 리그';
  q('#tl-start-title').textContent=state.loading ? '리그 불러오는 중' : state.needsLogin ? '구단에 로그인하세요' : '구단을 만들어 보세요';
  q('#tl-start-description').textContent=state.error ||
    (state.needsLogin ? 'Google로 로그인하면 구단을 등록할 수 있습니다.' :
      '구단을 등록하면 포지션별 종합능력치가 낮은 C등급 선수 중 15명을 무작위로 받습니다.'+
      (state.firstLoginPackIds?.length?' 첫 로그인 카드팩 '+state.firstLoginPackIds.length+'개도 받습니다.':''));
  const back=q('[data-action=rejoin]');
  back.hidden=!state.inactive||state.loading;
  if(state.inactive){
    q('#tl-start-title').textContent=state.inactive.name+' · 참가 대기';
    q('#tl-start-description').textContent='지난 시즌 미접속으로 참가 자리가 해제되었습니다. 선수단과 포인트는 보관 중입니다. 빈자리 '+state.inactive.free+'개';
    back.disabled=!state.inactive.free;
    back.textContent=back.disabled?'빈자리 대기 중':'기존 구단으로 재참가';
  }else if(store.online&&!state.needsLogin&&!state.loading&&!state.error){
    q('#tl-start-description').textContent+=' 한 시즌 동안 접속하지 않으면 다음 시즌 참가 자리가 해제됩니다.';
  }
  q('#tl-register-form').hidden=!!(state.inactive || state.loading || state.needsLogin || state.error);
  q('[data-action=login]').hidden=!state.needsLogin;
}
let entryLive,entryRequest,entryRetry=0;
function entryScore(f,now){
  const key=store.uid+'/'+state.season.id+'/'+f.id;
  const match=state.results[f.id];
  const data=match?.events?match:entryLive?.key===key?entryLive.data:null;
  if(!data && store.replay && entryRequest!==key && now>=entryRetry){
    entryRequest=key;
    store.replay(state.season.id,f.id).then(result=>{
      if(entryRequest===key)entryLive={key,data:result};
    }).catch(()=>{entryRetry=store.clock()+30000;}).finally(()=>{if(entryRequest===key)entryRequest=null;});
  }
  if(!data)return '점수 확인 중';
  const timeline=matchTimeline(data);
  const second=liveSeconds(broadcastStart(f,match),now,timeline.end);
  return scoreAt(data,second).join(' – ')+'　'+matchTimeLabel(timeline,second);
}
function renderFixture(panel=q('#tl-next-fixture')) {
  const now=store.clock();
  const mine=ownFixtures(),phaseOf=f=>matchState(f,state.results[f.id],now);
  const active=mine.find(f=>phaseOf(f)==='live') || mine.find(f=>phaseOf(f)==='pending');
  const last=mine.filter(f=>phaseOf(f)==='past').sort((a,b)=>b.kickoff-a.kickoff)[0];
  q('#tl-phone-meeting').replaceChildren();
  const entry=q('#tl-phone-fixture');entry.dataset.id='';entry.dataset.target='league';entry.dataset.phase='waiting';
  const rest=ownRest(state.season).find(f=>f.kickoff>now);
  const f = active || nextOwn();
  if(last)q('#tl-phone-meeting').innerHTML='<button type="button" class="tl-btn" data-action="watch" data-id="'+escape(last.id)+'">지난 경기 복기 ›</button>';
  if (!active && rest && (!f || rest.kickoff<f.kickoff)) {
    q('#tl-phone-fixture').textContent=roundName(rest)+' 휴식 · '+dateTime(rest.kickoff);
    panel.innerHTML='<h2>다음 라운드 휴식</h2><p class="tl-quiet tl-empty">'+
      dateTime(rest.kickoff)+' · '+competitionBadge(rest)+'</p>';
    return;
  }
  if (!f) {
    const opensAt=nextSeasonOpening(state.season,state.results.p2m1);
    const registered=state.season?.waitingTeams?.some(team=>team.id===store.uid);
    const seasonNote = !state.season && store.online ? '구단이 두 팀 모이면 시즌이 열립니다.' :
      registered ? '구단 등록 완료 · 다음 시즌부터 참가합니다.'+
        (opensAt>now ? ' 첫 경기는 '+dateTime(opensAt)+'에 열립니다.' : opensAt ? ' 첫 경기를 준비 중입니다.' : '') :
      opensAt ? (opensAt>now ? '다음 시즌 첫 경기 · '+dateTime(opensAt) : '다음 시즌 첫 경기를 준비 중입니다.') :
      state.waiting ? '다음 시즌 편성을 기다리고 있습니다.' :
      state.season?.openingDrawAt && !state.season.published ? openingSchedule(state.season) :
      state.season?.format>=2 && !state.season.published ? dateTime(state.season.firstKickoff)+' 개막 · 참가 구단과 대진을 기다리고 있습니다.' :
      state.season?.format>=2 && state.season.phase!=='finished' ? '다음 경기 편성을 기다리고 있습니다.' :
      state.season?.rolling && state.season.published<state.season.rounds ? '다음 라운드 편성을 기다리고 있습니다.' : '남아 있는 예정 경기가 없습니다.';
    panel.innerHTML='<h2>다음 경기</h2><p class="tl-quiet tl-empty">'+seasonNote+'</p>';
    entry.textContent=seasonNote;
    // Last result remains linked below the upcoming round or bye.
    return;
  }
  const home=f.home===store.uid;
  const opponentId=home?f.away:f.home, opponent=teamName(state.season,opponentId);
  const phase=matchState(f,state.results[f.id],store.clock());
  entry.dataset.target=active?'watch':'manager-report';entry.dataset.id=f.id;entry.dataset.phase=phase;
  const note=phase==='live'?'실시간 경기 보기 ›':phase==='pending'?'정산 상태 보기 ›':'상대 분석 ›';
  const info=phase==='live'?entryScore(f,now):phase==='pending'?(q('#tl-system-message').textContent||'경기 결과 저장 대기'):dateTime(f.kickoff);
  entry.innerHTML='<span class="tl-entry-info">'+competitionBadge(f)+' '+(phase==='live'?'● 생중계':phase==='pending'?'정산 중':'다음 경기')+' · '+(home?'홈':'원정')+'</span><strong>'+escape(phase==='live'?teamName(state.season,f.home)+' 대 '+teamName(state.season,f.away):opponent)+' <span>'+escape(info)+'</span></strong><b>'+note+'</b>';
  const h2h=headToHead(state.season,state.results,store.uid,opponentId,now);
  const meeting=h2h.latest?'이번 시즌 정규 맞대결 '+h2h.w+'승 '+h2h.d+'무 '+h2h.l+'패':'이번 시즌 정규 맞대결 기록 없음';
  const latest=h2h.latest?'<button type="button" class="tl-btn tl-score-link" data-action="watch" data-id="'+escape(h2h.latest.id)+
    '">직전 맞대결 '+scoreLine(state.results[h2h.latest.id])+' '+resultBadge(teamMatchResult(h2h.latest,state.results[h2h.latest.id],store.uid).outcome)+
    ' 다시 보기</button>':'';
  const lastLink=last && last.id!==h2h.latest?.id?'<button type="button" class="tl-btn" data-action="watch" data-id="'+escape(last.id)+'">지난 경기 복기 ›</button>':'';
  q('#tl-phone-meeting').innerHTML='<span>'+meeting+'</span>'+latest+lastLink;
  const submitted=active ? '선발 확정' : state.dirty ? '편집 중' : state.inherited ?
    '이전 시즌 제출 유지' : state.submitted ? '마지막 제출 유지' : '기본 선발 사용';
  const extra=(phase==='live' ? '<button type="button" class="tl-btn tl-primary" data-action="watch" data-id="'+f.id+'">실시간 경기 관전</button>' :
    phase==='pending' ? '<button type="button" class="tl-btn" data-action="watch" data-id="'+f.id+'">경기 상태 보기</button>' :
    !store.online ? '<button type="button" class="tl-btn" data-action="advance">연습 경기 시작</button>' : '');
  panel.innerHTML='<div class="tl-split"><h2>'+(active?'현재 경기':'다음 경기')+'</h2>'+competitionBadge(f)+'<span class="tl-pill tl-neutral">'+
    (home?'홈':'원정')+'</span></div><div class="tl-duel"><div class="tl-duel-side"><span class="tl-crest tl-mono" aria-hidden="true">'+
    escape(Array.from(state.club.name)[0])+'</span>'+clubButton(store.uid,state.club.name)+'</div><div><div class="tl-kick tl-mono">'+qTime.format(f.kickoff)+
    '</div><span class="tl-quiet">'+qDate.format(f.kickoff)+'</span></div><div class="tl-duel-side"><span class="tl-crest away tl-mono" aria-hidden="true">'+
    escape(Array.from(opponent)[0])+'</span>'+clubButton(opponentId,opponent)+'</div></div><div class="tl-split tl-fixture-status"><span class="tl-quiet">'+
    (active?gameWord[phase]:'라인업 마감 '+qTime.format(f.kickoff))+'</span><span class="tl-pill"><span class="tl-dot"></span>'+submitted+'</span></div>'+extra+'<p class="tl-quiet">'+meeting+'</p>'+latest+
    (last && last.id!==h2h.latest?.id?'<button type="button" class="tl-btn" data-action="watch" data-id="'+escape(last.id)+'">지난 경기 복기</button>':'')+
    (!active?'<button type="button" class="tl-btn" data-action="manager-report">상대 분석</button>':'');
}
function playerInfo(card,slot) {
  if (!card.attributes) return '<p class="tl-quiet">선수 능력치를 불러오는 중입니다.</p>';
  const keys=slot?positionSkills(slot):Object.keys(card.attributes);
  const rows = keys.filter(key=>Number.isFinite(card.attributes[key])).map(key => '<div class="tl-attr"><span>'+escape(dataset.ratingLabelsKo[key])+
    '</span><span class="tl-track" aria-hidden="true"><span class="tl-fill" style="width:'+
    card.attributes[key]*5+'%"></span></span><b>'+abilityDisplay(card,key)+'</b></div>').join('');
  return '<div class="tl-profile"><b>'+escape(label(card))+'</b><span class="tl-overall tl-mono">'+card.overall+
    '</span><span class="tl-quiet">'+escape(clubs.get(card.clubId))+' · '+card.tier+' 티어</span></div>'+scoutingInfo(card)+
    (slot?'':upgradeTotals(card))+'<div style="margin-top:7px">'+rows+'</div>';
}
function slotReport(card,slot,score) {
  const keys=positionSkills(slot);
  const skills=keys.flatMap(key=>Number.isFinite(card.attributes?.[key])?[[key,card.attributes[key]]]:[]);
  const strong=skills.filter(([,value])=>value>=15).sort((a,b)=>b[1]-a[1])[0];
  const weak=skills.filter(([,value])=>value<=10).sort((a,b)=>a[1]-b[1])[0];
  const highlights=[strong && ['강점',...strong],weak && ['보완',...weak]].filter(Boolean);
  const extra=roleSkill(slot);
  return '<div class="tl-slot-report"><strong>'+detailPosition(slot)+' 자리 점수 '+(score?.toFixed(1)??'—')+'</strong>'+
    '<small class="tl-quiet">'+lineupRating(card,slot).text+'</small>'+
    (extra && Number.isFinite(card.attributes?.[extra])?'<p>'+escape(slot.role)+' · '+dataset.ratingLabelsKo[extra]+' '+card.attributes[extra]+'</p>':'')+
    highlights.map(([label,key,value])=>'<small class="tl-slot-note" data-note="'+label+'">'+label+' · '+dataset.ratingLabelsKo[key]+' '+value+'</small>').join('')+'</div>';
}
function ownCard(id) {
  const card=cards.get(id);
  return card?.attributes ? improveCard(card,growthAt(completedHistory(workshop?.players[id])),dataset.overallWeights,dataset.overallProfileWeights,
    state.economy?cardEnhancement(progress(id)):0) : card;
}
const ability=(card,key)=>card.attributes[key]+(card.increases?.[key]?' (훈련 +'+card.increases[key]+')':'')+
  (card.upgradeGains?.[key]?' (강화 +'+card.upgradeGains[key]+')':'')+
  (capNotice(card,key)?' ('+capNotice(card,key)+')':'');
function capNotice(card,key){
  const base=cards.get(card.id)?.attributes?.[key];
  return base+(card.upgradeGains?.[key]||0)+(card.increases?.[key]||0)>20?'상한 20 적용 · 실제 +'+(20-base):'';
}
function abilityDisplay(card,key){
  const boost=card.upgradeGains?.[key]||0, training=card.increases?.[key]||0;
  const capped=capNotice(card,key);
  return '<span>'+card.attributes[key]+'</span>'+
    (training?' <small class="tl-quiet">훈련 +'+training+'</small>':'')+
    (boost?' <small class="tl-upgrade-gain">강화 +'+boost+'</small>':'')+
    (capped?' <small class="tl-quiet">'+capped+'</small>':'');
}
function upgradeTotals(card){
  const raised=Object.entries(card.upgradeGains||{});
  return raised.length?'<span class="tl-upgrade-totals"><strong>누적 강화</strong><span>'+
    raised.map(([key,gain])=>'<span>'+escape(dataset.ratingLabelsKo[key])+' +'+gain+'</span>').join('')+'</span></span>':'';
}
let pitchFrame;
function schedulePitch(){
  if(!pitchFrame)pitchFrame=requestAnimationFrame(()=>{pitchFrame=0;fitLineup();});
}
function fitLineup(){
  const pitch=q('#tl-formation');
  if(pitch.classList.contains('tl-grid-edit')||!pitch.clientHeight)return;
  const width=pitch.clientWidth,height=pitch.clientHeight;
  const players=qa('#tl-players .tl-token').map(node=>{
    const label=node.querySelector('.tl-token-details'),tag=node.querySelector('.tl-contract-badge');
    const name=label.querySelector('.tl-token-label');
    return {node,label,tag,selected:node.getAttribute('aria-pressed')==='true',
      x:parseFloat(node.style.left)*width/100,y:parseFloat(node.style.top)*height/100,
      r:node.querySelector('.tl-marker').offsetWidth/2+1,
      width:Math.max(58,Math.min(106,name.scrollWidth+10)),height:Math.ceil(parseFloat(getComputedStyle(name).lineHeight))+16,
      badge:tag?[tag.offsetWidth,tag.offsetHeight]:null};
  });
  const layout=arrangeLabels(players,width,height);
  players.forEach((p,i)=>{
    const {label,badge}=layout[i];
    const place=(el,b)=>{
      el.style.left='calc(50% + '+(b.x-p.x)+'px)';
      el.style.top='calc(50% + '+(b.y-p.y)+'px)';
    };
    place(p.label,label);
    p.label.style.width=label.w+'px';
    p.label.dataset.mode=label.mode;
    if(badge)place(p.tag,badge);
  });
}
const pitchObserver=new ResizeObserver(schedulePitch);
pitchObserver.observe(q('#tl-formation'));
document.fonts?.ready.then(schedulePitch);
window.addEventListener('resize',schedulePitch);

function formationHeight(spots,withBadges=false) {
  const rows=[...new Set(spots.map(slot=>slot.y))].sort((a,b)=>a-b);
  const gap=Math.min(1,...rows.slice(1).map((y,i)=>y-rows[i]));
  // Leave room for the marker and labels between adjacent rows.
  if(withBadges)return Math.ceil(Math.max(98/gap,38/rows[0],61/(1-rows.at(-1))))+'px';
  return Math.ceil(76/gap)+'px';
}

function spotStyle(slot,spots) {
  const neighbors=spots.filter(other=>other!==slot && other.y===slot.y);
  const gap=Math.min(2*Math.min(slot.x,1-slot.x),...neighbors.map(other=>Math.abs(slot.x-other.x)));
  return 'left:'+slot.x*100+'%;top:'+slot.y*100+'%;--tl-spot-gap:'+(gap*100).toFixed(3)+'cqw';
}

function tokenDetails(name,position,meta=[]) {
  return '<span class="tl-token-details"><span class="tl-token-label">'+escape(name)+'</span>'+
    '<span class="tl-token-position">'+position+'</span>'+
    (meta.length?'<span class="tl-token-meta">'+meta.map(value=>'<span>'+escape(value)+'</span>').join('')+'</span>':'')+'</span>';
}

function ratingMarker({value:overall,reduced}) {
  const size=overall>=100 ? ' tl-marker-wide' : '';
  return '<span class="tl-marker tl-mono'+size+(reduced?' tl-reduced':'')+'" aria-hidden="true">'+(overall??'—')+'</span>';
}

function renderDestinations(formSlots) {
  const {draft,selected,editingPositions}=state;
  const editing=editingPositions&&draft.grid===3;
  if(editingPositions&&!editing)state.editingPositions=false;
  const choices=editing&&armed?legalCells(draft,selected).filter(cell=>!draft.cells.includes(cell)).map(gridSlot):[];
  const pick=state.club.owned.includes(draft.ids[selected])?ownCard(draft.ids[selected]):null;
  const spot=formSlots[selected];
  const info=q('#tl-grid-info');
  q('#tl-formation').classList.toggle('tl-grid-edit',editing);
  q('#tl-grid-nav').hidden=!editing;
  if(editing){
    info.textContent=!armed?'필드 선수를 누른 뒤 원하는 칸을 누르세요. 선수를 끌어도 됩니다.':
      (pick?.nameKo||'빈자리')+' · '+cellCode(spot.cell)+' '+spot.detail+' · '+(pick?lineupRating(pick,spot).text:'선수 없음');
    qa('[data-action=grid-step]').forEach(b=>b.disabled=!armed||adjacentCell(spot.cell,Number(b.dataset.id))===null);
    q('[data-action=grid-undo]').disabled=!gridSession?.history.length;
  }
  const spots=formSlots.concat(choices);
  const urgent=state.economy && draft.ids.some(id=>id && state.club.owned.includes(id) && progress(id).remaining<=3);
  q('#tl-formation').style.setProperty('--tl-formation-height',editing?'454px':formationHeight(spots,urgent));
  q('#tl-destinations').innerHTML=choices.map(slot=>{
    const position=detailPosition(slot);
    const fit=pick?positionFit(pick,slot).label:'선수 선택';
    const preview=lineupRating(pick,slot);
    const moveLabel=shapeName(moveLineupSlot(draft,selected,slot.cell))+' · '+cellCode(slot.cell)+' '+position+' '+POSITION_DETAIL[position]+' · '+(pick?preview.text:fit)+(gridRoles(slot.cell).includes(spot.role)?'':' · 역할을 기본으로 변경');
    return '<button type="button" class="tl-destination" data-fit="'+fit+'" data-action="move-cell" data-id="'+slot.cell+'" style="'+spotStyle(slot,spots)+
      '" aria-label="'+escape(moveLabel)+'" title="'+escape(moveLabel)+'"><b>'+position+'</b><small>'+({'주 포지션':'주','보조 포지션':'보조','낯선 자리':'낯섦','다른 계열':'타','선수 선택':'빈칸'}[fit]||'—')+(preview.value==null?'':' '+preview.value)+'</small></button>';
  }).join('');
  return spots;
}

function placeSelected(cell) {
  const before=state.draft;
  const result=moveLineupSlot(before,state.selected,cell);
  if (!result) {
    q('#tl-lineup-status').textContent='비어 있는 이동 가능 칸을 선택하세요.';
    return;
  }
  const reset=before.roles?.some((role,i)=>role!==result.roles[i]);
  changeDraft(result,(result.grid>=2?cellCode(cell)+' '+gridSlot(cell).detail:cellName(cell))+'에 배치했습니다.'+(reset?' 새 자리에 맞춰 기본 역할을 적용했습니다.':''));
  q('[data-action=pick][aria-pressed=true]')?.focus({preventScroll:true});
}

function conflictFor(id,index){
  const key=person(cards.get(id));
  return key==null?-1:state.draft.ids.findIndex((k,i)=>i!==index&&k&&person(cards.get(k))===key);
}
function conflictNotice(index){
  const player=cards.get(state.draft.ids[index]);
  const role=detailPosition(lineupSlots(state.draft)[index]);
  openDialog('같은 선수는 한 명만 출전할 수 있어요',
    '<p>'+escape(player.nameKo)+' ('+escape(seasonLabel(cardSeason(player)))+') 선수가 '+role+'에 선발로 등록돼 있습니다.</p>'+
    '<button class="tl-btn tl-primary" data-action="duplicate-locate" data-index="'+index+'">기존 자리 보기</button>');
}
function conflictingLocks(){
  return duplicateSlots(state.draft.ids.map(id=>locked.has(id)?id:null),cards).length>0;
}
function duplicatePreview(apply){
  const draft=state.draft,slots=lineupSlots(draft);
  if(conflictingLocks()){
    openDialog('선수 고정 확인','<p>같은 선수가 두 자리에 고정돼 있습니다. 유지할 선수 한 명만 고정해 주세요.</p>');
    return;
  }
  const available=state.club.owned.filter(id=>!state.economy||progress(id).remaining>0);
  const keep=new Set(draft.ids.filter(id=>available.includes(id)));
  const pinned=new Set([...keep].filter(id=>locked.has(id)).map(id=>person(cards.get(id))));
  for(const id of keep)if(!locked.has(id)&&pinned.has(person(cards.get(id))))keep.delete(id);
  const next=detailedAutoLineup(draft,available,{get:ownCard},keep);
  const label=id=>id?escape(cards.get(id)?.nameKo||'미보유')+' ('+escape(cardSeason(cards.get(id)||{id}))+')':'경기 시 임시 선수';
  if(apply){
    closeDialog();
    changeDraft(next,'대체 명단으로 변경했습니다. 확인 후 제출하세요.');
    return;
  }
  openDialog('중복 선발 대체 명단',slots.map((s,i)=>'<p><b>'+detailPosition(s)+'</b>　'+
    (draft.ids[i]!==next.ids[i]?label(draft.ids[i])+' → ':'')+label(next.ids[i])+'</p>').join('')+
    '<p class="tl-quiet">기기에서 고정한 선수를 우선합니다. 미제출 시 경기에서는 자리 점수가 높은 카드를 남깁니다.</p>'+
    '<button class="tl-btn tl-primary" data-action="duplicate-apply">편집에 적용</button>');
}
function renderLineup() {
  const {draft,club} = state;
  if (!draft || !club) return;
  ensureDetails();
  const comparedDraft=state.editingPositions&&gridSession&&!gridSession.history.length?gridSession.lineup:draft;
  const diff=changes(state.submitted||baseLineup,comparedDraft,directionOn());
  state.dirty=!!(diff.players||diff.edits);
  if(!state.dirty)externalChange=false;
  const next=nextOwn();
  q('#tl-lineup-context').textContent=state.season ? '시즌 '+state.season.number+(next?' · '+roundName(next):'') :
    (store.online?'온라인 리그 · 시즌 시작 전':'연습 리그');
  const expanded=expandedTactics();
  if (!expanded) state.editingPositions=false;
  const formSlots=expanded ? lineupSlots(draft) : slots(draft.formation);
  const position=formSlots[state.selected].pos;
  const placedCard=id=>club.owned.includes(id)?ownCard(id):undefined;
  const selected=placedCard(draft.ids[state.selected]);
  const formations=expanded ? Object.keys(FORMATIONS) : LEGACY_FORMATIONS;
  const formationSelect=q('#tl-formation-select');
  if(formationSelect.options.length!==formations.length+1)formationSelect.innerHTML='<option value="" disabled>기본형</option>'+formations.map(option).join('');
  formationSelect.value='';
  const info=shapeInfo(draft);
  q('#tl-current-shape').textContent=info.name;
  q('#tl-shape-type').textContent=info.custom?'직접 배치':'';
  q('#tl-shape-alert').textContent=draft.ids.some(id=>!id)?'선발 미완성':info.warning;
  q('#tl-tactic-select').value=draft.tactic;
  q('#tl-mentality-select').value=draft.mentality || '균형';
  q('#tl-pass-help').textContent=PASS_STYLES[draft.tactic].help;
  q('#tl-mentality-help').textContent=MENTALITIES[draft.mentality || '균형'].help;
  q('#tl-coaching-legacy').hidden=!store.online || expanded;
  q('#tl-coaching-legacy').textContent='새 포메이션과 추가 전술은 다음 시즌부터 사용할 수 있습니다.';
  q('#tl-extra-tactics').hidden=!expanded;
  q('#tl-position-tools').hidden=!expanded;
  const mode=q('[data-action=position-mode]');
  mode.hidden=!expanded;
  mode.setAttribute('aria-pressed',String(state.editingPositions));
  mode.textContent=state.editingPositions ? '편집 완료' : '포지션 수정';
  q('[data-action=reset-positions]').hidden=!state.editingPositions;
  q('[data-action=reset-positions]').disabled=!draft.cells;
  q('[data-phone-reset]').hidden=!state.editingPositions || !draft.cells;
  q('#tl-lineup-hint').textContent=swapFrom!==null ? '자리를 바꿀 선발 선수를 선택하세요.' :
    state.editingPositions ? '다른 선수를 누르면 교환 · 선택한 선수를 다시 누르면 선택 해제' : '선발 선수를 누른 뒤 후보를 선택해 교체하세요.';
  if (expanded) {
    const instructions=teamInstructions(draft,directionOn());
    const field=q('[data-team-instruction="direction"]');
    if(field)field.closest('label').hidden=!directionOn();
    const direction=instructions.direction||'자동 판단';
    const area=q('#tl-formation');
    area.dataset.channel=direction!=='자동 판단'?direction:draft.tactic==='측면'?'양쪽 측면':'';
    qa('[data-team-instruction]').forEach(select=>select.value=instructions[select.dataset.teamInstruction]);
    const current=formSlots[state.selected];
    const role=q('#tl-role-select');
    role.innerHTML=(draft.grid>=2?gridRoles:rolesAt)(current.cell).map(option).join('');
    role.value=current.role;
    role.disabled=role.options.length===1;
  }
  const pairs=duplicateSlots(draft.ids,cards),warning=q('#tl-duplicate');
  warning.hidden=!pairs.length;
  warning.textContent=pairs.length?'중복 선발 '+pairs.length+'명 · '+pairs.map(([i,j])=>detailPosition(formSlots[i])+' / '+detailPosition(formSlots[j])).join(', ')+' · 대체 명단 미리보기':'';
  const spots=renderDestinations(formSlots);
  q('#tl-players').innerHTML=formSlots.map((slot,i)=>{
    const player=placedCard(draft.ids[i]);
    const rating=displayRatings.rating(player,slot,growthReady());
    const playerName=player?short(player):'빈 자리';
    const role=detailPosition(slot);
    const mismatch=player && !positionFit(player,slot).suitable ? ' · 주 포지션 '+POSITION_NAMES[player.position] : '';
    const pinned=player && locked.has(player.id);
    const contract=player && state.economy ? progress(player.id) : null;
    const level=contract?.level||0;
    const remaining=contract?.remaining;
    const badge=remaining<=3 ? (remaining===0?'만료':remaining+'경기') : '';
    const warning=badge ? ' · 계약 '+badge+(remaining?' 남음':'') : '';
    const meta=player ? [player.tier+(pinned?' 🔒':''),...(level?[level+'강']:[])] : [];
    return '<button type="button" class="tl-token'+(pairs.some(pair=>pair.includes(i))?' tl-duplicate':'')+(mismatch?' tl-out-of-position':'')+'" data-tier="'+(player?.tier||'')+'" style="'+spotStyle(slot,spots)+'" data-action="pick" data-index="'+i+
      '"'+(state.editingPositions && i>0?' draggable="true"':'')+' aria-pressed="'+(i===state.selected&&(!state.editingPositions||armed))+'" aria-label="'+
      escape(role+' '+POSITION_DETAIL[role]+' 자리 · '+(player?.nameKo||playerName)+mismatch+
        (player?' · '+rating.text+' · '+player.tier+' 티어':'')+
        (level?' · '+level+'강':'')+(pinned?' · 고정됨':'')+warning)+'">'+
      ratingMarker(rating)+
      (badge?'<span aria-hidden="true" class="tl-contract-badge" data-final="'+(remaining<=1)+'" data-left="'+(slot.x>.8)+'">'+badge+'</span>':'')+
      tokenDetails(playerName,role,meta)+'</button>';
  }).join('');
  const awaiting=!growthReady()||needsCardDetails(draft.ids);
  q('#tl-rating-status').textContent=awaiting?(infoLoads.failed()?'선수 정보 확인 필요':'능력치 갱신 중'):'';
  q('[data-action=retry-ratings]').hidden=!infoLoads.failed();
  schedulePitch();
  const channel=q('#tl-formation').dataset.channel;
  qa('#tl-players .tl-token').forEach((token,i)=>{
    const x=formSlots[i].x;
    token.classList.toggle('tl-route',!!i&&!!channel&&(channel==='왼쪽 집중'?x<.34:channel==='오른쪽 집중'?x>.66:
      channel==='중앙 집중'?x>=.34&&x<=.66:x<.34||x>.66));
  });
  q('#tl-lineup-count').textContent=draft.ids.filter(Boolean).length+' / 11';
  const selectedSlot=formSlots[state.selected];
  const fit=selected && positionFit(selected,selectedSlot);
  const selectedScore=positionScore(selected,selectedSlot,fit);
  const pinned=selected && locked.has(selected.id);
  q('#tl-position-label').textContent=detailPosition(selectedSlot)+' · '+POSITION_DETAIL[detailPosition(selectedSlot)]+
    (fit?' · '+lineupRating(selected,selectedSlot,fit).text:'');
  q('#tl-lineup-player-name').innerHTML=selected ? '<div class="tl-phone-only tl-player-identity">'+portrait(selected)+
    '<div><b>'+escape(label(selected))+'</b>'+(selectedScore==null?'':'<small>자리 '+selectedScore.toFixed(1)+'</small>')+tierBadge(selected.tier)+' '+escape(seasonLabel(cardSeason(selected)))+'</div>'+
    '<strong class="tl-overall tl-mono" aria-label="종합 능력치 '+selected.overall+'">'+selected.overall+'</strong></div>' :
    '<p class="tl-quiet">후보에서 선수를 선택하세요.</p>';
  q('#tl-lineup-player-stats').innerHTML=selected ? slotReport(selected,selectedSlot,selectedScore)+playerInfo(selected,selectedSlot) : '';
  if(selected && state.economy && state.squadContractsAt && progress(selected.id).remaining<=3){
    q('#tl-lineup-player-name').insertAdjacentHTML('beforeend','<p class="tl-warning">'+contractLabel(selected.id)+'</p>');
  }
  q('#tl-player-extras').hidden=!selected && !expanded;
  q('#tl-lineup-player-actions').innerHTML=selected ? '<button type="button" class="tl-btn" data-action="swap-mode" aria-pressed="'+(swapFrom!==null)+'">'+
    (swapFrom===null?'자리 교환':'교환 취소')+'</button><button type="button" class="tl-btn" data-action="lock-player" aria-pressed="'+locked.has(selected.id)+'">'+
    (locked.has(selected.id)?'고정 해제':'고정')+'</button>'+
    (expanded && state.selected>0?'<button type="button" class="tl-phone-only tl-btn" data-phone-move>포지션 이동</button>':'')+
    (swapFrom===null && !state.editingPositions ? '<div class="tl-player-management">'+
      '<button type="button" class="tl-btn" data-action="compare-one" data-id="'+escape(selected.id)+'">선수 비교</button>'+
      (state.trainingEnabled?'<button type="button" class="tl-btn" data-action="lineup-training" data-id="'+escape(selected.id)+'">훈련</button>':'')+
      (state.economy?['강화','계약 연장'].map((label,i)=>'<button type="button" class="tl-btn" data-action="money-'+
        (i?'lineup-renew':'lineup-upgrade')+'" data-id="'+escape(selected.id)+'">'+label+'</button>').join(''):'')+'</div>':'') : '';
  if (root.dataset.sheet==='player') watchPortraits(q('#tl-player-detail'));
  const reserve=club.owned.filter(id=>!draft.ids.includes(id)).map(ownCard).filter(p=>p&&matchesPosition(p,q('#tl-bench-position').value)).map(player=>{
    const blocked=pinned?'선발 고정됨':(position==='GK')!==(player.position==='GK')?'배치 불가':
      state.economy && progress(player.id).remaining===0?'계약 만료':'';
    const fit=positionFit(player,selectedSlot);
    const group=fit.label==='주 포지션' ? 0 : fit.label==='보조 포지션' ? 1 : 2;
    return {player,fit,group,blocked,other:conflictFor(player.id,state.selected),score:positionScore(player,selectedSlot,fit)};
  });
  const comparators={recommended:(a,b)=>a.group-b.group || b.score-a.score,
    position:(a,b)=>positionText(a.player).localeCompare(positionText(b.player)) || b.score-a.score,
    tier:(a,b)=>'SABC'.indexOf(a.player.tier)-'SABC'.indexOf(b.player.tier) || b.score-a.score,
    overall:(a,b)=>b.player.overall-a.player.overall};
  reserve.sort((a,b)=>Number(!!a.blocked)-Number(!!b.blocked) || comparators[benchSort](a,b) || label(a.player).localeCompare(label(b.player),'ko'));
  const comparison=selectedScore===null?null:reserve.find(({blocked,score,other})=>other<0 && !blocked && score>selectedScore);
  const skillChanges=comparison?positionSkills(selectedSlot).flatMap(key=>{
    const delta=comparison.player.attributes?.[key]-selected.attributes?.[key];
    return Number.isFinite(delta) && delta!==0?[{key,delta}]:[];
  }).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)).slice(0,2):[];
  q('#tl-bench-summary').textContent=detailPosition(selectedSlot)+' 후보 '+reserve.length+'명';
  q('#tl-bench-options').value=benchSort;
  q('#tl-bench-list').innerHTML=reserve.map(candidate=>{
    const {player,fit,blocked,score}=candidate;
    const other=candidate.other;
    const delta=!blocked && score!==null && selectedScore!==null ? Number((score-selectedScore).toFixed(1)) : null;
    return '<div class="tl-reserve-choice"><button type="button" class="tl-sub" data-action="swap" data-id="'+escape(player.id)+'"'+(blocked?' disabled':'')+
    '><em>'+escape(positionLabel(player))+'</em><span><strong>'+escape(label(player))+'</strong><small class="tl-quiet">'+
    escape(other>=0?'선발 중 · '+detailPosition(formSlots[other]):blocked||fit.label)+'</small>'+(candidate===comparison && skillChanges.length?
    '<small class="tl-quiet tl-bench-change">'+skillChanges.map(({key,delta})=>dataset.ratingLabelsKo[key]+' '+signed(delta)).join(' · ')+'</small>':'')+
    '</span><span class="tl-bench-score">'+tierBadge(player.tier)+' <b class="tl-mono" aria-label="자리 점수 '+(score?.toFixed(1)??'미확인')+'">'+
    (!blocked?score?.toFixed(1)??'—':'—')+'</b>'+(delta!==null?'<small class="tl-quiet" aria-label="선발 대비 '+signed(delta.toFixed(1))+'">'+
    signed(delta.toFixed(1))+'</small>':'')+'</span></button>'+
    '<button type="button" class="tl-btn" data-action="compare-bench" data-id="'+escape(player.id)+'" aria-label="'+escape(player.nameKo)+' 선수 비교">비교</button></div>';
  }).join('');
  renderTeamEffect();
  const submit=q('[data-action=submit]');
  submit.disabled=state.waiting || state.saving || !validateLineup(draft,club.owned,cards) ||
    (state.economy && draft.ids.some(id=>id && progress(id).remaining===0)) || (!state.dirty && !!state.submitted);
  submit.disabled ||= !!state.cachedProfile;
  submit.textContent=pairs.length?'중복 선수 교체 필요':state.saving?'저장 중':state.cachedProfile?'확인 중':!state.dirty && state.submitted?'제출 완료':'라인업 제출';
  const saved=q('#tl-lineup-saved');
  const counts=[diff.players?'선수 '+diff.players+'자리':'',diff.edits?'전술 '+diff.edits+'건':''].filter(Boolean).join(' · ');
  const cutoff=next?dateTime(next.kickoff):'다음 배정 경기';
  saved.textContent=state.saving?'서버 저장 확인 중':state.cachedProfile?'이전 자료 · 서버 확인 중':
    state.dirty?(externalChange?'다른 기기에서 변경 · ':'')+counts+' · 제출 필요'+(next?' · '+qTime.format(next.kickoff)+' 전':''):
    '';
  if(!state.saving&&!state.cachedProfile&&!state.dirty){
    const line=document.createElement('span'),upcoming=document.createElement('span');
    line.textContent=(state.inherited?'이전 시즌 제출 유지':state.submitted?'마지막 제출':'기본 선발')+
      (state.submitted&&Number.isFinite(state.submittedAt)?' '+dateTime(state.submittedAt):'');
    upcoming.textContent='적용 예정 '+cutoff;
    saved.replaceChildren(line,upcoming);
  }
  saved.classList.toggle('tl-save-needed',state.dirty);
  q('[data-action=undo-edit]').hidden=!editSnapshot||state.saving;
  q('[data-action=reset-draft]').hidden=!state.dirty||state.saving;
  q('#tl-lineup-hint').hidden=state.dirty;
  renderFixture();
  desk.refresh();
}
function tacticalEffectRows(effects){
  return effects.map(({label,effect,fit,risk})=>'<div class="tl-advice-row"><strong>'+escape(label)+'</strong><p>'+
    escape(effect)+'</p>'+(fit?'<p>'+escape(fit)+'</p>':'')+(risk?'<p class="tl-quiet">'+escape(risk)+'</p>':'')+'</div>').join('');
}

function savedTactics(){
  return state.submitted || state.season?.teams.find(team=>team.id===store.uid)?.lineup || {tactic:'균형',mentality:'균형'};
}

function renderTeamEffect(){
  const previous=savedTactics();
  const effects=teamTacticalEffects(previous,state.draft,ownCard,directionOn());
  const visible=effects.filter((effect,index)=>index<2 || effect.changed);
  q('#tl-tactic-effect').innerHTML='<h4>우리 팀 전술 효과</h4>'+tacticalEffectRows(visible);
  q('[data-action=restore-tactics]').hidden=previous.tactic===state.draft.tactic &&
    (previous.mentality||'균형')===(state.draft.mentality||'균형') && same(teamInstructions(previous,directionOn()),teamInstructions(state.draft,directionOn()));
}

function recentResultsRows(title,season,uid,now) {
  const rows=recentTeamResults(season,state.results,uid,now);
  return '<div class="tl-advice-row"><strong>'+title+'</strong>'+
    (rows.length?'<p class="tl-quiet">왼쪽부터 해당 팀 득점 – 실점</p><ul class="tl-recent-results">'+rows.map(row=>
      '<li>'+resultBadge(row.outcome)+'<span class="tl-quiet">'+(row.home?'홈':'원정')+'</span><b class="tl-mono">'+row.scored+'–'+row.allowed+
      '</b><span>'+escape(teamName(season,row.opponent))+'</span>'+(row.kicks?'<small class="tl-quiet">'+kicksLabel(row.kicks)+'</small>':'')+'</li>').join('')+'</ul>':
      '<p class="tl-quiet">이번 시즌 종료 경기 없음</p>')+'</div>';
}

function renderManagerReport(request,target){
  const {heading,opponent,details,fixture,loading,failed,uid}=request;
  const season=state.season,now=store.clock();
  const effects=teamTacticalEffects(savedTactics(),state.draft,ownCard,directionOn());
  const rivalFor=id=>improveCard(cards.get(id),details.growth?.[id],dataset.overallWeights,dataset.overallProfileWeights,details.enhancements?.[id]);
  const strength=details ? lineupStrength(details.lineup,rivalFor) : null;
  const styles=recentStyles(season,state.results,request.opponent,store.clock());
  const recommendation=details ? opponentAdvice(details.lineup,state.draft,ownCard,directionOn(),rivalFor,styles) : null;
  if(fixture&&recommendation)rememberAdvice(uid,season.id,fixture,details,recommendation,state.draft);
  request.advice=recommendation;
  const changes=recommendation?tacticalEdit(recommendation,state.draft,expandedTactics()).changes:[];
  const report=details ? '<div class="tl-advice-row"><strong>'+escape(shapeName(details.lineup)+' · 팀 전력 '+strength.total)+'</strong><p>'+
    escape(details.source==='default' || !details.at ? '기본 라인업 기준' : '마지막 공개 라인업 · '+dateTime(details.at))+'</p><p>'+
    Object.entries(strength.lines).map(([position,value])=>escape(POSITION_NAMES[position]+' '+value)).join(' · ')+'</p></div>'+
    (styles.length?'<p class="tl-quiet">최근 '+styles.length+'경기 전개 · '+escape(styles.join(' / '))+'</p>':'')+
    '<details><summary>공개 선발 '+strength.players.length+'명</summary><ul class="tl-advice-list">'+strength.players.map(({slot,card})=>
      '<li>'+escape(detailPosition(slot)+' '+(card?label(card)+' · '+card.overall:'선수 정보 확인 중'))+'</li>').join('')+'</ul></details>'+
    '<div class="tl-advice-row" id="tl-tactic-recommendation"><strong>추천 · '+escape(recommendation.title)+'</strong><p>'+escape(recommendation.reason)+
    '</p><p class="tl-quiet">'+escape(recommendation.risk)+(recommendation.alternative?'<br>대안 · '+escape(recommendation.alternative):'')+'</p>'+
    (changes.length?'<p>적용할 설정 · '+escape(changes.join(' · '))+'</p><button class="tl-btn" type="button" data-action="manager-apply">편집에 적용</button>':
      '<p class="tl-quiet">현재 설정과 같음</p>')+'</div>' :
    '<p class="tl-quiet" role="status">'+(loading?'공개 라인업 확인 중':failed?'공개 라인업을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.':
      fixture?'공개 라인업을 아직 확인할 수 없어요.':'다음 경기 편성이 확정되면 상대 분석을 볼 수 있어요.')+'</p>';
  const analysis=teamAnalysis(state.draft,ownCard);
  const available=analysis.filter(({value})=>value!==null).sort((a,b)=>b.value-a.value);
  const strong=available[0],weak=available.at(-1);
  const insights=analysis.map(row=>{
    const {label,unit,skill,value}=row;
    const note=row===strong && value>=14?'강점 · ':row===weak && value!==null && value<=10?'보완 · ':'';
    return '<li><strong>'+note+label+'</strong> · '+unit+' '+dataset.ratingLabelsKo[skill]+' 평균 '+(value?.toFixed(1)??'확인 중')+'</li>';
  }).join('');
  const history=recentResultsRows('내 팀 최근 5경기',season,uid,now)+
    (fixture?recentResultsRows('다음 상대 최근 5경기',season,opponent,now):'');
  const markup='<section class="tl-advice-section"><h3>다음 상대 분석 리포트</h3>'+
    (opponent ? clubView.opponentIntro(opponent) : '')+
    (heading?'<p>'+escape(heading)+'</p>':'')+report+'</section><section class="tl-advice-section">'+
    '<h3>우리 팀 분석</h3><div class="tl-advice-row"><p class="tl-quiet">'+(state.dirty?'편집 중인 선발 기준':state.submitted?'마지막 제출 선발 기준':'기본 선발 기준')+
    '</p><ul class="tl-advice-list">'+insights+'</ul></div></section><section class="tl-advice-section"><h3>최근 경기</h3>'+
    history+'</section><section class="tl-advice-section"><h3>우리 팀 전술 효과</h3>'+tacticalEffectRows(effects)+'</section>';
  if(request.markup!==markup){
    const expanded=target.querySelector('details')?.open;
    target.innerHTML=markup;
    if(expanded && target.querySelector('details'))target.querySelector('details').open=true;
    request.markup=markup;
  }
}

function refreshManagerReport(){
  const target=q('#tl-manager-content');
  if(!target || q('#tl-overlay').hidden || !managerRequest || !state.draft)return;
  const current=nextOwn(),previous=managerRequest.fixture;
  if(managerRequest.uid!==store.uid || managerRequest.seasonId!==state.season?.id || previous?.id!==current?.id ||
    previous?.kickoff!==current?.kickoff || previous?.home!==current?.home || previous?.away!==current?.away){
    void managerReport(target);
    return;
  }
  renderManagerReport(managerRequest,target);
}

async function managerReport(target){
  if(!state.draft) return;
  const fixture=nextOwn(), season=state.season, uid=store.uid;
  const opponent=fixture ? (fixture.home===uid ? fixture.away : fixture.home) : null;
  const heading=fixture ? teamName(season,opponent)+' · '+dateTime(fixture.kickoff)+' · '+(fixture.home===uid?'홈':'원정') : '';
  const request={uid,seasonId:season?.id,heading,opponent,fixture,loading:!!opponent};
  managerRequest=request;
  if(!target){
    openDialog('수석코치 조언','<div id="tl-manager-content"></div>');
    target=q('#tl-manager-content');
  }
  renderManagerReport(request,target);
  if(!opponent) return;
  const key=[uid,season.id,fixture.id,fixture.kickoff,opponent].join('/');
  if(managerCache?.key!==key || managerCache.until<performance.now()){
    managerCache={key,until:performance.now()+30000,promise:store.online ? store.publicLineup(opponent,{withUpgradeLevels:true}) :
      Promise.resolve(season.teams.find(team=>team.id===opponent)).then(team=>team?.lineup ? {lineup:team.lineup} : null)};
  }
  const cache=managerCache;
  try{
    request.details=await cache.promise;
  }catch{
    if(cache===managerCache)managerCache=undefined;
    request.failed=true;
  }
  request.loading=false;
  if(managerRequest===request && target===q('#tl-manager-content'))refreshManagerReport();
}

function changeDraft(lineup,message='라인업을 변경했습니다.',unchangedMessage='현재 편집안과 같습니다.') {
  if(!directionOn()&&lineup.instructions?.direction){
    lineup={...lineup,instructions:{...lineup.instructions}};delete lineup.instructions.direction;
  }
  const {players,edits}=changes(state.draft,lineup,directionOn());
  const changed=players>0 || edits>0;
  if(changed){
    editSnapshot={lineup:structuredClone(state.draft),pins:[...locked]};
    if(state.editingPositions && gridSession && state.draft.grid===3)gridSession.history.push({...editSnapshot,selected:state.selected});
    state.draft=lineup;
    setLocks([...locked].filter(id=>lineup.ids.includes(id)));
  }
  renderLineup();
  const keepsSubmission=state.submitted && !state.dirty;
  q('#tl-lineup-status').textContent=keepsSubmission?'':
    changed?message:unchangedMessage;
}
let forecastIds=[];
async function forecast(){
  const submitted=state.submitted||state.draft;
  const owned=[...state.club.owned];
  await loadCardDetails(owned);
  const roster={get:key=>TEMP_IDS.includes(key)?cards.get(key):ownCard(key)};
  forecastIds=submitted.ids.filter(k=>owned.includes(k)&&progress(k).remaining>0&&progress(k).remaining<=5);
  const rows=[0,1,3,5].map(n=>{
    const wallet={players:Object.fromEntries(owned.map(k=>[k,{...progress(k),remaining:Math.max(0,progress(k).remaining-n)}]))};
    const {lineup,loans}=contractLineupFor(submitted,owned,roster,wallet,TEMP_IDS);
    const changes=lineup.ids.flatMap((key,i)=>key===submitted.ids[i]?[]:[escape(cards.get(submitted.ids[i])?.nameKo||'빈 자리')+' → '+escape(cards.get(key).nameKo)]);
    const expiring=owned.filter(k=>progress(k).remaining<=n);
    return '<section class="tl-advice-row"><strong>'+(n?n+'경기 후':'다음 경기')+' · 전력 '+lineupStrength(lineup,k=>roster.get(k)).total+' · 임시 '+loans.length+'명</strong><p>'+(changes.join('<br>')||'선발 유지')+'</p>'+
      (expiring.length?'<details><summary>누적 만료 '+expiring.length+'명</summary>'+expiring.map(k=>escape(cards.get(k).nameKo)).join(' · ')+'</details>':'')+'</section>';
  });
  openDialog('계약 만료 후 선발','<p>마지막 제출안이 있으면 우선 적용합니다. 휴식은 제외하며 잔여 1경기는 다음 경기까지 출전합니다.</p>'+rows.join('')+
    (forecastIds.length?'<button class="tl-btn tl-primary" data-action="forecast-renew">이탈 예정 주전 '+forecastIds.length+'명 연장 검토</button>':''));
}
function recordedLevel(value){
  if(typeof value==='number')return value;
  if(!value)return 0;
  const legacy=value.legacyLevel||0;
  let sum=Object.values(value.upgradeGains||{}).reduce((a,b)=>a+b,0);
  let level=legacy;
  while(sum>0&&level<5)sum-=3+level++;
  return sum===0?level:null;
}
async function clubDetail(id,refresh=false,mode='recent') {
  const active=state.season;
  const team=active?.teams.find(entry=>entry.id===id);
  const waiting=active?.waitingTeams?.find(entry=>entry.id===id);
  if (!team && !waiting && id!==store.uid) return;
  if (!refresh) openDialog(escape(team?.name||waiting?.name||state.club.name),
    '<div data-club-intro="'+escape(id)+'"></div><div id="tl-club-detail"></div><button type="button" class="tl-btn" data-action="refresh-club" data-id="'+escape(id)+'"'+
    (!team && waiting?' hidden':'')+'>새로고침</button>');
  const body=q('#tl-club-detail');
  const refreshButton=q('[data-action=refresh-club]');
  if (!body || refreshButton.disabled) return;
  if (!team && (waiting || store.online)) {
    body.textContent='다음 시즌 참가 대기';
    refreshButton.hidden=true;
    return;
  }
  refreshButton.disabled=true;
  body.innerHTML='<p class="tl-quiet">라인업과 팀 전력을 불러오는 중입니다.</p>';
  const viewerUid=store.uid;
  try {
    const latest=active?.fixtures.filter(f=>!f.cancelled&&[f.home,f.away].includes(id)&&matchState(f,state.results[f.id],store.clock())==='past').sort((a,b)=>b.kickoff-a.kickoff)[0];
    let actual;
    if(latest&&mode==='recent'){
      const summary=state.results[latest.id];
      const match=summary?.homeLineup?summary:await store.replay?.(active.id,latest.id).catch(()=>null);
      if(match?.homeLineup){
        const side=Number(latest.away===id),key=side?'away':'home';
        actual={positionVersion:match.positionVersion,source:'recent',at:latest.kickoff,lineup:match[key+'Lineup'],growth:match.growth?.[side],enhancements:match.enhancements?.[side],
          loans:match.loans?.[key]||[],rival:teamName(active,side?latest.home:latest.away)};
      }
    }
    const details=actual?actual:store.online ? await store.publicLineup(id,{withUpgradeLevels:true}) :
      id===store.uid && state.submitted ? {lineup:state.submitted,at:state.submittedAt,source:state.inherited?'carried':'submitted'} :
        {lineup:team?.lineup||defaultLineup(state.club.owned,cards),source:'default'};
    if (!body.isConnected || viewerUid!==store.uid) return;
    if (!details?.lineup) { body.textContent='다음 시즌 참가 대기'; return; }
    const {lineup,growth,source,at,upgradeLevels}=details;
    await loadCardDetails(lineup.ids);
    if (!body.isConnected) return;
    const strength=lineupStrength(lineup,id=>{
      const card=(actual?fixtureCards(cards,at):cards).get(id);
      return improveCard(card,growth?.[id],dataset.overallWeights,dataset.overallProfileWeights,details.enhancements?.[id]);
    });
    const label={recent:'최근 실제 선발 · vs '+escape(details.rival||''),submitted:'마지막 제출 라인업',carried:'이전 시즌 제출 이월',default:'기본 라인업'}[source];
    const fitAt=actual&&actual.positionVersion!==2?legacyPositionFit:positionFit;
    const spots=strength.players.map(({slot})=>slot);
    body.innerHTML='<div class="tl-steps"><button data-action="club-recent" data-id="'+escape(id)+'" '+(!latest?'disabled':'')+'>최근 실제 선발</button><button data-action="club-submitted" data-id="'+escape(id)+'">마지막 제출</button></div>'+
      (latest&&!actual&&mode==='recent'?'<p>최근 경기 자료 확인 불가 · 제출 자료를 표시합니다.</p>':'')+
      '<div class="tl-split"><span class="tl-quiet">'+label+(Number.isFinite(at)?' · '+dateTime(at):'')+
      '</span><strong>'+escape(shapeName(lineup))+'</strong></div><div class="tl-strength"><strong>팀 전력 '+strength.total+
      '</strong><span class="tl-quiet">선발 11명 평균</span></div><dl class="tl-strength-lines">'+Object.entries(strength.lines).map(([pos,value])=>
      '<div><dt>'+POSITION_NAMES[pos]+'</dt><dd>'+value+'</dd></div>').join('')+'</dl>'+
      '<details><summary>선발 적합도 보기</summary>'+strength.players.map(({slot,card})=>'<p>'+detailPosition(slot)+' · '+escape(card?.nameKo||'확인 불가')+' · '+(card?lineupRating(card,slot,fitAt(card,slot)).text:'확인 불가')+'</p>').join('')+'</details>'+
      '<div class="tl-pitch tl-formation tl-public-formation" style="--tl-formation-height:'+formationHeight(spots)+'" aria-label="공개 선발 라인업">'+
      '<div class="tl-fieldlines" aria-hidden="true"><div class="tl-midline"></div><div class="tl-circle"></div><div class="tl-box top"></div><div class="tl-box bottom"></div></div>'+
      strength.players.map(({slot,card})=>{
        const mismatch=card && !fitAt(card,slot).suitable;
        const rating=lineupRating(card,slot,card && fitAt(card,slot));
        const position=detailPosition(slot);
        const level=card && (actual?recordedLevel(details.enhancements?.[card.id]):store.online?upgradeLevels?.[card.id]:id===store.uid?progress(card.id).level:0);
        const title=(card?.nameKo||'빈 자리')+' · '+position+' '+POSITION_DETAIL[position]+(card?' · '+rating.text+' · '+card.tier+' 티어':'')+
          (level?' · '+level+'강':'')+
          (mismatch?' · 주 포지션 '+POSITION_NAMES[card.position]:'');
        const meta=card ? [(details.loans?.includes(card.id)?'임시':card.tier)+(mismatch?' *':''),...(level?[level+'강']:level==null?['강화 미확인']:[])] : [];
        return '<div class="tl-token'+(mismatch?' tl-out-of-position':'')+'" data-tier="'+(card?.tier||'')+'" style="'+spotStyle(slot,spots)+
          '" role="img" aria-label="'+escape(title)+'">'+ratingMarker(rating)+
          tokenDetails(card?short(card):'빈 자리',position,meta)+'</div>';
      }).join('')+'</div><p class="tl-quiet">* 배치한 포지션에 익숙하지 않은 선수</p>';
  } catch {
    if (body.isConnected) body.textContent='라인업을 불러오지 못했습니다. 새로고침을 눌러 다시 확인해 주세요.';
  } finally {
    if (refreshButton.isConnected) refreshButton.disabled=false;
  }
}
function setLocks(ids) {
  locked=new Set(ids);
  try { localStorage.setItem('touchline-pins:'+store.uid,JSON.stringify(ids)); } catch {}
}
function loadLocks() {
  lockUid=store.uid;
  try { locked=new Set(JSON.parse(localStorage.getItem('touchline-pins:'+lockUid)) || []); }
  catch { locked=new Set(); }
}
function rosterLineup() {
  return state.submitted || baseLineup;
}
function cardTile(card,action='flip-card',starter=false) {
  return '<button type="button" class="tl-player-card" data-tier="'+card.tier+'" data-action="'+action+'" data-id="'+card.id+
    '"'+(starter?' data-starter="true"':'')+' aria-label="'+escape(card.nameKo+' · '+card.tier+' 티어'+(starter?' · 주전':'')+
    (action==='pack-compare'?' · 같은 자리 선발 비교':' 선수 카드'))+'" '+(action==='pack-compare'?'aria-haspopup="dialog"':'aria-pressed="false"')+'>'+cardFront(card,starter)+'</button>';
}
function cardFront(card,starter=false) {
  return '<span class="tl-split"><span>'+positionLabel(card)+strengthBadge(card)+'</span><span aria-label="종합능력치" class="tl-overall tl-mono">'+card.overall+
    '</span></span>'+portrait(card)+'<b>'+escape(label(card))+(starter?starterBadge:'')+'</b><span class="tl-card-footer"><span class="tl-quiet">'+
    (liveBadge(card)||escape(seasonLabel(cardSeason(card))))+'</span>'+tierBadge(card.tier)+'</span>';
}
function portrait(card) {
  return '<span class="tl-card-art" aria-hidden="true"><span class="tl-portrait-placeholder"></span>'+
    (card.photo?'<img alt="" loading="lazy" data-portrait="'+escape(card.photo.file)+'" width="160" height="160">':'')+'</span>';
}
function cardBack(card,starter=false,market=false) {
  const agreement=!market&&state.contractsAt?'<span class="tl-quiet">계약 '+dateTime(contractEnd(state.club,card.id,state.contractsAt))+
    (contractEnd(state.club,card.id,state.contractsAt)<=store.clock()?' · 만료':'까지')+'</span>':'';
  const rows=Object.keys(card.attributes).map(key=>'<span><span>'+escape(dataset.ratingLabelsKo[key])+
    '</span><b>'+abilityDisplay(card,key)+(card.liveSkills?.[key]?'<small class="tl-live-'+(card.liveSkills[key]>0?'up':'down')+'"> LIVE '+(card.liveSkills[key]>0?'+':'')+Number(card.liveSkills[key])+'</small>':'')+'</b></span>').join('');
  return '<strong>'+escape(card.nameKo)+' · '+card.tier+' 티어'+(starter?starterBadge:'')+'</strong><span class="tl-quiet">'+
    escape(clubs.get(card.clubId))+'</span>'+liveBadge(card,true)+agreement+scoutingInfo(card,market)+upgradeTotals(card)+'<span class="tl-card-attributes">'+rows+'</span>';
}
let returnDetail;
function comparePlayers(id,auto=false,external=null,bench=false){
  const nested=!q('#tl-overlay').hidden, dialog=q('#tl-dialog');
  const previous=nested?[...dialog.childNodes]:null, top=dialog.scrollTop;
  const ids=id?[id,bench?state.draft.ids[state.selected]:null]:compareIds.filter(k=>state.club.owned.includes(k));
  if(!ids.length)ids.push(...state.club.owned.slice(0,2));
  const spots=state.draft?(expandedTactics()?lineupSlots(state.draft):slots(state.draft.formation)):[];
  openDialog('선수 비교','<section id="tl-comparison"></section>');
  dialog.scrollTop=0;
  if(previous){
    phone.compareLayer();
    returnDetail=()=>{
      phone.dialogClosed();
      dialog.replaceChildren(...previous);dialog.scrollTop=top;
      watchPortraits(dialog);
    };
  }
  compareView({state,locked,cards,ownCard,progress,escape,portrait,watchPortraits,loadCardDetails,labels:dataset.ratingLabelsKo,
    ability,traitLabel,photoCredits,host:q('#tl-comparison'),spots,external,auto,ids,index:bench?state.selected:undefined,fixed:!!id,
    remember:pair=>{compareIds=pair;},
    review:i=>{
      state.selected=i;
      phone.reviewLineup(nested?2:1,()=>{closeDialog(true);show('lineup');});
    }});
}
function photoCredits(players) {
  const withPhotos=[...new Set(players)].filter(card=>card.photo);
  return withPhotos.length?'<p class="tl-quiet">사진 '+withPhotos.map(({photo})=>
    '<a href="'+escape(photo.source)+'" target="_blank" rel="noopener">'+escape(photo.author+' · '+photo.license)+'</a>').join(' · ')+'</p>':'';
}
function renderStarterContracts(panel,{rows,expired,urgent}) {
  if(!walletKnown()){panel.textContent='주전 계약 확인 중';return;}
  const basis=state.inherited && state.submitted ? '이전 시즌 제출 이월' :
    state.submitted ? '마지막 제출 선발' : '기본 선발 기준';
  const wear=state.economy.pendingWear ? ' · 출전 기록 반영 중' : '';
  panel.innerHTML='<header class="tl-starter-summary"><p class="tl-quiet">'+basis+wear+'</p>'+
    '<div class="tl-starter-counts"><strong>주전 '+rows.length+'명</strong>'+
    '<span data-count="expired" data-active="'+(expired>0)+'">만료 '+expired+'명</span>'+
    '<span data-count="urgent" data-active="'+(urgent>0)+'">1~3경기 남음 '+urgent+'명</span></div></header>'+
    (state.submitted&&rows.length?'<button type="button" class="tl-btn tl-primary" data-action="renew-starters">주전 일괄 연장</button>':'')+
    (rows.length?'<table class="tl-table tl-starter-table"><thead><tr><th scope="col">선수 · 시즌</th>'+
      '<th scope="col">포지션</th><th scope="col">남은 계약</th></tr></thead><tbody>'+rows.map(({id,position,remaining,renewalCount})=>{
        const card=cards.get(id);
        const pending=renewalPendingFor(id);
        const contract=remaining===0?'만료':remaining+'경기';
        const status=remaining===0?'expired':remaining<=3?'urgent':'normal';
        return '<tr data-player-row="'+escape(id)+'"><td><button type="button" class="tl-text-btn" data-action="money-card" data-id="'+escape(id)+
          '">'+escape(card?.nameKo || '선수 정보 확인 중')+
          (card?'<small>'+escape(seasonLabel(cardSeason(card)))+'</small>':'')+'</button></td>'+
          '<td>'+escape(position)+'</td><td data-contract="'+status+'"><strong>'+contract+'</strong><small>연장 '+renewalCount+'회</small>'+
          (pending?'<small>서버 확인 중</small>':state.squadContractsAt && remaining===1?'<small>경기 후 자동 판매</small>':'')+'</td></tr>';
      }).join('')+'</tbody></table>':'<p class="tl-empty tl-quiet">확인할 수 있는 주전이 없습니다.</p>');
}
function renderRoster() {
  const mode=squad.mode==='starters' && !state.economy?'all':squad.mode;
  const starterView=mode==='starters';
  const filters=['position','tier','league','season'].map(key=>[key,q('#tl-roster-'+key).value]);
  const search=q('#tl-roster-search').value.trim().normalize('NFC');
  const sort=q('#tl-roster-sort').value;
  const first=q('#tl-roster-first').value, secondary=q('#tl-roster-second');
  if (secondary.value===first) secondary.value='';
  [...secondary.options].forEach(option=>option.disabled=option.value===first);
  const criteria=!starterView && sort==='ability'?[first,secondary.value].filter(Boolean):[];
  const rating=(card,key)=>card.attributes?.[key] ?? -1;
  q('#tl-ability-sort').hidden=!criteria.length;
  const preferred={
    high:(a,b)=>b.overall-a.overall, low:(a,b)=>a.overall-b.overall,
    position:(a,b)=>positionLabel(a).localeCompare(positionLabel(b))||b.overall-a.overall,
    contracts:(a,b)=>progress(a.id).remaining-progress(b.id).remaining,
    tier:(a,b)=>'SABC'.indexOf(a.tier)-'SABC'.indexOf(b.tier), name:()=>0,
    ability:(a,b)=>rating(b,first)-rating(a,first) || (secondary.value ? rating(b,secondary.value)-rating(a,secondary.value) : 0),
  }[sort];
  const eligible=economyView.allowedSales(), owned=new Set(state.club.owned);
  const starters=starterContracts(rosterLineup(),owned,state.economy?.wallet);
  const urgent=state.club.owned.filter(id=>progress(id).remaining<=3);
  const favorites=new Set((state.club.favorites||[]).filter(id=>owned.has(id)));
  for(const id of squad.selected)if(!owned.has(id))squad.selected.delete(id);
  const inMode=id=>mode==='due'?progress(id).remaining<=3:mode==='sell'?eligible.has(id):mode==='star'?favorites.has(id):true;
  const list=starterView ? [] : state.club.owned.filter(inMode).map(ownCard).filter(p=>p && p.nameKo.normalize('NFC').includes(search) &&
    filters.every(([key,value])=>!value || (key==='position' ? matchesPosition(p,value) :
      (key==='season'?cardSeason(p):p[key])===value)));
  const boostDetails=list.filter(card=>!card.attributes && (criteria.length || Object.keys(workshop?.players[card.id]?.stamps||{}).length ||
    (state.economy && progress(card.id).level))).map(card=>card.id);
  list.sort((a,b)=>(criteria.length && boostDetails.length ? b.overall-a.overall : preferred(a,b))||
    a.nameKo.localeCompare(b.nameKo,'ko')||a.id.localeCompare(b.id));
  q('#tl-roster-load').textContent=boostDetails.length?(rosterLoadFailed?'능력치를 다시 불러와 주세요.':'능력치를 불러오는 중입니다.'):'';
  q('[data-action=retry-sort]').hidden=!rosterLoadFailed;
  if (boostDetails.length && !rosterScoreRequest && !rosterLoadFailed) {
    rosterScoreRequest=loadCardDetails(boostDetails).catch(()=>{rosterLoadFailed=true;}).finally(()=>{
      rosterScoreRequest=undefined;
      if (state.page==='roster') renderRoster();
    });
  }
  squad.visible=starterView?starters.rows.map(row=>row.id):list.map(card=>card.id);
  const recentFilter=search||filters.some(([,value])=>value)||sort!=='high';
  q('#tl-roster-count').textContent=(starterView || list.length===owned.size?'':list.length+' / ')+owned.size+'명';
  const toggle=q('[data-action=roster-select]');
  toggle.textContent=squad.selecting?'취소':'선택';
  toggle.setAttribute('aria-pressed',String(squad.selecting));
  const chips=[['all','전체'],...(state.economy?[['starters','주전 보기'],['due','계약 임박 '+urgent.length],['sell','판매 가능 '+eligible.size]]:[]),
    ['star','★ '+favorites.size]];
  const activeFilters=[search,...filters.map(([key,value])=>value&&q('#tl-roster-'+key).selectedOptions[0]?.textContent),
    sort!=='high'&&q('#tl-roster-sort').selectedOptions[0]?.textContent].filter(Boolean);
  q('#tl-squad-filters').innerHTML=chips.map(([id,label])=>'<button type="button" data-action="roster-mode" data-id="'+id+
    '" aria-pressed="'+(mode===id)+'">'+label+'</button>').join('')+(!starterView && recentFilter?
    '<button type="button" class="tl-squad-reset" data-action="roster-clear">'+escape(activeFilters.join(' · '))+' ×</button>':'');
  qa('[data-action=roster-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.id===rosterView)));
  const empty='<p class="tl-empty tl-quiet">검색 조건에 맞는 선수가 없습니다.</p>';
  const table=q('#tl-roster-list'),grid=q('#tl-roster-cards'),panel=q('#tl-starter-contracts');
  const cardView=!starterView && rosterView==='cards';
  q('.tl-squad-nav').hidden=starterView;
  q('.tl-roster-tools').hidden=starterView;
  grid.hidden=!cardView;
  table.hidden=starterView || cardView;
  panel.hidden=!starterView;
  if(starterView)renderStarterContracts(panel,starters);
  else panel.innerHTML='';
  const selectedSkills=card=>criteria.map(key=>dataset.ratingLabelsKo[key]+' '+(card.attributes?.[key]??'—')).join(' · ');
  const chosen=id=>squad.selected.has(id);
  const check=id=>squad.selecting?(chosen(id)?'☑ ':'☐ '):favorites.has(id)?'★ ':'';
  const action=squad.selecting?'roster-pick':'roster-player';
  const urgency=id=>progress(id).remaining<=3?' data-soon="true"':'';
  grid.innerHTML=cardView?(list.map(card=>{
    const id=escape(card.id), isChecked=chosen(id);
    const tile=cardTile(card,squad.selecting?'roster-pick':'flip-card',starters.ids.has(card.id));
    return '<div class="tl-squad-card" data-selected="'+isChecked+'">'+
      (squad.selecting?tile.replace('aria-pressed="false"','aria-pressed="'+isChecked+'"'):tile)+
      '<button type="button" class="tl-card-detail" data-action="'+action+'" data-id="'+id+'"'+urgency(id)+'>'+
      check(id)+(squad.selecting?(isChecked?'선택됨':'선택'):'상세')+(state.economy?' · '+contractLabel(id):'')+'</button>'+
      (criteria.length?'<p class="tl-quiet">'+selectedSkills(card)+'</p>':'')+'</div>';
  }).join('')||empty):'';
  table.innerHTML=table.hidden?'':list.length?'<table class="tl-table tl-player-list"><thead><tr>'+
    ['이름 · 시즌','위치','종합',...(state.economy?['계약']:[])].map(text=>'<th scope="col">'+text+'</th>').join('')+
    '</tr></thead><tbody>'+list.map(card=>'<tr data-player-row="'+escape(card.id)+'" data-selected="'+chosen(card.id)+'"><td>'+
      '<button type="button" class="tl-text-btn" data-action="'+action+'" data-id="'+escape(card.id)+'"'+
      (squad.selecting?' aria-pressed="'+chosen(card.id)+'"':'')+'>'+
      check(card.id)+escape(card.nameKo)+strengthBadge(card)+(starters.ids.has(card.id)?starterBadge:'')+'<small><b class="tl-grade" data-tier="'+card.tier+'">'+card.tier+'</b> '+
      (liveBadge(card)||escape(cardSeason(card)))+(criteria.length?'　'+selectedSkills(card):'')+'</small></button></td><td>'+
      escape(positionLabel(card))+'</td><td>'+card.overall+'</td>'+
      (state.economy?'<td'+urgency(card.id)+'>'+(walletKnown()?(progress(card.id).remaining?progress(card.id).remaining+'경기':'만료')+'<small class="tl-renew-count">연장 '+(progress(card.id).renewalCount??0)+'회</small>':'확인 중')+
        (renewalPendingFor(card.id)?'<small>확인 중</small>':'')+'</td>':'')+'</tr>').join('')+
      '</tbody></table>':empty;
  const choices=[...squad.selected],invalid=choices.filter(id=>!eligible.has(id)), hidden=choices.filter(id=>!squad.visible.includes(id));
  const summary=q('#tl-squad-selection'),status=state.economy?.request?.status;
  summary.hidden=!squad.selecting;
  summary.textContent=choices.length+'명 선택'+(hidden.length?' · 숨김 '+hidden.length+'명':'')+
    (invalid.length?' · 보호 '+invalid.length+'명 판매 제외':'')+(choices.length===2?'':' · 비교는 2명');
  q('[data-action=compare]').disabled=owned.size<2||(squad.selecting&&choices.length!==2);
  q('[data-action=contract]').disabled=(!state.contractsAt&&!state.economy)||(squad.selecting&&!choices.length);
  q('[data-action=money-sale]').hidden=!state.economy;
  const trade=state.economy?.request;
  const salePending=trade?.route==='direct' && trade.status==='pending';
  q('[data-action=money-sale]').disabled=status==='pending'||(squad.selecting&&choices.length===invalid.length);
  const resumeSale=q('[data-action=money-resume-sale]');
  resumeSale.hidden=!salePending;
  resumeSale.disabled=!!state.economy?.selling;
  const pausedSale=trade?.route==='direct' && ['rejected','partial'].includes(trade.status);
  q('[data-action=money-review-remaining]').hidden=!pausedSale;
  q('#tl-sale-progress').hidden=!salePending&&!pausedSale;
  q('#tl-sale-progress').textContent=salePending||pausedSale ?
    (pausedSale?'명단 변경으로 판매 중단':state.economy.saleStatus||'판매 처리 중')+' · '+trade.processed+' / '+trade.keys.length+'장 완료 · +'+(trade.awarded||0)+'P' : '';
  const upgradeStatus=state.economy?.upgradeStatus;
  q('#tl-upgrade-status').hidden=!upgradeStatus;
  q('#tl-upgrade-status').textContent=upgradeStatus||'';
  const resumeUpgrade=q('[data-action=money-resume-upgrade]');
  resumeUpgrade.hidden=!state.economy?.upgradePending;
  resumeUpgrade.disabled=!!state.economy?.upgrading;
  const resumeRenewal=q('[data-action=money-resume-renewal]');
  resumeRenewal.hidden=!state.economy?.renewalPending;
  resumeRenewal.disabled=!!state.economy?.renewing;
  q('.tl-squad-actions').hidden=starterView && resumeRenewal.hidden;
  q('.tl-squad-actions > div').hidden=starterView;
  q('#tl-contract-status').textContent=state.economy?(state.economy.renewalStatus || (starterView?'':economyView.budgetLabel())):state.contractsAt?'시험 중인 선수 계약 · 각 카드 뒷면에서 만료일을 확인할 수 있습니다.':
    '테스트 운영 중에는 모든 선수가 무기계약입니다.';
  q('#tl-photo-credits').innerHTML=cardView?photoCredits(list):'';
  if (cardView) watchPortraits(grid);
  memory.settings(rosterView,squad.mode);
  memory.restore();
}
function pickRosterCard(id) {
  if (!state.club.owned.includes(id))return;
  if (squad.selected.has(id))squad.selected.delete(id);else squad.selected.add(id);
  renderRoster();
}
async function renderRosterPlayer(id) {
  if(squad.selecting){pickRosterCard(id);return;}
  const card=cards.get(id);
  if (!card) return;
  openDialog(escape(card.nameKo),'<div id="tl-roster-detail"><p class="tl-quiet">능력치를 불러오는 중입니다.</p></div>');
  const body=q('#tl-roster-detail');
  try { await loadCardDetails([id]); }
  catch { if (body.isConnected) body.textContent='능력치를 불러오지 못했습니다. 다시 열어 주세요.'; return; }
  if (body.isConnected) body.innerHTML='<div class="tl-chips">'+
    '<button type="button" class="tl-btn" data-action="roster-favorite" data-id="'+escape(id)+'">'+
    (state.club.favorites?.includes(id)?'★ 즐겨찾기 해제':'☆ 즐겨찾기')+'</button>'+
    '<button type="button" class="tl-btn" data-club-panel="career" data-card="'+escape(id)+'">구단 경력</button></div>'+
    '<button type="button" class="tl-btn" data-action="compare-one" data-id="'+escape(id)+'">선수 비교</button>'+
    playerInfo(ownCard(id))+(state.fa?'<button type="button" class="tl-btn" data-action="fa" data-fa="list" data-id="'+escape(id)+'">FA 판매 등록</button>':'')+(state.economy?
    '<button type="button" class="tl-btn tl-primary" data-action="money-card" data-id="'+escape(id)+'">계약·강화 관리</button>':'');
}
function contractDialog() {
  const players=state.club.owned.map(ownCard).filter(Boolean);
  openDialog('선수 계약 연장','<label class="tl-select">연장할 선수 <select id="tl-contract-target">'+players.map(p=>
    '<option value="'+p.id+'">'+escape(p.nameKo)+' · '+CONTRACT_COST[p.tier]+'점</option>').join('')+
    '</select></label><div id="tl-contract-materials"></div><p id="tl-contract-quote" aria-live="polite"></p>'+
    '<button type="button" class="tl-btn tl-primary" data-action="renew" disabled>확인하고 연장</button>');
  renderContractMaterials();
}
function contractProtection(includeLineup=true) {
  const starters=includeLineup ? state.club.lineupHead?.ids || state.submitted?.ids ||
    state.season?.teams.find(t=>t.id===store.uid)?.lineup?.ids || state.draft.ids : [];
  return [...starters,...(workshop?.slots||[])];
}
function renderContractMaterials() {
  const protectedIds=contractProtection(), id=q('#tl-contract-target').value;
  contractRequest=undefined;
  const list=state.club.owned.filter(card=>card!==id && !protectedIds.includes(card)).map(ownCard).filter(Boolean);
  q('#tl-contract-materials').innerHTML='<p>차감할 선수를 선택하세요.</p>'+list.map(p=>
    '<label class="tl-check"><input type="checkbox" data-contract-card="'+p.id+'">'+escape(p.nameKo)+' · '+CONTRACT_POINTS[p.tier]+'점</label>').join('');
  updateContractQuote();
}
function updateContractQuote() {
  const id=q('#tl-contract-target').value;
  const materials=qa('[data-contract-card]:checked').map(input=>input.dataset.contractCard);
  const action=q('[data-action=renew]');
  action.disabled=true;
  try {
    const quote=quoteRenewal({club:state.club,id,materials,cards,protectedIds:contractProtection(),effectiveAt:state.contractsAt,now:store.clock()});
    q('#tl-contract-quote').textContent=quote.points+'점 / 필요 '+quote.cost+'점 · 새 만료 '+dateTime(quote.expires)+
      (quote.points>quote.cost?' · 초과 '+(quote.points-quote.cost)+'점':'')+' · 카드 '+materials.length+'장 소모';
    action.disabled=quote.points<quote.cost;
    if (!action.disabled) contractRequest={id,materials,request:crypto.randomUUID()};
  } catch (error) {
    q('#tl-contract-quote').textContent=materials.length?error.message:'필요 점수 '+CONTRACT_COST[cards.get(id)?.tier];
  }
}
async function refreshWorkshop(progressOnly=false) {
  const uid=store.uid, seq=state.trainingGameSeq,request=++workshopRequest;
  const loaded=progressOnly===true && workshop && store.trainingProgress ? await store.trainingProgress(workshop) : await store.loadWorkshop();
  if (request!==workshopRequest || uid!==store.uid || uid!==workshopUid) return;
  workshop=loaded;
  trainingSeq=seq;
  draw();
}
const trainableSkills=card=>card?.attributes?Object.keys(card.attributes).filter(key=>card.attributes[key]<20 && (card.increases?.[key]||0)<3):[];
function describeTraining(id,skill){
  const card=cards.get(id);
  const discount=state.trainingCoachesDisabled?0:discountFor(workshop.coaches,card.position);
  const duration=state.matchTraining?trainingTarget(workshop.players[id],skill,discount)+'경기':14*(100-discount)/100+'일';
  return dataset.ratingLabelsKo[skill]+' +1까지 '+(state.matchTraining?'공식 경기 ':'')+duration;
}
async function openLineupTraining(id){
  const uid=store.uid;
  const card=cards.get(id);
  if(!card || !state.club?.owned.includes(id))return;
  const title=escape(card.nameKo)+' · '+escape(seasonLabel(cardSeason(card)));
  openDialog(title,'<div id="tl-lineup-training-body" class="tl-quiet" role="status">훈련 정보를 확인하는 중입니다.</div>');
  const body=q('#tl-lineup-training-body');
  try{
    if(!workshop || trainingSeq!==state.trainingGameSeq)await refreshWorkshop(!!workshop);
    if(needsCardDetails([id]))await loadCardDetails([id]);
    if(!body.isConnected || q('#tl-overlay').hidden || uid!==store.uid)return;
    if(!state.club.owned.includes(id))throw Error('현재 보유한 선수를 선택해 주세요.');
    const session=workshop.players[id];
    if(session?.started){
      const status=trainingStatus(session,id);
      const subtitle=session.matchTarget?status.played+' / '+status.target+'경기':dateTime(status.end)+' 수령 가능';
      body.innerHTML='<p>'+escape(dataset.ratingLabelsKo[session.skill])+' +1 · '+subtitle+'</p>'+
        '<button type="button" class="tl-btn tl-primary" data-id="'+escape(id)+'" data-action="'+
        (status.ready?'claim-training">향상 받기':'cancel-training">훈련 취소')+'</button>';
      return;
    }
    const skills=trainableSkills(ownCard(id));
    if(!workshop.slots.includes('') || !skills.length){
      body.textContent=skills.length?'훈련 자리가 모두 사용 중입니다.':'성장할 수 있는 능력치가 없습니다.';
      return;
    }
    body.innerHTML='<form id="tl-lineup-training-form" data-id="'+escape(id)+'" class="tl-training-form">'+
      '<label class="tl-select">집중 능력 <select name="skill" id="tl-lineup-training-skill">'+skills.map(key=>
        '<option value="'+key+'">'+escape(dataset.ratingLabelsKo[key])+'</option>').join('')+'</select></label>'+
      '<p id="tl-lineup-training-target" class="tl-quiet">'+escape(describeTraining(id,skills[0]))+'</p>'+
      '<button type="submit" class="tl-btn tl-primary">훈련 시작</button></form>';
  }catch(error){
    if(body.isConnected && !q('#tl-overlay').hidden)body.textContent=error.message || '훈련 정보를 불러오지 못했습니다.';
  }
}
function renderWorkshop() {
  const content=q('#tl-training-content');
  if (!workshop) {
    content.innerHTML='<p class="tl-quiet">훈련 정보를 불러오는 중입니다.</p>';
    return;
  }
  const {slots:active,players}=workshop;
  const available=state.club.owned.map(ownCard).filter(card=>card && !active.includes(card.id))
    .sort((a,b)=>a.nameKo.localeCompare(b.nameKo,'ko'));
  const selected=available.find(card=>card.id===trainingPlayer)||available[0];
  trainingPlayer=selected?.id||'';
  const trainable=trainableSkills(selected);
  trainingSkill=trainable.includes(trainingSkill)?trainingSkill:(trainable[0]||'');
  const sessions=active.filter(Boolean).map(id=>{
    const player=players[id], card=cards.get(id);
    if (!player?.started || !card) return '';
    return '<div class="tl-training-session"><div><strong>'+escape(card.nameKo)+'</strong><div class="tl-quiet" data-training-progress>'+
      escape(dataset.ratingLabelsKo[player.skill])+'</div></div><progress data-progress="'+id+'" max="100" value="0"></progress>'+
      '<div class="tl-chips"><button type="button" class="tl-btn" data-action="claim-training" data-id="'+id+'">향상 받기</button>'+
      '<button type="button" class="tl-btn" data-action="cancel-training" data-id="'+id+'">훈련 취소</button></div></div>';
  });
  content.innerHTML='<div class="tl-training-list">'+sessions.join('')+'</div><form id="tl-training-form" class="tl-training-form">'+
    '<label class="tl-select">선수 <select id="tl-training-player">'+available.map(card=>'<option value="'+card.id+'">'+escape(card.nameKo)+'</option>').join('')+
    '</select></label><label class="tl-select">집중 능력 <select id="tl-training-skill">'+trainable.map(key=>'<option value="'+key+'">'+dataset.ratingLabelsKo[key]+'</option>').join('')+
    '</select></label><button type="submit" class="tl-btn tl-primary"'+(!active.includes('')||!trainable.length?' disabled':'')+'>훈련 시작</button></form>'+
    (selected?'<p id="tl-training-target" class="tl-quiet"></p>':'');
  q('#tl-training-player').value=trainingPlayer;
  q('#tl-training-skill').value=trainingSkill;
  renderTrainingTarget();
  updateTrainingProgress();
}
function renderTrainingTarget(){
  const card=cards.get(trainingPlayer), line=q('#tl-training-target');
  if(!card || !line || !trainingSkill) return;
  line.textContent=describeTraining(trainingPlayer,trainingSkill);
}
function trainingStatus(entry,id,now=store.clock()){
  if(entry.matchTarget) return matchTrainingStatus(entry,workshop.games?.[id]||[],now);
  const end=trainingEnds(entry);
  return {end,ready:now>=end};
}
function updateTrainingProgress() {
  if (state.page!=='training' || !workshop) return;
  const now=store.clock();
  for (const progress of qa('[data-progress]')) {
    const entry=workshop.players[progress.dataset.progress];
    const status=trainingStatus(entry,progress.dataset.progress,now), begin=entry.started.toMillis();
    progress.value=entry.matchTarget ? 100*status.played/status.target : Math.min(100,Math.max(0,(now-begin)*100/(status.end-begin)));
    progress.setAttribute('aria-label',Math.floor(progress.value)+'% 완료');
    const caption=entry.matchTarget ? status.played+' / '+status.target+'경기 · '+(status.ready?'향상 수령 가능':(status.target-status.played)+'경기 남음') :
      dateTime(status.end)+'부터 수령';
    const note=progress.previousElementSibling.querySelector('[data-training-progress]');
    const message=dataset.ratingLabelsKo[entry.skill]+' +1 · '+caption;
    if(note.textContent!==message) note.textContent=message;
    const [claim,cancel]=progress.nextElementSibling.children;
    claim.hidden=!status.ready;
    cancel.hidden=status.ready;
    claim.disabled=cancel.disabled=state.busy;
  }
}
function renderDailyQuiz(unopened) {
  const day=quizDay(store.quizClock());
  const earned=new Set(state.club.quizEarned || []);
  const solved=QUIZ_TOPICS.filter((_,index)=>earned.has(quizRewardId(day,index))).length;
  q('#tl-quest-progress').textContent=solved+' / '+QUIZ_TOPICS.length+' 정답 · 퀴즈 팩 '+unopened+'개';
  q('#tl-quest-questions').innerHTML=QUIZ_TOPICS.map(({name},index)=>{
    const id=quizRewardId(day,index), correct=earned.has(id);
    const [question,choices,answer]=quizQuestion(day,index);
    return '<section class="tl-panel tl-quest-card"><div class="tl-split"><h3>'+escape(name)+'</h3>'+
      (correct?'<span class="tl-pill">정답 · 보상 획득</span>':'')+'</div><p>'+escape(question)+'</p>'+
      (correct?'<p class="tl-quiet">정답 '+escape(choices[answer])+'</p>':'<div class="tl-quest-choices">'+choices.map((choice,i)=>
        '<button type="button" class="tl-btn" data-action="answer-quiz" data-id="'+index+'" data-index="'+i+'" data-day="'+day+'">'+escape(choice)+'</button>').join('')+'</div>')+
      (quizFeedback.has(id)?'<p class="tl-status" role="status">'+escape(quizFeedback.get(id))+'</p>':'')+'</section>';
  }).join('');
}
function openingSchedule(season) {
  return dateTime(season.openingDrawAt)+' 대진 추첨 · '+qTime.format(season.firstKickoff)+' 개막전';
}
let selectedPackSource='',options=revealOptions();
const optionKey=()=> 'tl-pack-options:'+state.dataScope+':'+browserClub;
function loadPackOptions(){
  selectedPackSource='';
  try{options=revealOptions(JSON.parse(localStorage.getItem(optionKey())));}catch{options=revealOptions();}
}
function packControls(){
  const chosen=['B','C'].filter(k=>options[k]).join('·');
  const box=q('#tl-pack-options');
  box.innerHTML=['fast','B','C'].map(k=>'<label><input type="checkbox" data-pack-pref="'+k+'" '+
    (options[k]?'checked ':'')+(openingPack?'disabled':'')+'>'+ (k==='fast'?'일반 공개 효과 끄기 · S 효과 유지':k+' 자동 판매 · '+SALE_PRICE[k]+'P')+'</label>').join('')+
    (chosen?'<small>이번에 새로 얻는 '+chosen+' 카드만 판매합니다. 판매 후 복구할 수 없습니다.</small>':'');
}
root.addEventListener('change',event=>{
  const key=event.target.dataset.packPref;
  if(!['fast','B','C'].includes(key)||openingPack)return;
  options={...options,[key]:event.target.checked};
  try{localStorage.setItem(optionKey(),JSON.stringify(options));}catch{}
  packControls();
});
function drawPackSummary(pack){
  const target=q('#tl-pack-summary');
  target.hidden=!pack||!!q('#tl-pack-result .tl-pack-back');
  if(target.hidden)return;
  const ss=pack.cards.filter(id=>cards.get(id)?.tier==='SS').length;
  const s=pack.cards.filter(id=>cards.get(id)?.tier==='S').length;
  const sale=pack.sale;
  const labels=[ss?'💎 SS '+ss+'장':'',s?'★ S '+s+'장':'',pack.fresh?'신규 '+pack.fresh.filter(Boolean).length+'장':'',
    pack.duplicates?'중복 '+pack.duplicates+'장':''];
  if(sale)labels.push('판매 '+sale.processed+'/'+sale.keys.length+'장 · +'+sale.awarded+'P',
    sale.status==='pending'?'판매 결과 확인 중':sale.status!=='complete'?'남은 판매 보류':'');
  target.textContent=labels.filter(Boolean).join(' · ')||'개봉 결과';
  qa('#tl-pack-result .tl-pack-slot').forEach((slot,i)=>{
    const badge=slot.querySelector('.tl-pack-outcome');
    if(badge)badge.textContent=saleLabel(pack,i);
  });
}
async function sellOpenedPack(pack,prefs){
  const blocked=economyView.protections();
  for(const key of Object.keys(state.club.faListings||{}))blocked.set(key,true);
  const keys=saleCandidates(pack,prefs,cards,blocked);
  if(!keys.length)return;
  const id=crypto.randomUUID();
  const sale=pack.sale={id,keys,processed:0,awarded:0,status:'pending'};
  try{
    if(!state.economy||state.economy.request?.status==='pending')throw Error('busy');
    const result=await store.economyAction({kind:'sell',keys,packSale:{uid:store.uid,id,version:pack.version}});
    if(!store.online)Object.assign(sale,result);
    else updatePackSale(pack,state.economy?.request);
  }catch{
    if(sale.status==='pending')sale.status='held';
  }
}

let queue=[],bulkRun,paused=false;
function bulkKey(){return 'tl:bulk:v1:'+browserClub;}
function recallBulk(){
  try{return JSON.parse(localStorage.getItem(bulkKey())||'null');}catch{return null;}
}
function saveBulk(run){
  try{localStorage.setItem(bulkKey(),JSON.stringify(run));}catch{}
}
function showProgress(){
  const el=q('#tl-pack-actions .tl-bulk-progress');
  if(!bulkRun||!el)return;
  const done=bulkRun.total-totalPacks(bulkRun.jobs);
  el.querySelector('span').style.width=(100*done/bulkRun.total)+'%';
  el.querySelector('strong').textContent=done+' / '+bulkRun.total+'팩 완료';
  el.querySelector('button').disabled=paused;
  el.querySelector('button').textContent=paused?'저장 후 멈춤':'일시정지';
}
function bulkMenu(menu,packs,earned,choices,locked){
  if(bulkRun){
    menu.innerHTML='<div class="tl-all tl-bulk-progress"><strong aria-live="polite"></strong><div class="tl-bulk-track"><span></span></div><button type="button" class="tl-btn" data-action="bulk-open">일시정지</button></div>';
    showProgress();
    return;
  }
  queue=packQueue(state.club,packs,earned,state.gifts);
  const saved=recallBulk();
  const pending=saved?.jobs?.length;
  const n=totalPacks(queue);
  const left=pending?totalPacks(saved.jobs):0;
  const count=pending?saved.total:n;
  const percent=count?Math.floor(100*(count-left)/count):0;
  const excluded=choices.reduce((n,g)=>n+g.remaining,0);
  menu.insertAdjacentHTML('beforeend','<div class="tl-all">'+
    (pending?'<progress max="100" value="'+percent+'"></progress><small>'+ (count-left)+' / '+count+'팩 처리 · '+left+'팩 남음</small>':'')+
    '<button class="tl-btn tl-primary" type="button" data-action="bulk-open" data-excluded="'+excluded+'" '+
    (locked||(!n&&!pending)?'disabled':'')+'>'+
    (pending?'남은 '+left+'팩 이어 열기':'모두 개봉 ('+n+'팩)')+'</button>'+
    (saved?.ids?.length?'<button class="tl-btn" data-action="bulk-result">최근 개봉 결과</button>':'')+
    (pending?'<button class="tl-btn" data-action="bulk-stop">일괄 개봉 종료</button>':'')+'</div>');
}
async function bulkResult(run){
  if(!run?.ids?.length)return;
  const scope=browserClub;
  await loadCardSummaries(run.ids).catch(()=>{});
  if(scope!==browserClub)return;
  const tiers=['SS','S','A','B','C'];
  const tier=id=>cards.get(id)?.tier||cards.get(id)?.extraTier;
  const groups=tiers.map(t=>[t,run.ids.filter(k=>tier(k)===t)]);
  const box=document.createElement('dialog');
  box.className='tl-bulk-result';
  const amounts=groups.map(([t,list])=>'<span data-tier="'+t+'">'+t+' '+list.length+'장</span>').join('');
  box.innerHTML='<form method="dialog"><button class="tl-btn">닫기</button></form><h2>'+run.ids.length/3+'팩 개봉 결과</h2>'+
    '<p class="tl-counts">'+amounts+'</p><p>신규 보유 '+run.kept.length+'장 · 중복 '+run.duplicates+'장 · 추가 교환권 '+run.bonus+'장</p>'+
    '<p>자동판매 '+run.sold+'장 · +'+run.points+'P</p>'+
    (run.skipped?'<p>이미 처리됐거나 확인이 필요한 '+run.skipped+'팩은 합계에서 제외했습니다.</p>':'')+
    (run.held?'<p>자동판매가 확인되지 않은 카드는 선수단과 거래 내역을 확인하세요.</p>':'')+
    '<div class="tl-highlights">'+groups.slice(0,2).map(([t,list])=>list.length?'<section data-tier="'+t+'"><strong>✦ '+t+' · '+list.length+'장</strong><p>'+list.map(id=>escape(cards.get(id)?.nameKo||id)).join(' · ')+'</p></section>':'').join('')+'</div>'+
    '<details><summary>획득 선수 보기</summary><div class="tl-bulk-list"></div></details>';
  const ids=tiers.flatMap(t=>run.kept.filter(k=>tier(k)===t));
  let page=0;
  const list=box.querySelector('.tl-bulk-list');
  const draw=()=>{list.innerHTML=ids.slice(page*30,page*30+30).map(id=>'<button class="tl-btn" data-player="'+escape(id)+'">'+escape(cards.get(id)?.nameKo||id)+' · '+tier(id)+'</button>').join('')+
    (page?'<button class="tl-btn" data-step="-1">이전</button>':'')+
    (ids.length>(page+1)*30?'<button class="tl-btn" data-step="1">다음</button>':'');};
  list.onclick=e=>{
    const {player,step}=e.target.dataset;
    if(step){page+=Number(step);draw();}
    if(player&&scope===browserClub){box.close();if(!squad.selecting)void renderRosterPlayer(player);}
  };
  draw();document.body.append(box);box.onclose=()=>box.remove();box.showModal();
}
async function openEverything(excluded){
  if(bulkRun){paused=true;showProgress();return;}
  if(openingPack||state.busy||state.packsPaused)return;
  const scope=browserClub,old=recallBulk(),n=totalPacks(queue);
  const run=old?.jobs?.length?old:{jobs:queue.slice(),total:n,prefs:{...options},ids:[],kept:[],duplicates:0,sold:0,points:0,bonus:0,skipped:0};
  if(!run.jobs.length)return;
  const count=totalPacks(run.jobs);
  if(!confirm(count+'팩 · 카드 '+(count*3)+'장을 개봉합니다. 선택팩 '+excluded+'개와 포지션 교환은 남겨 둡니다.\n자동판매 · '+(['B','C'].filter(t=>run.prefs[t]).join(' / ')||'꺼짐')+'\n계속할까요?'))return;
  const available=new Set(queue.map(jobKey)),cursor={};
  paused=false;bulkRun=openingPack=run;state.pack=undefined;packOpenError='';
  saveBulk(run);renderPacks();
  try{
    while(run.jobs.length&&!paused&&openingPack===run&&browserClub===scope){
      if(state.packsPaused)throw Error('개봉 중지 중입니다.');
      const job=run.jobs[0];
      if(!available.has(jobKey(job))){
        run.skipped+=job.n;run.jobs.shift();saveBulk(run);continue;
      }
      const opts={...run.prefs,blocked:new Set([...economyView.protections().keys(),...Object.keys(state.club.faListings||{})])};
      const pack=job.gift?await store.openGift(job.id,job.index,job.n,opts,cursor):await store.openPack(job.id,opts);
      if(openingPack!==run||browserClub!==scope)return;
      if(pack.alreadyRedeemed)run.skipped+=job.n;
      if(!pack.alreadyRedeemed&&!pack.sale&&(opts.B||opts.C)&&pack.cards.some((id,i)=>{
        const c=cards.get(id),tier=c?.tier||c?.extraTier;
        return pack.fresh?.[i]!==false&&(!tier||opts[tier]===true);
      })){
        await loadCardSummaries(pack.cards).catch(()=>{});
        if(openingPack!==run||browserClub!==scope)return;
        if(!needsCardSummaries(pack.cards))await sellOpenedPack(pack,opts);
        else run.held=true;
      }
      if(openingPack!==run||browserClub!==scope)return;
      if(pack.sale&&pack.sale.status!=='complete')run.held=true;
      addPack(run,pack);
      run.jobs.shift();saveBulk(run);
      showProgress();
      if(!store.online)await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(openingPack===run)packOpenError=run.jobs.length?'일시정지했습니다.':run.skipped?'일부 팩은 이미 처리됐거나 보관함 확인이 필요합니다.':'모두 개봉했습니다.';
  }catch(error){
    if(openingPack===run)packOpenError=(error.code==='resource-exhausted'?'서버 요청 한도에 도달했습니다.':error.message)+' 남은 팩은 이어 열 수 있습니다.';
  }finally{
    if(openingPack===run){
      openingPack=bulkRun=undefined;
      if(state.page==='packs'){renderPacks();if(!run.jobs.length)void bulkResult(run);}
    }
  }
}

function packSources(packs,earned,first){
  const groups=[['첫 로그인',first.map(p=>p.id)],['경기 보상',earned.matches],['퀴즈 보상',earned.quizzes],['시즌 지원',earned.support]];
  const sources=groups.filter(([,ids])=>ids.length).map(([label,ids])=>({key:label,label,id:ids[0],count:ids.length,action:'open-pack'}));
  for(const gift of state.gifts||[])if(!gift.picks)sources.push({key:'gift-'+gift.id,label:(gift.pending?'이어서 · ':'')+'선물 '+(gift.at?.toMillis?dateTime(gift.at.toMillis()):gift.id.slice(-5)),id:gift.id,count:gift.remaining,action:'open-gift',index:gift.opened,resume:gift.pending,batch:gift.batch,bulk:!gift.stockVersion && gift.remaining>=5});
  const other=new Map();
  for(const p of packs.filter(p=>!p.firstLogin && !p.position)){
    const label=p.label||'보유 팩';
    if(!other.has(label))other.set(label,{key:label,label,id:p.id,count:0,action:'open-pack'});
    other.get(label).count++;
  }
  return [...sources,...other.values()];
}
const yearNames={renew:'노예계약권',reset:'강화 실패 초기화권',lotto:'연말 복권'};
function renderYearGifts(){
  const el=q('#tl-year-gifts'),g=state.economy?.wallet?.year26;
  el.hidden=!g||!(g.renew||g.reset||g.lotto.length);
  if(el.hidden)return;
  el.innerHTML='<small>GOODBYE 2026　✦　HELLO 2027</small><h2>연말 선물함</h2>'+
    Object.entries(yearNames).map(([kind,title])=>{
      const count=kind==='lotto'?g.lotto.length:g[kind];
      const hint={renew:'무료 30경기 연장 · 유료 횟수 유지',reset:'누적 실패만 0회로 초기화',lotto:'한 장당 10~1,000P'}[kind];
      return '<div><span><b>'+title+' · '+count+'장</b><small>'+hint+'</small></span>'+
        '<button type="button" class="tl-btn" data-action="year-open" data-kind="'+kind+'" data-count="'+count+'" '+
        (!count||openingPack?'disabled':'')+'>'+(count?(kind==='lotto'?'긁기':'선수 선택'):'사용 완료')+'</button></div>';
    }).join('')+'<details><summary>복권 당첨 확률</summary><p>10~99P · 60%<br>100~199P · 25%<br>200~399P · 10%<br>400~799P · 4%<br>800~1,000P · 1%</p></details>';
}
async function yearOpen(kind,count){
  const uid=store.uid;
  if(openingPack||!count)return;
  if(kind==='lotto'){
    const prize=await store.yearGift(kind,'',count);
    if(uid===store.uid)openDialog('연말 복권','<div class="tl-year-win"><small>당첨금이 적립됐습니다</small><h2>+'+
      prize.toLocaleString()+'P</h2>'+(count>1?'<button type="button" class="tl-btn tl-primary" data-action="year-open" data-kind="lotto" data-count="'+(count-1)+'">한 장 더 긁기 · '+(count-1)+'장 남음</button>':'마지막 복권까지 모두 사용했습니다.')+'</div>');
    return;
  }
  const list=state.club.owned.filter(key=>!state.club.faListings?.[key]&&progress(key).remaining>0&&
    (kind==='renew'||progress(key).failures>0));
  await loadCardSummaries(list);
  if(uid!==store.uid||state.page!=='packs')return;
  const starters=new Set(state.club.lineupHead?.ids||[]);
  const score=k=>kind==='renew'?progress(k).remaining:-progress(k).failures;
  list.sort((a,b)=>Number(starters.has(b))-Number(starters.has(a))||score(a)-score(b));
  openDialog(yearNames[kind]+' · '+count+'장','<p>'+(kind==='renew'?'계약 기간만 30경기 늘어납니다.':'강화 단계는 유지하고 누적 실패만 없앱니다.')+
    ' 이적시장에 등록한 선수는 제외됩니다.</p>'+(list.length?
    '<input type="search" class="tl-year-search" aria-label="선수 이름 검색" placeholder="선수 이름 검색"><div class="tl-year-list"></div>':
    '<p>현재 사용할 수 있는 선수가 없습니다.</p>'));
  if(!list.length)return;
  const input=q('.tl-year-search'),out=q('.tl-year-list');
  input.oninput=()=>{
    out.innerHTML=list.filter(k=>cards.get(k)?.nameKo?.includes(input.value.trim())).map(k=>{
      const p=progress(k),c=cards.get(k);
      return '<button type="button" class="tl-btn" data-action="year-use" data-kind="'+kind+'" data-count="'+count+'" data-id="'+escape(k)+'">'+
        (starters.has(k)?'★ ':'')+escape(c.nameKo)+' · '+escape(seasonLabel(cardSeason(c)))+'<br>'+escape(c.tier)+' · '+p.level+'강 · '+
        (kind==='renew'?p.remaining+' → '+(p.remaining+30)+'경기':'실패 '+p.failures+' → 0회')+'</button>';
    }).join('')||'<p>검색 결과가 없습니다.</p>';
  };
  input.oninput();
}
function choiceTitle(gift){
  if(gift.kind==='yearSS')return '연말 SS 선택팩 '+gift.number+'호';
  return gift.kind==='korea'?'한국인 선수 선택팩 '+gift.number+'호':'크리스마스 S 확정팩';
}
function renderPacks() {
  if(bulkRun && state.packTab==='inventory' && !state.packsPaused &&
     !q('#tl-pack-inventory-view').hidden && q('#tl-pack-actions .tl-bulk-progress')){
    showProgress();
    return;
  }
  const status=state.economy?.packStatus || (state.economy?.request?.kind==='pack' && state.economy.request.status==='pending'?'구매 확인 중':'');
  const purchase=q('[data-action=money-pack]');
  purchase.disabled=!!state.economy?.purchasing;
  purchase.textContent=purchase.disabled?'구매 확인 중':'포인트로 구매 · 40P';
  q('#tl-point-status').hidden=!status;
  q('#tl-point-status').textContent=status;
  const now=store.clock();
  const count=state.season && !state.rewardsFrom ? standings(state.season,state.results,now).find(team=>team.id===store.uid)?.p || 0 : 0;
  const welcome=welcomeOptions(state.club,state.firstLoginPackIds||[]);
  const packs=packOptions(state.club,state.season,count,state.expansionPack,state.rewardsFrom,state.signupPacks!==false,welcome.firstIds);
  const ticket=ticketInfo(state.club,state.season);
  q('#tl-ticket-meter').innerHTML='<div><strong>교환권 '+(ticket.total<4?ticket.total+'/4':ticket.total)+'장</strong><span>4장으로 포지션 팩 1개 · '+ticket.exchanges+'회 가능</span></div>'+
    '<progress max="10" value="'+ticket.opened+'"></progress><div>일반팩 '+ticket.opened+'/10개 · '+(10-ticket.opened)+'개 더 열면 교환권 +1</div>'+
    (ticket.available.length?'<small>이번 시즌 남은 교환　'+ticket.available.map((n,i)=>['GK','DF','MF','FW'][i]+' '+n).join(' · ')+'</small>':'')+
    (welcome.selecting?'<p>첫 로그인 마지막 팩 · 일반 4팩 개봉 후 원하는 포지션 3장 선택</p>':'');
  const rankedCount=packs.filter(p=>isRankedPack(p.id)).length;
  const firstLoginPacks=packs.filter(pack=>pack.firstLogin);
  const latest=packs.findLast(pack=>pack.id.startsWith('shop-'));
  const openPurchase=q('[data-action=open-purchase]');
  openPurchase.hidden=!latest || !!state.club.pendingPack;
  openPurchase.dataset.id=latest?.id||'';
  const earned=unopenedRewards(state.club,state.season,state.results,now,store.uid,state.rewardsFrom);
  const amount=(state.gifts||[]).reduce((sum,gift)=>sum+gift.remaining,0);
  const gift=state.gifts?.find(item=>!item.picks);
  const choices=(state.gifts||[]).filter(item=>item.picks&&item.remaining>0)
    .sort((a,b)=>Number(b.kind==='yearSS')-Number(a.kind==='yearSS'));
  renderYearGifts();
  const selector=q('#tl-choice-job');
  const special=choices.find(item=>item.id===selector.value)||choices[0];
  selector.hidden=choices.length<2;
  selector.replaceChildren(...choices.map(item=>new Option(choiceTitle(item),item.id,false,item===special)));
  selector.onchange=renderPacks;
  if(special){
    q('#tl-xmas p').textContent=(special.kind==='yearSS'?'SS등급':special.kind==='korea'?'한국인':'S등급')+' 선수 3명 중 1명을 직접 영입하세요.';
    q('#tl-xmas small').textContent=special.kind==='yearSS'?'✦　YEAR END · SS　✦':special.kind==='korea'?'대한민국 · 남은 한국인 선택팩 '+choices.filter(g=>g.kind==='korea').length+'개':'✦　CHRISTMAS 2026　✦';
    q('#tl-xmas h2').textContent=choiceTitle(special);
  }
  q('#tl-xmas').hidden=!special;
  q('#tl-inventory').textContent=(firstLoginPacks.length?'첫 로그인 보상 '+firstLoginPacks.length+'개 · ':'')+
    '일반 팩 '+packs.filter(pack=>!pack.position && !pack.firstLogin && !isRankedPack(pack.id)).length+'개 · 선물 팩 '+amount+'개'+
    (rankedCount?' · 시즌 보상 '+rankedCount+'개':'')+
    (state.rewardsFrom?' · 경기 보상 '+earned.matches.length+'개 · 퀴즈 보상 '+earned.quizzes.length+'개':'')+
    (earned.support.length?' · 구단 지원 '+earned.support.length+'개':'')+' · 교환권 '+state.club.tickets+'장';
  const quests=!!state.rewardsFrom && state.packTab==='quests';
  q('#tl-pack-maintenance').hidden=!state.packsPaused;
  q('.tl-shop-banner').hidden=!!state.packsPaused;
  q('#tl-pack-tabs').hidden=!state.rewardsFrom;
  q('[data-action=pack-inventory]').setAttribute('aria-pressed',String(!quests));
  q('[data-action=pack-quests]').setAttribute('aria-pressed',String(quests));
  q('#tl-pack-inventory-view').hidden=quests || !!state.packsPaused;
  q('#tl-pack-quest-view').hidden=!quests;
  if (quests) { renderDailyQuiz(earned.quizzes.length); return; }
  const last = state.pack;
  q('#tl-pack-art').hidden=!!last;
  q('#tl-pack-result').hidden=!last;
  if (shownPack!==last) {
    shownPack=last;
    clearTimeout(revealTimer);
    q('#tl-pack-result').innerHTML=last ? last.cards.map(()=>'<div class="tl-pack-slot"><span class="tl-pack-back" aria-hidden="true">터치라인</span></div>').join(''):'';
    q('#tl-pack-credits').innerHTML='';
    if(last){
      const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
      revealPackCards(reduce||last.resume||last.fast,last.fast&&!reduce&&!last.resume);
    }
  }
  packControls();
  drawPackSummary(last);
  const sources=packSources(packs,earned,firstLoginPacks);
  const pending=state.club.pendingPack?{key:'pending',id:state.club.pendingReward||state.club.pendingPack,label:'미완료 팩',action:'open-pack',resume:true}:null;
  if(pending)sources.splice(0,sources.length,pending,...sources.filter(s=>s.action==='open-gift'));
  const chosen=sources.find(s=>s.key===selectedPackSource)||pending||sources.find(s=>s.resume)||sources[0];
  const menu=q('#tl-pack-actions');
  const choice=sources.length?'<label class="tl-select">팩 선택 <select id="tl-pack-source">'+sources.map(s=>
    '<option value="'+escape(s.key)+'"'+(s===chosen?' selected':'')+'>'+escape(s.label)+' · '+s.count+'개</option>').join('')+'</select></label>':'';
  const preparing=chosen && earnedStockWaiting(state.club,chosen.id);
  const open=chosen?'<button type="button" class="tl-btn tl-primary" data-action="'+chosen.action+'" data-id="'+escape(chosen.id)+
    '" data-waiting="'+!!preparing+'" data-index="'+(chosen.index??0)+'" data-resume="'+!!chosen.resume+'">'+(preparing?'보상 팩 준비 중':chosen.resume?(chosen.batch===5?'5개 이어 열기':'같은 팩 이어 열기'):'팩 1개 열기')+'</button>':'';
  const bulk=chosen?.bulk && !chosen.resume?'<button class="tl-btn tl-primary" data-action="open-gift" data-count="5" data-index="'+chosen.index+'" data-id="'+escape(chosen.id)+'">선물 5개 열기</button>':'';
  menu.innerHTML=choice+open+bulk+(!pending?packs.filter(p=>p.position).map(p=>'<button type="button" class="tl-btn" data-action="open-pack" data-id="'+escape(p.id)+'">'+POSITION_NAMES[p.position]+' 팩 교환</button>').join(''):'');
  if(unshownPack&&!openingPack)menu.insertAdjacentHTML('beforeend','<button class="tl-btn" data-action="pack-redraw">지급된 카드 다시 보기</button>');
  if(!pending && !openingPack && store.lastGiftBatch?.() && !last)
    menu.insertAdjacentHTML('beforeend','<button class="tl-btn" data-action="gift-recap">최근 선물 5개 결과 보기</button>');
  if(welcome.active&&!pending){
    menu.insertAdjacentHTML('afterbegin','<div class="tl-pick-pack"><strong>첫 로그인 5번째 팩 · 무료 포지션 선택</strong>'+
      CHOICES.map(id=>'<button type="button" class="tl-btn" data-action="open-pack" data-id="'+id+'">'+POSITION_NAMES[id.split('-').at(-1)]+'</button>').join('')+'</div>');
  }
  q('#tl-pack-source')?.addEventListener('change',e=>{selectedPackSource=e.target.value;renderPacks();});
  const revealing=!!q('#tl-pack-result .tl-pack-back');
  q('[data-action=xmas-open]').disabled=!!openingPack||revealing;
  const selling=(options.B||options.C)&&state.economy?.request?.status==='pending';
  bulkMenu(menu,packs,earned,choices,selling||revealing||!!openingPack||state.packsPaused);
  q('[data-action=skip-pack]').hidden=!revealing;
  qa('[data-action=open-pack],[data-action=open-gift],[data-action=open-purchase]').forEach(button=>{ button.disabled=selling || revealing || !!openingPack || button.dataset.waiting==='true'; });
  q('#tl-pack-status').textContent=openingPack?'카드팩을 여는 중입니다.':selling?'거래 완료 후 자동 판매를 이용할 수 있습니다.':preparing?'보상은 보관 중입니다. 팩 재고가 준비되면 열 수 있습니다.':packOpenError || (last ? revealing?'선수 카드를 공개하는 중입니다.':
    last.alreadyRedeemed?'이미 지급된 카드팩입니다.':'신규 획득 '+(last.cards.length-last.duplicates)+'명 · 교환권 '+last.duplicates+'장'+(last.bonus?' · 일반팩 10개 보너스 +1장':'') :
    special?'선택팩은 위에서 확인하세요.':gift?'관리자가 보낸 미개봉 카드팩입니다.':welcome.active?'다섯 번째 팩의 포지션을 골라 주세요.':packs.length || sources.length || state.club.pendingPack?'':'받을 수 있는 팩이 없습니다.');
}
async function openInventoryPack(action,id,index,resume,count=1) {
  if(openingPack || state.busy)return;
  const attempt={prefs:{...options}};
  openingPack=attempt;
  packOpenError='';
  const gift=action==='open-gift';
  renderPacks();
  try {
    const opts={...attempt.prefs,blocked:new Set([...economyView.protections().keys(),...Object.keys(state.club.faListings||{})])};
    const pack=await (gift?store.openGift(id,Number(index),count,opts):store.openPack(id,opts));
    await loadCardSummaries(pack.cards).catch(()=>{});
    if(openingPack===attempt) {
      const unloaded=needsCardSummaries(pack.cards)||pack.cards.some(id=>!cards.has(id));
      unshownPack=unloaded?pack:undefined;
      state.pack=unloaded?undefined:{...pack,resume,fast:attempt.prefs.fast};
      if(!unloaded&&!pack.sale&&!pack.alreadyRedeemed&&(attempt.prefs.B||attempt.prefs.C)){
        const result=state.pack;
        const sale=sellOpenedPack(result,attempt.prefs);
        if(state.page==='packs')renderPacks();
        await sale;
      }
      if(unloaded)packOpenError='지급 완료 · 카드 정보를 다시 불러오세요. 자동 판매는 보류했습니다.';
    }
  } catch (error) {
    if(openingPack===attempt){
      if(error.code==='resource-exhausted' || /quota exceeded/i.test(error.message||'')){
        packOpenError='서버 요청이 제한됐습니다. 연결이 회복되면 보관함에서 같은 팩을 확인하세요.';
      }else{
        const label=gift?'선물 '+(Number(index)+1)+'번째 팩':isRankedPack(id)?'시즌 순위 보상':id.startsWith('shop-')?'포인트 구매 팩':'보상 팩';
        packOpenError=label+' · '+(error.code==='permission-denied'?'개봉 상태를 확인하지 못했습니다. 보관함에서 같은 팩을 다시 확인해 주세요.':error.message);
      }
    }
  } finally {
    if(openingPack===attempt){
      openingPack=undefined;
      if(state.page==='packs'){
        renderPacks();
        if(!packOpenError && state.pack && root.hasAttribute('data-phone'))q('#tl-pack-summary').hidden?q('#tl-pack-result').scrollIntoView({block:'start'}):q('#tl-pack-summary').scrollIntoView({block:'start'});
      }
    }
  }
}
function revealPackCards(all=false,burst=false) {
  clearTimeout(revealTimer);
  const pack=shownPack;
  if (!pack) return;
  const slots=qa('#tl-pack-result .tl-pack-slot');
  if (all) slots.forEach(slot=>slot.classList.remove('tl-s-charge','tl-s-burst'));
  const index=slots.findIndex(slot=>slot.querySelector('.tl-pack-back'));
  if (index<0) return;
  const special=!all && ['SS','S'].includes(cards.get(pack.cards[index])?.tier);
  if (special && !slots[index].classList.contains('tl-s-charge')) {
    slots[index].classList.add('tl-s-charge');
    revealTimer=setTimeout(()=>revealPackCards(),150);
    return;
  }
  const next=slots.slice(index,all?undefined:index+1);
  next.forEach((slot,offset)=>{
    const card=ownCard(pack.cards[index+offset]);
    slot.innerHTML=card?cardTile(card,'pack-compare')+'<button type="button" class="tl-btn tl-pack-compare" data-action="pack-attributes" data-id="'+escape(card.id)+'">선수 세부능력</button>':'<p class="tl-empty">선수 정보를 불러오지 못했습니다.</p>';
    if (!all && card) slot.firstElementChild.classList.add('tl-pack-reveal');
    if(pack.fresh)slot.insertAdjacentHTML('beforeend','<strong class="tl-pack-outcome">'+saleLabel(pack,index+offset)+'</strong>');
    if (special || (burst&&['SS','S'].includes(card?.tier))) {
      slot.classList.remove('tl-s-charge');
      slot.classList.add('tl-s-burst');
    }
    watchPortraits(slot);
  });
  if (!all && index+1<slots.length) {
    revealTimer=setTimeout(()=>revealPackCards(),special?620:470);
  } else {
    q('#tl-pack-credits').innerHTML=photoCredits(pack.cards.map(id=>cards.get(id)).filter(Boolean));
    renderPacks();
  }
}
const rankedRewardText=({rankPacks,growthPacks})=>'순위 팩 '+rankPacks+'개'+(growthPacks?' · 성장 격려 '+growthPacks+'개':'');

function renderPlayoffs(season,results,now) {
  const panel = q('#tl-playoffs');
  if (!season?.seeds?.length) {
    panel.innerHTML='<p class="tl-empty tl-quiet">'+(season?.number>=15?'정규시즌 상위 5팀만 진출합니다. ':'')+'정규 시즌의 모든 경기를 정산하면 대진표가 확정됩니다.</p>';
    return;
  }
  const rounds = bracketRounds(playoffField(season),
    Object.fromEntries(Object.entries(results).filter(([,result])=>broadcastStart(result,result)+LIVE_MS<=now)));
  const level = state.bracketLevel || season.playoff;
  const selected = rounds.find(round=>round.level===level) || rounds[0];
  const team = (id,seedFrom)=>id ? '<strong>'+escape(teamName(season,id))+'</strong><small class="tl-quiet">'+
    (season.seeds.indexOf(id)+1)+'번 시드</small>' : '<span class="tl-quiet">'+seedFrom+'</span>';
  const matchCard=(game,round,number)=>{
      const fixture = season.fixtures.find(item=>item.id===game.id);
      const result = results[game.id];
      const phase = fixture && matchState(fixture,result,now);
      const status = game.bye ? '부전승' : fixture ? dateTime(fixture.kickoff)+' · '+gameWord[phase] : '경기 시각 미정';
      const score = phase==='past' ? '<b>'+result.homeGoals+'–'+result.awayGoals+'</b>'+resultBadge(...fixtureOutcome(fixture,result))+
        (result.kicks?'<small class="tl-quiet">'+kicksLabel(result.kicks)+'</small>':'') : '–';
      const action = fixture && ['past','live','pending'].includes(phase) ?
        '<button class="tl-btn" type="button" data-action="watch" data-id="'+fixture.id+'" aria-label="'+
        escape(playoffName[round.level]+' '+(number+1)+'경기 '+(phase==='past'?'다시 보기':phase==='live'?'관전':'상태 보기'))+'">'+
        (phase==='past' ? '다시 보기' : phase==='live' ? '관전' : '상태 보기')+'</button>' : '';
      const from=side=>round===rounds[0]?'미정':playoffName[round.level*2]+' '+(number*2+1+side)+'경기 승자';
      return '<article class="tl-bracket-game" aria-label="'+playoffName[round.level]+' '+(number+1)+'경기"><p class="tl-context">'+status+'</p>'+
        (game.bye ? '<div class="tl-bracket-side">'+team(game.winner)+'</div>' :
          '<div class="tl-bracket-versus"><div class="tl-bracket-side">'+team(game.home,from(0))+'</div><span class="tl-mono tl-bracket-score">'+score+
          '</span><div class="tl-bracket-side">'+team(game.away,from(1))+'</div></div>')+
        (game.winner && !game.bye && phase==='past' ? '<p class="tl-status">'+escape(teamName(season,game.winner))+
          (round.level===2 ? ' 우승' : ' 진출')+'</p>' : '')+action+'</article>';
  };
  const rememberedScroll=panel.querySelector('.tl-tree-scroll')?.scrollLeft||0;
  const placements=rankedPlacements(season,'playoff',state.rankedPacksFrom,now);
  const finalRanks=placements.length?'<section class="tl-panel tl-playoff-rewards"><h3>플레이오프 최종 순위</h3><ol>'+
    placements.map(row=>'<li><strong>'+escape(teamName(season,row.id))+'</strong><small>'+rankedRewardText(row)+'</small></li>').join('')+
    '</ol></section>':'';
  const controls='<div class="tl-panel-head"><h2>플레이오프 대진표</h2><div class="tl-chips">'+
    [['tree','그림 보기'],['list','라운드별 보기']].map(([id,name])=>'<button type="button" class="tl-btn" data-action="bracket-view" data-id="'+
      id+'" aria-pressed="'+(id===bracketView)+'">'+name+'</button>').join('')+'</div></div>'+finalRanks;
  if (bracketView==='list') {
    panel.innerHTML=controls+'<div class="tl-chips tl-bracket-nav">'+rounds.map(round=>
      '<button class="tl-btn" type="button" data-action="bracket-level" data-id="'+round.level+'" aria-pressed="'+
      (round===selected)+'">'+playoffName[round.level]+'</button>').join('')+'</div><div class="tl-bracket">'+
      selected.games.map((game,i)=>matchCard(game,selected,i)).join('')+'</div>';
  } else {
    panel.innerHTML=controls+tournamentTree(rounds,'플레이오프',round=>playoffName[round.level],matchCard);
    panel.querySelector('.tl-tree-scroll').scrollLeft=rememberedScroll;
  }
}
function renderPrizeBanner(){
  const banner=q('#tl-season-prize-banner');
  const latest=state.archivePrizes?.at(-1);
  banner.hidden=!latest;
  if(!latest) return;
  const names=Object.entries(latest.awards).map(([id,types])=>
    (cards.get(id)?.nameKo||'수상 선수')+' '+types.map(type=>AWARD_NAMES[type]).join('·'));
  banner.innerHTML='<div class="tl-split"><div><strong>시즌 '+latest.number+' 보상</strong><p>'+
    escape([...names,...(latest.support?['구단 지원 일반 팩 2개']:[])].join(' · '))+'</p></div>'+
    '<div class="tl-chips">'+(names.length?'<button type="button" class="tl-btn" data-action="season-prizes" data-id="'+escape(latest.sid)+'">개인상 보기</button>':'')+
    (latest.support?'<button type="button" class="tl-btn" data-view="packs">팩 보관함</button>':'')+'</div></div>';
}

function renderArchivedAwards(season){
  const panel=q('#tl-season-awards'), archive=state.archive;
  const awards=season?.prizes?.awards||{};
  const awardRows=Object.entries(awards).flatMap(([club,players])=>Object.entries(players).map(([id,types])=>({club,id,types})));
  panel.hidden=!awardRows.length;
  if(panel.hidden) return;
  const ids=awardRows.map(row=>row.id);
  if(needsCardSummaries(ids)){
    panel.textContent='개인상 선수 자료를 불러오는 중입니다.';
    void loadCardSummaries(ids).then(()=>{if(state.page==='league')renderLeague();},()=>{panel.textContent='선수 자료를 불러오지 못했습니다. 다시 열어 주세요.';});
    return;
  }
  panel.innerHTML='<h3>시즌 개인상</h3>'+awardRows.map(({club,id,types})=>{
    const claimed=archive?.claims?.[id], card=cards.get(id);
    const button=club!==store.uid ? '' : claimed ? '<span class="tl-quiet">'+escape(dataset.ratingLabelsKo[claimed]||claimed)+' +1 수령 완료</span>' :
      state.club.owned.includes(id) ? '<button class="tl-btn" type="button" data-action="award-skill" data-id="'+escape(id)+'">능력치 +1 받기</button>' :
      '<span class="tl-quiet">보유 카드 확인 필요</span>';
    return '<div class="tl-advice-row tl-split"><div><strong>'+escape(card?label(card):'선수')+'</strong><p>'+
      escape(teamName(season,club)+' · '+types.map(type=>AWARD_NAMES[type]).join('·'))+'</p></div>'+button+'</div>';
  }).join('');
}

async function openAwardSkill(id){
  await loadCardDetails([id]);
  await refreshWorkshop();
  const card=ownCard(id), profile=workshop?.players[id];
  if(!card?.attributes || !state.archive?.awards?.[id]) return;
  const choices=Object.keys(card.attributes).filter(key=>card.attributes[key]<20 && (card.increases?.[key]||0)<3 &&
    !(profile?.started && profile.skill===key));
  openDialog(escape(label(card)+' · 개인상 성장'),choices.length?
    '<form id="tl-award-form" data-id="'+escape(id)+'" data-sid="'+escape(state.archive.season.id)+'"><label class="tl-select">올릴 능력치 <select name="skill">'+
    choices.map(key=>'<option value="'+escape(key)+'">'+escape(dataset.ratingLabelsKo[key]+' '+card.attributes[key]+' → '+(card.attributes[key]+1))+'</option>').join('')+
    '</select></label><button class="tl-btn tl-primary" type="submit">선택한 능력치 +1 받기</button></form>' :
    '<p>현재 올릴 수 있는 능력치가 없어요. 해당 선수의 훈련 상태를 확인해 주세요.</p>');
}

function renderPlayerLeaders(season,results,now) {
  const leaders=playerLeaders(season,results,now);
  const ids=Object.values(leaders).flatMap(rows=>rows.map(row=>row.playerId));
  if(needsCardSummaries(ids)){
    for(const selector of ['#tl-goal-leaders','#tl-assist-leaders','#tl-save-leaders'])q(selector).innerHTML='<tr><td colspan="4">선수 자료를 불러오는 중입니다.</td></tr>';
    void loadCardSummaries(ids).then(()=>{if(state.page==='league')renderLeague();},()=>{});
    return;
  }
  for (const [selector,rows,empty] of [
    ['#tl-goal-leaders',leaders.goals,'아직 득점 기록이 없습니다.'],
    ['#tl-assist-leaders',leaders.assists,'아직 도움 기록이 없습니다.'],
    ['#tl-save-leaders',leaders.saves,'아직 선방 기록이 없습니다.'],
  ]) {
    q(selector).innerHTML=rows.length ? rows.map(({rank,clubId,playerId,count})=>{
      const card=cards.get(playerId);
      return '<tr'+(rank===1?' class="tl-leading"':'')+'><td>'+rank+'</td><td><strong>'+escape(card ? label(card) : '선수')+
        '</strong>'+(card?'<small class="tl-quiet">'+escape(seasonLabel(cardSeason(card)))+'</small>':'')+
        '</td><td>'+escape(teamName(season,clubId))+'</td><td>'+count+'</td></tr>';
    }).join('') : '<tr><td colspan="4" class="tl-leader-empty">'+empty+'</td></tr>';
  }
}

function renderLeague() {
  const season=state.archive?.season || state.season;
  const results=state.archive?.results || state.results;
  const now=store.clock();
  const archived=!!state.archive;
  const resumeAt=!archived && season?.resumeAt;
  q('#tl-round-resume').hidden=!resumeAt;
  if(resumeAt)q('#tl-round-resume').textContent='경기 일시 중단 · 다음 라운드 '+dateTime(resumeAt)+' 재개';
  const hasPlayoffs = season?.format>=2;
  const showCup=!!season?.circuit&&state.leagueTab==='cup';
  q('[data-action=cup]').hidden=!season?.circuit;
  q('[data-action=cup]').setAttribute('aria-pressed',String(showCup));
  q('#tl-cup').hidden=!showCup;
  if(showCup){
    const panel=q('#tl-cup'),left=panel.querySelector('.tl-tree-scroll')?.scrollLeft||0;
    panel.innerHTML=cupView(season,store.uid,results,now,id=>escape(teamName(season,id)),dateTime);
    const tree=panel.querySelector('.tl-tree-scroll');
    if(tree)tree.scrollLeft=left;
  }
  const showPlayoffs = hasPlayoffs && state.leagueTab==='playoffs';
  const showLeaders = !!season && state.leagueTab==='leaders';
  const opensAt=archived ? null : nextSeasonOpening(season,results.p2m1);
  const waiting=archived ? [] : season?.waitingTeams || [];
  const currentWinners=seasonTitleWinners(state.season,state.results,now);
  q('#tl-next-season').hidden=!opensAt && !waiting.length;
  q('#tl-next-season-time').hidden=!opensAt;
  q('#tl-next-season-time').textContent=opensAt>now ? '다음 시즌 첫 경기 · '+dateTime(opensAt) : '다음 시즌 첫 경기를 준비 중입니다.';
  q('#tl-waiting-teams').hidden=!waiting.length;
  q('#tl-waiting-names').innerHTML=waiting.map(team=>'<li>'+clubButton(team.id,team.name)+titleBadge(team.id,currentWinners)+'</li>').join('');
  const format=q('#tl-regular-format');
  format.hidden=season?.format!==3;
  if(!format.hidden){
    const perVenue=season.gamesPerVenue ?? HOME_AWAY_LIMIT;
    format.textContent='개막 참가 구단은 상대마다 홈 '+perVenue+'경기·원정 '+perVenue+'경기를 치릅니다.';
  }
  q('#tl-league-tabs').hidden=!season;
  q('#tl-regular').hidden=showCup || showPlayoffs || showLeaders;
  const preview=q('#tl-phone-league-fixture');
  preview.hidden=showCup || archived || showPlayoffs || showLeaders;
  if (root.hasAttribute('data-phone') && !preview.hidden) renderFixture(preview);
  q('#tl-playoffs').hidden=!showPlayoffs;
  q('#tl-player-leaders').hidden=!showLeaders;
  q('[data-action=regular]').setAttribute('aria-pressed',String(!showCup && !showPlayoffs && !showLeaders));
  q('[data-action=playoffs]').hidden=!hasPlayoffs;
  q('[data-action=playoffs]').setAttribute('aria-pressed',String(!!showPlayoffs));
  q('[data-action=leaders]').setAttribute('aria-pressed',String(showLeaders));
  if (showPlayoffs) renderPlayoffs(season,results,now);
  renderPrizeBanner();
  if (showLeaders) { renderArchivedAwards(season); renderPlayerLeaders(season,results,now); }
  q('#tl-league-context').textContent=season ? '시즌 '+season.number+(archived?' · 지난 시즌':'') : '시즌 시작 전';
  const choices=[...(state.season?[{id:state.season.id,number:state.season.number}]:[]),...state.archives];
  const finished=season && seasonFinished(season,results,now);
  q('#tl-season-actions').innerHTML=(choices.length>1 ?
    '<label class="tl-select">시즌 <select id="tl-archive-select">'+choices.map(s=>'<option value="'+s.id+'"'+(season.id===s.id?' selected':'')+'>시즌 '+s.number+'</option>').join('')+'</select></label>':'')+
    (!archived && finished && !store.online?'<button type="button" class="tl-btn tl-primary" data-action="next-season">다음 시즌 시작</button>':'');
  if (!season) {
    q('#tl-table-round').textContent='참가 대기';q('#tl-seed-outlook').textContent='';
    q('#tl-standings').innerHTML='<tr><td colspan="7">'+(store.online?'구단이 두 팀 모이면 시즌이 열립니다.':'시즌 일정을 준비하고 있습니다.')+'</td></tr>';
    q('#tl-schedule').innerHTML='';
    return;
  }
  const rows=standings(season,results,now);
  const ranks=confirmedRanks(season,rows,results,now);
  const placements=new Map(rankedPlacements(season,'regular',state.rankedPacksFrom,now).map(row=>[row.id,row]));
  q('#tl-seed-outlook').textContent=season.format>=2?(season.seeds?.length?'정규 순위 확정 · 플레이오프 탭에서 대진을 확인하세요.':seedOutlook(rows,store.uid,season)):'';
  const winners=(archived ? seasonTitleWinners(season,results,now) : currentWinners).map(id=>teamName(season,id));
  q('#tl-champions').hidden=!finished || (!winners.length && !season.earlyClose);
  if (finished) q('#tl-champions').textContent=season.earlyClose ? '시즌 조기 종료 · 마감 당시 순위' :
    '시즌 '+season.number+' 우승 · '+winners.join(' · ');
  q('#tl-table-round').textContent=finished?'시즌 종료':season.seeds?.length?'정규 순위 확정':'현재 리그 순위';
  q('#tl-standings').innerHTML=rows.map(row=>{
    const rank=ranks.get(row.id);
    const badge=rank?'<span class="tl-rank-confirmed">정규시즌 '+(rank.shared?'공동 ':'')+rank.rank+'위 확정</span>':'';
    const prize=placements.get(row.id);
    const reward=prize?'<small class="tl-rank-pack">'+
      (rank?.shared?'보상 시드 '+prize.rank+' · ':'')+rankedRewardText(prize)+'</small>':'';
    return '<tr'+(row.id===store.uid?' class="tl-own"':'')+'><td>'+row.rank+'</td><td>'+(archived?escape(row.name):clubButton(row.id,row.name))+
      titleBadge(row.id,currentWinners,season)+badge+reward+'</td><td>'+row.p+'</td><td>'+row.w+'</td><td>'+row.d+'</td><td>'+row.l+'</td><td>'+row.pts+'</td></tr>';
  }).join('');
  const schedulePreview=season.schedulePreview;
  const confirmed=entry=>!schedulePreview || entry.round<=season.published;
  const asPreview=entry=>({...entry,projected:true});
  const fixtures=season.fixtures.filter(f=>f.cup?season.byMatch?.[f.id]||!season.byMatch:f.playoff||confirmed(f)).concat(schedulePreview?.fixtures.map(asPreview) || []);
  const rests=(season.byeSlots || []).filter(confirmed).concat(schedulePreview?.byeSlots.map(asPreview) || []);
  const isOwn=entry=>store.uid===entry.home || store.uid===entry.away;
  const own=fixtures.filter(isOwn);
  const ownRests=rests.filter(rest=>rest.id===store.uid);
  const all=state.scheduleAll || (!own.length && !ownRests.length);
  q('#tl-fixture-label').textContent=all?'전체 경기 일정':'내 경기 일정';
  const games=all ? fixtures : own;
  const scheduleGroup=fixture=>fixture.cancelled ? 2 : Number(fixture.projected || fixture.kickoff>now);
  const upcoming=games.filter(f=>scheduleGroup(f)===1).length;
  const filter='<div class="tl-controls tl-schedule-controls"><label class="tl-select">구단 <select id="tl-schedule-filter"><option value="mine">내 경기</option><option value="all"'+(all?' selected':'')+
    '>전체 경기</option></select></label><label class="tl-select">기간 <select id="tl-schedule-period"><option value="all">모든 일정</option><option value="upcoming"'+
    (state.scheduleUpcoming?' selected':'')+'>남은 경기 '+upcoming+'개</option></select></label></div>';
  const entries=games.concat((all ? rests : ownRests).filter(rest=>rest.id).map(rest=>({...rest,rest:true})))
    .filter(f=>!state.scheduleUpcoming || scheduleGroup(f)===1).sort((a,b)=>{
      const group=scheduleGroup(a);
      return group-scheduleGroup(b) || (group===1 ? a.kickoff-b.kickoff : b.kickoff-a.kickoff) ||
        Number(!!a.rest)-Number(!!b.rest);
    });
  const early=season.openingDrawAt && !season.published;
  const note=early ? openingSchedule(season) : entries.some(f=>f.projected) ?
    '예정 대진은 현재 참가 구단 기준이며, 새 구단이 합류하면 바뀔 수 있습니다.' :
    !entries.length ? (state.scheduleUpcoming?'남은 일정이 없습니다.':'표시할 일정이 없습니다.') : '';
  const schedule=q('#tl-schedule');
  const focused=document.activeElement?.closest('#tl-schedule select')?.id;
  schedule.innerHTML=filter+(note?'<p class="tl-quiet tl-schedule-note">'+escape(note)+'</p>':'')+entries.map(f=>{
    const date='<time class="tl-quiet" datetime="'+new Date(f.kickoff).toISOString()+'">'+qDate.format(f.kickoff)+'<br>'+qTime.format(f.kickoff)+'</time>';
    if (f.rest) return '<div class="tl-fixture-line">'+date+'<span>'+competitionBadge(f)+(all?'<br>'+escape(teamName(season,f.id)):'')+
      '</span><span class="tl-pill tl-neutral">'+(f.projected?'휴식 예정':'휴식')+'</span></div>';
    const gameStatus=f.projected?'scheduled':matchState(f,results[f.id],now);
    const opponent=all?teamName(season,f.home)+' — '+teamName(season,f.away):teamName(season,f.home===store.uid?f.away:f.home);
    const current=results[f.id];
    const venue=all?'':(f.home===store.uid?'홈':'원정');
    const outcome=gameStatus==='past'?fixtureOutcome(f,current):null;
    const action=gameStatus==='past' ?
      '<button type="button" class="tl-btn tl-score-link" data-action="watch" data-id="'+escape(f.id)+'" aria-label="'+
      escape([opponent,venue,'홈 '+current.homeGoals+' 대 원정 '+current.awayGoals,outcome[1],'다시 보기'].filter(Boolean).join(' · '))+'"><b class="tl-mono">'+
      current.homeGoals+'–'+current.awayGoals+'</b>'+resultBadge(...outcome)+'<span>다시 보기</span></button>' :
      gameStatus==='live' || gameStatus==='pending' ?
        '<button type="button" class="tl-btn" data-action="watch" data-id="'+f.id+'">'+(gameStatus==='live'?'관전':'상태 보기')+'</button>' :
        '<span class="tl-pill tl-neutral">'+(f.projected?'예정 대진':gameWord[gameStatus])+'</span>';
    return '<div class="tl-fixture-line">'+date+'<span>'+
      competitionBadge(f)+'<br>'+escape(opponent)+(venue?' <small class="tl-quiet tl-fixture-venue">'+venue+'</small>':'')+'</span>'+action+'</div>';
  }).join('');
  if(focused)q('#'+focused)?.focus({preventScroll:true});
  clubView.refresh();
}
function matchContext() {
  return state.match?.archived && state.archive ? state.archive : {season:state.season,results:state.results};
}
function updateMatchPanel() {
  const {season,results}=matchContext();
  const now=store.clock();
  const byTime=fixtures=>fixtures.find(f=>['live','pending'].includes(matchState(f,results[f.id],now))) ||
    fixtures.findLast(f=>matchState(f,results[f.id],now)==='past') || fixtures.find(f=>!f.cancelled && f.kickoff>now);
  const fixture=season?.fixtures.find(f=>f.id===state.match?.id) || byTime(ownFixtures(season)) || byTime(season?.fixtures || []);
  let result=results[fixture?.id];
  q('#tl-gate').textContent=gateText(season,fixture,store.uid,now);
  const replayKey=store.uid+'/'+season?.id+'/'+fixture?.id;
  if(result && !result.homeLineup && loadedReplay?.key===replayKey)result=loadedReplay.data;
  const report=q('#tl-duplicate-report');
  report.hidden=true;
  const phase=fixture && matchState(fixture,result,now);
  const badge=q('#tl-match-competition');
  const label=fixture?roundName(fixture):'';
  if(badge.textContent!==label)badge.innerHTML=fixture?competitionBadge(fixture):'';
  badge.hidden=!fixture;
  q('#tl-match-context').textContent=season && fixture ? '시즌 '+season.number+' · '+roundName(fixture)+' · '+
    (phase==='live'?'생중계':phase==='past'?'다시 보기':gameWord[phase]) : '';
  if(result && !result.homeLineup && store.replay){
    viewer.set(season,fixture,null);
    const empty=q('#tl-match-empty');empty.hidden=false;
    empty.textContent='경기 장면을 불러오는 중입니다.';
    if(replayRequest!==replayKey){
      replayRequest=replayKey;
      void store.replay(season.id,fixture.id).then(data=>{
        if(replayRequest!==replayKey)return;
        loadedReplay={key:replayKey,data};replayRequest=undefined;
        if(state.page==='match')updateMatchPanel();
      },()=>{
        if(replayRequest!==replayKey)return;
        empty.textContent='경기 장면을 불러오지 못했습니다. 경기실을 다시 열어 주세요.';
      });
    }
    return;
  }
  if(result?.loans?.duplicates&&result.homeLineup&&result.awayLineup){
    const lines=['home','away'].flatMap(side=>{
      const team=result[side+'Lineup'];
      const replacements=result.loans.duplicates[side];
      return (Array.isArray(replacements)?replacements:[]).filter(i=>Number.isInteger(i)&&i>=0&&i<11).map(i=>teamName(season,result[side])+' · '+detailPosition(lineupSlots(team)[i])+' 중복 선발 대체 · '+(cards.get(team.ids[i])?.nameKo||'임시 선수'));
    });
    report.textContent=lines.join(' / ');report.hidden=!lines.length;
  }
  const ids=result ? [...result.homeLineup.ids,...result.awayLineup.ids] : [];
  if (result && needsCardDetails(ids)) {
    matchFullscreen.close(false);
    viewer.set(season,fixture,null);
    q('#tl-match-empty').hidden=false;
    if (matchDetails!==result) {
      matchDetails=result;
      q('#tl-match-empty').textContent='경기 선수 자료를 불러오는 중입니다.';
      void loadCardDetails(ids).then(()=>{
        if (state.page==='match') updateMatchPanel();
      },()=>{
        if (matchDetails===result) q('#tl-match-empty').textContent='경기 자료를 불러오지 못했습니다. 경기실을 다시 열어 주세요.';
        matchDetails=undefined;
      });
    }
    return;
  }
  const displayed=viewer.set(season,fixture,result);
  q('#tl-match-empty').hidden=displayed;
  if (!displayed) {
    matchFullscreen.close(false);
    const message=phase==='pending'?'경기 결과를 기다리고 있습니다. 결과가 도착하면 이 화면이 자동으로 열립니다.':
      phase==='scheduled'?dateTime(fixture.kickoff)+' 경기 예정입니다. 시작 시각에 관전할 수 있습니다.':'아직 관전할 경기가 없습니다.';
    q('#tl-match-empty').textContent=message;
  }
}
function draw() {
  phone.sync();
  if (state.page==='start') renderStart();
  else if (!state.club) return;
  else if (state.page==='lineup') renderLineup();
  else if (state.page==='roster') renderRoster();
  else if (state.page==='training') {ensureDetails();renderWorkshop();}
  else if (state.page==='packs') renderPacks();
  else if (state.page==='economy') economyView.draw();
  else if (state.page==='league') renderLeague();
  else if (state.page==='match') updateMatchPanel();
  faView.render();
  refreshManagerReport();
  if(state.club&&state.page!=='league')clubView.refresh();
}
async function showGround(){
  const s=state.season;
  if(!s?.circuit||!store.ground)return openDialog('경기장 관리','<p>다음 온라인 시즌부터 5,000석 구장에서 시작합니다. 홈 관중 수익과 대회 상금도 함께 열립니다.</p>');
  const g=await store.ground();
  openDialog('경기장 관리',groundView(s,store.uid,g.level,state.economy?.wallet,store.clock(),id=>escape(teamName(s,id)),dateTime));
}
function openDialog(title,html) {
  returnDetail=null;
  if (q('#tl-overlay').hidden) {
    phone.dialogOpened();
    dialogOpener=document.activeElement;
  }
  const d=q('#tl-dialog');
  d.innerHTML='<div class="tl-split"><h2 id="tl-dialog-title">'+title+'</h2><button class="tl-btn tl-dialog-close" type="button" data-action="close" aria-label="닫기">×</button></div>'+html;
  q('#tl-overlay').hidden=false;
  q('.tl-main').inert=true;
  q('.tl-head').inert=true;
  q('#tl-phone-nav').inert=q('#tl-phone-sections').inert=true;
  d.querySelector('button').focus();
  clubView.refreshDialog();
}
function closeDialog(skipHistory=false) {
  returnDetail=null;
  economyView.stopAuto();
  faView.closed();
  if (!skipHistory&&!q('#tl-overlay').hidden) phone.dialogClosed();
  q('#tl-overlay').hidden=true;
  q('.tl-main').inert=false;
  q('.tl-head').inert=false;
  q('#tl-phone-nav').inert=q('#tl-phone-sections').inert=false;
  const fallback=state.page==='lineup' ? q('[data-action=pick][aria-pressed=true]') : undefined;
  (dialogOpener?.isConnected?dialogOpener:fallback)?.focus({preventScroll:true});
  queueMicrotask(showGrantNotices);
}
function showGrantNotices() {
  const session=grantNoticeSession;
  if (!session?.notices?.length || session.uid!==store.uid || state.loading || document.hidden || !q('#tl-overlay').hidden) return;
  openDialog('카드팩 지급 안내','<div id="tl-grant-notices">'+session.notices.map(notice=>
    notice.details?'<details><summary>'+escape(notice.message)+'</summary><p>'+escape(notice.details)+'</p></details>':
      '<p>'+escape(notice.message)+'</p>').join('')+'</div>'+
    '<div class="tl-release-actions"><button type="button" class="tl-btn tl-primary" data-action="close">확인</button></div>');
}
function syncGrantNotices() {
  if (!store.readGrantNotices) return;
  const uid=store.uid;
  if (grantNoticeSession?.uid!==uid) {
    grantNoticeSession=uid ? {uid} : undefined;
    if (!q('#tl-overlay').hidden && q('#tl-grant-notices')) closeDialog();
  }
  const session=grantNoticeSession;
  if (!session || session.loading || session.notices || state.loading || document.hidden ||
      performance.now()<(session.retryAt||0)) return;
  session.loading=true;
  void store.readGrantNotices().then(notices=>{
    session.notices=notices;
    if (grantNoticeSession===session) showGrantNotices();
  }).catch(error=>{
    const limited=error?.code==='resource-exhausted'||/quota exceeded/i.test(error?.message||'');
    const wait=limited?300000:Math.min(300000,30000*2**(session.failures||0));
    session.failures=(session.failures||0)+1;
    session.retryAt=performance.now()+wait;
    setTimeout(()=>{ if (grantNoticeSession===session) syncGrantNotices(); },wait+100);
  }).finally(()=>{ session.loading=false; });
}
function dismissDialog() {
  if(returnDetail&&q('#tl-comparison')){const restore=returnDetail;returnDetail=null;restore();return;}
  const session=grantNoticeSession;
  const page=q('#tl-grant-notices') && session?.uid===store.uid && session?.notices;
  if (!page?.length) { closeDialog(); return; }
  session.notices=[];
  closeDialog();
  // The local cursor is saved synchronously. Network errors must never trap a player.
  void store.acknowledgeGrantNotices(page.at(-1)).then(()=>{
    if(grantNoticeSession===session && page.length===GRANT_NOTICE_PAGE_SIZE){
      session.notices=undefined;
      syncGrantNotices();
    }
  }).catch(()=>{});
}
function showReleaseNotice() {
  if(store.online){
    if(Date.now()>=firstServerKickoff)return;
    const key='touchline:opening:2026-12-11';
    try{if(localStorage.getItem(key))return;localStorage.setItem(key,'1');}catch{}
    openDialog('새 서버 시즌 1 개막전',`<div class="tl-release-notice tl-season-opening">
      <strong>12월 11일 오전 8시</strong>
      <p>한국시간 기준으로 첫 경기가 시작됩니다. 지금 Google 계정으로 로그인해 새 구단을 만들고 선발 라인업을 제출하세요.</p>
      <p>오전 7시 30분에 등록된 구단으로 개막 대진을 확정합니다. 이후 등록한 구단은 다음 라운드부터 참가합니다.</p>
      </div><div class="tl-release-actions"><button type="button" class="tl-btn tl-primary" data-action="close">확인</button></div>`);
    return;
  }
  const key='touchline-release:2018-19-cards:practice';
  try {
    if (localStorage.getItem(key)==='1') return;
    localStorage.setItem(key,'1');
  } catch { /* A blocked browser store still allows one notice per page load. */ }
  openDialog('업데이트 안내',`<div class="tl-release-notice">
    <img src="./pack-shop.webp" alt="" width="840" height="560" decoding="async">
    <p><span>2018–19 선수 카드 출시</span> <span>유럽 5개 리그 선수 1,960장 추가</span></p>
    </div><div class="tl-release-actions">
      <button type="button" class="tl-btn" data-action="close">확인</button>
      <button type="button" class="tl-btn tl-primary" data-action="release-packs"${state.club?'':' hidden'}>카드팩 보기</button>
    </div>`);
}
function settings() {
  const club=state.club;
  openDialog('구단 설정','<p class="tl-quiet">현재 '+escape(club.name)+' · 감독 '+escape(club.owner)+
    '</p><button type="button" class="tl-btn" data-club-panel="looks">엠블럼 · 유니폼 · 칭호</button><form id="tl-settings-form"><label>구단명<input name="name" maxlength="24" required value="'+escape(club.nextName||club.name)+
    '"></label><label>감독명<input name="owner" maxlength="16" required value="'+escape(club.nextOwner||club.owner)+
    '"></label><p class="tl-quiet">새 이름은 다음 시즌 시작부터 표시됩니다.</p><p class="tl-status" id="tl-name-status" role="status"></p>'+
    '<button type="submit" class="tl-btn tl-primary">변경 예약</button></form>'+
    (store.online?'<button type="button" class="tl-btn tl-plain" data-action="logout">로그아웃</button>':''));
}
function values(form) {
  const data = Object.fromEntries(new FormData(form));
  const name=data.name.trim(),owner=data.owner.trim();
  if (!name || !owner) throw new Error('구단명과 감독명을 입력해 주세요.');
  return {name,owner};
}

function openFixture(fixtureId,archived=false) {
  replayRequest=undefined;
  state.match = {id:fixtureId,archived};
  show('match');
}
async function settle() {
  const season=state.season;
  if (state.settling || !state.club) return;
  if (!store.scheduleDue?.() && !season?.fixtures.some(f=>!f.cancelled && f.kickoff<=store.clock() && !state.results[f.id])){
    if(settleFailures){settleFailures=0;settleRetryAt=0;system();}
    return;
  }
  if(performance.now()<settleRetryAt) return;
  clearTimeout(handoverTimer);
  state.settling=true;
  lastSettleAttempt=performance.now();
  try {
    const pending = await store.settle((done,total,phase)=>{
      if (phase==='device' || phase==='other') system((phase==='other'?'다른 기기에서 정산 중':'밀린 경기 정산 중')+' · '+total+'경기 중 '+done+'경기 저장',done,total);
      else if (phase==='retry') system('정산 담당 기기를 다시 확인하는 중 · '+total+'경기 중 '+done+'경기 저장',done,total);
      else if (phase==='requesting') system('밀린 경기 정산을 요청하고 있습니다.');
      else system('밀린 경기 처리 중입니다 · '+total+'경기 중 '+done+'경기 완료',done,total);
    });
    if (!pending) {settleFailures=0;settleRetryAt=0;system();}
    else if(pending.cooldown){
      const p=pending.progress;settleRetryAt=performance.now()+Math.max(0,pending.until-store.clock());
      system('저장 한도 대기 · '+(p?p.total+'경기 중 '+p.done+'경기 저장 · ':'')+'다음 자동 확인 '+qTime.format(pending.until),p?.done,p?.total);
    }
    else if(pending.until>store.clock()) handoverTimer=setTimeout(()=>void settle(),Math.max(50,pending.until-store.clock()+80));
    else if (pending.requested && pending.seasonId===state.season?.id) {
      const count=pending.requested.filter(id=>!state.results[id]).length;
      system(count?'공식 결과 대기 · '+count+'경기 · 다른 메뉴를 이용할 수 있습니다.':'');
    }
  } catch(error) {
    console.warn('경기 정산 재시도',error.code||error.message);
    const quota=error.code==='resource-exhausted' || /quota exceeded/i.test(error.message||'');
    const retry=error.code==='permission-denied' ? [10000,30000,90000,180000][Math.min(3,settleFailures)] : quota ? [30000,120000,300000][Math.min(2,settleFailures)] : Math.min(90000,5000*2**settleFailures);
    settleFailures=Math.min(8,settleFailures+1);
    settleRetryAt=performance.now()+retry+Math.random()*1000;
    const progress=q('#tl-system-progress');
    system(quota?'Firebase 요청 한도에 도달했어요. 간격을 두고 정산을 다시 시도합니다.':
      error.code==='permission-denied'?'경기 저장을 승인받지 못했어요. 상단 터치라인 로고를 눌러 최신 버전을 확인해 주세요.':
      navigator.onLine===false?'연결을 기다리는 중 · '+progress.value+'경기 저장':'경기 저장에 실패했어요. 다른 기기에서 이어받거나 잠시 뒤 다시 시도합니다.');
  } finally {
    state.settling=false;
    draw();
  }
}
let latestUpdate, summaryRequest, summaryRetry;
let loadedCards=dataset.cards.length;
function receive(update) {
  if(loadedCards!==dataset.cards.length){
    for(const club of dataset.clubs)clubs.set(club.id,club.nameKo);
    const select=q('#tl-roster-season');
    for(const season of new Set(dataset.cards.slice(loadedCards).map(cardSeason)))
      select.add(new Option(seasonLabel(season),season),[...select.options].find(o=>o.value && o.value<season)||null);
    loadedCards=dataset.cards.length;
  }
  latestUpdate=update;
  const ids=[...(update.club?.owned||[]),...(update.submitted?.ids||[])];
  if(needsCardSummaries(ids)){
    if(summaryRequest || summaryRetry)return;
    system('선수 명단을 불러오는 중입니다.');
    summaryRequest=loadCardSummaries(ids).then(()=>{
      summaryRequest=undefined;
      if(q('#tl-system-message').textContent==='선수 명단을 불러오는 중입니다.')system();
      receive(latestUpdate);
    },()=>{
      summaryRequest=undefined;
      system('선수 명단을 불러오지 못했습니다. 잠시 뒤 다시 시도합니다.');
      summaryRetry=setTimeout(()=>{summaryRetry=undefined;receive(latestUpdate);},5000);
    });
    return;
  }
  if(store.online && state.cardRelease!==update.cardRelease){
    useCardRelease(update.cardRelease);
    renderPackOdds(update.cardRelease?ODDS:LEGACY_ODDS);
  }
  if(!state.saving && state.dirty && update.submitted && !same(state.submitted,update.submitted))externalChange=true;
  Object.assign(state,update);
  const promo=[...(state.club?.ssPromotions||[]),...(state.club?.gradePromotions||[])];
  if(promo?.length&&store.uid){
    const key='tl:ss-intro:'+store.uid;
    try{if(!localStorage.getItem(key)){
      localStorage.setItem(key,'seen');
      const uid=store.uid;
      void loadCardSummaries(promo).then(()=>{
        if(store.uid!==uid)return;
        const popup=document.createElement('dialog');
        popup.className='tl-bulk-result';
        popup.innerHTML='<h2>🏆 선수카드 자동 승급 · '+promo.length+'장</h2><p>강화·훈련·계약 기록은 유지됩니다. SS 승급 선수는 첫 10경기 연장만 기존 가격이며 이후 SS 요금이 적용됩니다.</p>'+
          promo.map(id=>{const c=cards.get(id);return c?'<p>'+escape(c.nameKo)+' · '+escape(seasonLabel(cardSeason(c)))+' · '+escape(c.ssBefore?.tier||c.gradeBefore?.tier||'')+' → '+escape(c.tier)+'</p>':'';}).join('')+
          '<form method="dialog"><button class="tl-btn">확인</button></form>';
        document.body.append(popup);popup.onclose=()=>popup.remove();popup.showModal();
      }).catch(()=>localStorage.removeItem(key));
    }}catch{}
  }
  q('#tl-attendance').hidden=!state.attendance;
  q('#tl-attendance').textContent=state.attendance||'';
  const resetId=state.club?.squadResetId;
  const account=state.club ? store.uid+'/'+(resetId||'') : null;
  if (browserClub!==account) {
    browserClub=account;bulkRun=undefined;paused=false;
    document.querySelector('.tl-bulk-result')?.remove();
    displayRatings.clear();infoLoads.clear();workshopRequest++;
    compareIds=[];
    economyView.reset();
    squad.mode='all';squad.selecting=false;squad.selected.clear();
    lastEconomyResult='';
    state.packTab='inventory';
    loadPackOptions();
    quizFeedback.clear();
    openingPack=undefined;
    packOpenError='';
    state.pack=unshownPack=undefined;
    shownPack=undefined;
    clearTimeout(revealTimer);
    if (!q('#tl-overlay').hidden && !q('.tl-release-notice')) closeDialog();
    const prefs=memory.open(account);
    rosterView=prefs.view;squad.mode=prefs.mode;
    if(account&&state.page==='roster')memory.enter();
  }
  const trainingUid=state.club && state.trainingEnabled ? store.uid : '';
  if (workshopUid!==trainingUid || trainingResetId!==resetId) {
    workshopUid=trainingUid;
    trainingResetId=resetId;
    workshop=undefined;
    if(workshopUid)infoLoads.run('training',async()=>{if(!workshop)await refreshWorkshop();},()=>{
      if(workshop)return;
      draw();
      q('#tl-training-content').textContent='훈련 정보를 불러오지 못했습니다. 잠시 뒤 훈련 탭을 다시 열어 주세요.';
    });
  }
  if(trainingUid && state.page==='training' && workshop && trainingSeq!==state.trainingGameSeq){
    trainingSeq=state.trainingGameSeq;
    void refreshWorkshop(true).catch(()=>{trainingSeq=0;});
  }
  q('[data-view=training]').hidden=!trainingUid;
  q('[data-view=economy]').hidden=!state.club || !state.economy;
  q('[data-action=money-pack]').hidden=!state.economy;
  const expiry=state.economy?.wallet?.ledger.find(row=>row.kind==='expiry');
  if(expiry && lastContractSale!==store.uid+'/'+expiry.id){
    lastContractSale=store.uid+'/'+expiry.id;
    if(expiry.at>store.clock()-3600000)system(expiry.label+' · +'+expiry.delta+'P',undefined,undefined,false);
    if(workshop && workshop.slots.some(id=>id&&!state.club.owned.includes(id)))void refreshWorkshop().catch(()=>{});
  }
  const trade=state.economy?.request;
  updatePackSale(state.pack,trade);
  economyView.syncTrade(trade);
  if (trade?.id && trade.status!=='pending' && trade.id!==lastEconomyResult && state.club) {
    lastEconomyResult=trade.id;
    system(trade.message,undefined,undefined,false);
  }
  feedback?.selectAccount(state.club ? store.uid : null);
  const prize=state.archivePrizes?.at(-1);
  if(state.club && prize){
    const key='touchline:prize-notice:'+store.uid+':'+prize.sid;
    try{
      if(!localStorage.getItem(key)){
        const playerNames=Object.keys(prize.awards).map(id=>cards.get(id)?.nameKo).filter(Boolean);
        const labels=playerNames.concat(prize.support?['구단 지원 일반 팩 2개']:[]);
        system('시즌 '+prize.number+' 보상 · '+labels.join(' · ')+' · 일정·순위에서 확인하세요.',undefined,undefined,false);
        localStorage.setItem(key,'1');
      }
    }catch{}
  }
  const key=store.uid+' / '+(state.season?.id||'')+' / '+(resetId||'');
  const owned=state.club?.owned||[];
  displayRatings.retain(owned);
  if (state.club && (key!==state.privateKey || !state.draft)) {
    state.privateKey=key;
    if (lockUid!==store.uid) loadLocks();
    swapFrom=null;
    const initial=state.season?.teams.find(t=>t.id===store.uid)?.lineup;
    state.draft=state.submitted || (validateLineup(initial,owned,cards) ? initial : defaultLineup(owned,cards));
    state.dirty=false;
    gridSession=null;armed=false;
    baseLineup=structuredClone(state.draft);editSnapshot=null;externalChange=false;
    state.selected=5;
    state.editingPositions=false;
    draggedSlot=null;
    state.archive=null;
    if (state.page==='match') state.match=null;
  } else if (state.club && update.submitted && !state.dirty && !state.editingPositions) {
    if(!same(state.draft,update.submitted))editSnapshot=null;
    state.draft=update.submitted;
  }
  if(state.club && state.squadContractsAt && [...locked].some(id=>!owned.includes(id)))setLocks([...locked].filter(id=>owned.includes(id)));
  renderIdentity();
  if (!state.club) show('start');
  else if (state.page==='start') show(pageAfterRefresh());
  else draw();
  const noticeLink=q('[data-action=release-packs]');
  if (noticeLink) noticeLink.hidden=!state.club;
  syncGrantNotices();
  if (state.error && state.club) system(state.error);
  else if(!state.error && q('#tl-system-message').textContent.startsWith('서버 한도 확인 대기'))system();
  else if (seasonReady() && !state.settling && /^(밀린 경기|다른 기기에서 정산|공식 결과 대기|경기 결과를 기다리는 중)/.test(q('#tl-system-message').textContent)) system();
  if (performance.now()-lastSettleAttempt>2500) void settle();
}
const seasonReady = () => !state.season?.fixtures.some(f=>!f.cancelled && f.kickoff<=store.clock() && !state.results[f.id]);

let titleTimer;
root.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if (!button && event.target.closest('[data-player-row]')) {
    void renderRosterPlayer(event.target.closest('[data-player-row]').dataset.playerRow);
    return;
  }
  if (!button || button.disabled) return;
  if (button.dataset.view) {
    if (button.dataset.view==='match') state.match=null;
    show(button.dataset.view);
    if (button.dataset.view==='training' && (!workshop || trainingSeq!==state.trainingGameSeq)) void perform(refreshWorkshop);
    return;
  }
  const action=button.dataset.action;
  if(action==='title-total'){
    const total=q('#tl-title-total');
    total.textContent=button.title;
    total.hidden=false;
    clearTimeout(titleTimer);
    titleTimer=setTimeout(()=>{total.hidden=true;},2600);
    return;
  }
  if(action==='fa'){
    if(state.busy)return;
    state.busy=true;
    void faView.click(button).catch(err=>openDialog('FA 시장',escape(err.code==='permission-denied'?'거래 조건이 바뀌었거나 정산 중입니다. 최신 상태에서 다시 확인하세요.':err.message))).finally(()=>{state.busy=false;});
    return;
  }
  if(action==='refresh'){
    if(state.club)try{sessionStorage.setItem(refreshRouteKey(),JSON.stringify({page:state.page,packTab:state.packTab,leagueTab:state.leagueTab}));}catch{}
    window.location.reload();return;
  }
  if(state.packsPaused && ['money-pack','open-pack','open-gift','open-purchase','pack-shop'].includes(action))return;
  if (action?.startsWith('money-')) {
    if(action==='money-sale')economyView.showSale([...squad.selected],squad.visible);
    else economyView.click(action.slice(6),button.dataset.id);
    return;
  }
  if (action?.startsWith('feedback-')) {
    feedback?.click(button);
    return;
  }
  const {id,index}=button.dataset;
  switch (action) {
    case 'rejoin': void perform(store.rejoin); break;
    case 'login': void perform(store.login); break;
    case 'logout': closeDialog(); void perform(store.logout); break;
    case 'settings':settings(); break;
    case 'close':void dismissDialog(); break;
    case 'release-packs':
      closeDialog();
      show('packs');
      q('[data-view=packs]').focus();
      break;
    case 'pack-shop': openPackShop(openDialog,q('#tl-dialog'),state.club.name); break;
    case 'presets':desk.menu();break;
    case 'practice-match':void openPractice({root,store,state,cards,ownCard,presets:desk.presets(),loadDetails:loadCardDetails,openDialog,closeDialog,changeDraft,escape,dateTime});break;
    case 'undo-edit':
    case 'reset-draft':{
      if(state.editingPositions&&action==='undo-edit'){q('[data-action=grid-undo]').click();break;}
      gridSession=null;state.editingPositions=false;
      const undo=action==='undo-edit'?editSnapshot:null;
      const draft=undo?.lineup||state.submitted||baseLineup;
      if(!draft||draft.ids.some(key=>key&&(!state.club.owned.includes(key)||!progress(key).remaining))){
        system('선수 보유 또는 계약이 바뀌어 복원할 수 없습니다.');break;
      }
      if(undo)setLocks(undo.pins);
      state.draft=structuredClone(draft);editSnapshot=null;swapFrom=null;
      setLocks([...locked].filter(key=>draft.ids.includes(key)));
      renderLineup();q('#tl-lineup-status').textContent='복원했습니다.';break;
    }
    case 'duplicate-preview':
    case 'duplicate-apply':
      void perform(async()=>{
        const account=browserClub;
        await loadCardDetails(state.club.owned);
        if(account===browserClub&&state.page==='lineup')duplicatePreview(action==='duplicate-apply');
      });break;
    case 'duplicate-locate':
      closeDialog();phone.closeSheet();swapFrom=null;state.selected=Number(index);
      renderLineup();phone.openSheet('player');
      q('[data-action=pick][aria-pressed=true]')?.focus({preventScroll:true});break;
    case 'auto-lineup': {
      if(conflictingLocks()){duplicatePreview(false);break;}
      swapFrom=null;
      const eligible=state.club.owned.filter(id=>!state.economy || progress(id).remaining>0);
      const choose=expandedTactics() ? detailedAutoLineup : autoLineup;
      const lineup=choose(state.draft,eligible,{get:ownCard,has:id=>cards.has(id)},locked);
      const missing=lineupSlots(lineup).flatMap((slot,i)=>lineup.ids[i] ? [] : [POSITION_NAMES[slot.pos]]);
      const missingMessage=missing.length ? '선수 '+missing.length+'명 부족 · '+[...new Set(missing)].join(', ') : '';
      changeDraft(lineup,missingMessage || '자동 배치했습니다. 선발을 확인한 뒤 제출하세요.',
        missingMessage || '자동 배치 결과가 현재 선발과 같습니다.');
      break;
    }
    case 'grid-step':{
      const cell=adjacentCell(state.draft.cells[state.selected],Number(id));
      if(armed&&cell!==null)placeSelected(cell);
      break;
    }
    case 'grid-cancel':
    case 'grid-undo':{
      if(!gridSession)break;
      const cancel=action==='grid-cancel';
      const back=cancel?gridSession:gridSession.history.at(-1);
      if(!back)break;
      if(back.lineup.ids.some(key=>key&&(!state.club.owned.includes(key)||!progress(key).remaining))){
        system('선수 보유 또는 계약이 바뀌어 복원할 수 없습니다.');break;
      }
      state.draft=structuredClone(back.lineup);state.selected=back.selected;setLocks(back.pins);
      if(cancel){state.editingPositions=false;editSnapshot=back.previous;gridSession=null;armed=false;}
      else{gridSession.history.pop();armed=state.selected>0;editSnapshot=gridSession.history.at(-1)||gridSession.previous;}
      renderLineup();break;
    }
    case 'position-mode':{
      swapFrom=null;
      if(state.editingPositions){
        state.editingPositions=false;
        if(gridSession){
          const base=gridSession;
          if(!base.history.length)state.draft=base.lineup;
          editSnapshot=base.history.length?{lineup:base.lineup,pins:base.pins}:base.previous;
        }
        gridSession=null;armed=false;
      }else{
        gridSession={lineup:structuredClone(state.draft),pins:[...locked],history:[],selected:state.selected,previous:editSnapshot};
        state.draft={...upgradeGrid(state.draft,FORMATIONS[state.draft.formation]),grid:3};
        state.editingPositions=true;
        armed=!!q('[data-action=position-mode]').dataset.preselect&&state.selected>0;
        delete q('[data-action=position-mode]').dataset.preselect;
      }
      renderLineup();break;
    }
    case 'move-cell': placeSelected(Number(id)); break;
    case 'reset-positions': {
      if(state.draft.grid>=2){
        const name=shapeName(state.draft);
        changeDraft(resetShape(state.draft,PRESETS[name]?name:state.draft.formation,{get:ownCard},locked),'기본 위치로 복귀했습니다.');break;
      }
      const {cells,...draft}=state.draft;
      if (draft.roles) draft.roles=draft.roles.map((role,index)=>rolesAt(FORMATIONS[draft.formation][index]).includes(role)?role:'기본');
      changeDraft(draft,'기본 위치로 되돌렸습니다.');
      break;
    }
    case 'swap-mode':
      phone.closeSheet();
      swapFrom=swapFrom===null ? state.selected : null;
      if (swapFrom!==null) state.editingPositions=false;
      renderLineup();
      q('[data-action=swap-mode]')?.focus();
      break;
    case 'lineup-training':void perform(()=>openLineupTraining(id));break;
    case 'lock-player': {
      const player=state.draft.ids[state.selected];
      const pinned=locked.has(player);
      if(!pinned){
        const other=state.draft.ids.findIndex((k,i)=>i!==state.selected&&locked.has(k)&&person(cards.get(k))===person(cards.get(player)));
        if(other>=0){conflictNotice(other);break;}
      }
      setLocks(pinned?[...locked].filter(id=>id!==player):[...locked,player]);
      renderLineup();
      q('#tl-lineup-status').textContent=pinned?'선수 고정을 해제했습니다.':'자동 라인업에서도 이 선수를 현재 자리에 둡니다.';
      q('[data-action=lock-player]')?.focus();
      break;
    }
    case 'pick': {
      const to=Number(index);
      if(state.editingPositions){
        if(!to){q('#tl-grid-info').textContent='골키퍼는 전용 위치에 고정됩니다.';break;}
        if(armed&&to!==state.selected){placeSelected(state.draft.cells[to]);break;}
        armed=!armed;state.selected=to;renderLineup();break;
      }
      if (swapFrom===null) {
        state.selected=to;
        renderLineup();
        if (!state.editingPositions) phone.openSheet('player');
      } else {
        const updated=swapStarters(state.draft,swapFrom,to,cards);
        if (updated) {
          swapFrom=null;
          state.selected=to;
          changeDraft(updated,'두 선발 선수의 자리를 바꿨습니다.');
        } else q('#tl-lineup-status').textContent='다른 선발 선수를 선택하세요. 골키퍼와 필드 선수의 자리는 서로 바꿀 수 없습니다.';
      }
      if (!root.dataset.sheet) q('[data-action=pick][aria-pressed=true]')?.focus({preventScroll:true});
      break;
    }
    case 'swap': {
      const other=conflictFor(id,state.selected);
      if(other>=0){conflictNotice(other);break;}
      phone.closeSheet();
      swapFrom=null;
      const ids=[...state.draft.ids];
      ids[state.selected]=id;
      changeDraft({...state.draft,ids});
      q('[data-action=pick][aria-pressed=true]')?.focus({preventScroll:true});
      break;
    }
    case 'submit': void perform(async()=>{
      const draft=state.draft;
      if (!validateLineup(draft,state.club.owned,cards)) throw new Error('선발 11명과 골키퍼를 확인해 주세요.');
      q('#tl-lineup-status').textContent='';
      state.saving=true; renderLineup();
      try {
        const fixture=nextOwn();
        const savedAt=await store.saveLineup(draft);
        markAdvice(store.uid,state.season?.id,fixture,'제출',draft);
        if(savedAt)state.submittedAt=savedAt;
        gridSession=null;state.editingPositions=false;editSnapshot=null;externalChange=false;
        state.submitted=draft;
        state.inherited=false;
        state.dirty=!same(state.draft,draft);
        q('#tl-lineup-status').textContent=state.dirty?'추가 변경 사항을 제출해 주세요.':'';
      } catch(error){
        q('#tl-lineup-status').textContent='제출 확인 실패 · 연결을 확인한 뒤 다시 제출해 주세요.';
        throw error;
      } finally { state.saving=false; renderLineup(); }
    }); break;
    case 'compare-bench':comparePlayers(id,false,null,true);break;
    case 'compare-one':comparePlayers(id);break;
    case 'compare':
      if (squad.selecting&&squad.selected.size===2)compareIds=[...squad.selected];
      comparePlayers();break;
    case 'roster-mode':
      if(id==='starters'){
        squad.selecting=false;
        squad.selected.clear();
      }
      squad.mode=id;
      renderRoster();
      q('[data-action=roster-mode][aria-pressed=true]')?.focus({preventScroll:true});
      break;
    case 'roster-select': squad.selecting=!squad.selecting; squad.selected.clear(); renderRoster();break;
    case 'roster-pick': pickRosterCard(id);break;
    case 'roster-favorite': void perform(async()=>{
      const favorites=new Set(state.club.favorites||[]);
      if(favorites.has(id))favorites.delete(id);
      else if(favorites.size>=300)throw Error('즐겨찾기는 300명까지 등록할 수 있습니다.');
      else favorites.add(id);
      button.disabled=true;
      try{
        await store.saveFavorites([...favorites]);
        if(button.isConnected)button.textContent=favorites.has(id)?'★ 즐겨찾기 해제':'☆ 즐겨찾기';
        if(state.page==='roster')renderRoster();
      }finally{button.disabled=false;}
    });break;
    case 'retry-ratings':infoLoads.retry();draw();break;
    case 'roster-view': rosterView=id; renderRoster(); break;
    case 'roster-clear':
    case 'roster-reset':
      squad.mode='all';q('#tl-roster-sort').value='high';
      q('#tl-roster-first').value='workRate';q('#tl-roster-second').value='';
      ['search','position','tier','league','season'].forEach(key=>{ q('#tl-roster-'+key).value=''; });
      renderRoster();
      q('#tl-roster-search').focus();
      break;
    case 'roster-player': void renderRosterPlayer(id); break;
    case 'season-prizes': void perform(async()=>{
      state.archive=await store.archive(id);
      state.leagueTab='leaders';
      show('league');
    }); break;
    case 'award-skill': void perform(()=>openAwardSkill(id)); break;
    case 'manager-report': void managerReport(); break;
    case 'restore-tactics': {
      const saved=savedTactics();
      changeDraft({...state.draft,tactic:saved.tactic,mentality:saved.mentality||'균형',instructions:teamInstructions(saved,directionOn())},'저장된 전술로 되돌렸습니다.');
      break;
    }
    case 'manager-apply': {
      const request=managerRequest;
      refreshManagerReport();
      if(request!==managerRequest || !request?.advice)break;
      const {lineup,changes}=tacticalEdit(request.advice,state.draft,expandedTactics());
      if(!changes.length)break;
      markAdvice(store.uid,state.season?.id,request.fixture,'편집 적용',lineup);
      changeDraft(lineup,'추천 전술을 편집에 적용했습니다. 라인업 제출 전까지 다시 조정할 수 있어요.');
      closeDialog();
      break;
    }
    case 'forecast': void perform(forecast);break;
    case 'forecast-renew': void perform(()=>economyView.renewals(forecastIds));break;
    case 'club-recent':void clubDetail(id,true);break;
    case 'club-submitted':void clubDetail(id,true,'submitted');break;
    case 'club-detail': void clubDetail(id); break;
    case 'refresh-club': void clubDetail(id,true); break;
    case 'retry-sort': rosterLoadFailed=false; renderRoster(); break;
    case 'renew-starters':
      void perform(()=>economyView.renewals(state.submitted.ids.filter(id=>state.club.owned.includes(id))));
      break;
    case 'contract':
      if (state.economy) {
        void perform(()=>economyView.renewals(squad.selecting?[...squad.selected]:[]));
      } else contractDialog();
      break;
    case 'renew': void perform(async()=>{
      const {id,materials,request}=contractRequest;
      await store.extendContract(id,materials,request);
      closeDialog();
      system('선수 계약을 연장했습니다.');
    }); break;
    case 'flip-card': void perform(async()=>{
      const back=button.getAttribute('aria-pressed')==='false';
      if (back && needsCardDetails([id])) await loadCardDetails([id]);
      const card=ownCard(id);
      button.setAttribute('aria-pressed',String(back));
      const starter=button.dataset.starter==='true';
      button.innerHTML=back?cardBack(card,starter):cardFront(card,starter);
      watchPortraits(button);
    }); break;
    case 'claim-training': void perform(async()=>{
      await store.claimTraining(id);
      await refreshWorkshop();
      if(state.page==='lineup')closeDialog();
      q('#tl-training-status').textContent='완료한 훈련의 능력 향상을 반영했습니다.';
      if(state.page==='lineup')system('완료한 훈련의 능력 향상을 반영했습니다.',undefined,undefined,false);
    }); break;
    case 'cancel-training': {
      const session=workshop?.players[id], card=cards.get(id);
      if (!session?.started || !card) break;
      if (trainingStatus(session,id).ready) { if(state.page==='lineup')void openLineupTraining(id);else renderWorkshop();break; }
      openDialog('훈련 취소','<p>'+escape(card.nameKo)+' · '+escape(dataset.ratingLabelsKo[session.skill])+
        '</p><p>취소하면 이번 훈련 진행률이 사라집니다.</p><button type="button" class="tl-btn" data-action="confirm-training-cancel" data-id="'+
        escape(id)+'" data-started="'+session.started.toMillis()+'">훈련 취소 확정</button>');
      break;
    }
    case 'confirm-training-cancel': void perform(async()=>{
      try {
        const cancelled=await store.cancelTraining(id,Number(button.dataset.started));
        await refreshWorkshop();
        q('#tl-training-status').textContent=cancelled?'훈련을 취소했습니다. 빈 자리에 새 훈련을 시작할 수 있습니다.':'현재 훈련 상태를 갱신했습니다.';
        if(state.page==='lineup')system(q('#tl-training-status').textContent,undefined,undefined,false);
      } catch (error) {
        await refreshWorkshop().catch(()=>{});
        throw error;
      } finally { closeDialog(); }
    }); break;
    case 'pack-inventory': case 'pack-quests':
      if (state.packTab===(action==='pack-quests'?'quests':'inventory')) break;
      phone.beforeTab();
      if (shownPack) revealPackCards(true);
      state.packTab=action==='pack-quests'?'quests':'inventory';
      renderPacks();
      phone.afterTab();
      break;
    case 'answer-quiz': void perform(async()=>{
      const day=Number(button.dataset.day),topic=Number(id),owner=store.uid;
      const key=quizRewardId(day,topic);
      const correct=await store.answerQuiz(day,topic,Number(index));
      if (owner!==store.uid) return;
      if (correct) quizFeedback.delete(key);
      else quizFeedback.set(key,'다시 골라 보세요.');
      renderPacks();
      if (!correct) q('[data-action=answer-quiz][data-id="'+topic+'"][data-index="'+Number(index)+'"]')?.focus();
    }); break;
    case 'pack-redraw':{
      const saved=unshownPack;
      if(saved)void perform(async()=>{
        await loadCardSummaries(saved.cards);
        if(saved!==unshownPack)return;
        if(saved.cards.some(id=>!cards.get(id)?.nameKo))throw Error('지급된 카드 정보를 아직 불러올 수 없습니다.');
        state.pack={...saved,resume:true};
        unshownPack=undefined;
        packOpenError='지급된 결과입니다. 자동 판매 없이 보유합니다.';
        renderPacks();
      });
      break;
    }
    case 'gift-recap':{
      const saved=store.lastGiftBatch?.();
      if(saved)void perform(async()=>{
        await loadCardSummaries(saved.cards);
        if(store.lastGiftBatch?.()?.job===saved.job && store.lastGiftBatch()?.index===saved.index){
          state.pack={...saved,resume:true,alreadyRedeemed:true};renderPacks();
        }
      });
      break;
    }
    case 'year-open':void perform(()=>yearOpen(button.dataset.kind,Number(button.dataset.count)));break;
    case 'year-use':void perform(async()=>{
      const kind=button.dataset.kind,user=store.uid,c=cards.get(id);
      if(!c||!confirm(c.nameKo+' ('+seasonLabel(cardSeason(c))+') 선수에게 '+yearNames[kind]+' 1장을 사용할까요?'))return;
      closeDialog();
      const next=await store.yearGift(kind,id,Number(button.dataset.count));
      if(user===store.uid)system(c.nameKo+' · '+(kind==='renew'?'무료 연장 완료 · 계약 '+next.remaining+'경기':'강화 실패 0회로 초기화 완료'));
    });break;
    case 'xmas-open':void perform(async()=>{
      const gift=state.gifts?.find(item=>item.picks&&item.id===q('#tl-choice-job').value),user=store.uid;
      if(!gift||openingPack||state.packsPaused)return;
      await loadCardDetails(gift.picks);
      if(store.uid!==user||state.page!=='packs')return;
      openDialog(choiceTitle(gift),'<p>세부 능력을 비교하고 한 명을 선택하세요. 닫아도 후보는 그대로입니다.</p>'+
        gift.picks.map(key=>{
          const c=cards.get(key),owned=state.club.owned.includes(key);
          return '<article class="tl-xpick"><div>'+portrait(c)+'<div><b>'+escape(c.nameKo)+'</b><br>'+
            positionLabel(c)+' · '+escape(seasonLabel(cardSeason(c)))+'<br><strong>'+escape(c.tier)+' · '+c.overall+'</strong></div>'+
            '<button class="tl-btn tl-primary" data-action="xmas-pick" data-id="'+escape(key)+'" data-job="'+escape(gift.id)+'" '+(owned?'disabled':'')+'>'+
            (owned?'보유 중':'영입')+'</button></div><details><summary>세부 능력 보기</summary>'+cardBack(c,false,true)+'</details></article>';
        }).join(''));
      watchPortraits(q('#tl-dialog'));
    });break;
    case 'xmas-pick':void perform(async()=>{
      const c=cards.get(id),user=store.uid;
      if(!c||!confirm(c.nameKo+' 선수를 영입할까요? 나머지 두 카드는 받을 수 없습니다.'))return;
      button.disabled=true;
      try{
        const pack=await store.christmas(button.dataset.job,id);
        if(store.uid!==user)return;
        if(q('.tl-xpick'))closeDialog();
        state.pack=pack;
        if(state.page==='packs')renderPacks();
        system('선택팩 · '+c.nameKo+' 선수를 영입했습니다.');
      }catch(error){if(q('.tl-xpick'))closeDialog();throw error;}
    });break;
    case 'bulk-open':void openEverything(Number(button.dataset.excluded));break;
    case 'bulk-result':void bulkResult(recallBulk());break;
    case 'bulk-stop':{
      const saved=recallBulk();
      if(!openingPack&&saved&&confirm('남은 팩은 보관하고 일괄 개봉을 종료할까요?')){
        saved.jobs=[];saveBulk(saved);renderPacks();
      }
      break;
    }
    case 'open-purchase': case 'open-pack': case 'open-gift':
      if(CHOICES.includes(id)&&!state.club.pendingPack&&!confirm(POSITION_NAMES[id.split('-').at(-1)]+' 3장을 받습니다. 선택을 확정하면 다른 포지션으로 바꿀 수 없습니다.'))break;
      void openInventoryPack(action,id,index,action==='open-gift'?button.dataset.resume==='true':
        (state.club.pendingReward || state.club.pendingPack)===id,Number(button.dataset.count)||1);
      break;
    case 'pack-attributes':{const card=ownCard(id);if(card)openDialog('선수 세부능력',cardBack(card));break;}
    case 'pack-compare':if(state.club.owned.includes(id))comparePlayers(id,true);break;
    case 'skip-pack': revealPackCards(true); break;
    case 'advance': void perform(async()=>{
      const f=await store.nextKickoff();
      const own=ownFixtures().find(candidate=>candidate.round===f.round);
      openFixture((own || f).id);
      await settle();
    }); break;
    case 'next-season': void perform(async()=>{ await store.nextSeason(); show('lineup'); }); break;
    case 'day-entry':
      if(button.dataset.target==='watch')openFixture(id);
      else if(button.dataset.target==='manager-report')managerReport();
      else show('league');
      break;
    case 'moment':viewer.moment(Number(button.dataset.at),Number(button.dataset.start));break;
    case 'watch': openFixture(id,state.page==='league' && !!state.archive); break;
    case 'ground':void perform(showGround);break;
    case 'expand-ground':{
      const level=Number(id);
      if(confirm((level+1)+'단계로 증축할까요? 저장 후 첫 홈경기부터 적용됩니다.'))void perform(async()=>{
        await store.expand(level);await showGround();
      });
      break;
    }
    case 'cup': case 'regular': case 'playoffs': case 'leaders':
      if (state.leagueTab===action) break;
      phone.beforeTab();
      state.leagueTab=action;
      renderLeague();
      phone.afterTab();
      break;
    case 'bracket-level':
      state.bracketLevel=Number(id);
      renderLeague();
      q('[data-action=bracket-level][aria-pressed=true]')?.focus();
      break;
    case 'bracket-view':
      bracketView=id;
      renderLeague();
      q('[data-action=bracket-view][aria-pressed=true]')?.focus();
      break;
    case 'play': viewer.play(); break;
    case 'speed': viewer.speed(); break;
    case 'highlight': viewer.highlight(Number(index)); break;
  }
});
root.addEventListener('submit',event=>{
  event.preventDefault();
  const form=event.target;
  if (form.id==='tl-bid-form') void economyView.submit();
  if (form.id==='tl-feedback-form') feedback?.submit(form);
  if (form.id==='tl-register-form') void perform(()=>store.register(values(form)));
  if (form.id==='tl-award-form') void perform(async()=>{
    const {sid,id}=form.dataset, skill=new FormData(form).get('skill');
    await store.claimSeasonAward(sid,id,skill);
    state.archive=await store.archive(sid);
    await refreshWorkshop();
    closeDialog();
    system('개인상 보상으로 '+dataset.ratingLabelsKo[state.archive.claims[id]||skill]+'이 1 올랐어요.',undefined,undefined,false);
  });
  if (form.id==='tl-training-form') void perform(async()=>{
    await store.startTraining(trainingPlayer,trainingSkill);
    await refreshWorkshop();
    q('#tl-training-status').textContent='훈련을 시작했습니다.';
  });
  if(form.id==='tl-lineup-training-form')void perform(async()=>{
    const skill=new FormData(form).get('skill');
    const start=form.querySelector('button');
    start.disabled=true;
    try{
      await store.startTraining(form.dataset.id,skill);
      await refreshWorkshop().catch(()=>{trainingSeq=undefined;});
      if(form.isConnected)closeDialog();
      system('훈련을 시작했습니다.',undefined,undefined,false);
    }finally{start.disabled=false;}
  });
  if (form.id==='tl-settings-form') void perform(async()=>{
    await store.changeNames(values(form));
    q('#tl-name-status').textContent='다음 시즌에 사용할 이름을 저장했습니다.';
  });
});
root.addEventListener('change',event=>{
  const id=event.target.id;
  const value=event.target.value;
  if (id==='tl-sale-tier' || event.target.dataset.saleCard) economyView.input(event.target);
  if(id==='tl-bench-position')renderLineup();
  if (id==='tl-bench-options') { benchSort=value; renderLineup(); q('#tl-bench-options').focus(); }
  else if (id==='tl-formation-select'){
    event.target.value='';
    if(!FORMATIONS[value])return;
    const next=expandedTactics()?resetShape(state.draft,value,{get:ownCard},locked):editFormation(state.draft,value,state.club.owned,cards);
    armed=false;
    changeDraft(next,value+' 기본 대형을 적용했습니다. 제출 전까지 되돌릴 수 있습니다.');
  }
  else if (id==='tl-tactic-select') changeDraft({...state.draft,tactic:value});
  else if (id==='tl-mentality-select') changeDraft({...state.draft,mentality:value});
  else if (id==='tl-role-select') {
    const roles=lineupSlots(state.draft).map(slot=>slot.role);
    roles[state.selected]=value;
    changeDraft({...state.draft,roles});
  } else if (event.target.dataset.teamInstruction) {
    const instructions={...state.draft.instructions,[event.target.dataset.teamInstruction]:value};
    changeDraft({...state.draft,instructions});
  }
  else if (id==='tl-training-player') { trainingPlayer=value; renderWorkshop(); q('#tl-training-player').focus(); }
  else if (id==='tl-training-skill') { trainingSkill=value; renderTrainingTarget(); }
  else if (id==='tl-lineup-training-skill') q('#tl-lineup-training-target').textContent=describeTraining(event.target.form.dataset.id,value);
  else if (id.startsWith('tl-roster-') && id!=='tl-roster-search') { rosterLoadFailed=false; renderRoster(); }
  else if (id==='tl-contract-target') renderContractMaterials();
  else if (event.target.dataset.contractCard) updateContractQuote();
  else if (id==='tl-schedule-filter') { state.scheduleAll=value==='all'; renderLeague(); }
  else if (id==='tl-schedule-period') { state.scheduleUpcoming=value==='upcoming'; renderLeague(); }
  else if (id==='tl-archive-select') void perform(async()=>{
    state.archive=value===state.season.id ? null : await store.archive(value);
    renderLeague();
  });
});
q('#tl-roster-search').addEventListener('input',()=>{rosterLoadFailed=false; renderRoster();});
root.addEventListener('input',event=>economyView.input(event.target));
q('#tl-formation').addEventListener('dragstart',event=>{
  const token=event.target.closest('[data-action=pick][draggable=true]');
  if (!token || !state.editingPositions) return;
  draggedSlot=Number(token.dataset.index);
  state.selected=draggedSlot;armed=true;
  event.dataTransfer.setData('text/plain',token.dataset.index);
  event.dataTransfer.effectAllowed='move';
  const formSlots=lineupSlots(state.draft);
  const spots=renderDestinations(formSlots);
  qa('#tl-players .tl-token').forEach((marker,i)=>{marker.style.cssText=spotStyle(formSlots[i],spots);});
});
function swapTarget(marker){
  const i=Number(marker?.dataset.index);
  if(!i||i===state.selected)return null;
  const cell=state.draft.cells[i],id=state.draft.ids[state.selected];
  return {dataset:{id:cell},title:'자리 교환 · '+gridSlot(cell).detail+' · '+lineupRating(id&&ownCard(id),gridSlot(cell)).text,marker};
}
function nearestDestination(e){
  const spot=document.elementFromPoint(e.clientX,e.clientY);
  if(!spot||!gridPitch.contains(spot))return null;
  if(spot.closest('.tl-token'))return swapTarget(spot.closest('.tl-token'));
  return [...qa('.tl-destination')].find(el=>{
    const r=el.getBoundingClientRect();
    return Math.abs(r.left+r.width/2-e.clientX)<=Math.min(31,gridPitch.clientWidth*.05)&&Math.abs(r.top+r.height/2-e.clientY)<=20;
  });
}
let touchMove;
const gridPitch=q('#tl-formation');
gridPitch.addEventListener('pointerdown',e=>{
  const token=e.target.closest('[data-action=pick]');
  if(e.pointerType!=='touch'||!state.editingPositions||!token||!Number(token.dataset.index)||!e.isPrimary)return;
  touchMove={x:e.clientX,y:e.clientY,index:Number(token.dataset.index),id:e.pointerId};
});
gridPitch.addEventListener('pointermove',e=>{
  const t=touchMove;
  if(!t||t.id!==e.pointerId)return;
  if(!t.active){
    if(Math.hypot(t.x-e.clientX,t.y-e.clientY)<9)return;
    t.active=true;armed=true;gridPitch.setPointerCapture(e.pointerId);state.selected=t.index;renderLineup();
  }
  const dest=nearestDestination(e);
  qa('#tl-formation .tl-over').forEach(el=>el.classList.remove('tl-over'));
  (dest?.marker||dest)?.classList.add('tl-over');
  q('#tl-grid-info').textContent=dest?.title||'이동할 칸 위에서 놓으세요';
});
gridPitch.addEventListener('pointerup',e=>{
  if(touchMove?.active){
    const dest=nearestDestination(e);
    if(dest)placeSelected(Number(dest.dataset.id));else renderLineup();
  }
  touchMove=null;
});
gridPitch.addEventListener('pointercancel',()=>{touchMove=null;if(state.editingPositions)renderLineup();});
gridPitch.addEventListener('keydown',e=>{
  const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-9,ArrowDown:9}[e.key];
  if(step&&state.editingPositions){e.preventDefault();q('[data-action=grid-step][data-id="'+step+'"]').click();}
});
q('#tl-formation').addEventListener('dragover',event=>{
  if(draggedSlot===null||!state.editingPositions)return;
  const dest=event.target.closest('.tl-destination')||swapTarget(event.target.closest('.tl-token'));
  if(dest){q('#tl-grid-info').textContent=dest.title;event.preventDefault();}
});
q('#tl-formation').addEventListener('drop',event=>{
  if(draggedSlot===null||!state.editingPositions)return;
  const destination=event.target.closest('[data-action=move-cell]')||swapTarget(event.target.closest('.tl-token'));
  if (!destination || !state.editingPositions || draggedSlot===null) return;
  event.preventDefault();
  state.selected=draggedSlot;
  draggedSlot=null;
  placeSelected(Number(destination.dataset.id));
});
q('#tl-formation').addEventListener('dragend',()=>{
  if (draggedSlot!==null && state.editingPositions) {
    renderLineup();
    q('#tl-lineup-status').textContent='이동할 칸이나 교환할 선수 위에 놓으세요.';
  }
  draggedSlot=null;
});
root.addEventListener('keydown',event=>{
  if (event.key==='Escape' && !q('#tl-overlay').hidden) {
    event.preventDefault();
    void dismissDialog();
  }
});

setInterval(()=>{
  if (!state.club) return;
  updateTrainingProgress();
  if(state.page==='lineup' && q('#tl-phone-fixture').dataset.phase==='live')renderFixture();
  void store.refreshGameCredits?.()?.catch(()=>{});
  const now=store.clock();
  const opensAt=nextSeasonOpening(state.season,state.results.p2m1);
  const currentKey=(state.season?.fixtures.map(f=>matchState(f,state.results[f.id],now)).join('|') || '')+'|'+(!!opensAt && opensAt<=now)+
    (state.rewardsFrom?'|'+quizDay(store.quizClock()):'');
  if (currentKey!==timelineKey) {
    timelineKey=currentKey;
    if (state.page==='lineup') renderLineup();
    else if (state.page==='league') renderLeague();
    else if (state.page==='match') updateMatchPanel();
    else if (state.page==='packs') renderPacks();
    refreshManagerReport();
  }
  if(state.fa && state.page==='economy')faView.tick();
  if(state.fa && state.page==='economy' && q('#tl-overlay').hidden && !q('#tl-money')?.contains(document.activeElement) && Math.floor(now/1000)%30===0)faView.render();
  if (performance.now()-lastSettleAttempt>3500) void settle();
},900);
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden) { draw(); syncGrantNotices(); showGrantNotices(); void settle(); }
});
const clubView=createClubView({root,state,store,cards,openDialog,closeDialog,openFixture,system,escape});
const desk=managerDesk({root,state,store,cards,ownCard,openDialog,closeDialog,changeDraft,locked:()=>locked,escape,dateTime,loadCardSummaries,openFixture});
const phone=mobileLayout(root,state,{show,dismissDialog,portraits:watchPortraits,train:()=>{if(!workshop || trainingSeq!==state.trainingGameSeq) void perform(refreshWorkshop);}});
initInstall();
if(!store.online && needsCardSummaries(dataset.cards.map(card=>card.id))){
  void loadCardSummaries(dataset.cards.map(card=>card.id)).then(()=>store.start(receive),error=>receive({error:error.message}));
}else store.start(receive);
showReleaseNotice();
