import {initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {inWindow,release,verifyAssets,validate} from './series.mjs';
import {allCardSeasons} from '../src/catalog.js';

const check=process.argv.includes('--check');
if(check){
  for(const s of allCardSeasons.slice(9)){
    validate(s);
    await verifyAssets(s.season);
    console.log(s.season,'assets OK');
  }
}else if(!(process.argv.includes('--local-release')||process.argv.includes('--release'))||process.env.GITHUB_ACTIONS||!inWindow(Date.now())){
  console.log('No release outside scheduled window');
  process.exit(0);
}
const db=getFirestore(initializeApp({projectId:'gen-lang-client-0634266978'}));
try{
  if(process.argv.includes('--review-live')){
    if(check||!inWindow(Date.now()))throw Error('LIVE review outside release window');
    const {publishRevision}=await import('./live-review.mjs');
    await publishRevision(db);
    console.log('LIVE revision verified');
  }else{
  const result=await release(db,{check,verify:check?async()=>{}:verifyAssets});
  console.log(result);
  }
}catch(e){
  if(e.code!==8&&!/quota exceeded|RESOURCE_EXHAUSTED/i.test(e.message))throw e;
  console.log('::warning::Firestore quota exhausted. No further operations today. Recheck on next scheduled run.');
}finally{await db.terminate();}
