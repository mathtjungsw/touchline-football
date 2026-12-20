import {initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {settleDue} from './sealed.mjs';
import {sealedFrom} from '../src/fa.js';
const db=getFirestore(initializeApp({projectId:'gen-lang-client-0634266978'}));
const now=Date.now();
if(process.env.GITHUB_EVENT_NAME==='workflow_dispatch'){
  const r=await db.doc('faDays/'+sealedFrom).get();
  if(!r.exists)throw Error('Missing opening auction');
  console.log('FA schedule verified');
}
await settleDue(db,now);
