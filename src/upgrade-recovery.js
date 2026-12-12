// A missed acknowledgement does not mean the card failed. Never generate a second roll here.
export async function confirmUpgrade(work,readReceipt,{
  isCurrent=()=>true,canCheck=()=>true,onWaiting=()=>{},delays=[12000,3000,7000],
}={}) {
  let timeout;
  const resolution=Promise.resolve(work).then(value=>({value}),error=>({error}));
  try{
    for(const delay of delays) {
      const signal=await Promise.race([resolution,new Promise(resolve=>{timeout=setTimeout(resolve,delay);})]);
      clearTimeout(timeout);
      if(signal?.error)throw signal.error;
      if(signal)return signal.value;
      if(!isCurrent()||!canCheck())break;
      onWaiting();
      const response=await Promise.race([resolution,Promise.resolve().then(readReceipt).then(receipt=>({value:receipt?{receipt}:null}),error=>({error}))]);
      if(response?.error)throw response.error;
      if(response?.value)return response.value;
    }
    return {uncertain:true,waiting:'결과 확인 대기 · 같은 요청 확인으로 다시 조회할 수 있습니다.'};
  }finally{clearTimeout(timeout);}
}
