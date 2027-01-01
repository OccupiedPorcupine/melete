import {spawn} from 'node:child_process'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const web=spawn('python3',['-m','http.server','18432','--bind','127.0.0.1','--directory','app'])
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--window-size=1400,1100','--disable-background-networking','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+mkdtempSync(tmpdir()+'/melete-'),'about:blank'])
try{
let port=await new Promise(resolve=>chrome.stderr.on('data',data=>{let m=String(data).match(/DevTools listening on ws:\/\/127.0.0.1:(\d+)/);if(m)resolve(m[1])}))
const url='http://127.0.0.1:18432/'
const endpoint='http://127.0.0.1:'+port+'/json'
let id=0
async function tab(){
 const page=await fetch(endpoint+'/new?'+url,{method:'PUT'}).then(r=>r.json())
 const ws=new WebSocket(page.webSocketDebuggerUrl)
 await once(ws,'open')
 const evaljs=expression=>new Promise((resolve,reject)=>{
 ws.onmessage=e=>{let r=JSON.parse(e.data);if(r.id===id){if(r.result.exceptionDetails)reject(Error(r.result.result.description));else resolve(r.result.result.value)}}
 ws.send(JSON.stringify({id:++id,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}))
 })
 await sleep(800)
 return {evaljs,close:()=>fetch(endpoint+'/close/'+page.id)}
}
let t=await tab()
console.log(await t.evaljs('document.body.innerText.slice(0,200)'))
assert(await t.evaljs('!!navigator.serviceWorker.controller'))
await t.evaljs(`(()=>{
const fill=(el,text)=>{el.value=text;el.dispatchEvent(new Event('input'))}
fill(document.querySelector('#title'),'Smoke test')
document.querySelector('#chapter').click()
fill(document.activeElement,'First chapter')
document.querySelector('#section').click()
fill(document.activeElement,'Nested heading')
document.querySelector('#text').click()
fill(document.activeElement,'Offline text')
let data=new DataTransfer(),c=document.createElement('canvas')
data.items.add(new File([Uint8Array.from(atob(c.toDataURL().split(',')[1]),s=>s.charCodeAt(0))],'pixel.png',{type:'image/png'}))
document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data}))
document.querySelector('[data-mode=arrange]').click()
})()`)
await sleep(300)
assert.equal(await t.evaljs('document.querySelectorAll(".heading .heading img").length'),1)
await t.evaljs(`(()=>{let [a,b]=document.querySelectorAll('.heading .heading .text');let dest=a.getBoundingClientRect();let grip=b.querySelector('.grip');grip.setPointerCapture=()=>{};grip.onpointerdown(new PointerEvent('pointerdown'));grip.onpointermove(new PointerEvent('pointermove',{clientX:dest.right-10,clientY:dest.top+8}));grip.onpointerup()})()`)
console.log(await t.evaljs('document.querySelectorAll(".pair").length'))
await sleep(250)
await t.close();web.kill();await sleep(300)
assert.equal(await fetch(url).catch(()=>false),false)
t=await tab()
const check=await t.evaljs(`[document.querySelector('#title').value,document.querySelector('.heading .heading img').naturalWidth,document.querySelector('.pair textarea')?.value]`)
console.log(check)
assert.deepEqual(check,['Smoke test',300,'Offline text'])
}finally{chrome.kill();web.kill()}
