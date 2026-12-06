import { readFile } from 'node:fs/promises';
import { randomBytes, randomFillSync } from 'node:crypto';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  createStarter,defaultLineup,ENGINE_VERSION,EXCHANGES_PER_POSITION,LIVE_MS,MILESTONES,nextMatchSlot,ONLINE_ROUNDS,packFor,POSITIONS,roundKickoff,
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
function prepareSeasonPacks(batch,code,seasonId) {
  const base='invites/'+code+'/packs/';
  for (const count of MILESTONES) {
    batch.create(db.doc(base+'g-'+seasonId+'-'+count),{
      kind:'reward',seasonId,milestone:count,unlockAt:0,cards:generate(),
    });
  }
  for (const pos of POSITIONS) {
    for (let i=0;i<EXCHANGES_PER_POSITION;i++) batch.create(db.doc(base+'p-'+seasonId+'-'+pos+'-'+i),{
      kind:'position',seasonId,position:pos,cards:generate(pos),
    });
  }
}

async function init() {
  const initial = await system.get();
  if (!initial.exists) {
    await system.create({seasonId:'',starterIds:createStarter(dataset),keepers:dataset.filter(c=>c.position==='GK').map(c=>c.id)});
  }
  const count = Number(args.seats||args.invites||8);
  if (!Number.isInteger(count) || count<1 || count>8) throw new Error('참가 자리 수는 1~8이어야 합니다.');
  const existing=(await db.collection('invites').count().get()).data().count;
  if (existing+count>8) throw new Error('이 리그에는 참가 자리를 최대 8개까지 만들 수 있습니다.');
  const batch = db.batch();
  const codes = Array.from({length:count},()=>emulator ? 'touchline-test-'+randomBytes(7).toString('hex') : randomBytes(16).toString('hex'));
  for (const code of codes) {
    batch.create(db.doc('invites/'+code),{ownerUid:''});
    batch.create(db.doc('invites/'+code+'/packs/welcome'),{kind:'welcome',cards:generate()});
    prepareSeasonPacks(batch,code,initial.data()?.seasonId || 's1');
  }
  await batch.commit();
  console.log('등록할 수 있는 참가 자리 '+count+'개를 준비했습니다.');
}

async function startSeason() {
  const config = await system.get();
  const current = config.data();
  if (!current) throw new Error('리그를 먼저 초기화해 주세요.');
  const people = (await db.collection('clubs').orderBy('createdAt').limit(9).get()).docs;
  if (people.length<2 || people.length>8) throw new Error('등록된 구단이 2~8개여야 합니다.');
  const firstSeason = current.seasonId ? null : await db.doc('seasons/s1').get();
  const previousId = current.seasonId || (firstSeason.exists ? 's1' : '');
  if (!previousId) throw new Error('첫 시즌은 구단 두 팀이 등록하면 자동으로 열립니다.');
  const number = previousId ? Number(previousId.slice(1))+1 : 1;
  const now = Date.now();
  const previousDoc = firstSeason || await db.doc('seasons/'+previousId).get();
  const previous = previousDoc.data();
  const results = await db.collection('seasons/'+previousId+'/results').count().get();
  if ((previous.rolling && previous.published!==previous.rounds) ||
    previous.fixtures.length!==results.data().count || previous.fixtures.some(f=>f.kickoff+LIVE_MS>now)) {
    throw new Error('이전 시즌의 모든 경기가 종료되어야 합니다.');
  }
  const previousTable = new Map((await db.collection('seasons/'+previousId+'/table').get()).docs.map(doc=>[doc.id,doc.data().p]));
  const invites = (await db.collection('invites').get()).docs;
  const roster = await db.doc('system/roster').get();
  const firstKickoff = nextMatchSlot(now);
  const season = {id:'s'+number,number,seed:now,engine:ENGINE_VERSION,rolling:true,openedAt:now,
    firstKickoff,rounds:ONLINE_ROUNDS,published:0,nextAt:firstKickoff,fixtures:[],rests:[],roundFixtures:[],byMatch:{}};
  const batch = db.batch();
  batch.create(db.doc('seasons/'+season.id),season);
  batch.update(system,{seasonId:season.id},{lastUpdateTime:config.updateTime});
  if (previous.rolling) {
    const cutoff=roundKickoff(previous.firstKickoff,previous.rounds-1);
    const teams=people.filter(doc=>doc.data().createdAt.toMillis()<cutoff).map(doc=>{
      const club=doc.data();
      return {id:doc.id,name:club.name,owner:club.owner,lineup:defaultLineup(club.owned,cards)};
    });
    const byeSlots=previous.rests.map((id,i)=>({id,round:i+1,kickoff:roundKickoff(previous.firstKickoff,i)}));
    batch.update(previousDoc.ref,{teams,byeSlots},{lastUpdateTime:previousDoc.updateTime});
  }
  const enrolled = {};
  for (const doc of people) {
    const club = doc.data();
    const name = club.nextName||club.name, owner=club.nextOwner||club.owner;
    enrolled[doc.id]={name,owner,at:club.createdAt};
    const pastPacks = [...club.pastPacks];
    for (const count of MILESTONES.filter(count=>(previousTable.get(doc.id)||0)>=count)) {
      const id = 'g-'+previousId+'-'+count;
      if (!club.receiptIds.includes(id)) pastPacks.push(id);
    }
    batch.update(doc.ref,{name,owner,nextName:'',nextOwner:'',pastPacks},{lastUpdateTime:doc.updateTime});
  }
  if (roster.exists) batch.update(roster.ref,{members:enrolled},{lastUpdateTime:roster.updateTime});
  else batch.create(roster.ref,{members:enrolled});
  for (const invite of invites) prepareSeasonPacks(batch,invite.id,season.id);
  await batch.commit();
  console.log(season.number+'시즌 · '+people.length+'개 구단 · '+season.rounds+'라운드');
  console.log('첫 경기 '+new Intl.DateTimeFormat('ko-KR',{dateStyle:'full',timeStyle:'short',timeZone:'Asia/Seoul'}).format(firstKickoff));
}
try {
  if (command==='init') await init();
  else if (command==='start') await startSeason();
  else throw new Error('init 또는 start를 지정해 주세요.');
} finally {
  await db.terminate();
}
