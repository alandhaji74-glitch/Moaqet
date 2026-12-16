const CACHE="husary-quran-shell-v17";
const SHELL=["./","./index.html","./style.css","./i18n.js","./app.js","./manifest.json","./icon.svg"];
self.addEventListener("install",e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL))));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener("fetch",e=>{const u=new URL(e.request.url);if(e.request.method!=="GET")return;if(u.origin===location.origin){e.respondWith(caches.match(e.request).then(cached=>cached||fetch(e.request).then(r=>{const copy=r.clone();if(r.ok&&!u.pathname.includes("/audio/")){caches.open(CACHE).then(c=>c.put(e.request,copy));}return r;}).catch(()=>caches.match("./index.html"))));}});
