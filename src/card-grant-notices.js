import {collection,doc,documentId,getDocFromServer,getDocsFromServer,limit,orderBy,query,runTransaction,serverTimestamp,startAfter} from 'firebase/firestore';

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
    tx.set(path,{message:job.reason,at:serverTimestamp()});
  });
}

export async function readGrantNotices(db,uid) {
  const cursor=(await getDocFromServer(cursorPath(db,uid))).data();
  const page=await getDocsFromServer(query(collection(db,noticeCollection),orderBy('at'),orderBy(documentId()),
    ...(cursor ? [startAfter(cursor.at,cursor.notice)] : []),limit(GRANT_NOTICE_PAGE_SIZE)));
  return page.docs.map(record=>({id:record.id,...record.data()}));
}

export function acknowledgeGrantNotices(db,uid,notice) {
  const path=cursorPath(db,uid);
  return runTransaction(db,async tx=>{
    const cursor=(await tx.get(path)).data();
    if (cursor && (cursor.at.valueOf()>notice.at.valueOf() ||
      (cursor.at.isEqual(notice.at) && cursor.notice>=notice.id))) return;
    tx.set(path,{at:notice.at,notice:notice.id});
  });
}
