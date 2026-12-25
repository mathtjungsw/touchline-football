import {createRequire} from 'node:module';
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
}else if(!process.argv.includes('--local-release')||process.env.GITHUB_ACTIONS||!inWindow(Date.now())){
  console.log('No release outside scheduled window');
  process.exit(0);
}
if(!process.env.GITHUB_ACTIONS && !process.env.GOOGLE_APPLICATION_CREDENTIALS && process.env.FBTOOLS){
  const require=createRequire(import.meta.url);
  const account=require(process.env.FBTOOLS+'/auth.js').getGlobalDefaultAccount();
  if(!account)throw Error('Firebase CLI login required');
  const file=await require(process.env.FBTOOLS+'/defaultCredentials.js').getCredentialPathAsync(account);
  if(!file)throw Error('Firebase CLI credentials unavailable');
  process.env.GOOGLE_APPLICATION_CREDENTIALS=file;
}
const db=getFirestore(initializeApp({projectId:'gen-lang-client-0634266978'}));
try{
  const result=await release(db,{check,verify:check?async()=>{}:verifyAssets});
  console.log(result);
}catch(e){
  if(e.code!==8&&!/quota exceeded|RESOURCE_EXHAUSTED/i.test(e.message))throw e;
  console.log('::warning::Firestore quota exhausted. No further operations today. Recheck on next scheduled run.');
}finally{await db.terminate();}
