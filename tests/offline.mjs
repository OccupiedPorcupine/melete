import {spawn} from 'node:child_process'
import {mkdtempSync,cpSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const site=mkdtempSync(tmpdir()+'/melete-shell-')
cpSync('app',site,{recursive:true})
// Simulate a stale, cache-first release in an isolated profile.
writeFileSync(site+'/sw.js',`
self.oninstall=e=>e.waitUntil(caches.open('melete-shell-1').then(c=>c.addAll(['./','app.js'])))
self.onactivate=e=>e.waitUntil(clients.claim())
self.onfetch=e=>e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)))
`)
writeFileSync(site+'/index.html','<title>Legacy shell</title><script>navigator.serviceWorker.register("./sw.js")</script>')
const web=spawn('python3',['-m','http.server','18432','--bind','127.0.0.1','--directory',site])
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--window-size=1400,1100','--disable-background-networking','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+mkdtempSync(tmpdir()+'/melete-'),'about:blank'])
try{
let port=await new Promise(resolve=>chrome.stderr.on('data',data=>{let m=String(data).match(/DevTools listening on ws:\/\/127.0.0.1:(\d+)/);if(m)resolve(m[1])}))
const url='http://127.0.0.1:18432/'
const endpoint='http://127.0.0.1:'+port+'/json'
let id=0
async function tab(path=""){
 const page=await fetch(endpoint+'/new?'+url+path,{method:'PUT'}).then(r=>r.json())
 const ws=new WebSocket(page.webSocketDebuggerUrl)
 await once(ws,'open')
 const evaljs=expression=>new Promise((resolve,reject)=>{
 ws.onmessage=e=>{let r=JSON.parse(e.data);if(r.id===id){if(r.result.exceptionDetails)reject(Error(r.result.result.description));else resolve(r.result.result.value)}}
 ws.send(JSON.stringify({id:++id,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}))
 })
 await sleep(800)
 const viewport=(width,height)=>new Promise((resolve,reject)=>{
   ws.onmessage=e=>{
     const r=JSON.parse(e.data)
     if(r.id===id)r.error?reject(Error(r.error.message)):resolve()
   }
   ws.send(JSON.stringify({id:++id,method:'Emulation.setDeviceMetricsOverride',params:{width,height,deviceScaleFactor:1,mobile:true}}))
 })
 return {evaljs,viewport,close:()=>fetch(endpoint+'/close/'+page.id)}
}
// Seed the previous schema in this disposable profile before loading the app.
const old=await tab('icon.svg')
await old.evaljs(`new Promise((resolve,reject)=>{
 const req=indexedDB.open('melete',1)
 req.onupgradeneeded=()=>{
   req.result.createObjectStore('images').put(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"></svg>'],{type:'image/svg+xml'}),'original')
   req.result.createObjectStore('notes',{keyPath:'id'}).put({
     id:'legacy',title:'Legacy',updated:1,blocks:[{id:'legacyBlock',type:'text',text:'Before upgrade',children:[]},{id:'original',type:'image',text:'',children:[]}]
   })
 }
 req.onsuccess=()=>{req.result.close();resolve(true)}
 req.onerror=()=>reject(req.error)
})`)
await old.close()
const stale=await tab()
assert.equal(await stale.evaljs('document.title'),'Legacy shell')
assert(await stale.evaljs('!!navigator.serviceWorker.controller'))
cpSync('app',site,{recursive:true})
await stale.evaljs('navigator.serviceWorker.ready.then(reg=>reg.update()).then(()=>true)')
for(let i=0;i<60&&await stale.evaljs("caches.has('melete-shell-1')");i++)await sleep(100)
assert.equal(await stale.evaljs("caches.has('melete-shell-1')"),false)
assert.equal(await stale.evaljs('document.title'),'Legacy shell')
let t=await tab()
await stale.close()
assert.equal(await t.evaljs("document.querySelector('.text textarea').value"),'Before upgrade')
assert.equal(await t.evaljs("document.querySelector('.mixed img').naturalWidth"),100)
await t.evaljs("document.querySelector('#new').click()")
console.log(await t.evaljs('document.body.innerText.slice(0,200)'))
assert(await t.evaljs('!!navigator.serviceWorker.controller'))
const keyboard=await t.evaljs(`(()=>{
 const field=document.querySelector('.text textarea')
 const type=text=>{
   field.value=text
   field.dispatchEvent(new InputEvent('input',{data:' '}))
 }
 const press=(target,key,metaKey=false)=>target.dispatchEvent(new KeyboardEvent('keydown',{key,metaKey,cancelable:true}))
 const result=[]
 type('* ');result.push(field.value)
 type('- ');result.push(field.value)
 type('- one');press(field,'Enter');result.push(field.value)
 type('• one');press(field,'Enter');result.push(field.value)
 type('1. one');press(field,'Enter');result.push(field.value)
 press(field,'Enter');result.push(field.value)
 type('ordinary');result.push(press(field,'Enter'))
 press(field,'Enter',true)
 result.push(document.querySelectorAll('.text').length)
 press(document.activeElement,'Backspace')
 result.push(document.querySelectorAll('.text').length)
 const remaining=document.querySelector('.text textarea')
 press(remaining,'Backspace')
 result.push(remaining.isConnected)
 remaining.value='  '
 press(remaining,'Delete')
 result.push(document.querySelectorAll('.text').length)
 return result
})()`)
assert.deepEqual(keyboard,['• ','- ','- one\n- ','• one\n• ','1. one\n2. ','1. one\n',true,2,1,true,0])
await t.evaljs(`(()=>{
const fill=(el,text)=>{el.value=text;el.dispatchEvent(new Event('input'))}
fill(document.querySelector('#title'),'Smoke test')
document.querySelector('#chapter').click()
fill(document.activeElement,'First chapter')
const enter=()=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',cancelable:true}))
enter()
if(document.activeElement.placeholder!=='Section')throw Error('Expected a section')
enter()
if(!document.activeElement.closest('.text'))throw Error('Empty section did not become a body')
document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',cancelable:true}))
document.querySelector('.heading input').focus()
enter()
fill(document.activeElement,'Nested heading')
enter()
fill(document.activeElement,'Offline text')
document.activeElement.setSelectionRange(7,7)
let data=new DataTransfer(),c=document.createElement('canvas')
data.items.add(new File([Uint8Array.from(atob(c.toDataURL().split(',')[1]),s=>s.charCodeAt(0))],'pixel.png',{type:'image/png'}))
document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data}))
if(!document.activeElement.matches('.mixed'))throw Error('No image caret')
document.execCommand('insertText',false,' caption')
if(document.querySelectorAll('.heading .heading .unit.text').length!==1)throw Error('Extra body')
document.querySelector('#text').click()
document.querySelector('[data-mode=arrange]').click()
})()`)
await sleep(300)
assert.equal(await t.evaljs('document.querySelectorAll(".heading .heading img").length'),1)
const hierarchy=await t.evaljs(`(()=>{
 const count=selector=>document.querySelectorAll(selector).length
 const section=document.querySelector('.heading .heading')
 const id=section.id
 section.querySelector(':scope > .actions .outdent').click()
 const promoted=count('#blocks > .heading')
 document.getElementById(id).querySelector(':scope > .actions .indent').click()
 const retained=count('.heading .heading img')
 const trash=document.querySelector('.heading .heading .text .trash')
 trash.click()
 const removed=count('.heading .heading .text')
 document.querySelector('#undo').click()
 return [promoted,retained,removed,count('.heading .heading .text')]
})()`)
assert.deepEqual(hierarchy,[2,1,1,2])
const previewDrop=cancel=>t.evaljs(`(()=>{
 const [a,b]=document.querySelectorAll('#blocks .heading .heading .text')
 const dest=a.getBoundingClientRect()
 const grip=b.querySelector('.grip')
 grip.setPointerCapture=()=>{}
 grip.onpointerdown(new PointerEvent('pointerdown'))
 grip.onpointermove(new PointerEvent('pointermove',{clientX:dest.right-10,clientY:dest.top+8}))
 const moving=document.querySelector('#layoutPreview .pair .landing')
 const sideBySide=moving.getBoundingClientRect().left>moving.previousElementSibling.getBoundingClientRect().right
 const unchanged=!document.querySelector('#blocks .pair')
 if(${cancel})document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))
 grip.onpointerup()
 return [sideBySide,unchanged,!!document.querySelector('#layoutPreview'),!!document.querySelector('#blocks .pair')]
})()`)
assert.deepEqual(await previewDrop(true),[true,true,false,false])
assert.deepEqual(await previewDrop(false),[true,true,false,true])
assert.equal(await t.evaljs("document.querySelector('#undo').click();!!document.querySelector('#blocks .pair')"),false)
assert.equal(await t.evaljs("document.querySelector('#redo').click();!!document.querySelector('#blocks .pair')"),true)
await sleep(250)
assert.deepEqual(await t.evaljs(`[...document.querySelectorAll('.create button')].map(b=>[b.getAttribute('aria-label'),b.querySelector('svg').clientWidth>0])`),[['New note',true],['New folder',true]])
for(const name of ['Course','Week 1']){
 await t.evaljs(`document.querySelector('#addFolder').click();document.querySelector('#folderName').value='${name}';document.querySelector('#folderForm').requestSubmit()`)
 await sleep(120)
}
assert.equal(await t.evaljs("document.querySelector('#path').textContent"),'Library / Course / Week 1')
await t.evaljs(`document.querySelector('#move').click()
document.querySelector('#divider').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}))`)
await sleep(200)
await t.evaljs("document.querySelector('#theme').click()")
await t.close();web.kill();await sleep(300)
assert.equal(await fetch(url).catch(()=>false),false)
t=await tab()
assert.equal(await t.evaljs("document.querySelector('.line img').naturalWidth>0"),true)
for(const icon of ['icon-light.svg','icon.svg']){
  const result=await t.evaljs(`(async()=>{
    const img=document.querySelector('.line img')
    await img.decode()
    const link=document.querySelector('link[rel=icon]')
    return [img.getAttribute('src'),link.getAttribute('href'),(await fetch(link.href)).ok]
  })()`)
  assert.deepEqual(result,[icon,icon+'?rose=2',true])
  await t.evaljs("document.querySelector('#theme').click()")
}
const check=await t.evaljs(`[document.querySelector('#title').value,document.querySelector('.heading .heading img').naturalWidth,document.querySelector('.pair .mixed')?.textContent]`)
console.log(check)
assert.deepEqual(check,['Smoke test',300,'Offline caption text'])
assert.deepEqual(await t.evaljs(`[document.querySelector('#list .active').textContent,document.querySelector('aside').offsetWidth,document.querySelector('#path').textContent]`),['Smoke test',257,'Library / Course / Week 1'])
await t.evaljs("document.querySelector('#up').click();document.querySelector('#up').click();document.querySelector('#move').click()")
await sleep(200)
assert.equal(await t.evaljs("document.querySelector('#list .active').textContent"),'Smoke test')
await t.evaljs(`document.querySelector('.noteRow > button:last-child').click();document.querySelector('.rowMenu:popover-open button:last-child').click();document.querySelector('#later').click()`)
assert.equal(await t.evaljs("document.querySelector('.noteRow button').textContent"),'Legacy')
await t.evaljs(`(()=>{
 const dataTransfer=new DataTransfer()
 const source=document.querySelector('.noteRow .active')
 source.dispatchEvent(new DragEvent('dragstart',{dataTransfer}))
 document.querySelector('#list .folder').dispatchEvent(new DragEvent('drop',{dataTransfer}))
 source.dispatchEvent(new DragEvent('dragend',{dataTransfer}))
})()`)
await sleep(180)
assert.equal(await t.evaljs("document.querySelector('#list .active').title"),'Library / Course')
await t.evaljs("document.querySelector('#list .folder').click()")
assert.equal(await t.evaljs("document.querySelector('#list .active')"),null)
await t.evaljs("document.querySelector('#list .folder').click()")
assert.equal(await t.evaljs("document.querySelector('#list .active').textContent"),'Smoke test')
await t.evaljs(`document.querySelector('.noteRow > button:last-child').click();document.querySelector('.rowMenu:popover-open button:last-child').click();document.querySelector('#destination').value='';document.querySelector('#confirmMove').click()`)
await sleep(180)
await t.close()
t=await tab()
await t.evaljs("document.querySelector('#up').click()")
assert.deepEqual(await t.evaljs("[...document.querySelectorAll('.noteRow > button:first-child')].map(b=>b.textContent)"),['Legacy','Smoke test'])
// Move a populated branch offline. Check rejection, expansion, recovery and root drops.
const dragLibrary=async(source,target)=>{
 await t.evaljs(`(()=>{
   const find=name=>[...document.querySelectorAll('#list [draggable],#root')].find(b=>b.textContent===name)
   const from=find('${source}'),to=find('${target}'),dataTransfer=new DataTransfer()
   const send=(el,type)=>el.dispatchEvent(new DragEvent(type,{dataTransfer,cancelable:true}))
   send(from,'dragstart')
   if(to){send(to,'dragover');send(to,'drop')}
   send(from,'dragend')
 })()`)
 await sleep(160)
}
const activePath=()=>t.evaljs("document.querySelector('#list .active')?.title")
await t.evaljs("document.querySelector('#root').click();document.querySelector('#addFolder').click();document.querySelector('#folderName').value='Archive';document.querySelector('#folderForm').requestSubmit()")
await sleep(160)
await dragLibrary('Smoke test','Week 1')
await dragLibrary('Course','Week 1')
assert.match(await t.evaljs("document.querySelector('#moveStatus').textContent"),/itself/)
await dragLibrary('Course',null)
assert.equal(await activePath(),'Library / Course / Week 1')
await t.evaljs(`(()=>{
 const put=IDBObjectStore.prototype.put
 IDBObjectStore.prototype.put=function(...args){
   if(this.name!=='folders')return put.apply(this,args)
   IDBObjectStore.prototype.put=put
   this.transaction.abort()
 }
})()`)
await dragLibrary('Course','Archive')
assert.equal(await activePath(),'Library / Course / Week 1')
assert.equal(await t.evaljs("document.querySelector('#moveStatus').textContent"),'Move failed')
await dragLibrary('Course','Archive')
await t.close()
t=await tab()
assert.equal(await activePath(),'Library / Archive / Course / Week 1')
await t.evaljs(`document.querySelector('#collapse').click()
document.querySelector('#search').value='Smoke'
document.querySelector('#search').dispatchEvent(new Event('input'))
document.querySelector('#list .active').click()`)
assert.equal(await activePath(),'Library / Archive / Course / Week 1')
const find=query=>t.evaljs(`(()=>{
 const field=document.querySelector('#search')
 field.value='${query}'
 field.dispatchEvent(new Event('input'))
 return [...document.querySelectorAll('#list .noteRow')].map(row=>[row.querySelector('button').firstChild.textContent,row.querySelector('mark')?.textContent])
})()`)
assert.deepEqual(await find('smoke'),[['Smoke test',null]])
assert.deepEqual(await find('LINE  cap'),[['Smoke test','line cap']])
assert.deepEqual(await find('nothing here'),[])
assert.deepEqual(await find('before upgrade'),[['Legacy','Before upgrade']])
const stored=()=>t.evaljs(`new Promise(resolve=>{
 indexedDB.open('melete').onsuccess=e=>{
   const read=e.target.result.transaction('notes').objectStore('notes').getAll()
   read.onsuccess=()=>{e.target.result.close();resolve(JSON.stringify(read.result))}
 }
})`)
const unopened=await stored()
await t.evaljs("document.querySelector('#list .noteRow button').click()")
assert.deepEqual(await t.evaljs("[document.querySelector('#title').value,document.querySelector('.found textarea').value,document.querySelector('#search').value]"),['Legacy','Before upgrade',''])
await find('caption')
await t.evaljs("document.querySelector('#list .noteRow button').click()")
assert.equal(await t.evaljs("document.querySelector('.found .mixed').textContent"),'Offline caption text')
await sleep(100)
assert.equal(await stored(),unopened)
await dragLibrary('Course','Library')
assert.equal(await activePath(),'Library / Course / Week 1')
await t.evaljs(`document.querySelector('.folder').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))`)
assert.equal(await activePath(),'Library / Course / Week 1')
await dragLibrary('Smoke test','Library')
assert.equal(await activePath(),'Library')
await t.evaljs("document.querySelector('#list .active').click()")
const split=await t.evaljs(`(()=>{
 const editor=document.querySelector('.mixed')
 editor.focus()
 const range=document.createRange()
 range.setStartAfter(editor.querySelector('img'));range.collapse(true)
 getSelection().removeAllRanges();getSelection().addRange(range)
 editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',metaKey:true,cancelable:true}))
 return [document.querySelector('.mixed').textContent,document.activeElement.value]
})()`)
assert.deepEqual(split,['Offline',' caption text'])
const historyKey=(shiftKey=false)=>t.evaljs(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{
 key:'${shiftKey?'Z':'z'}',${shiftKey?'ctrlKey':'metaKey'}:true,shiftKey:${shiftKey},bubbles:true,cancelable:true
}))`)
const splitState=()=>t.evaljs(`[
 document.querySelector('.mixed').textContent,
 document.querySelector('.mixed img')!==null,
 [...document.querySelectorAll('#blocks textarea')].some(field=>field.value===' caption text')
]`)
assert.equal(await historyKey(),false)
assert.deepEqual(await splitState(),['Offline caption text',true,false])
assert.equal(await historyKey(true),false)
assert.deepEqual(await splitState(),['Offline',true,true])

const title=()=>t.evaljs("document.querySelector('#title').value")
await t.evaljs(`(()=>{
 const field=document.querySelector('#title')
 field.focus()
 for(const value of ['Smoke test!','Smoke test!!']){
   field.value=value
   field.dispatchEvent(new Event('input',{bubbles:true}))
 }
})()`)
await historyKey()
assert.equal(await title(),'Smoke test')
await historyKey(true)
assert.equal(await title(),'Smoke test!!')

const untitled=()=>t.evaljs("[...document.querySelectorAll('.noteRow > button:first-child')].some(button=>button.textContent==='Untitled')")
await t.evaljs("document.querySelector('#new').click()")
assert.equal(await untitled(),true)
await historyKey()
assert.equal(await untitled(),false)
assert.equal(await title(),'Smoke test!!')
await historyKey(true)
assert.equal(await untitled(),true)
assert.equal(await title(),'')

const folderPath=()=>t.evaljs("[...document.querySelectorAll('.folder')].find(button=>button.textContent==='History folder')?.title")
await t.evaljs("document.querySelector('#root').click();document.querySelector('#addFolder').click();document.querySelector('#folderName').value='History folder';document.querySelector('#folderForm').requestSubmit();document.querySelector('#title').focus()")
await sleep(160)
assert.equal(await folderPath(),'Library / History folder')
await historyKey()
assert.equal(await folderPath(),undefined)
await historyKey(true)
assert.equal(await folderPath(),'Library / History folder')
await dragLibrary('History folder','Archive')
assert.equal(await folderPath(),'Library / Archive / History folder')
await historyKey()
assert.equal(await folderPath(),'Library / History folder')
await historyKey(true)
assert.equal(await folderPath(),'Library / Archive / History folder')
console.log('Keyboard, session undo and redo, folder moves, resizing and offline reopen passed')
// Sidebar panels, context actions, nested outline and drawer in the offline shell.
const click=selector=>t.evaljs(`document.querySelector('${selector}').click()`)
const openAction=async(selector,label)=>{
 await t.evaljs(`document.querySelector('${selector}').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
 ;[...document.querySelectorAll('.rowMenu:popover-open button')].find(b=>b.textContent==='${label}').click()`)
}
const finishRename=async value=>{
 await t.evaljs(`document.querySelector('.rowRename input').value='${value}';document.querySelector('.rowRename').requestSubmit()`)
 await sleep(150)
}
await openAction('.folder','Rename')
await finishRename('Course')
assert.match(await t.evaljs("document.querySelector('.rowRenameError').textContent"),/taken/)
await t.evaljs("document.querySelector('.rowRename input').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))")
await openAction('.folder','Rename')
await finishRename('Archive 2')
assert.equal(await folderPath(),'Library / Archive 2 / History folder')
await openAction('.folder','New folder here')
await t.evaljs("document.querySelector('#folderName').value='Child';document.querySelector('#folderForm').requestSubmit()")
await sleep(150)
await openAction('.branch .folder','New note here')
assert.equal(await activePath(),'Library / Archive 2 / Child')
await openAction('.noteRow .active','Rename')
await finishRename('Practice')
assert.equal(await title(),'Practice')
assert.equal(await t.evaljs("document.querySelector('#recentBody button').textContent"),'Practice')
await t.evaljs("[...document.querySelectorAll('#recentBody button')].find(b=>b.textContent==='Smoke test!!').click()")
assert.equal(await title(),'Smoke test!!')
await t.evaljs(`(()=>{
 const field=document.querySelector('#blocks .heading .heading input')
 field.focus()
 field.value='Current heading'
 field.dispatchEvent(new Event('input'))
 if(document.activeElement!==field)throw Error('Heading focus changed')
})()`)
assert.equal(await t.evaljs("document.querySelector('#outline ul ul .outline-heading').textContent"),'Current heading')
await click('#blocks .heading .fold')
assert.equal(await t.evaljs("!!document.querySelector('#blocks .heading .heading')"),false)
await click('.outline-toggle')
assert.equal(await t.evaljs("document.querySelector('.outline-toggle').getAttribute('aria-expanded')"),'false')
await click('.outline-toggle')
await click('#outline ul ul .outline-heading')
assert.equal(await t.evaljs("!!document.querySelector('#blocks .heading .heading')"),true)
await t.evaljs("document.querySelector('#panelSplit').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'}))")
await click('#recentToggle')
await t.close()
t=await tab()
assert.deepEqual(await t.evaljs("[document.querySelector('#recentBody').hidden,document.querySelector('#panelSplit').getAttribute('aria-valuenow'),document.querySelector('#recentBody button').textContent]"),[true,'57','Smoke test!!'])
await click('#recentToggle')
await click('#explorerToggle')
assert.equal(await t.evaljs("document.querySelector('#panelSplit').hidden"),true)
await click('#explorerToggle')
await click('#outlineToggle')
await click('#outlineToggle')
await t.viewport(430,932)
await sleep(120)
assert.deepEqual(await t.evaljs("[innerWidth,...['recent','explorer','outline'].map(id=>document.getElementById(id+'Body').clientHeight>0),document.querySelector('aside').scrollWidth<=document.querySelector('aside').clientWidth]"),[430,true,true,true,true])
await click('#recentBody button')
assert.equal(await t.evaljs("document.body.classList.contains('closed')"),true)
await click('#menu')
await click('.folderRow > button:last-child')
assert.equal(await t.evaljs("document.querySelector('.rowMenu:popover-open').getBoundingClientRect().right<=innerWidth"),true)
console.log('Offline sidebar panels, rename, creation, outline, and phone-width drawer passed')
// Everyday writing. Each check starts from a new note made with the shortcut.
await t.viewport(1400,1100)
const newNote=()=>t.evaljs(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyN',key:'Dead',metaKey:true,altKey:true,bubbles:true,cancelable:true}))`)
const write=text=>t.evaljs(`(()=>{
 const field=document.querySelector('#blocks textarea')
 field.focus()
 field.value=${JSON.stringify(text)}
 field.dispatchEvent(new Event('input'))
})()`)
const names=()=>t.evaljs("['#list .active','#recentBody .active'].map(s=>document.querySelector(s).textContent)")
assert.equal(await newNote(),false)
assert.deepEqual(await names(),['Untitled','Untitled'])
await write('- \n- Buy graph paper\nlater')
assert.deepEqual(await names(),['Buy graph paper','Buy graph paper'])
assert.equal(await title(),'')
await write('')
assert.deepEqual(await names(),['Untitled','Untitled'])
await write('Shopping')
await sleep(100)
const act=async(name,label)=>{
 await t.evaljs(`(()=>{
  const entry=[...document.querySelectorAll('#list .noteRow > button:first-child')].find(b=>b.textContent==='${name}')
  entry.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
  ;[...document.querySelectorAll('.rowMenu:popover-open button')].find(b=>b.textContent==='${label}').click()
 })()`)
 await sleep(120)
}
const pins=()=>t.evaljs("document.querySelector('#pinned').hidden?[]:[...document.querySelectorAll('#pinned button')].map(b=>b.textContent)")
const noteRecord=async name=>JSON.parse(await stored()).find(n=>n.title===name||n.blocks[0]?.text===name)
assert.deepEqual(await pins(),[])
const unpinned=await noteRecord('Shopping')
await act('Shopping','Pin')
await act('Practice','Pin')
assert.deepEqual(await pins(),['Shopping','Practice'])
assert.equal((await noteRecord('Shopping')).updated,unpinned.updated)
await act('Practice','Unpin')
assert.deepEqual(await pins(),['Shopping'])
await historyKey()
assert.deepEqual(await pins(),['Shopping','Practice'])
await historyKey(true)
await sleep(100)
await t.evaljs("document.querySelector('#pinned button').click()")
await write('Shopping list')
await sleep(100)
await t.close()
t=await tab()
assert.deepEqual(await pins(),['Shopping list'])
assert.equal(await t.evaljs("document.querySelectorAll('#list .star').length"),1)
}finally{chrome.kill();web.kill()}
