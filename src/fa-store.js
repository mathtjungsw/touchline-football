import {doc,collection,query,where,orderBy,limit,startAfter,serverTimestamp,increment,arrayRemove,deleteField,FieldPath} from 'firebase/firestore';
import {readLocal,writeLocal} from './match-sync.js';
import {measured} from './firestore-usage.js';
import {writeMatchProjection} from './device-settlement.js';
import {spendable,condition} from './economy.js';
import {settleAuction} from './fa-close.js';
import {deviceFAFrom,faClose,privatePhase,validHold,sealedFrom,faDay,faOpen,DAY,bidCheck,left,dailyHold,lockedList} from './fa.js';
const {runTransaction,getDocFromServer,getDocsFromServer,onSnapshot}=measured('FA');
const check=(ok,msg='거래 상태가 바뀌었습니다. 다시 확인해 주세요.')=>{if(!ok)throw Error(msg);};
const roundRef=(db,d)=>doc(db,'faDays',String(d));
const playerRef=(db,u,k)=>doc(db,'workshops',u,'players',k);
const head=(db,u)=>doc(db,'matchBooks',u);
const transfer=(db,id)=>doc(db,'faSales',id);
export async function transactFA(db,u,a,now=Date.now){
  const account=doc(db,'wallets',u),club=doc(db,'clubs',u),stamp=serverTimestamp();
  const token=crypto.randomUUID();
  return runTransaction(db,async tx=>{
    const data=async ref=>(await tx.get(ref)).data();
    const [c,w]=await Promise.all([data(club),data(account)]);
    check(c,'구단을 확인해 주세요.');
    const hold=dailyHold(w);
    const tag=(op,id,extra={})=>({faEvent:{op,id,at:stamp},...extra});
    if(a.op==='bid'||a.op==='release'){
      const day=a.op==='release'?hold?.day:a.day;
      if(!day||a.op==='release'&&hold?.day!==day)return;
      const ref=roundRef(db,day),r=await data(ref);
      check(r&&w,'포인트와 경매 일정을 확인해 주세요.');
      if(a.op==='bid'){
        check(!Object.keys(w.bids).length||hold?.day===day,'이전 입찰 결과를 확인해 주세요.');
        const time=now(),sealed=privatePhase(r,time);
        if(a.requestId&&hold?.token===a.requestId)return '이미 접수된 입찰입니다.';
        check(sealed===!!a.sealed,'입찰 시간이 바뀌었습니다. 경매 화면을 다시 확인해 주세요.');
        bidCheck(r,time,a.amount,spendable(w)+(hold?.amount||0),c.owned.includes(r.card),a.high,hold);
        if(sealed){
          check((hold?.token||'')===a.previous,'내 입찰액이 변경되었습니다. 다시 확인해 주세요.');
          const bid={day,amount:a.amount,token:a.requestId||token,card:r.card,sealed:true};
          tx.set(doc(ref,'sealedBids',u),{...bid,at:stamp});
          if(day>=deviceFAFrom)tx.set(doc(db,'faBoxes',String(day)),{b:{[u]:{amount:a.amount,at:stamp,name:c.name}}},{merge:true});
          tx.update(account,{bids:{'1':bid}});
          return '비공개 입찰이 접수됐습니다.';
        }
        const bid={day,amount:a.amount,token,card:r.card};
        tx.update(ref,{high:a.amount,token,leaderName:c.name});
        tx.set(doc(db,'faLeaders',String(day)),{day,token,uid:u,name:c.name});
        tx.update(account,{bids:{'1':bid}});
        return '최고가 '+a.amount+'P로 입찰했습니다.';
      }
      if(!r.closed&&validHold(r,hold)&&(day>=sealedFrom||now()<r.closes))return;
      const win=!r.closed&&r.token===hold.token&&!c.owned.includes(r.card);
      const owned=win?[...c.owned,r.card]:c.owned;
      const message=win?'FA 낙찰 · '+hold.amount+'P':r.token===hold.token?'중복 보유 · 유찰 및 보류 해제':r.closed?'FA 미낙찰 · 보류 해제':'최고가 갱신 · 입찰 보류 해제';
      tx.update(account,{bids:{},balance:w.balance-(win?hold.amount:0)});
      tx.update(club,tag('release',String(day),{owned,faNote:{message,at:stamp,card:r.card}}));
      if(win)writeMatchProjection(db,tx,u,owned,w);
      if(r.token===hold.token)tx.update(ref,{result:win?c.name:'유찰',closed:stamp});
      return message;
    }
    if(a.op==='list'){
      const k=a.card;
      check(Number.isSafeInteger(a.amount)&&a.amount>0,'판매가는 1P 이상의 정수로 입력하세요.');
      check(c.owned.includes(k)&&!c.faListings?.[k]&&lockedList(c).length<3,'등록할 수 없거나 이미 3장을 등록했습니다.');
      check(!c.favorites?.includes(k)&&!c.lineupHead?.ids.includes(k),'주전·보호 선수는 판매할 수 없습니다.');
      const [training,book]=await Promise.all([data(playerRef(db,u,k)),data(head(db,u))]);
      check(!training?.started,'훈련 중인 선수입니다.');
      const seq=book?.seq||0,player=condition(w,k);
      check(w && !w.contractWork && seq===(w.gameSeq||0)&&player.remaining>0,'경기와 계약 정산 후 등록해 주세요.');
      const listing={seller:u,name:c.name,card:k,amount:a.amount,player,seq,training:training||null,at:stamp,until:Math.floor(now()+DAY),status:'open'};
      tx.set(transfer(db,token),listing);
      tx.update(club,tag('list',token,{faListings:{...c.faListings,[k]:token}}));
      // Establish the private roster's public match snapshot even for a first-time seller.
      writeMatchProjection(db,tx,u,c.owned,w);
      return '24시간 동안 판매 등록했습니다.';
    }
    const path=transfer(db,a.id),s=await data(path);
    check(s?.status==='open','이미 거래가 종료되었습니다.');
    const k=s.card,v=s.seller;
    if(a.op==='cancel'){
      check(v===u && c.faListings?.[k]===a.id);
      const locks={...c.faListings};delete locks[k];
      const message=s.until<=now()||!c.owned.includes(k)?'FA 판매 기간 또는 계약 만료':'판매 등록 취소';
      tx.update(path,{status:'cancelled',ended:stamp});
      tx.update(club,tag('cancel',a.id,{faListings:locks,faNote:{message,at:stamp,card:k}}));
      return message;
    }
    check(a.op==='buy'&&v!==u&&s.until>now()&&a.amount===s.amount);
    check(w&&spendable(w)>=s.amount,'사용 가능 포인트가 부족합니다.');
    check(!c.owned.includes(k)&&hold?.card!==k,'이미 보유하거나 입찰 중인 카드입니다.');
    const source=doc(head(db,v),'source','current');
    const [book,prev,myBook]=await Promise.all([data(head(db,v)),data(source),data(head(db,u))]);
    const remaining=left(s,book?.seq||0);
    check(remaining>0 && remaining===a.remaining,'남은 계약이 바뀌었습니다. 새로고침 후 다시 확인하세요.');
    check((myBook?.seq||0)===(w.gameSeq||0)&&!w.contractWork,'내 구단 경기 정산 후 구매하세요.');
    const past=await data(doc(head(db,v),'versions',prev.version));
    check(past.owned.includes(k));
    const player={...s.player,remaining},owned=[...c.owned,k],players={...w.players,[k]:player};
    delete player.ssPrice;delete player.ssAt;
    tx.update(path,{status:'sold',buyer:u,ended:stamp,remaining});
    tx.update(account,{balance:w.balance-s.amount,players});
    tx.update(club,tag('buy',a.id,{owned,faNote:{message:'FA 영입 · −'+s.amount+'P',at:stamp,card:k}}));
    writeMatchProjection(db,tx,u,owned,{...w,players});
    tx.update(doc(db,'clubs',v),'owned',arrayRemove(k),new FieldPath('faListings',k),deleteField(),
      'faEvent',{op:'sold',id:a.id,at:stamp},'faNote',{message:'FA 판매 · +'+s.amount+'P',at:stamp,card:k});
    tx.update(doc(db,'wallets',v),'balance',increment(s.amount),new FieldPath('players',k),deleteField());
    const next=doc(collection(head(db,v),'versions'));
    const prior={...past.players};delete prior[k];
    tx.set(source,{version:next.id,at:stamp});
    tx.set(next,{players:prior,owned:past.owned.filter(x=>x!==k),seq:past.seq,at:stamp});
    if(s.training){
      tx.set(playerRef(db,u,k),s.training);
      tx.delete(playerRef(db,v,k));
      if(Object.keys(s.training.stamps||{}).length)
        tx.set(doc(head(db,v),'departures',a.id),{at:stamp,stamps:s.training.stamps,card:k});
    }
    return '선수를 영입했습니다.';
  });
}

export function faClient(db,uid,clock,notify,ready,historyScope){
  let key='',stop,prev,reset=0,seen='',busy=false,until=0;
  let view={},settling=false,again=0,finished=0;
  let preview,listingPage,historyCache;
  const fetch=async ref=>(await getDocFromServer(ref)).data();
  async function refresh(config,club,wallet,page,bookSeq){
    const user=uid(),now=clock(),day=faDay(now),live=page==='economy',hold=dailyHold(wallet);
    if(page==='hidden'&&!hold){
      if(key){reset++;key='';stop?.();prev?.();stop=prev=null;}
      return;
    }
    const next=config?.dailyFA && user && club?[user,day,now>=faOpen(day),live,hold?.day||0].join('/'):'';
    if(next!==key){
      const gen=++reset;key=next;stop?.();prev?.();stop=prev=null;
      view={};seen='';
      if(next){
        const first=config.dailyFA.first;
        const handle=(k,r)=>{
          if(gen!==reset)return;
          view[k]=r;notify();
          if(k==='today'&&r&&!r.closed&&clock()>=r.closes&&r.day>=deviceFAFrom)
            queueMicrotask(()=>{if(gen===reset)void refresh(config,club,wallet,page,bookSeq);});
        };
        const err=e=>{if(gen===reset){view.error=e.code==='resource-exhausted'?'서버 한도 대기 중':'일정을 확인하지 못했습니다.';notify();setTimeout(()=>{if(gen===reset)key='';},60000);}};
        if(day>=first){
          const ref=roundRef(db,day);
          if(live||hold?.day===day)stop=onSnapshot(ref,s=>handle('today',s.data()),err);
          else fetch(ref).then(r=>handle('today',r),err);
        }
        if(day+1>=first && now>=faOpen(day)){
          if(preview?.user!==user||preview.day!==day||preview.first!==first){
            preview={day,user,first,promise:fetch(roundRef(db,day+1))};
          }
          const item=preview;
          item.promise.then(r=>{if(!r&&preview===item)preview=null;handle('tomorrow',r);},e=>{
            if(preview===item)preview=null;
            err(e);
          });
        }
        if(hold&&hold.day!==day)prev=onSnapshot(roundRef(db,hold.day),s=>handle('previous',s.data()),err);
      }
    }
    if(!next||busy||now<until)return;
    const auction=hold?.day===day?view.today:view.previous;
    const due=now>=faClose(day)?day:day-1;
    const target=hold?.day>=deviceFAFrom&&hold.day<=due?hold.day:due;
    const current=target===day?view.today:view.previous;
    if(target>=deviceFAFrom&&target>finished&&!settling&&now>=again&&
        (target!==day||current)&&!globalThis.document?.hidden&&globalThis.navigator?.onLine!==false){
      if(current?.day===target&&current.closed)finished=target;
      else{
        settling=true;
        void settleAuction(db,target,clock).then(r=>{
          if(r?.closed){
            finished=Math.max(finished,target);
            if(user===uid()&&view.today?.day===target){view.today=r;notify();}
          }else again=clock()+5000;
        }).catch(()=>{again=clock()+30000;}).finally(()=>{settling=false;});
      }
    }
    const ids=Object.values(club.faListings||{}),signature=user+ids.join('/')+'/'+bookSeq;
    busy=true;
    try{
      if(hold&&auction&&(auction.closed||!validHold(auction,hold)||(auction.day<sealedFrom&&now>=auction.closes))){
        until=now+3000;await transactFA(db,user,{op:'release'},clock);
      }
      if(signature!==seen||view.own?.some(s=>s.status==='open'&&s.until<=now)){
        const rows=await Promise.all(ids.map(async id=>({id,...await fetch(transfer(db,id))})));
        if(user!==uid())return;
        seen=signature;view.own=rows;notify();
        for(const s of rows)if(s.status==='open'&&(s.until<=now||!club.owned.includes(s.card)))
          await transactFA(db,user,{op:'cancel',id:s.id},clock);
      }
    }catch{until=now+30000;seen='';}finally{busy=false;}
  }
  return {refresh,reload(){key='';preview=historyCache=null;},get view(){return view;},async offer(id){
    const sale=await fetch(transfer(db,id));
    if(!sale||sale.status!=='open'||sale.until<=clock())return null;
    const remaining=left(sale,(await fetch(head(db,sale.seller)))?.seq||0);
    return remaining>0?{...sale,id,remaining}:null;
  },async listings(more=false){
    const user=uid(),rows=[];
    if(!more||listingPage?.user!==user)listingPage={user,seqs:new Map()};
    const state=listingPage,{seqs,cursor}=state;
    {
      const page=await getDocsFromServer(query(collection(db,'faSales'),where('status','==','open'),...(cursor?[startAfter(cursor)]:[]),limit(10)));
      for(const d of page.docs){
        const s=d.data();if(s.until<=clock())continue;
        if(!seqs.has(s.seller)||clock()-seqs.get(s.seller).at>15000)
          seqs.set(s.seller,{at:clock(),value:fetch(head(db,s.seller)).then(b=>b?.seq||0)});
        rows.push({id:d.id,...s});
      }
      state.cursor=page.size===10?page.docs.at(-1):null;
    }
    const items=await Promise.all(rows.map(async s=>({...s,remaining:left(s,await seqs.get(s.seller).value)})));
    return {items:items.filter(s=>s.remaining>0),more:!!state.cursor};
  },async history(force=false){
    const u=uid(),now=clock(),day=faDay(now);
    const path=historyScope?.()+'/fa-history-v2';
    const key=[path,u,day,now>=faClose(day),view.today?.closed?.seconds,view.today?.result].join('/');
    if(historyScope&&!historyCache){
      const cached=readLocal(path);
      if(cached?.user===u&&cached.until<=now+120000&&Array.isArray(cached.items)&&Array.isArray(cached.rounds)){
        historyCache={...cached,items:cached.items.map(row=>row.day?row:{...row,ended:{toMillis:()=>row.ended}})};
      }
    }
    if(!force&&historyCache?.key===key&&historyCache.until>now)return historyCache.items;
    const previous=!force&&historyCache?.user===u&&historyCache.key.startsWith(path+'/')?historyCache.rounds:[];
    const last=previous.find(r=>r.closed&&r.result);
    const since=last?.show;

    const docs=await Promise.all(['buyer','seller'].map(k=>getDocsFromServer(query(collection(db,'faSales'),where(k,'==',u),limit(30)))));
    const rounds=await getDocsFromServer(query(collection(db,'faDays'),where('show','<=',now-2000),
      ...(since?[where('show','>',since)]:[]),orderBy('show','desc'),limit(10)));
    const completed=[...rounds.docs.map(d=>d.data()),...previous.filter(r=>r.show<=since)].slice(0,10).filter(d=>d.closes<=now);
    const items=[...docs.flatMap(q=>q.docs.map(d=>d.data()).filter(s=>s.ended)),...completed].sort((a,b)=>(b.closes||b.ended.toMillis())-(a.closes||a.ended.toMillis()));
    if(u===uid()){
      historyCache={user:u,rounds:completed,key,items,until:now+(completed.some(r=>!r.result)?0:120000)};
      if(historyScope&&path===historyScope()+'/fa-history-v2')writeLocal(path,{...historyCache,
        items:items.map(row=>row.day?row:{card:row.card,ended:row.ended.toMillis(),buyer:row.buyer,status:row.status,amount:row.amount})});
    }
    return items;
  }};
}
