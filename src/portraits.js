const cacheName='touchline-portraits-v1';
const portraits=new Map();

async function portraitURL(file) {
  const url=new URL('portraits/'+file,document.baseURI);
  const cache=await globalThis.caches?.open(cacheName).catch(()=>null);
  let response=await cache?.match(url).catch(()=>null);
  if (!response) {
    response=await fetch(url,{cache:'force-cache'});
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error('사진을 읽지 못했습니다.');
    await cache?.put(url,response.clone()).catch(()=>{});
  }
  return URL.createObjectURL(await response.blob());
}

function load(image) {
  const file=image.dataset.portrait;
  delete image.dataset.portrait;
  if (!portraits.has(file)) portraits.set(file,portraitURL(file).catch(()=>{
    portraits.delete(file);
    return '';
  }));
  void portraits.get(file).then(url=>{
    if (url) image.src=url;
  });
}

const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
  for (const {isIntersecting,target} of entries) {
    if (isIntersecting) {
      observer.unobserve(target);
      load(target);
    }
  }
},{rootMargin:'140px'});

export function watchPortraits(node) {
  for (const image of node.querySelectorAll('[data-portrait]')) {
    if (observer?.observe) observer.observe(image);
    else load(image);
  }
}
