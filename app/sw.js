const version='melete-shell-20'
const assets=['./','index.html','style.css','app.js','inline.js','search.js','notes.js','marks.js','trash.js','panels.js','dock.css','actions.js','actions.css','outline.js','outline.css','library.css','icon.svg','icon-light.svg','icon.svg?rose=2','icon-light.svg?rose=2','manifest.webmanifest']

self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version)
  // Replace the worker only after the whole release is available offline.
  await cache.addAll(assets.map(path=>new Request(new URL(path,self.registration.scope),{cache:'reload'})))
  await self.skipWaiting()
})()))

self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await self.clients.claim()
  const old=(await caches.keys()).filter(key=>/^melete-shell-\d+$/.test(key)&&key!==version)
  await Promise.all(old.map(key=>caches.delete(key)))
})()))

self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return
  event.respondWith(caches.open(version).then(async cache=>(await cache.match(event.request))||fetch(event.request)))
})
