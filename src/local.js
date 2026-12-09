import {
  applyPack, carriedLineup, defaultLineup, ENGINE_VERSION, EXCHANGES_PER_POSITION, latestLineup, LIVE_MS, makeSeason, MILESTONES,
  packFor, POSITIONS, randomFrom, seasonFinished, standings, simulateMatch, validateLineup
} from './game.js';
import {isMatchReward,matchRewardIds,unopenedRewards} from './earned-rewards.js';
import {quizDay,quizQuestion,quizRewardId} from './daily-quiz.js';

const KEY = 'touchline-local-v1';
const LEAGUE = [
  '서울 아틀라스','여의도 타이탄즈','성수 로버스','목동 애슬레틱',
  '동작 포레스트','마포 시티','노을 FC'
];

export function packOptions(club, season, played, expansionPack='',rewardsFrom=0) {
  if (!club) return [];
  const used = new Set(club.receiptIds);
  const options = [];
  if (!used.has('welcome')) options.push({id:'welcome',label:'가입 일반 팩'});
  if (expansionPack && !used.has(expansionPack)) options.push({id:expansionPack,label:'5개 리그 출시 팩'});
  for (const id of club.pastPacks || []) {
    if (!used.has(id) && !isMatchReward(id)) options.push({id,label:'지난 경기 일반 팩'});
  }
  if (season) {
    for (const count of rewardsFrom ? [] : season.format>=2 ? [4] : MILESTONES) {
      const id = 'g-'+season.id+'-'+count;
      if (played>=count && !used.has(id)) options.push({id,label:count+'경기 보상 팩'});
    }
    if (club.tickets>=4) {
      for (const position of POSITIONS) {
        const id = Array.from({length:EXCHANGES_PER_POSITION},(_,i) => 'p-'+season.id+'-'+position+'-'+i)
          .find(candidate => !used.has(candidate));
        if (id) options.push({id,position});
      }
    }
  }
  return options;
}

export function createLocalStore(dataset, starters, {clock=Date.now,storage=globalThis.localStorage,loadDetails=async()=>{},earnedRewards=false} = {}) {
  const cards = new Map(dataset.map(p => [p.id,p]));
  let cache;
  let listener = () => {};
  let readError = '';
  function read() {
    try {
      const raw = storage?.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved.version !== 1 || !saved.seasons || !saved.results) throw new Error('저장 형식 오류');
        return saved;
      }
    } catch {
      // Leave the stored copy in place for recovery.
      readError = '저장된 구단을 불러오지 못했습니다.';
    }
    return cache;
  }
  function write(saved) {
    if (readError) throw new Error(readError);
    if (!storage) throw new Error('이 브라우저에서 게임을 저장할 수 없습니다.');
    try { storage.setItem(KEY,JSON.stringify(saved)); }
    catch { throw new Error('게임을 저장하지 못했습니다. 브라우저 저장 공간을 확인해 주세요.'); }
    cache = saved;
  }
  const nowFor = saved => clock() + (saved?.offset || 0);
  const active = saved => saved?.seasons.at(-1);
  const resultList = (saved,season) => saved?.results[season?.id] || {};
  const history = (saved,season) => saved?.lineups[season?.id] || [];
  function edit(fn) {
    const task = () => {
      const current = read();
      if (readError) throw new Error(readError);
      const state = current ? structuredClone(current) : null;
      const [next,value] = fn(state);
      if (next) write(next);
      return value;
    };
    const browserLocks = globalThis.window?.navigator?.locks;
    return browserLocks ? browserLocks.request(KEY,task) : Promise.resolve().then(task);
  }
  function publish() {
    const state = read();
    const season = active(state);
    const latest=history(state,season).at(-1);
    const inherited=carriedLineup(season,'local');
    const submission=latest || inherited;
    listener({
      club:state?.club,season,results:resultList(state,season),
      archives:(state?.seasons || []).slice(0,-1).map(s => ({id:s.id,number:s.number})).reverse(),
      submitted:submission?.lineup,submittedAt:submission?.at,inherited:!!inherited && !latest,
      error:readError,rewardsFrom:state?.rewardsFrom || 0,
    });
  }
  function teamList(club,number) {
    const random = randomFrom('local-opposition-'+number);
    const pools = Object.fromEntries(POSITIONS.map(pos => [pos,dataset.filter(p => p.position===pos && ['B','C'].includes(p.tier))]));
    return [
      {id:'local',name:club.name,owner:club.owner,lineup:defaultLineup(club.owned,cards)},
      ...LEAGUE.map((name,i) => {
        const ids = starters.map(id => cards.get(id).position).reduce((all,pos) => {
          const candidates = pools[pos].filter(p => !all.includes(p.id));
          all.push(candidates[Math.floor(random()*candidates.length)].id);
          return all;
        },[]);
        return {id:'cpu-'+i,name,owner:'연습 상대',lineup:defaultLineup(ids,cards,Object.keys({
          '4-4-2':1,'4-3-3':1,'4-2-3-1':1,
        })[i%3],['점유','역습','균형'][i%3])};
      }),
    ];
  }
  return {
    online:false,uid:'local',now:() => nowFor(read()),clock:() => nowFor(cache),quizClock:clock,
    start(onChange) {
      listener = onChange;
      cache = read();
      globalThis.addEventListener?.('storage',event => {
        if (event.key === KEY) {
          cache = read();
          publish();
        }
      });
      if (earnedRewards && cache?.club && !cache.rewardsFrom) {
        void edit(saved=>{
          if (saved.rewardsFrom) return [null];
          const season=active(saved), now=nowFor(saved);
          const played=standings(season,resultList(saved,season),now).find(team=>team.id==='local').p;
          const earned=MILESTONES.filter(count=>played>=count).map(count=>'g-'+season.id+'-'+count);
          saved.club.pastPacks=[...new Set([...saved.club.pastPacks,...earned])];
          saved.rewardsFrom=Math.floor(now)+1;
          return [saved];
        }).then(publish,()=>{});
      }
      publish();
    },
    async register({name,owner}) {
      await edit(saved => {
        if (saved) return [null];
        const club = {name,owner,nextName:'',nextOwner:'',owned:starters,tickets:0,receiptIds:[],pastPacks:[]};
        const season = makeSeason(1,teamList(club,1),clock());
        return [{version:1,offset:0,club,seasons:[season],lineups:{},results:{},
          ...(earnedRewards?{rewardsFrom:Math.floor(clock())}:{})}];
      });
      publish();
    },
    async changeNames({name,owner}) {
      await edit(saved => {
        Object.assign(saved.club,{nextName:name,nextOwner:owner});
        return [saved];
      });
      publish();
    },
    async saveLineup(lineup) {
      await edit(saved => {
        if (!validateLineup(lineup,saved.club.owned,cards)) throw new Error('선발 선수를 확인해 주세요.');
        const season = active(saved);
        (saved.lineups[season.id] ||= []).push({at:nowFor(saved),lineup});
        return [saved];
      });
      publish();
    },
    async settle(onProgress) {
      const initial = read();
      const season = active(initial);
      if (!season) return;
      const due = season.fixtures.filter(f => f.kickoff <= nowFor(initial) && !resultList(initial,season)[f.id]);
      if (!due.length) return;
      await loadDetails([...initial.club.owned,...season.teams.flatMap(team=>team.lineup.ids)]);
      onProgress(0,due.length);
      for (let i=0;i<due.length;i++) {
        const fixture = due[i];
        await edit(saved => {
          if (active(saved)?.id !== season.id) return [null];
          const results = saved.results[season.id] ||= {};
          if (results[fixture.id]) return [null];
          const clubLineup = team => {
            const fallback = season.teams.find(t => t.id===team).lineup;
            return team==='local' ? latestLineup(history(saved,season),fixture.kickoff,
              carriedLineup(season,team,fixture.kickoff)?.lineup || fallback) : fallback;
          };
          results[fixture.id] = simulateMatch({...season,engine:ENGINE_VERSION},fixture,clubLineup(fixture.home),clubLineup(fixture.away),cards);
          return [saved];
        });
        onProgress(i+1,due.length);
        if (i%4===3) await new Promise(resolve=>setTimeout(resolve,0));
      }
      publish();
    },
    async openPack(id) {
      const opened = await edit(saved => {
        const season = active(saved);
        const club = saved.club;
        const played = standings(season,resultList(saved,season),nowFor(saved)).find(team => team.id==='local').p;
        const option = packOptions(club,season,played,'',saved.rewardsFrom).find(pack => pack.id===id);
        const earned=unopenedRewards(club,season,resultList(saved,season),nowFor(saved),'local',saved.rewardsFrom);
        if (!option && !earned.matches.includes(id) && !earned.quizzes.includes(id)) {
          throw new Error('이 팩은 이미 사용했거나 아직 받을 수 없습니다.');
        }
        const selected = packFor(dataset,Math.random,option?.position);
        const {owned,duplicates} = applyPack(club.owned,selected);
        club.owned = owned;
        club.tickets += duplicates - (option?.position ? 4 : 0);
        club.receiptIds.push(id);
        return [saved,{cards:selected,duplicates}];
      });
      publish();
      return opened;
    },
    async answerQuiz(day,topic,choice) {
      const correct=await edit(saved=>{
        if (!saved?.rewardsFrom || day!==quizDay(clock())) throw new Error('오늘의 퀴즈가 바뀌었습니다.');
        const id=quizRewardId(day,topic);
        if (!Number.isInteger(choice) || quizQuestion(day,topic)?.[2]!==choice) return [null,false];
        const earned=saved.club.quizEarned ||= [];
        if (earned.includes(id)) return [null,true];
        earned.push(id);
        return [saved,true];
      });
      publish();
      return correct;
    },
    async nextKickoff() {
      const fixture = await edit(saved => {
        const season = active(saved);
        const now = nowFor(saved);
        if (season.fixtures.some(f=>f.kickoff <= now && now < f.kickoff+LIVE_MS)) {
          throw new Error('지금 진행 중인 경기가 끝나면 다음 경기로 이동할 수 있습니다.');
        }
        const next = season.fixtures.find(f=>f.kickoff>now);
        if (!next) throw new Error('남은 예정 경기가 없습니다.');
        saved.offset = next.kickoff-clock();
        return [saved,next];
      });
      publish();
      return fixture;
    },
    archive(id) {
      const saved = read();
      return {season:saved.seasons.find(s=>s.id===id),results:saved.results[id]||{}};
    },
    async nextSeason() {
      await edit(saved => {
        const previous = active(saved);
        const now = nowFor(saved);
        const results = resultList(saved,previous);
        if (!seasonFinished(previous,results,now)) throw new Error('남은 경기를 모두 마쳐 주세요.');
        const {club} = saved;
        const played = standings(previous,results,now).find(row=>row.id==='local').p;
        const ids=saved.rewardsFrom ? matchRewardIds(previous,results,now,'local',saved.rewardsFrom) :
          MILESTONES.filter(count=>played>=count).map(count=>'g-'+previous.id+'-'+count);
        for (const id of ids) {
          if (!club.receiptIds.includes(id)) club.pastPacks.push(id);
        }
        club.name = club.nextName || club.name;
        club.owner = club.nextOwner || club.owner;
        club.nextName = club.nextOwner = '';
        const number = previous.number+1;
        const next = makeSeason(number,teamList(club,number),now);
        const prior=history(saved,previous).at(-1) || carriedLineup(previous,'local');
        if (validateLineup(prior?.lineup,club.owned,cards)) {
          next.lineupEffectiveAt=now;
          next.carriedLineups={local:prior};
        }
        saved.seasons.push(next);
        return [saved];
      });
      publish();
    }
  };
}
