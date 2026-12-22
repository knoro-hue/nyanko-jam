const CACHE='nyanjam-v11';
const FILES=['./','index.html','manifest.json','icon-192.png','icon-512.png','icon-180.png','lib/three.bundle.js','js/main.js','js/logic.js','js/render.js','js/stages.js','js/art.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)));self.skipWaiting();});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))));self.clients.claim();});
// ネット優先・オフライン時はキャッシュ
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(CACHE).then(ca=>ca.put(e.request,c));return r;}).catch(()=>caches.match(e.request)));
});
