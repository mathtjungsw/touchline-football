import {lineupRating} from './player-positions.js';

export function ratingDisplay(){
  const previous=new Map();
  return {
    clear:()=>previous.clear(),
    retain(ids){for(const id of previous.keys())if(!ids.includes(id))previous.delete(id);},
    rating(card,slot,ready){
      if(!card)return lineupRating(card,slot);
      const key=JSON.stringify([slot.cell,slot.detail,slot.pos,slot.role,slot.grid]);
      if(ready && card.attributes){
        const value=lineupRating(card,slot);
        previous.set(card.id,{key,value});
        return value;
      }
      const saved=previous.get(card.id);
      if(saved?.key===key)return {...saved.value,text:saved.value.text+' · 갱신 중',pending:true};
      return {value:'…',text:'능력치 확인 중',pending:true};
    }
  };
}

export function loadWithRetry({online=()=>navigator.onLine!==false,schedule=setTimeout,cancel=clearTimeout}={}){
  const jobs=new Map();
  function clear(){
    for(const job of jobs.values())cancel(job.timer);
    jobs.clear();
  }
  function run(key,load,notify){
    if(jobs.has(key))return;
    const job={tries:0};
    jobs.set(key,job);
    job.start=async()=>{
      if(jobs.get(key)!==job)return;
      job.offline=!online();
      if(job.offline)return;
      try{await load();}
      catch{
        if(jobs.get(key)!==job)return;
        if(!online()){job.offline=true;return;}
        if(job.tries<2)job.timer=schedule(job.start,[2000,5000][job.tries++]);
        else {job.failed=true;notify();}
        return;
      }
      if(jobs.get(key)!==job)return;
      jobs.delete(key);
      notify();
    };
    void job.start();
  }
  return {run,clear,failed:()=>[...jobs.values()].some(j=>j.failed),
    resume(){for(const j of jobs.values())if(j.offline)void j.start();},
    retry(){for(const j of jobs.values())if(j.failed){j.failed=false;j.tries=0;void j.start();}}};
}
