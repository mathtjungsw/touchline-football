import {initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {settleDue} from './sealed.mjs';
import {appendFileSync} from 'node:fs';
import {faDay,faClose,sealedFrom} from '../src/fa.js';
const db=getFirestore(initializeApp({projectId:'gen-lang-client-0634266978'}));
const now=Date.now();
if(process.env.GITHUB_EVENT_NAME==='workflow_dispatch'){
  const r=await db.doc('faDays/'+sealedFrom).get();
  if(!r.exists)throw Error('Missing opening auction');
  console.log('FA schedule verified');
}
await settleDue(db,now);
const day=faDay(now);
if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'settled='+ (now>=faClose(day)?day:day-1)+'\n');
