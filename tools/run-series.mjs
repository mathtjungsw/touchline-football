import {appendFileSync} from 'node:fs';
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
}else if(process.env.GITHUB_EVENT_NAME!=='schedule'||process.env.GITHUB_REF!=='refs/heads/main'||!inWindow(Date.now())){
  console.log('No release outside scheduled window');
  process.exit(0);
}
const db=getFirestore(initializeApp({projectId:'gen-lang-client-0634266978'}));
try{
  const result=await release(db,{check,verify:check?async()=>{}:verifyAssets});
  console.log(result);
  if(!check&&result==='finished')appendFileSync(process.env.GITHUB_OUTPUT,'finished=true\n');
}catch(e){
  if(e.code!==8&&!/quota exceeded|RESOURCE_EXHAUSTED/i.test(e.message))throw e;
  console.log('::warning::Firestore quota exhausted. No further operations today. Recheck on next scheduled run.');
}finally{await db.terminate();}
