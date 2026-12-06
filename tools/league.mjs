import { readFile } from 'node:fs/promises';
import { randomBytes, randomFillSync } from 'node:crypto';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  createStarter, defaultLineup, EXCHANGES_PER_POSITION, LIVE_MS, makeSeason, MILESTONES, packFor, POSITIONS,
} from '../src/game.js';

const [, , command, ...argv] = process.argv;
const args = Object.fromEntries(argv.map(arg => arg.slice(2).split(/=(.*)/s).slice(0,2)));
const emulator = argv.includes('--emulator');
const projectId = args.project || (emulator ? 'demo-touchline' : '');
if (!projectId || (emulator && !projectId.startsWith('demo-')) || (!emulator && projectId.startsWith('demo-'))) {
  throw new Error('프로젝트를 명시해 주세요. 예: npm run league -- init --emulator');
}
if (emulator) process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8280';
else if (process.env.FIRESTORE_EMULATOR_HOST) throw new Error('운영 프로젝트 지정과 에뮬레이터 설정을 함께 사용하지 마세요.');
const dataset = JSON.parse(await readFile(new URL('../data/players-2010-11.json', import.meta.url),'utf8')).cards;
const cards = new Map(dataset.map(card => [card.id,card]));
const app = initializeApp(emulator ? {projectId} : {projectId,credential:applicationDefault()});
const db = getFirestore(app);
const system = db.doc('system/league');
const random = () => randomFillSync(Buffer.alloc(4)).readUInt32LE()/4294967296;
function generate(position) {
  return packFor(dataset,random,position);
}

async function init() {
  const initial = await system.get();
  if (!initial.exists) {
    await system.create({seasonId:'',starterIds:createStarter(dataset),keepers:dataset.filter(c=>c.position==='GK').map(c=>c.id)});
  }
  const count = Number(args.invites||8);
  if (!Number.isInteger(count) || count<1 || count>8) throw new Error('초대 코드 수는 1~8이어야 합니다.');
  const batch = db.batch();
  const codes = Array.from({length:count},()=>emulator ? 'touchline-test-'+randomBytes(7).toString('hex') : randomBytes(16).toString('hex'));
  for (const code of codes) {
    batch.create(db.doc('invites/'+code),{ownerUid:''});
    batch.create(db.doc('invites/'+code+'/packs/welcome'),{kind:'welcome',cards:generate()});
  }
  await batch.commit();
  console.log('초대 코드');
  for (const code of codes) console.log(code);
}

async function startSeason() {
  const current = (await system.get()).data();
  if (!current) throw new Error('리그를 먼저 초기화해 주세요.');
  const people = (await db.collection('clubs').orderBy('createdAt').limit(9).get()).docs;
  if (people.length<2 || people.length>8) throw new Error('등록된 구단이 2~8개여야 합니다.');
  const previousId = current.seasonId;
  const number = previousId ? Number(previousId.slice(1))+1 : 1;
  const now = Date.now();
  const first = args.first ? Date.parse(args.first) : undefined;
  if (args.first && (!Number.isFinite(first) || (!emulator && first<=now))) {
    throw new Error('첫 경기 시각은 ISO 형식의 미래 시간이어야 합니다.');
  }
  let previousTable = new Map();
  if (previousId) {
    const previous = (await db.doc('seasons/'+previousId).get()).data();
    const results = await db.collection('seasons/'+previousId+'/results').count().get();
    if (previous.fixtures.length!==results.data().count || previous.fixtures.some(f=>f.kickoff+LIVE_MS>now)) {
      throw new Error('이전 시즌의 모든 경기가 종료되어야 합니다.');
    }
    previousTable = new Map((await db.collection('seasons/'+previousId+'/table').get()).docs.map(doc=>[doc.id,doc.data().p]));
  }
  const teams = people.map(doc=>{
    const club = doc.data();
    return {id:doc.id,name:club.nextName||club.name,owner:club.nextOwner||club.owner,lineup:defaultLineup(club.owned,cards)};
  });
  const season = makeSeason(number,teams,now,first);
  const batch = db.batch();
  const base = 'seasons/'+season.id;
  batch.create(db.doc(base),season);
  batch.update(system,{seasonId:season.id},{lastUpdateTime:(await system.get()).updateTime});
  for (const fixture of season.fixtures) batch.create(db.doc(base+'/fixtures/'+fixture.id),fixture);
  for (const [index,doc] of people.entries()) {
    const club = doc.data();
    const team = teams[index];
    const pastPacks = [...club.pastPacks];
    for (const count of MILESTONES.filter(count=>(previousTable.get(team.id)||0)>=count)) {
      const id = 'g-'+previousId+'-'+count;
      if (!club.receiptIds.includes(id)) pastPacks.push(id);
    }
    batch.update(doc.ref,{name:team.name,owner:team.owner,nextName:'',nextOwner:'',pastPacks},{lastUpdateTime:doc.updateTime});
    batch.create(db.doc(base+'/table/'+team.id),{p:0,lastMatch:''});
    const own = season.fixtures.filter(f=>f.home===team.id || f.away===team.id);
    for (const count of MILESTONES.filter(count=>own.length>=count)) {
      batch.create(db.doc('invites/'+club.invite+'/packs/g-'+season.id+'-'+count),{
        kind:'reward',seasonId:season.id,milestone:count,unlockAt:own[count-1].kickoff+LIVE_MS,cards:generate(),
      });
    }
    for (const pos of POSITIONS) {
      for (let i=0;i<EXCHANGES_PER_POSITION;i++) {
        batch.create(db.doc('invites/'+club.invite+'/packs/p-'+season.id+'-'+pos+'-'+i),{
          kind:'position',seasonId:season.id,position:pos,cards:generate(pos),
        });
      }
    }
  }
  await batch.commit();
  console.log(season.number+'시즌 · '+teams.length+'개 구단 · '+season.fixtures.length+'경기');
  console.log('첫 경기 '+new Intl.DateTimeFormat('ko-KR',{dateStyle:'full',timeStyle:'short',timeZone:'Asia/Seoul'}).format(season.fixtures[0].kickoff));
}
try {
  if (command==='init') await init();
  else if (command==='start') await startSeason();
  else throw new Error('init 또는 start를 지정해 주세요.');
} finally {
  await db.terminate();
}
