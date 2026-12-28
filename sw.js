const cacheName='aspire-shell-21'
const files=['./','./app.js','./install.js','./offline.html','./hills.svg','./manifest.json','./aspire-192.png','./aspire-512.png']
self.oninstall=e=>e.waitUntil((async()=>{
 const c=await caches.open(cacheName)
 await c.addAll(files.map(url=>new Request(url,{cache:'reload'})))
 await self.skipWaiting()
})())
self.onactivate=e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith('aspire-shell-')&&k!==cacheName)await caches.delete(k)
 await self.clients.claim()
})())
self.onfetch=e=>{
 const u=new URL(e.request.url)
 if(u.origin!==location.origin||e.request.method!=='GET')return
 // Links from other sites may carry campaign parameters. Only serve
 // the cached shell for exact, allowlisted app paths within this scope.
 u.search=''
 u.hash=''
 const path=u.href===new URL('index.html',self.registration.scope).href?'./':files.find(f=>new URL(f,self.registration.scope).href===u.href)
 if(files.includes(path))e.respondWith(caches.open(cacheName).then(c=>c.match(path)).then(r=>r||fetch(e.request)))
}
