import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {allCardSeasons,catalogRelease} from '../src/catalog.js';
import {liveStatus} from '../src/live-edition.js';
import {FieldValue} from 'firebase-admin/firestore';
import {catalogBuckets} from './card-release.mjs';
import {renewalPriceTable} from './renewal-prices.mjs';
import {validate,verifyAssets,inWindow} from './series.mjs';
import {createHash} from 'node:crypto';

const live=allCardSeasons.find(s=>s.season===liveStatus.season);
// Compare the published snapshot with a reviewed set of base ratings. Player progress
// is keyed separately by card ID and is never an input to this operation.
export function compareRevision(previous,current,phase){
  const before=new Map(previous.map(c=>[c.id,c]));
  assert.equal(before.size,current.length);
  return Object.fromEntries(current.map(c=>{
    const prior=before.get(c.id);
    assert.ok(prior && prior.position===c.position && prior.sourceQid===c.sourceQid,c.id);
    const delta=c.overall-prior.overall;
    assert.ok(Number.isInteger(delta) && (phase==='final'||Math.abs(delta)<=2),c.id);
    if(phase!=='final')assert.equal(c.tier,prior.tier,c.id);
    const skills=Object.fromEntries(Object.entries(c.attributes).map(([k,v])=>[k,v-prior.attributes[k]]).filter(([,d])=>d));
    return [c.id,{delta,skills}];
  }));
}
export async function publishRevision(db){
  const {phase,verified,season,asOf}=liveStatus;
  const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  assert.ok(verified && ['spring','final'].includes(phase) && asOf<=today && inWindow(Date.now()));
  validate(live);
  await verifyAssets(season);
  const index=db.doc('cardRegistries/'+catalogRelease+'/seasons/'+season);
  const settings=db.doc('system/league'),notice=db.doc('cardGrantNotices/TLLive2026'+phase);
  const groups=catalogBuckets(live),buckets=Object.fromEntries(groups.map(g=>[g.key,g.hash]));
  const hash=createHash('sha256').update(JSON.stringify(buckets)).digest('hex');
  const table=renewalPriceTable(live);
  await db.runTransaction(async tx=>{
    const [cfg,old,sent,clubs]=await tx.getAll(settings,index,notice,db.doc('system/roster'));
    assert.ok(cfg.get('cardSeasons').includes(season)&&old.exists);
    if(sent.exists){assert.equal(old.get('hash'),hash);return;}
    assert.equal(old.get('livePhase')||'winter',phase==='spring'?'winter':'spring');
    assert.deepEqual(Object.keys(old.get('cards')).sort(),live.cards.map(c=>c.id).sort());
    for(const {hash,cards} of groups)tx.set(index.collection('blocks').doc(hash),{hash,cards});
    tx.set(index.collection('blocks').doc('contract-renewals-v2'),table);
    tx.update(index,{hash,buckets,cards:Object.fromEntries(live.cards.map(c=>[c.id,c.tier])),livePhase:phase});
    tx.update(settings,{liveRevision:phase});
    tx.create(notice,{at:FieldValue.serverTimestamp(),targets:Object.keys(clubs.get('members')),
      message:'2026–27 선수 카드 '+(phase==='final'?'최종 확정':'중간 평가')+' [클릭]',
      details:asOf+' 기준 선수 평가를 반영했습니다. 로고를 눌러 새로고침한 뒤 카드 상세에서 변경 내역을 확인하세요. 강화·훈련과 계약 기록은 유지됩니다.'});
    assert.ok(inWindow(Date.now()));
  });
  assert.equal((await index.get()).get('hash'),hash);
}
if(process.argv.includes('--snapshot-live')){
  await writeFile('.research/pc/live-before.json',JSON.stringify(live.cards),{flag:'wx'});
}
if(process.argv.includes('--compare-live')){
  const previous=JSON.parse(await readFile('.research/pc/live-before.json'));
  const diff=compareRevision(previous,live.cards,liveStatus.phase);
  const path='data/players-2026-27.json';
  const source=JSON.parse(await readFile(path));
  for(const c of source.cards){
    c.liveDelta=diff[c.id].delta;
    c.liveSkills=diff[c.id].skills;
  }
  await writeFile(path,JSON.stringify(source)+'\n');
}
