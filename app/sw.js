const version='melete-shell-4'
const assets=['./','index.html','style.css','app.js','icon.svg','manifest.webmanifest']
self.addEventListener('install',event=>event.waitUntil(caches.open(version).then(cache=>cache.addAll(assets))))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
 if(event.request.method==='GET')event.respondWith(caches.open(version).then(async cache=>(await cache.match(event.request))||fetch(event.request)))
})
