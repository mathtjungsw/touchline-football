import {collection,doc,documentId,query,where,serverTimestamp} from 'firebase/firestore';
import {measured} from './firestore-usage.js';
const {getDocsFromServer,getDocFromServer,runTransaction}=measured('direct-sales');
import {applyEconomyRequest,blankWallet} from './economy.js';
import {carriedLineup} from './game.js';

import {writeMatchProjection} from './device-settlement.js';

export const SALE_CHUNK=6;
const edition=id=>id.split('-').slice(1,3).join('-');
// Group new requests only. Already persisted sales retain their exact receipt offsets.
export const saleOrder=keys=>[...keys].sort((a,b)=>edition(a).localeCompare(edition(b)));
const VALIDATION_ERROR='판매 목록이 바뀌었습니다. 판매할 수 있는 카드만 다시 선택해 주세요.';

export async function settleDirectSale(db,{uid,requestId,seasonId,cards,clock,loadSummaries=async()=>{},isCurrent=()=>true,deviceGames=false,confirmed}) {
  const requestRef=doc(db,'economyRequests',uid);
  const clubRef=doc(db,'clubs',uid);
  const walletRef=doc(db,'wallets',uid);
  const workshopRef=doc(db,'workshops',uid);
  const seasonRef=doc(db,'seasons',seasonId);
  let compact=!deviceGames,training,context;
  while (isCurrent()) {
    let startedAt=-1,carry;
    const outcome=await runTransaction(db,async tx=>{
      carry=undefined;
      const pending=context?.pending??confirmed?.request??(await tx.get(requestRef)).data();
      if (pending?.id!==requestId || pending.route!=='direct') return null;
      if (pending.status!=='pending') return pending;
      startedAt=pending.processed;
      const [clubDoc,walletDoc,staffDoc,seasonDoc]=await Promise.all([
        context?.club?null:tx.get(clubRef),tx.get(walletRef),context?.staffDoc??tx.get(workshopRef),context?.seasonDoc??(confirmed?{data:()=>confirmed.season}:tx.get(seasonRef)),
      ]);
      const club=context?.club?{...context.club}:clubDoc.data(), account=walletDoc.data()||blankWallet();
      const season=seasonDoc.data(), now=Math.floor(clock());
      if (!club || season?.closedAt || season?.engine!=='5') return null;
      const fixture=season.roundFixtures?.find(game=>!game.cancelled && game.kickoff<=now && (game.home===uid || game.away===uid));
      if (season.pending>0 && fixture && !(await tx.get(doc(seasonRef,'results',fixture.id))).exists())
        return {waiting:'경기 정산이 끝나면 판매를 이어갑니다.'};
      if(deviceGames && (confirmed?.seq??((await tx.get(doc(db,'matchBooks',uid))).data()?.seq||0))>(account.gameSeq||0))
        return {waiting:'출전 기록을 반영한 뒤 판매를 이어갑니다.'};
      const offset=pending.processed;
      let selected=pending.keys.slice(offset,offset+(compact?4:SALE_CHUNK));
      while(new Set(selected.map(edition)).size>4)selected.pop();
      const starters=club.lineupHead?.ids||carriedLineup(season,uid)?.lineup.ids||season.teams?.find(team=>team.id===uid)?.lineup?.ids||[];
      const protectedIds=[...starters,...(staffDoc.data()?.slots||[])];
      const checked=pending.processed ? selected : pending.keys;
      const owned=new Set(club.owned), unavailable=new Set([...protectedIds,...(club.favorites||[])]);
      if (checked.some(id=>!owned.has(id) || unavailable.has(id) || !cards.has(id))) {
        const result={status:pending.processed?'partial':'rejected',message:VALIDATION_ERROR};
        tx.update(requestRef,result);
        return {...pending,...result};
      }
      await loadSummaries(selected);
      // Prefetch up to four groups. Only positive matches need a transactional read.
      // The rules require every sold profile to be absent after commit, even on a cache miss.
      if(deviceGames && !compact && (!training || offset<training.start || offset+selected.length>training.end)){
        const ids=pending.keys.slice(offset,offset+SALE_CHUNK*4);
        const found=await getDocsFromServer(query(collection(workshopRef,'players'),where(documentId(),'in',ids)));
        training={start:offset,end:offset+ids.length,ids:new Set(found.docs.map(d=>d.id))};
      }
      if(!compact && selected.some(id=>training?.ids.has(id)))selected=selected.slice(0,4);
      const check=compact?selected:selected.filter(id=>training?.ids.has(id));
      const retired=deviceGames ? await Promise.all(check.map(id=>tx.get(doc(workshopRef,'players',id)))) : [];
      if(!isCurrent())return null;
      for(const s of retired){
        if(Object.keys(s.data()?.stamps||{}).length)tx.set(doc(collection(db,'matchBooks',uid,'departures')),{card:s.id,at:serverTimestamp(),stamps:s.data().stamps});
      }
      const receiptId=pending.id+'-'+pending.processed;
      applyEconomyRequest({request:{kind:'sell',id:receiptId,keys:selected},club,wallet:account,cards,protectedIds,now:Math.floor(clock())});
      if(deviceGames) writeMatchProjection(db,tx,uid,club.owned,account);
      const {sold,...ledger}=account.ledger[0];
      const row={...ledger,hasSale:true};
      const processed=pending.processed+selected.length;
      const awarded=pending.awarded+row.delta;
      const complete=processed===pending.keys.length;
      const result={status:complete?'complete':'pending',receipt:receiptId,processed,awarded,
        message:complete ? processed+'장을 판매해 '+awarded+'P를 받았습니다.' : processed+' / '+pending.keys.length+'장 판매 완료'};
      tx.set(doc(walletRef,'ledger',receiptId),{...row,sold,keys:selected,committed:serverTimestamp()});
      tx.set(walletRef,{...account,ledger:[row,...account.ledger.slice(1,20)]});
      tx.update(clubRef,{owned:club.owned,lastCardSale:receiptId});
      for (const id of deviceGames?retired.filter(s=>s.exists()).map(s=>s.id):selected) tx.delete(doc(workshopRef,'players',id));
      tx.update(requestRef,result);
      // Only reuse after a successful commit. The rules recheck the current
      // season, training slots, ownership, price and the next receipt offset.
      // Reuse the exact post-sale roster only within this request. The rules compare
      // it against the current ownership set, starters, listings and protected cards.
      if(!complete && deviceGames && !compact)carry={club,pending:{...pending,...result},staffDoc,seasonDoc};
      return {...pending,...result};
    }).catch(async error=>{
      carry=undefined;
      if (error.code!=='permission-denied' || startedAt<0) throw error;
      const latest=(await getDocFromServer(requestRef)).data();
      if (latest?.id!==requestId) return null;
      if (latest.status!=='pending' || latest.processed>startedAt) return latest;
      if(confirmed){confirmed=null;return latest;}
      if(context)return latest;
      if(!compact){compact=true;return latest;}
      throw error;
    });
    context=carry;
    if (!outcome || outcome.status!=='pending') return outcome;
  }
  return null;
}
