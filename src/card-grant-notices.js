import {Timestamp,where,collection,doc,documentId,limit,orderBy,query,serverTimestamp,startAfter} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
const {getDocFromServer,getDocsFromServer,runTransaction}=measured('card-grant-notices');

export const GRANT_NOTICE_PAGE_SIZE=10;
const noticeCollection='cardGrantNotices';
const cursorPath=(db,uid)=>doc(db,'cardGrantNoticeReads',uid);

export function publishGrantNotice(db,job) {
  if (!job.announce) return;
  const path=doc(db,noticeCollection,job.id);
  return runTransaction(db,async tx=>{
    const posted=await tx.get(path);
    if (posted.exists()) return;
    if (job.targets?.length>8) tx.set(doc(db,'cardGrantChecks',job.id),{at:serverTimestamp()});
    tx.set(path,{message:job.reason,...(job.details?{details:job.details}:{}),targets:job.targets,at:serverTimestamp()});
  });
}

const localKey=(db,uid)=>'tl:grant-read:'+db.app.options.projectId+':'+uid;
function later(a,b){
  return a && (!b || a.at.valueOf()>b.at.valueOf() || (a.at.isEqual(b.at) && a.notice>b.notice));
}
function localRead(db,uid){
  try{
    const {seconds,nanos,notice}=JSON.parse(localStorage.getItem(localKey(db,uid)));
    if(/^[A-Za-z0-9]{20}$/.test(notice))return {at:new Timestamp(seconds,nanos),notice};
  }catch{}
}

export async function readGrantNotices(db,uid) {
  let cursor=(await getDocFromServer(cursorPath(db,uid))).data();
  const local=localRead(db,uid);
  if(later(local,cursor)){
    cursor=local;
    void acknowledgeGrantNotices(db,uid,{id:local.notice,at:local.at}).catch(()=>{});
  }
  const page=await getDocsFromServer(query(collection(db,noticeCollection),where('targets','array-contains',uid),orderBy('at'),orderBy(documentId()),
    ...(cursor ? [startAfter(cursor.at,cursor.notice)] : []),limit(GRANT_NOTICE_PAGE_SIZE)));
  return page.docs.map(record=>({id:record.id,message:record.get('message'),at:record.get('at'),
    ...(record.get('details')?{details:record.get('details')}:{})}));
}

export function acknowledgeGrantNotices(db,uid,notice) {
  const path=cursorPath(db,uid);
  const next={at:notice.at,notice:notice.id};
  try{
    if(later(next,localRead(db,uid)))localStorage.setItem(localKey(db,uid),JSON.stringify({
      seconds:notice.at.seconds,nanos:notice.at.nanoseconds,notice:notice.id,
    }));
  }catch{}
  return runTransaction(db,async tx=>{
    const cursor=(await tx.get(path)).data();
    if(later(next,cursor))tx.set(path,next);
  });
}
