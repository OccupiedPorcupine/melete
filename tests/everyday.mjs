// Search, names, pins, trash, tasks and links in a disposable profile.
// Set CHROME to the browser path outside macOS.
import {spawn} from 'node:child_process'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const url='http://127.0.0.1:18433/'
const web=spawn('python3',['-m','http.server','18433','--bind','127.0.0.1','--directory','app'])
const flags=['--headless','--window-size=1400,1100','--disable-background-networking','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+mkdtempSync(tmpdir()+'/melete-everyday-')]
if(process.env.CHROME_NO_SANDBOX)flags.push('--no-sandbox')
const chrome=spawn(process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',[...flags,'about:blank'])
try{
let log=''
const port=await new Promise(resolve=>chrome.stderr.on('data',data=>{
  log+=data
  const m=log.match(/DevTools listening on ws:\/\/127.0.0.1:(\d+)\//)
  if(m)resolve(m[1])
}))
const endpoint='http://127.0.0.1:'+port+'/json'
let calls=0
async function tab(path=''){
  const page=await fetch(endpoint+'/new?'+url+path,{method:'PUT'}).then(r=>r.json())
  const ws=new WebSocket(page.webSocketDebuggerUrl)
  await once(ws,'open')
  const send=(method,params)=>new Promise((resolve,reject)=>{
    const id=++calls
    const receive=e=>{
      const reply=JSON.parse(e.data)
      if(reply.id!==id)return
      ws.removeEventListener('message',receive)
      const failed=reply.error||reply.result.exceptionDetails
      if(failed)reject(Error(reply.result?.result?.description||JSON.stringify(failed)))
      else resolve(reply.result.result?.value)
    }
    ws.addEventListener('message',receive)
    ws.send(JSON.stringify({id,method,params}))
  })
  const run=(action,...args)=>send('Runtime.evaluate',{expression:'('+action+')(...'+JSON.stringify(args)+')',returnByValue:true,awaitPromise:true,userGesture:true})
  await sleep(700)
  return {run,send,close:()=>fetch(endpoint+'/close/'+page.id)}
}
// Seed a library with the schema the app creates.
const first=await tab()
await first.run(()=>new Promise((resolve,reject)=>{
  const open=indexedDB.open('melete')
  open.onsuccess=()=>{
    const tx=open.result.transaction(['notes','folders','images'],'readwrite')
    const text=(id,value,children=[])=>({id,type:'text',text:value,children})
    const put=note=>tx.objectStore('notes').put({folder:'',...note})
    tx.objectStore('notes').clear()
    tx.objectStore('folders').put({id:'course',name:'Course',parent:''})
    for(const key of ['only','shared'])tx.objectStore('images').put(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"></svg>'],{type:'image/svg+xml'}),key)
    put({id:'lecture',title:'Lecture 4',folder:'course',updated:3,blocks:[
      {id:'skew',type:'heading',text:'Skew',folded:true,children:[text('smile','Before expiry the volatility smile\nflattens.')]},
      {id:'picture',type:'text',text:'Offline caption',parts:['Offline',{image:'only'},' caption',{image:'shared'}],children:[]}
    ]})
    put({id:'curves',title:'Smile curves',updated:2,blocks:[{id:'c1',type:'text',text:'',parts:[{image:'shared'}],children:[]}]})
    tx.oncomplete=()=>{open.result.close();localStorage.clear();resolve()}
    tx.onerror=()=>reject(tx.error)
  }
}))
await first.close()
let t=await tab()
const stored=()=>t.run(()=>new Promise(resolve=>{
  indexedDB.open('melete').onsuccess=e=>{
    const db=e.target.result,tx=db.transaction(['notes','images'])
    const notes=tx.objectStore('notes').getAll(),images=tx.objectStore('images').getAllKeys()
    tx.oncomplete=()=>{db.close();resolve({notes:notes.result,images:images.result})}
  }
}))
const texts=selector=>t.run(s=>[...document.querySelectorAll(s)].filter(el=>el.offsetWidth).map(el=>el.textContent),selector)
const click=async selector=>{await t.run(s=>document.querySelector(s).click(),selector);await sleep(120)}
const title=()=>t.run(()=>document.querySelector('#title').value)
const list=()=>texts('#list .noteRow > button:first-child')
const write=async value=>{
  await t.run(value=>{
    const field=document.querySelector('#blocks textarea')
    field.focus()
    field.value=value
    field.dispatchEvent(new Event('input'))
  },value)
  await sleep(100)
}
const press=async options=>{
  const allowed=await t.run(o=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,...o})),options)
  await sleep(120)
  return allowed
}
const undo=()=>press({key:'z',metaKey:true})
const redo=()=>press({key:'z',metaKey:true,shiftKey:true})
const newNote=()=>press({code:'KeyN',key:'Dead',metaKey:true,altKey:true})
const act=async(name,label)=>{
  await t.run((name,label)=>{
    const entry=[...document.querySelectorAll('#list .noteRow > button:first-child')].find(b=>b.firstChild.data===name)
    entry.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
    ;[...document.querySelectorAll('.rowMenu:popover-open button')].find(b=>b.textContent===label).click()
  },name,label)
  await sleep(120)
}

// Search inside notes.
const find=query=>t.run(query=>{
  const field=document.querySelector('#search')
  field.value=query
  field.dispatchEvent(new Event('input'))
  return [...document.querySelectorAll('#list .noteRow')].map(row=>[row.querySelector('button').firstChild.data,row.querySelector('mark')?.textContent??null])
},query)
const before=await stored()
assert.deepEqual(await find('SMILE'),[['Smile curves',null],['Lecture 4','smile']])
assert.deepEqual(await find('smile  flat'),[['Lecture 4','smile flat']])
assert.deepEqual(await find('line cap'),[['Lecture 4','line cap']])
assert.deepEqual(await find('.*'),[])
await find('flattens')
await click('#list .noteRow button')
assert.deepEqual(await t.run(()=>[document.querySelector('.found').id,document.querySelector('#search').value]),['skew',''])
await find('caption')
await click('#list .noteRow button')
assert.equal(await t.run(()=>document.querySelector('.found').id),'picture')
assert.deepEqual(await stored(),before)
console.log('Search passed')

// Names and the new-note shortcut.
await click('#root')
assert.equal(await newNote(),false)
const names=()=>texts('#list .active,#recentBody .active')
assert.deepEqual(await names(),['Untitled','Untitled'])
await write('- \n- Buy graph paper\nlater')
assert.deepEqual(await names(),['Buy graph paper','Buy graph paper'])
assert.equal(await title(),'')
await write('')
assert.deepEqual(await names(),['Untitled','Untitled'])
await write('Shopping')
await act('Shopping','Move or reorder')
assert.equal(await newNote(),true)
await click('#cancelMove')
assert.equal((await stored()).notes.length,3)
console.log('Names and shortcut passed')

// Pins.
const pins=()=>texts('#pinned button')
const record=async id=>(await stored()).notes.find(n=>n.id===id)
assert.deepEqual(await pins(),[])
await act('Smile curves','Pin')
await act('Shopping','Pin')
assert.deepEqual(await pins(),['Smile curves','Shopping'])
assert.equal((await record('curves')).updated,2)
await act('Smile curves','Unpin')
assert.deepEqual(await pins(),['Shopping'])
await undo()
assert.deepEqual(await pins(),['Smile curves','Shopping'])
await redo()
await click('#pinned button')
await write('Shopping list')
assert.deepEqual(await pins(),['Shopping list'])
await t.close()
t=await tab()
assert.deepEqual(await pins(),['Shopping list'])
assert.deepEqual(await texts('#list .star'),['Shopping list'])
console.log('Pins passed')

// Trash.
await t.run(()=>{window.confirm=()=>true})
const trash=()=>texts('#openTrash')
await act('Shopping list','Move to trash')
assert.equal(await title(),'Smile curves')
assert.deepEqual([await list(),await pins(),await trash(),await find('shopping')],[['Lecture 4','Smile curves'],[],['Trash · 1'],[]])
await find('')
await undo()
assert.deepEqual([await list(),await pins(),await trash()],[['Lecture 4','Shopping list','Smile curves'],['Shopping list'],[]])
await redo()
assert.deepEqual([await title(),await trash()],['Smile curves',['Trash · 1']])
// Trash every note. A blank one takes over, and undo brings the last one back.
await act('Lecture 4','Move to trash')
await act('Smile curves','Move to trash')
assert.deepEqual([await list(),await trash()],[['Untitled'],['Trash · 3']])
await undo()
assert.equal(await title(),'Smile curves')
await redo()
assert.equal(await title(),'')
await t.close()
t=await tab()
await t.run(()=>{window.confirm=()=>true})
assert.deepEqual([await list(),await trash()],[['Untitled'],['Trash · 3']])
await click('#openTrash')
const binned=()=>t.run(()=>[...document.querySelectorAll('#trashList li > div')].map(el=>el.firstChild.data))
assert.deepEqual(await binned(),['Smile curves','Lecture 4','Shopping list'])
assert.match((await texts('#trashList small'))[1],/^Library \/ Course · Deleted /)
// A failed save keeps everything.
await t.run(()=>{
  const remove=IDBObjectStore.prototype.delete
  IDBObjectStore.prototype.delete=function(...args){
    IDBObjectStore.prototype.delete=remove
    this.transaction.abort()
    return {}
  }
  window.addEventListener('error',e=>e.preventDefault())
})
await click('#trashList li:nth-child(2) .erase')
assert.equal((await binned()).length,3)
assert.match((await texts('#trashError'))[0],/Nothing was deleted/)
await click('#trashList li:nth-child(2) .erase')
assert.deepEqual((await stored()).images,['shared'])
assert.equal(await record('lecture'),undefined)
await click('#trashList li:nth-child(1) button')
await click('#trashList li:nth-child(1) button')
assert.deepEqual([await t.run(()=>document.querySelector('#trash').open),await trash()],[false,[]])
assert.deepEqual(await pins(),['Shopping list'])
// Undoing the restores returns both notes to the trash. Erasing them leaves nothing to redo.
await undo()
await undo()
assert.deepEqual(await trash(),['Trash · 2'])
await click('#openTrash')
await click('#emptyTrash')
await redo()
assert.deepEqual([await list(),await trash(),(await stored()).images],[['Untitled'],[],[]])
console.log('Trash passed')

// Tasks and links, with real pointer input.
const mode=name=>click('[data-mode='+name+']')
const body=()=>t.run(()=>document.querySelector('#blocks textarea').value)
const pointer=async(x,y,modifiers=0)=>{
  for(const type of ['mousePressed','mouseReleased'])await t.send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1,modifiers})
  await sleep(150)
}
const typed=async text=>{for(const char of text)await t.send('Input.dispatchKeyEvent',{type:'char',text:char});await sleep(60)}
await write('')
await typed('[] milk')
assert.equal(await body(),'☐ milk')
await press({key:'Enter'})
await typed('eggs')
assert.equal(await body(),'☐ milk\n☐ eggs')
await write('milk\neggs\nSee https://example.com/a.')
await t.run(()=>document.querySelector('#blocks textarea').setSelectionRange(0,9))
await click('#tasks')
assert.equal(await body(),'☐ milk\n☐ eggs\nSee https://example.com/a.')
await undo()
assert.equal(await body(),'milk\neggs\nSee https://example.com/a.')
await redo()
const spot=line=>t.run(line=>{
  const field=document.querySelector('#blocks textarea'),box=field.getBoundingClientRect()
  return [box.left,box.top+(line+.5)*parseFloat(getComputedStyle(field).lineHeight)]
},line)
let [x,y]=await spot(1)
await pointer(x+8,y)
assert.equal(await body(),'☐ milk\n☑ eggs\nSee https://example.com/a.')
// A click on the words places the caret and changes nothing.
await pointer(x+45,y)
assert.equal(await body(),'☐ milk\n☑ eggs\nSee https://example.com/a.')
await t.run(()=>{window.opened=[];window.open=(...args)=>window.opened.push(args[0])})
;[x,y]=await spot(2)
await pointer(x+90,y,4)
assert.deepEqual(await t.run(()=>window.opened),['https://example.com/a'])
await mode('read')
const boxes=()=>t.run(()=>[...document.querySelectorAll('#blocks input[type=checkbox]')].map(box=>box.checked))
assert.deepEqual(await boxes(),[false,true])
assert.deepEqual(await t.run(()=>[...document.querySelectorAll('#blocks a')].map(a=>[a.href,a.textContent,a.rel])),[['https://example.com/a','https://example.com/a','noopener noreferrer']])
await click('#blocks input')
await t.close()
web.kill()
t=await tab()
assert.equal(await fetch(url).catch(()=>false),false)
assert.equal(await body(),'☑ milk\n☑ eggs\nSee https://example.com/a.')
await mode('read')
assert.deepEqual(await boxes(),[true,true])
console.log('Tasks, links and offline reopen passed')
}finally{chrome.kill();web.kill()}
