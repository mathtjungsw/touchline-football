const base=new URL('./',self.location.href);
const cacheName='touchline-assets-'+base.pathname+'__BUILD__';
const offline=new URL('offline.html',base).href;
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.add(offline))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(
  keys.filter(key=>key.startsWith('touchline-assets-'+base.pathname) && key!==cacheName).map(key=>caches.delete(key))))));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET' || url.origin!==base.origin || !url.pathname.startsWith(base.pathname))return;
  const local=url.pathname.slice(base.pathname.length);
  if(req.mode==='navigate' && ['', 'index.html','practice.html'].includes(local)){
    event.respondWith(fetch(req).catch(async()=>await caches.match(offline)||Response.error()));return;
  }
  if(!/^(cards\/[^/]+\/[^/]+\.json|portraits\/|icons\/|touchline-[a-f0-9]+\.(js|css)$|matchday\.webp$|device-worker-[a-f0-9]+\.js$|pack-shop\.webp$)/.test(local))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName),old=await cache.match(req);
    if(old)return old;
    const response=await fetch(req);
    if(response.ok) await cache.put(req,response.clone()).catch(()=>{});
    return response;
  })());
});
