// Coordinates are in pitch pixels. Only labels and badges may move.
export function arrangeLabels(players,width,height){
  const box=(x,y,w,h)=>({x,y,w,h});
  const used=players.map(({x,y,r})=>box(x-r,y-r,2*r,2*r));
  const clamp=(x,w)=>Math.max(1,Math.min(width-w-1,x));
  function reserve(p,sizes,badge){
    let best,penalty=Infinity;
    for(const [w,h,mode] of sizes){
      const {x,y,r}=p,half=w/2,mid=clamp(x-half,w),right=x+r+2,left=x-r-w-2;
      const above=y-r-h-2,below=y+r+2;
      const options=badge?[[x+1,above],[x-w-1,above],[right,y-h/2],[left,y-h/2],[mid,below]]:
        [[mid,below],[mid,above],[right,y-h/2],[left,y-h/2],[x-4,below],[x-w+4,below],[x-4,above],[x-w+4,above]];
      if(mode==='role'||badge){
        for(let step=1;step<=4;step++)options.push([mid,above-step*(h+2)],[mid,below+step*(h+2)]);
      }
      for(const [l,t] of options){
        const a=clamp(l,w),b=Math.max(1,Math.min(height-h-1,t));
        let cost=0;
        for(const u of used){
          const dx=Math.min(a+w,u.x+u.w)-Math.max(a,u.x);
          const dy=Math.min(b+h,u.y+u.h)-Math.max(b,u.y);
          if(dx>0&&dy>0)cost+=dx*dy;
        }
        if(cost<penalty){penalty=cost;best={...box(a,b,w,h),mode};}
        if(!cost)break;
      }
      if(!penalty)break;
    }
    used.push(best);
    return best;
  }
  const output=players.map(p=>({badge:p.badge?reserve(p,[[...p.badge,'badge']],true):null}));
  const order=players.map((p,i)=>({i,selected:p.selected,space:Math.min(...players.filter(o=>o!==p).map(o=>Math.hypot(o.x-p.x,o.y-p.y)))}))
    .sort((a,b)=>Number(b.selected)-Number(a.selected)||a.space-b.space);
  for(const {i} of order){
    const p=players[i];
    // Leave each adjacent player a caption lane before placing long names.
    const lane=Math.min(...players.filter(o=>o!==p&&Math.abs(o.y-p.y)<1).map(o=>Math.abs(o.x-p.x)));
    const w=Math.min(width-2,p.width,Math.max(28,Math.floor(lane)-2));
    output[i].label=reserve(p,[[w,p.height,w<55?'narrow':'full'],[Math.min(w,70),p.height,w<55?'narrow':'short'],[Math.min(w,52),p.height,'narrow'],[Math.min(32,w),14,'role']],false);
  }
  return output;
}
