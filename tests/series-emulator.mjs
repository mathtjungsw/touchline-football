import assert from 'node:assert/strict';
import {initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {release,inWindow} from '../tools/series.mjs';
import {expandedCardSeasons,catalogRelease,allCardSeasons,dataset} from '../src/catalog.js';
import {syncEditions,cards} from '../src/card-data.js';
import {collectionIndex,knownCards,acquiredProgress} from '../src/club-collection.js';
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8280';
const db=getFirestore(initializeApp({projectId:'demo-series-'+Date.now()}));
const cfg=db.doc('system/league'),base='cardRegistries/'+catalogRelease;
try{
  const start=Date.parse('2027-02-04T07:30:00Z');
  assert.ok(!inWindow(start-1)&&!inWindow(start+25*60000));
  await cfg.set({catalogRelease,cardSeasons:expandedCardSeasons});
  await db.doc(base).set({cards:17640});
  await db.doc('system/roster').set({members:Object.fromEntries(Array.from({length:10},(_,i)=>['club'+i,{}]))});
  const options={winterVerified:true,now:()=>start,verify:async()=>{}};
  assert.equal(await release(db,{...options,check:true}),'read only');
  let n=0;
  await assert.rejects(release(db,{...options,now:()=>start+(++n>5?1800000:0)}),/outside KST/);
  const index=db.doc(base+'/seasons/2019-20');
  assert.equal((await index.get()).exists,false);
  assert.equal((await index.collection('blocks').get()).size,3);
  assert.equal((await db.collection('cardGrantJobs').get()).size,0);
  assert.equal(collectionIndex().rows.length,17640);
  const progress=acquiredProgress({owned:[dataset.cards[10].id]});
  for(let i=0;i<18;i++){
    options.now=()=>start+i*86400000;
    if(i===7 && !(await import('../src/live-edition.js')).liveStatus.verified){
      assert.equal(await release(db,{...options,winterVerified:false}),'awaiting winter verification');
      assert.equal((await cfg.get()).get('cardSeasons').length,16);
    }
    assert.equal(await release(db,options),i===17?'finished':'published');
    const c=(await cfg.get()).data();
    syncEditions(c);
    const size=allCardSeasons.slice(0,10+i).reduce((a,s)=>a+s.cards.length,0);
    assert.equal(cards.size,size);
    assert.equal(c.keepers.length,size/10);
    assert.equal(collectionIndex().rows.length,size);
    if(i===0)assert.equal(await release(db,options),'already released');
  }
  assert.equal(await release(db,options),'finished');
  assert.equal((await db.collection('cardGrantJobs').get()).size,18);
  const gifts=await db.collection('clubs/club0/gifts').get();
  assert.equal(gifts.size,18);
  for(const gift of gifts.docs){
    const packs=await gift.ref.collection('packs').get();
    assert.equal(packs.size,30);
    for(const pack of packs.docs)for(const tier of ['B','C'])
      assert.deepEqual(pack.get(tier),pack.get('cards').filter(id=>cards.get(id).tier===tier));
    assert.ok(packs.docs.every(p=>p.get('cards').length===3&&p.get('cards').every(id=>cards.has(id))));
  }
  const full=acquiredProgress({progress,owned:[...cards.keys()]});
  assert.equal(full.seen.length,8756);
  assert.equal(knownCards({progress:full}).size,52520);
  console.log('PASS');
}finally{await db.terminate();}
