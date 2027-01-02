import assert from 'node:assert/strict';
import {createHash,randomInt} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {FieldValue} from 'firebase-admin/firestore';
import {allCardSeasons as editions,availableCards,catalogRelease} from '../src/catalog.js';
import {ODDS,packFor} from '../src/game.js';
import {catalogBuckets} from './card-release.mjs';
import {renewalPriceTable} from './renewal-prices.mjs';
import {liveStatus} from '../src/live-edition.js';

const sha=b=>createHash('sha256').update(b).digest('hex');
const random=()=>randomInt(4294967296)/4294967296;
const key=year=>'TLSeason'+year.replace('-','x')+'Pack1';
const root='cardRegistries/'+catalogRelease;
const years=editions.map(e=>e.season);
const clock=now=>new Date(now+9*3600000).toISOString();
export const inWindow=now=>{const t=clock(now).slice(11,16);return t>='16:30'&&t<'16:55';};

export function validate(s){
  const y=Number(s.season.slice(0,4));
  const leagues={'ENG-PL':20,'ESP-LL':20,'DEU-BL':18,'ITA-SA':y<2004?18:20,'FRA-L1':y<2002||y>=2023?18:20};
  const n=Object.values(leagues).reduce((a,b)=>a+b,0);
  for(const [code,total] of Object.entries(leagues))assert.equal(s.clubs.filter(c=>c.league===code).length,total,code);
  assert.equal(new Set(s.clubs.map(c=>c.id)).size,n);
  assert.equal(s.clubs.length,n);
  assert.equal(s.cards.length,n*20);
  assert.equal(new Set(s.cards.map(c=>c.id)).size,n*20);
  const ids=s.cards.map(c=>c.sourceQid).filter(Boolean);
  assert.equal(new Set(ids).size,ids.length);
  for(const club of s.clubs){
    const rows=s.cards.filter(c=>c.clubId===club.id);
    assert.equal(rows.length,20);
    assert.equal(rows.filter(c=>c.position==='GK').length,2);
    const starters=rows.filter(c=>c.squadRole==='starter');
    assert.deepEqual(['GK','DF','MF','FW'].map(p=>starters.filter(c=>c.position===p).length),[1,4,4,2]);
  }
  for(const c of s.cards){
    assert.ok(c.id.startsWith('euro-'+s.season+'-') && /[가-힣]/.test(c.nameKo)&&c.positions&&c.scouting.foot,c.id);
    assert.ok(ODDS.some(([t])=>t===c.tier)&&Object.values(c.attributes).every(v=>Number.isInteger(v)&&v>0&&v<=20),c.id);
    if(c.country==='KR')assert.ok(['S','SS'].includes(c.tier)&&c.overall>=85&&c.scouting.trait,c.id);
  }
}
export async function verifyAssets(year){
  const url='https://mathtjungsw.github.io/touchline-football/';
  const get=async path=>{
    const r=await fetch(url+path,{signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw Error(path+' '+r.status);
    return Buffer.from(await r.arrayBuffer());
  };
  const local=JSON.parse(await readFile('dist/series.json'))[year];
  assert.deepEqual(JSON.parse(await get('series.json'))[year],local);
  assert.equal(Object.keys(local.hashes).length,11);
  for(const [file,hash] of Object.entries(local.hashes))
    assert.equal(sha(await get('cards/'+local.version+'/'+file)),hash,file);
}
async function audit(db,year){
  const id=key(year);
  const [job,notice]=await db.getAll(db.doc('cardGrantJobs/'+id),db.doc('cardGrantNotices/'+id));
  assert.ok(job.exists&&notice.exists);
  const targets=job.get('targets');
  assert.deepEqual(notice.get('targets'),targets);
  assert.equal(notice.get('message'),job.get('reason'));
  assert.equal(notice.get('details'),job.get('details'));
  const docs=await db.getAll(...targets.flatMap(uid=>[db.doc('clubs/'+uid+'/gifts/'+id),db.doc('cardGrants/'+id+'_'+uid)]));
  for(let i=0;i<docs.length;i+=2){
    const gift=docs[i].data();
    assert.equal(gift.prepared,30);
    assert.equal(gift.opened+gift.remaining,30);
    assert.equal(docs[i+1].get('quantity'),30);
  }
  console.log(year,'verified',targets.length,'clubs');
}
export async function release(db,{now=Date.now,verify=verifyAssets,check=false,winterVerified=false}={}){
  const start=now(),day=clock(start).slice(0,10);
  const guard=()=>{const t=now();assert.ok(inWindow(t)&&clock(t).startsWith(day),'outside KST release window');};
  if(!check)guard();
  const settings=db.doc('system/league'),registry=db.doc(root);
  const [cfg,reg]=await db.getAll(settings,registry);
  const config=cfg.data(),active=config.cardSeasons;
  assert.equal(config.catalogRelease,catalogRelease);
  assert.ok(active.length>=9&&active.length<=years.length);
  assert.deepEqual(active,years.slice(0,active.length));
  if(active.length>9)await audit(db,active.at(-1));
  if(active.length===years.length)return 'finished';
  if(reg.get('lastReleaseDay')>=day)return 'already released';
  assert.ok(!config.catalogMaintenance&&!config.packsPaused);
  const s=editions[active.length],year=s.season,id=key(year);
  if(year==='2026-27'&&!check && (day<'2027-02-03'||!(liveStatus.verified || (winterVerified && process.env.FIRESTORE_EMULATOR_HOST))))return 'awaiting winter verification';
  validate(s);
  await verify(year);
  const index=db.doc(root+'/seasons/'+year),groups=catalogBuckets(s);
  const buckets=Object.fromEntries(groups.map(g=>[g.key,g.hash]));
  const parts=groups.map(({hash,cards})=>[hash,{hash,cards}]);
  parts.push(['contract-renewals-v2',renewalPriceTable(s)]);
  const refs=parts.map(([name])=>index.collection('blocks').doc(name));
  const found=await db.getAll(...refs,{fieldMask:['hash']});
  console.log(day,year,'missing',found.filter(d=>!d.exists).length,'of',refs.length);
  if(check)return 'read only';
  for(const [i,d] of found.entries()){
    if(d.exists){assert.equal(d.get('hash'),parts[i][1].hash);continue;}
    guard();
    await refs[i].create(parts[i][1]);
  }
  guard();
  const staged=await db.getAll(...refs);
  staged.forEach((d,i)=>assert.deepEqual(d.data(),parts[i][1]));
  const cardSeasons=[...active,year],deck=availableCards({cardSeasons});
  const reason=year+'시즌 선수 카드 출시 · 30팩 지급 [클릭]';
  const details=['• 유럽 5대 리그 '+s.clubs.length+'개 구단의 선수 카드 '+s.cards.length.toLocaleString('en-US')+'장을 추가했습니다.',
    '• '+[...cardSeasons].sort()[0]+'부터 '+[...cardSeasons].sort().at(-1)+'까지 총 '+deck.length.toLocaleString('en-US')+'장을 수집할 수 있습니다.',
    ...(year==='2026-27'?['• LIVE 카드는 실제 활약에 따라 능력치가 변동되며 시즌 종료 후 등급을 확정합니다.']:[]),
    '• 일반 카드팩 30개를 지급했습니다. 카드팩 → 팩 보관함에서 확인하세요.',
    '• 새 시즌을 포함한 전체 공개 시즌에서 총 90장을 추첨합니다. 중복 카드는 교환권으로 지급됩니다.'].join('\n');
  guard();
  await db.runTransaction(async tx=>{
    const [current,prior,roster]=await tx.getAll(settings,registry,db.doc('system/roster'));
    assert.ok(current.updateTime.isEqual(cfg.updateTime)&&prior.updateTime.isEqual(reg.updateTime));
    const targets=Object.keys(roster.get('members')).sort();
    const at=FieldValue.serverTimestamp(),common={quantity:30,kind:'pack',operator:'touchline-ops-series',reason,at};
    const pending=[];
    const add=(path,data)=>pending.push([path,data]);
    assert.ok(targets.length>0&&targets.length<=15);
    add('cardGrantJobs/'+id,{...common,details,targets,announce:true,catalogRelease});
    const tiers=new Map(deck.map(c=>[c.id,c.tier]));
    for(const uid of targets){
      const gift='clubs/'+uid+'/gifts/'+id;
      add(gift,{quantity:30,prepared:30,opened:0,remaining:30,pending:false,at});
      for(let index=0;index<30;index++){
        const cards=packFor(deck,random,'',ODDS);
        add(gift+'/packs/'+index,{index,cards,B:cards.filter(k=>tiers.get(k)==='B'),C:cards.filter(k=>tiers.get(k)==='C')});
      }
      add('cardGrants/'+id+'_'+uid,{...common,job:id,uid});
    }
    if(targets.length>8)add('cardGrantChecks/'+id,{at});
    add('cardGrantNotices/'+id,{message:reason,details,targets,at});
    add(root+'/calendar/'+day,{year,id,at,count:targets.length});
    add(index.path,{hash:sha(JSON.stringify(buckets)),buckets,cards:Object.fromEntries(s.cards.map(c=>[c.id,c.tier])),count:s.cards.length});
    const change={cardSeasons,keepers:deck.filter(c=>c.position==='GK').map(c=>c.id)};
    assert.ok(pending.length+2<500&&Buffer.byteLength(JSON.stringify([pending,change]))<4000000);
    for(const [path,data] of pending)tx.create(db.doc(path),data);
    tx.update(settings,change);
    tx.update(registry,{seasons:cardSeasons,cards:deck.length,format:2,lastReleaseDay:day});
    guard();
    console.log('commit',year,targets.length,'clubs',pending.length+2,'writes');
  },{maxAttempts:1});
  await audit(db,year);
  return cardSeasons.length===years.length?'finished':'published';
}
