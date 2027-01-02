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
const port=await new Promise(resolve=>chrome.stderr.on('data',data=>{const m=String(data).match(/DevTools listening on ws:\/\/127.0.0.1:(\d+)/);if(m)resolve(m[1])}))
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
//NEXT
}finally{chrome.kill();web.kill()}
