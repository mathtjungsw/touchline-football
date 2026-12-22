import {doc,increment,serverTimestamp} from 'firebase/firestore';
import {deviceFAFrom} from './fa.js';
import {measured} from './firestore-usage.js';
import {writeMatchProjection} from './device-settlement.js';

const {runTransaction}=measured('FA 정산');
export const rankBids=b=>Object.keys(b).sort((a,z)=>b[z].amount-b[a].amount||
  b[a].at.seconds-b[z].at.seconds||b[a].at.nanoseconds-b[z].at.nanoseconds||a.localeCompare(z));

// Each step is resumable. Only a lower bid may be removed from the working copy.
// The original sealed receipts remain intact for the scheduled fallback.
export async function settleAuction(db,day,now=Date.now){
  if(day<deviceFAFrom)return;
  const id=String(day),ref=doc(db,'faDays',id),box=doc(db,'faBoxes',id);
  let conflicts=0;
  for(let i=0;i<64;i++){
    const result=await runTransaction(db,async tx=>{
      const read=async ref=>(await tx.get(ref)).data();
      const r=await read(ref);
      if(!r||r.closed)return r;
      const work=await read(box),b=work?.b||{};
      if(i===0&&work?.step&&now()-work.step.toMillis()<5000)return undefined;
      const [best,...rest]=rankBids(b);
      if(rest.length){
        const drop=rest.pop();
        delete b[drop];
        tx.update(box,{b,best,drop,step:serverTimestamp()});
        return null;
      }
      const publicBid=!best&&r.high?await read(doc(db,'faLeaders',id)):null;
      const winner=best||publicBid?.uid||'';
      const high=best?b[best].amount:r.high;
      const stamp=serverTimestamp();
      let result='유찰';
      if(winner){
        const club=doc(db,'clubs',winner),root=doc(db,'matchBooks',winner);
        const source=await read(doc(root,'source','current'));
        const prior=source?await read(doc(root,'versions',source.version)):null;
        const players=prior?.owned||[];
        const win=!players.includes(r.card);
        const owned=win?[...players,r.card]:players;
        if(win){
          writeMatchProjection(db,tx,winner,owned,{players:prior?.players||{},gameSeq:prior?.seq||0});
          result=best?b[best].name:publicBid.name;
        }
        const message=win?'FA 낙찰 · '+high+'P':'중복 보유 · 유찰 및 보류 해제';
        tx.update(club,{owned,faNote:{at:stamp,card:r.card,message},faEvent:{op:'award',id,at:stamp}});
        tx.update(doc(db,'wallets',winner),{bids:{},balance:increment(win?-high:0)});
      }
      const change={winner,high,result,leaderName:result,token:'',closed:stamp};
      tx.update(ref,change);
      return {...r,...change,closed:true};
    }).catch(error=>{
      // Another client may have removed the same bid before rule evaluation.
      if(error.code==='permission-denied'&&conflicts++<2)return null;
      throw error;
    });
    if(result!==null)return result;
  }
}
