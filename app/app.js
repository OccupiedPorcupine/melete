import {expandPanel} from './panels.js'
import {renderOutline,updateOutline} from './outline.js'
import {bindActions} from './actions.js'
import {caretAfter,readRuns,splitRuns,storeRuns} from './inline.js'
import {searchNotes} from './search.js'
import {noteName,orphanedImages} from './notes.js'
import {drawMarks,findLinks,hasMarks,taskAt,toggleLines,toggleTask,typedBox} from './marks.js'
import {openTrash} from './trash.js'
const $ = id => document.getElementById(id)
if ('serviceWorker' in navigator) {
  const worker=navigator.serviceWorker
  const controlled=!!worker.controller
  worker.addEventListener('controllerchange',()=>{
    if(controlled)$('refreshApp').hidden=false
  })
  $('refreshApp').onclick=()=>{
    if($('status').textContent==='Saved locally'||$('status').textContent==='Local only')location.reload()
  }
  worker.register('./sw.js',{updateViaCache:'none'}).then(registration=>{
    const check=()=>registration.update().catch(()=>{})
    window.addEventListener('online',check)
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()})
  }).catch(()=>{$('status').textContent='Offline cache unavailable'})
}
function theme(light) {
  document.body.classList.toggle('light', light)
  const icon=light?'icon-light.svg':'icon.svg'
  document.querySelector('.line img').src=icon
  document.querySelector('link[rel="icon"]').href=icon+'?rose=2'
  localStorage.theme = light ? 'light' : 'dark'
}
theme(localStorage.theme === 'light')
$('theme').onclick = () => theme(localStorage.theme !== 'light')
$('menu').onclick = () => document.body.classList.toggle('closed')
if (innerWidth <= 800) document.body.classList.add('closed')

const id = () => crypto.randomUUID()
const block = (type='text') => ({id:id(),type,text:'',children:[]})
const request = req => new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
})
const open = indexedDB.open('melete',2)
open.onblocked=()=>{$('status').textContent='Close older Melete tabs to upgrade'}
open.onupgradeneeded=e=>{
  open.result.createObjectStore('folders',{keyPath:'id'})
  if(e.oldVersion>=1)return
  open.result.createObjectStore('notes',{keyPath:'id'})
  open.result.createObjectStore('images')
}
const db=await request(open)
db.onversionchange=()=>{db.close();location.reload()}
const folders=await request(db.transaction('folders').objectStore('folders').getAll())
const notes=await request(db.transaction('notes').objectStore('notes').getAll())
let note,mode='write',selected,serial=0
const unsaved=new Map(), urls=new Map()
// Session history holds changed records only. Image blobs stay in IndexedDB.
const past=[],future=[]
let baseline
function historyButtons(){
  $('undo').disabled=!past.length
  $('redo').disabled=!future.length
}
function remember(change){
  const last=past.at(-1),now=performance.now()
  if(change.field&&last?.field===change.field&&last.key===change.key&&
     !future.length&&now-last.time<750){
    last.after=change.after
    last.time=now
  }else{
    past.push({...change,time:now})
    if(past.length>80)past.shift()
  }
  future.length=0
  historyButtons()
}
function trackNote(field){
  const after=structuredClone(note)
  if(baseline||notes.length>1){
    remember({store:'notes',key:note.id,before:baseline,after,field,focus:selected})
  }
  baseline=after
}
function applyHistory(change,value){
  const {store,key,focus}=change
  if(store==='order'){
    order=value
    localStorage.noteOrder=JSON.stringify(order)
    library()
    return
  }
  const records=store==='notes'?notes:folders
  const index=records.findIndex(r=>r.id===key)
  const record=structuredClone(value)
  if(!record)records.splice(index,1)
  else if(index<0)records.push(record)
  else records[index]=record
  if(store==='folders'){
    navigate(record?.parent??change.after.parent)
    return
  }
  const next=[record,notes.find(n=>n.id===change.returnTo)].find(n=>n&&!n.trashed)||nextNote()
  if(!next)return create(false)
  navigate(next.folder||'')
  if(note.id!==next.id)show(next)
  else{
    note=next
    baseline=structuredClone(note)
    render()
  }
  if(mode==='write'){
    if(change.field==='title')$('title').focus()
    else if(focus)focusBlock(focus)
  }
}
function replay(redo=false){
  if(gesture)return
  const from=redo?future:past,to=redo?past:future
  const change=from.pop()
  if(!change)return
  const value=redo?change.after:change.before
  to.push(change)
  change.time=-Infinity
  if(change.store!=='order'){
    const tx=db.transaction(change.store,'readwrite')
    const target=tx.objectStore(change.store)
    if(value)target.put(value)
    else target.delete(change.key)
    const ticket=++serial
    $('status').textContent='Saving…'
    tx.oncomplete=()=>{if(ticket===serial)$('status').textContent='Saved locally'}
    tx.onabort=()=>{
      if(ticket===serial&&to.at(-1)===change){
        from.push(to.pop())
        applyHistory(change,redo?change.before:change.after)
        historyButtons()
      }
      $('status').textContent='History save failed · keep tab open'
    }
  }
  applyHistory(change,value)
  historyButtons()
}
$('undo').onclick=()=>replay()
$('redo').onclick=()=>replay(true)
historyButtons()
document.addEventListener('keydown',e=>{
  if(e.isComposing||e.altKey||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='z')return
  if(document.querySelector('dialog[open]')||e.target.closest?.('aside input'))return
  e.preventDefault()
  replay(e.shiftKey)
})
function save(field){
  note.updated=Date.now()
  trackNote(field)
  if(!note.title.trim())refreshName()
  store()
}
function store(){
  const revision=++serial
  $('status').textContent='Saving…'
  const tx=db.transaction(['notes','images'],'readwrite')
  const pending=[...unsaved]
  for(const [key,file] of pending)tx.objectStore('images').put(file,key)
  tx.objectStore('notes').put(note)
  tx.oncomplete=()=>{
    for(const [key] of pending)unsaved.delete(key)
    if(serial===revision)$('status').textContent='Saved locally'
  }
  tx.onabort=()=>{$('status').textContent='Save failed · keep tab open'}
}
function button(name,action){
  const b=document.createElement('button')
  b.textContent=name
  b.onclick=action
  return b
}
// An untitled note is named by its text. Update its rows without rebuilding the sidebar.
function refreshName(){
  const name=noteName(note)
  for(const entry of document.querySelectorAll('[data-note="'+note.id+'"]'))entry.firstChild.data=name
}
let recent=JSON.parse(localStorage.recentNotes||'[]')
let current=folders.some(f=>f.id===localStorage.folder)?localStorage.folder:''
const findFolder=key=>folders.find(f=>f.id===key)
function path(key){
  const parts=[]
  for(let f=findFolder(key);f;f=findFolder(f.parent))parts.unshift(f.name)
  return ['Library',...parts].join(' / ')
}
const expanded=new Set(JSON.parse(localStorage.openFolders||'[]'))
function reveal(key){
  for(let f=findFolder(key);f;f=findFolder(f.parent))expanded.add(f.id)
  localStorage.openFolders=JSON.stringify([...expanded])
}
if(!localStorage.openFolders)reveal(current)
function navigate(key){
  reveal(key)
  current=key
  localStorage.folder=key
  $('search').value=''
  $('folderForm').hidden=true
  library()
}
// Ordering belongs to this device's sidebar, not to the note revision.
const live=()=>notes.filter(n=>!n.trashed)
let order=JSON.parse(localStorage.noteOrder||'[]')
let dragging=null
function orderedNotes(){
  const rank=new Map(order.map((key,index)=>[key,index]))
  return live().sort((a,b)=>(rank.get(a.id)??-1)-(rank.get(b.id)??-1)||b.updated-a.updated)
}
function reorder(source,target,after){
  if(source===target)return
  const ids=orderedNotes().filter(n=>n!==source).map(n=>n.id)
  ids.splice(ids.indexOf(target.id)+Number(after),0,source.id)
  localStorage.noteOrder=JSON.stringify(ids)
  remember({store:'order',before:order,after:ids})
  order=ids
  library()
}
function moveNote(n,folder){
  if((n.folder||'')===folder)return
  const original=n.folder
  const before=structuredClone(n)
  n.folder=folder
  const after=structuredClone(n)
  if(n===note)baseline=after
  const tx=db.transaction('notes','readwrite')
  tx.objectStore('notes').put(n)
  tx.oncomplete=()=>{
    remember({store:'notes',key:n.id,before,after})
    navigate(folder);$('moveStatus').textContent='Moved to '+path(folder)}
  tx.onabort=()=>{n.folder=original;if(n===note)baseline=structuredClone(n);library();$('moveStatus').textContent='Move failed'}
}
// Change one field of a stored note without touching its edit time.
function mark(n,field,value,done,failed){
  const original=n[field]
  const before=structuredClone(n)
  const set=next=>{
    if(next===undefined)delete n[field]
    else n[field]=next
    if(n===note)baseline=structuredClone(n)
  }
  set(value)
  const after=structuredClone(n)
  const tx=db.transaction('notes','readwrite')
  tx.objectStore('notes').put(n)
  tx.oncomplete=()=>{
    remember({store:'notes',key:n.id,before,after})
    library()
    done?.()
  }
  tx.onabort=()=>{set(original);library();$('moveStatus').textContent='Change could not be saved';failed?.()}
}
const nextNote=()=>recent.map(key=>live().find(n=>n.id===key)).find(Boolean)||orderedNotes()[0]
function trashNote(n){
  const name=noteName(n)
  mark(n,'trashed',Date.now(),()=>{
    if(n===note){
      const next=nextNote()
      if(next)openNote(next)
      else create(false)
    }
    $('moveStatus').textContent='Moved “'+name+'” to trash'
  })
}
const trashed=()=>notes.filter(n=>n.trashed).sort((a,b)=>b.trashed-a.trashed)
$('openTrash').onclick=()=>openTrash({
  items:()=>trashed().map(n=>({
    id:n.id,name:noteName(n),
    detail:path(n.folder)+' · Deleted '+new Date(n.trashed).toLocaleDateString(undefined,{dateStyle:'medium'})
  })),
  restore:key=>new Promise(resolve=>mark(notes.find(n=>n.id===key),'trashed',undefined,resolve,()=>resolve('This note could not be restored.'))),
  remove:eraseNotes
})
// Session history of an erased note goes too, so undo cannot bring back part of it.
function eraseNotes(keys){
  const erased=notes.filter(n=>n.trashed&&keys.includes(n.id))
  const kept=notes.filter(n=>!erased.includes(n))
  return new Promise(resolve=>{
    const tx=db.transaction(['notes','images'],'readwrite')
    for(const n of erased)tx.objectStore('notes').delete(n.id)
    for(const key of orphanedImages(erased,kept))tx.objectStore('images').delete(key)
    tx.onabort=()=>resolve('Nothing was deleted. The change could not be saved.')
    tx.oncomplete=()=>{
      const gone=new Set(erased.map(n=>n.id))
      notes.splice(0,notes.length,...notes.filter(n=>!gone.has(n.id)))
      for(const stack of [past,future])stack.splice(0,stack.length,...stack.filter(change=>!gone.has(change.key)))
      historyButtons()
      library()
      resolve()
    }
  })
}
function invalidMove(item,parent,all=folders){
  const seen=new Set([item.id])
  for(let key=parent;key;){
    if(seen.has(key))return 'A folder cannot contain itself.'
    seen.add(key)
    const ancestor=all.find(f=>f.id===key)
    if(!ancestor)return 'Destination unavailable.'
    key=ancestor.parent
  }
  if(all.some(f=>f.parent===parent&&f.id!==item.id&&f.name.toLowerCase()===item.name.toLowerCase()))
    return 'A folder with this name already exists there.'
}
function moveFolder(item,parent){
  if(item.parent===parent)return
  // Validate against the latest committed hierarchy, including moves from other tabs.
  const tx=db.transaction('folders','readwrite')
  const store=tx.objectStore('folders')
  let next,reason
  store.getAll().onsuccess=e=>{
    next=e.target.result
    const source=next.find(f=>f.id===item.id)
    reason=source?invalidMove(source,parent,next):'Folder unavailable.'
    if(reason)return tx.abort()
    source.parent=parent
    store.put(source)
  }
  tx.onabort=()=>{$('moveStatus').textContent=reason||'Move failed'}
  tx.oncomplete=()=>{
    remember({store:'folders',key:item.id,before:item,after:next.find(f=>f.id===item.id)})
    folders.splice(0,folders.length,...next)
    navigate(parent)
    if(note.folder)reveal(note.folder)
    library()
    $('moveStatus').textContent='Moved to '+path(parent)
  }
}
function draggable(el,item){
  el.draggable=true
  el.ondragstart=e=>{
    dragging=item
    e.dataTransfer.setData(findFolder(item.id)?'application/x-melete-folder':'application/x-melete-note',item.id)
    e.dataTransfer.effectAllowed='move'
  }
  el.ondragend=()=>{
    dragging=null
    document.querySelectorAll('aside .inside,aside .before,aside .after').forEach(x=>x.classList.remove('inside','before','after'))
  }
}
function dropTarget(el,folder){
  el.ondragover=e=>{
    if(!dragging)return
    e.preventDefault()
    const reason=findFolder(dragging.id)&&invalidMove(dragging,folder)
    e.dataTransfer.dropEffect=reason?'none':'move'
    $('moveStatus').textContent=reason||''
    el.classList.toggle('inside',!reason)
  }
  el.ondragleave=()=>{el.classList.remove('inside');$('moveStatus').textContent=''}
  el.ondrop=e=>{
    el.classList.remove('inside')
    if(!dragging)return
    e.preventDefault()
    if(findFolder(dragging.id))moveFolder(dragging,folder)
    else moveNote(dragging,folder)
    dragging=null
  }
}
function moveDialog(item){
  const folder=findFolder(item.id)
  $('earlier').parentElement.hidden=!!folder
  $('actionTitle').textContent=folder?item.name:noteName(item)
  const destinations=['',...folders.map(f=>f.id)].filter(key=>!folder||!invalidMove(item,key))
  $('destination').replaceChildren(...destinations.map(key=>new Option(path(key),key)))
  $('destination').value=folder?item.parent:item.folder||''
  $('confirmMove').onclick=()=>{
    $('noteActions').close()
    if(folder)moveFolder(item,$('destination').value)
    else moveNote(item,$('destination').value)
  }
  $('noteActions').showModal()
}
function openNote(n){
  expandPanel('explorer')
  navigate(n.folder||'')
  show(n)
  $('list').querySelector('.active')?.scrollIntoView({block:'nearest'})
}
function shortcut(n){
  const entry=button(noteName(n),()=>openNote(n))
  entry.dataset.note=n.id
  entry.title=path(n.folder)
  entry.classList.toggle('active',n===note)
  draggable(entry,n)
  return entry
}
function renderRecent(){
  const found=recent.map(key=>notes.find(n=>n.id===key)).filter(n=>n&&!n.trashed)
  $('recentBody').replaceChildren(...found.map(shortcut))
}
function renderPinned(){
  const pins=live().filter(n=>n.pinned).sort((a,b)=>a.pinned-b.pinned)
  $('pinned').hidden=!pins.length
  $('pinned').replaceChildren(...pins.map(shortcut))
  for(const entry of $('pinned').children)entry.classList.add('star')
}
async function renameItem(item,folder,input){
  const name=input.trim()
  if(!name||name.includes('/'))return 'Enter a name without a slash.'
  const prop=folder?'name':'title'
  if(name===item[prop])return
  const store=folder?'folders':'notes'
  const before=structuredClone(item)
  const after={...before,[prop]:name}
  if(!folder)after.updated=Date.now()
  return new Promise(resolve=>{
    const tx=db.transaction(store,'readwrite')
    const table=tx.objectStore(store)
    let reason
    if(folder){
      table.getAll().onsuccess=e=>{
        if(e.target.result.some(f=>f.id!==item.id&&f.parent===item.parent&&f.name.toLowerCase()===name.toLowerCase())){
          reason='This folder name is already taken.'
          tx.abort()
        }else table.put(after)
      }
    }else table.put(after)
    tx.onabort=()=>resolve(reason||'Could not save this name.')
    tx.oncomplete=()=>{
      remember({store,key:item.id,before,after})
      item[prop]=name
      if(!folder)item.updated=after.updated
      if(item===note){
        baseline=structuredClone(note)
        $('title').value=name
        fit($('title'))
      }
      library()
      resolve()
    }
  })
}
function noteRow(n,visible,hit){
  const row=document.createElement('div')
  row.className='noteRow'
  const b=button(noteName(n),()=>{
    openNote(n)
    if(hit){
      const found=document.getElementById(hit.block)
      found?.scrollIntoView()
      found?.classList.add('found')
    }
  })
  if(hit){
    const excerpt=document.createElement('span')
    const mark=document.createElement('mark')
    excerpt.className='excerpt'
    mark.textContent=hit.excerpt[1]
    excerpt.append(hit.excerpt[0],mark,hit.excerpt[2])
    b.append(excerpt)
  }
  b.dataset.note=n.id
  b.title=path(n.folder)
  b.classList.toggle('active',n===note)
  b.classList.toggle('star',!!n.pinned)
  draggable(b,n)
  const canOrder=()=>dragging&&dragging!==n&&!findFolder(dragging.id)&&
    (dragging.folder||'')===(n.folder||'')
  const below=e=>e.clientY>row.getBoundingClientRect().top+row.offsetHeight/2
  const clear=()=>row.classList.remove('before','after')
  row.ondragover=e=>{
    if(!canOrder())return
    e.preventDefault()
    clear()
    row.classList.add(below(e)?'after':'before')
  }
  row.ondragleave=clear
  row.ondrop=e=>{
    clear()
    if(!canOrder())return
    e.preventDefault()
    reorder(dragging,n,below(e))
    dragging=null
  }
  const actions=button('⋯',null)
  const move=()=>{
    const dialog=$('noteActions')
    const i=visible.indexOf(n)
    for(const [key,offset] of [['earlier',-1],['later',1]]){
      const target=visible[i+offset]
      $(key).disabled=!target
      $(key).onclick=()=>{dialog.close();reorder(n,target,offset>0)}
    }
    moveDialog(n)
  }
  actions.setAttribute('aria-label','Move or reorder '+noteName(n))
  actions.title='Move or reorder'
  row.append(b,actions)
  bindActions(row,n,{folder:false,label:()=>noteName(n),rename:value=>renameItem(n,false,value),move,extra:[
    [n.pinned?'Unpin':'Pin',()=>mark(n,'pinned',n.pinned?undefined:Date.now())]
  ],remove:()=>trashNote(n)})
  return row
}
$('cancelMove').onclick=()=>$('noteActions').close()
$('cancelFolder').onclick=()=>$('folderForm').hidden=true
$('root').onclick=()=>navigate('')
dropTarget($('root'),'')
$('collapse').onclick=()=>{expanded.clear();navigate('')}
function renderBranch(container,key,groups){
  const {dirs=[],items=[]}=groups.get(key)||{}
  for(const f of dirs){
    const row=document.createElement('div')
    row.className='folderRow'
    const open=expanded.has(f.id)
    const entry=button(f.name,()=>{
      if(open)expanded.delete(f.id)
      navigate(open?f.parent:f.id)
      $(entry.id)?.focus()
    })
    entry.id='folder-'+f.id
    entry.className='folder'
    entry.title=path(f.id)
    entry.setAttribute('aria-expanded',String(open))
    if(current===f.id)entry.setAttribute('aria-current','location')
    draggable(entry,f)
    dropTarget(entry,f.id)
    const menu=button('⋯',()=>moveDialog(f))
    menu.setAttribute('aria-label','Move folder '+f.name)
    menu.title='Move folder'
    row.append(entry,menu)
    bindActions(row,f,{
      folder:true,rename:value=>renameItem(f,true,value),move:()=>moveDialog(f),
      addNote:()=>{navigate(f.id);create()},
      addFolder:()=>{navigate(f.id);startFolder()}
    })
    container.append(row)
    if(open){
      const children=document.createElement('div')
      children.className='branch'
      children.setAttribute('role','group')
      children.setAttribute('aria-labelledby',entry.id)
      renderBranch(children,f.id,groups)
      if(!children.childElementCount)children.textContent='Empty folder'
      container.append(children)
    }
  }
  for(const n of items)container.append(noteRow(n,items))
}
$('list').onkeydown=e=>{
  const el=e.target
  if(!el.draggable)return
  const rows=[...$('list').querySelectorAll('[draggable]')]
  const i=rows.indexOf(el)
  const open=el.getAttribute('aria-expanded')
  if(e.key==='ArrowDown')rows[i+1]?.focus()
  else if(e.key==='ArrowUp')rows[i-1]?.focus()
  else if(e.key==='ArrowRight'&&open==='false'||e.key==='ArrowLeft'&&open==='true')el.click()
  else if(e.key==='ArrowLeft')el.closest('.branch')?.previousElementSibling.querySelector('.folder').focus()
  else if(e.key==='ArrowRight'&&open==='true')el.parentElement.nextElementSibling.querySelector('[draggable]')?.focus()
  else return
  e.preventDefault()
}
function library(){
  $('moveStatus').textContent=''
  renderPinned()
  renderRecent()
  $('list').replaceChildren()
  const q=$('search').value.trim()
  $('path').textContent=path(current)
  $('new').title='New note in '+path(current)
  $('addFolder').title='New folder in '+path(current)
  dropTarget($('path'),current)
  dropTarget($('up'),findFolder(current)?.parent||'')
  $('up').disabled=!current
  $('move').disabled=(note.folder||'')===current
  $('move').textContent='Move “'+noteName(note)+'” here'
  const {titles:visible,inside}=searchNotes(orderedNotes(),q)
  if(q){
    for(const n of visible)$('list').append(noteRow(n,visible))
    const matches=inside.map(hit=>hit.note)
    for(const hit of inside)$('list').append(noteRow(hit.note,matches,hit))
  }else{
    const groups=new Map()
    function group(key){
      if(!groups.has(key))groups.set(key,{dirs:[],items:[]})
      return groups.get(key)
    }
    for(const f of [...folders].sort((a,b)=>a.name.localeCompare(b.name)))group(f.parent).dirs.push(f)
    for(const n of visible)group(n.folder||'').items.push(n)
    renderBranch($('list'),'',groups)
  }
  const count=trashed().length
  $('openTrash').hidden=!count
  $('openTrash').textContent='Trash · '+count
  if(!$('list').childElementCount)$('list').textContent=q?'No matching notes':'Empty folder'
}
$('up').onclick=()=>navigate(findFolder(current)?.parent||'')
$('move').onclick=()=>moveNote(note,current)
$('addFolder').onclick=startFolder
function startFolder(){
  expandPanel('explorer')
  $('explorerBody').scrollTop=0
  $('folderName').setCustomValidity('')
  $('folderForm').hidden=false
  $('folderName').value=''
  $('folderName').focus()
}
$('folderName').onkeydown=e=>{if(e.key==='Escape')$('folderForm').hidden=true}
$('folderName').oninput=e=>e.target.setCustomValidity('')
$('folderForm').onsubmit=e=>{
  e.preventDefault()
  const input=$('folderName'),name=input.value.trim()
  if(!name||name.includes('/')||folders.some(f=>f.parent===current&&f.name.toLowerCase()===name.toLowerCase())){
    input.setCustomValidity('Use a unique folder name without a slash.')
    input.reportValidity()
    return
  }
  const folder={id:id(),name,parent:current}
  const tx=db.transaction('folders','readwrite')
  tx.objectStore('folders').add(folder)
  $('folderForm').hidden=true
  tx.oncomplete=()=>{
    remember({store:'folders',key:folder.id,after:folder})
    folders.push(folder)
    navigate(folder.id)
    $('folder-'+folder.id)?.scrollIntoView({block:'nearest'})
  }
  tx.onabort=()=>{$('status').textContent='Folder could not be saved'}
}
const divider=$('divider')
function setWidth(value){
  const width=Math.round(Math.max(200,Math.min(value,440,innerWidth*.45)))
  document.documentElement.style.setProperty('--library',width+'px')
  divider.setAttribute('aria-valuenow',width)
}
function resizeSidebar(value){
  setWidth(value)
  localStorage.libraryWidth=divider.getAttribute('aria-valuenow')
}
const restoreWidth=()=>setWidth(Number(localStorage.libraryWidth)||245)
restoreWidth()
window.addEventListener('resize',restoreWidth)
divider.onpointerdown=e=>divider.setPointerCapture(e.pointerId)
divider.onpointermove=e=>{if(divider.hasPointerCapture(e.pointerId))resizeSidebar(e.clientX)}
divider.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight'].includes(e.key))return
  e.preventDefault()
  resizeSidebar(Number(divider.getAttribute('aria-valuenow'))+(e.key==='ArrowLeft'?-12:12))
}
divider.ondblclick=()=>resizeSidebar(245)
function fit(el){
  el.style.height='auto'
  el.style.height=el.scrollHeight+'px'
}
function resize(){document.querySelectorAll('textarea').forEach(fit)}
new ResizeObserver(resize).observe($('blocks').parentElement)
function locate(key,list=note.blocks){
  for(const [i,b] of list.entries()){
    if(b.id===key)return {b,i,list}
    const match=locate(key,b.children)
    if(match)return match
  }
}
function focusBlock(key){
  document.getElementById(key)?.querySelector('textarea,input,.mixed')?.focus()
}
function insert(type,parts=[]){
  const current=locate(selected)
  let list=current?.list||note.blocks
  let at=current?current.i+1:list.length
  if(type==='chapter'){
    list=note.blocks
    at=list.length
  }else if(current?.b.type==='heading'&&type!=='sibling'){
    current.b.folded=false
    list=current.b.children
    at=list.length
  }
  const row=document.getElementById(selected)?.closest('.pair')
  if(row&&type!=='chapter'){const parent=locate(row.id);list=parent.list;at=parent.i+1}
  const target=block(['chapter','section'].includes(type)?'heading':'text')
  if(type==='section')target.section=true
  if(parts.length)storeRuns(target,parts)
  list.splice(at,0,target)
  save();render();focusBlock(target.id)
  return target
}
async function picture(key,container){
  const img=document.createElement('img')
  img.dataset.image=key
  img.alt='Pasted image'
  img.draggable=false
  container.append(img)
  if(urls.has(key)){img.src=urls.get(key);return}
  const file=unsaved.get(key)||await request(db.transaction('images').objectStore('images').get(key))
  if(!file||!container.isConnected)return
  if(!urls.has(key))urls.set(key,URL.createObjectURL(file))
  img.src=urls.get(key)
}
let savedRange
document.addEventListener('selectionchange',()=>{
  const selection=getSelection()
  if(!selection.rangeCount)return
  const range=selection.getRangeAt(0)
  if(selection.anchorNode?.parentElement?.closest('.mixed')||selection.anchorNode?.matches?.('.mixed')){
    savedRange=range.cloneRange()
  }
})
function activeRange(field){
  const selection=getSelection()
  if(selection.rangeCount&&field.contains(selection.getRangeAt(0).commonAncestorContainer))return selection.getRangeAt(0)
  return savedRange
}
function mixedBody(el,b,list){
  const field=document.createElement('div')
  field.className='mixed'
  field.contentEditable=mode==='write'?'plaintext-only':'false'
  field.setAttribute('role','textbox')
  field.setAttribute('aria-label','Body')
  field.setAttribute('aria-multiline','true')
  field.onfocus=()=>{selected=b.id}
  el.append(field)
  for(const [index,part] of b.parts.entries()){
    if(typeof part!=='string')picture(part.image,field)
    else if(mode==='read')drawMarks(field,part,box=>{
      b.parts[index]=toggleTask(b.parts[index],box)
      storeRuns(b,b.parts)
      save()
    })
    else field.append(document.createTextNode(part))
  }
  field.oninput=()=>{
    storeRuns(b,readRuns(field))
    save(b.id)
  }
  field.ondrop=e=>e.preventDefault()
  field.onkeydown=e=>{
    if(e.isComposing||mode!=='write')return
    if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){
      e.preventDefault()
      const [left,right]=splitRuns(field,activeRange(field))
      storeRuns(b,left)
      const next=block()
      storeRuns(next,right)
      splitBody(el,b,list,next)
    }else if((e.key==='Backspace'||e.key==='Delete')&&!b.parts&&!b.text.trim()){
      e.preventDefault()
      removeEmpty(el,b,list,field)
    }
  }
}
// Read mode draws tasks and links. Checking a task is its only edit.
function readBody(el,b){
  const field=document.createElement('div')
  field.className='mixed'
  drawMarks(field,b.text,box=>{b.text=toggleTask(b.text,box);save()})
  el.append(field)
}
// A textarea has no elements to click, so compare the pointer with the measured box.
const ruler=document.createElement('canvas').getContext('2d')
// Save a command on its own, so undo does not take the typing before it.
function commitField(field){
  locate(field.parentElement.id).b.text=field.value
  fit(field)
  save()
}
function clickText(e,field){
  if(mode!=='write'||field.selectionStart!==field.selectionEnd)return
  const at=field.selectionStart
  if(e.metaKey||e.ctrlKey){
    const link=findLinks(field.value).find(link=>at>=link.from&&at<=link.to)
    if(link)window.open(link.href,'_blank','noopener,noreferrer')
    return
  }
  const line=taskAt(field.value,at)
  if(!line||at>line.box+1)return
  ruler.font=getComputedStyle(field).font
  const left=field.getBoundingClientRect().left+ruler.measureText(line.indent).width
  const width=ruler.measureText(field.value[line.box]).width
  if(e.clientX<left-3||e.clientX>left+width+3)return
  field.setRangeText(toggleTask(field.value,line.box).slice(line.box,line.box+1),line.box,line.box+1,'preserve')
  commitField(field)
}
function splitBody(el,b,list,next){
  if(el.parentElement.matches('.pair')){
    const row=locate(el.parentElement.id)
    row.list.splice(row.i+1,0,next)
  }else list.splice(list.indexOf(b)+1,0,next)
  save();render();focusBlock(next.id)
}
function removeEmpty(el,b,list,field){
  const fields=[...document.querySelectorAll('#blocks textarea,#blocks input,#blocks .mixed')]
  const index=fields.indexOf(field)
  const neighbor=fields[index-1]||fields[index+1]
  const nextId=neighbor?.parentElement.id
  const row=el.parentElement.closest('.pair')
  if(row&&list===locate(row.id).b.children&&b.children.length>1){
    const pair=locate(row.id)
    list.splice(list.indexOf(b),1,...b.children)
    pair.list.splice(pair.i,1,...list)
  }else list.splice(list.indexOf(b),1,...b.children)
  normalize(note.blocks)
  save();render()
  if(nextId&&document.getElementById(nextId))focusBlock(nextId)
  else $('title').focus()
}
function paint(list,parent,depth=0){
  for(const b of list){
    const el=document.createElement('div')
    parent.append(el)
    // Prior releases used the block ID as the image key. Upgrade in place.
    if(b.type==='image'){b.type='text';b.parts=[{image:b.id}]}
    el.className='unit '+b.type
    el.id=b.id
    if(b.parts)mixedBody(el,b,list)
    else if(mode==='read'&&b.type==='text'&&hasMarks(b.text))readBody(el,b)
    else if(['text','heading'].includes(b.type)){
      const heading=b.type==='heading'
      const section=heading&&(depth>0||b.section)
      const field=document.createElement(heading?'input':'textarea')
      if(section)el.classList.add('section')
      field.rows=1
      field.readOnly=mode!=='write'
      field.value=heading?b.text.replace(/\r?\n/g,' '):b.text
      field.placeholder=heading?(section?'Section':'Chapter'):'Write a thought…'
      field.setAttribute('aria-label',heading?field.placeholder:'Body')
      field.onfocus=()=>{selected=b.id}
      field.oninput=()=>{b.text=field.value;if(!heading)fit(field);save(b.id)}
      function editKey(e,key,newBlock=false){
        if(mode!=='write'||e.isComposing)return
        const value=field.value,start=field.selectionStart,end=field.selectionEnd
        const offset=value.slice(0,start).lastIndexOf('\n')+1
        const line=value.slice(offset,start)
        function replace(from,to,content){
          e.preventDefault()
          field.setRangeText(content,from,to,'end')
          field.oninput()
        }
        if((key==='Backspace'||key==='Delete')&&!value.trim()){
          e.preventDefault()
          removeEmpty(el,b,list,field)
          return
        }
        if(heading&&key==='Enter'){
          e.preventDefault()
          if(section&&!value.trim()){
            const children=b.children.splice(0)
            b.type='text'
            b.text=''
            delete b.section
            delete b.folded
            list.splice(list.indexOf(b)+1,0,...children)
            if(el.parentElement.matches('.pair')&&children.length){
              const pair=locate(el.parentElement.id)
              pair.list.splice(pair.i,1,...list)
            }
            save();render();focusBlock(b.id)
          }else{
            const next=block(section?'text':'heading')
            b.folded=false
            b.children.unshift(next)
            save();render();focusBlock(next.id)
          }
          return
        }
        if(key==='Enter'&&newBlock){
          e.preventDefault()
          b.text=value.slice(0,start)
          const next=block()
          next.text=value.slice(end)
          splitBody(el,b,list,next)
          return
        }
        if(key==='Enter'&&!e.shiftKey){
          const item=line.match(/^(\s*)(?:([0-9]{1,8})\.|[•☐☑-]) (.*)$/)
          if(!item)return
          if(!item[3]&&(end===value.length||value[end]==='\n'))replace(offset,end,'')
          else replace(start,end,'\n'+item[1]+(item[2]?Number(item[2])+1+'.':line[item[1].length].replace('☑','☐'))+' ')
        }
      }
      field.onkeydown=e=>editKey(e,e.key,e.metaKey||e.ctrlKey)
      field.onbeforeinput=e=>{
        if(!e.cancelable)return
        if(e.inputType==='insertLineBreak')editKey(e,'Enter')
        if(e.inputType==='deleteContentBackward')editKey(e,'Backspace')
        if(e.inputType==='deleteContentForward')editKey(e,'Delete')
      }
      if(!heading)field.onclick=e=>clickText(e,field)
      if(!heading)field.addEventListener('input',e=>{
        if(e.isComposing||e.data!==' ')return
        const end=field.selectionStart
        const typed=typedBox(field.value.slice(0,end))
        if(typed){
          field.setRangeText(typed.box,end-typed.length,end,'end')
          field.oninput()
          return
        }
        if(/(^|\n)[ \t]*[*] $/.test(field.value.slice(0,end))){
          field.setRangeText('• ',end-2,end,'end')
          field.oninput()
        }
      })
      el.append(field)
      if(b.type==='heading'){
        field.addEventListener('input',()=>updateOutline(b.id,b.text))
        const toggle=button(b.folded?'›':'⌄',()=>{b.folded=!b.folded;save();render()})
        toggle.className='fold'
        toggle.setAttribute('aria-label','Toggle section')
        el.append(toggle)
      }
    }
    if(mode==='arrange')handles(el,b,list)
    if(!b.folded||mode==='arrange')paint(b.children,el,depth+(b.type==='heading'?1:0))
  }
}
function goToHeading(key){
  function revealHeading(blocks){
    for(const b of blocks){
      if(b.id===key)return true
      if(revealHeading(b.children)){
        if(b.folded)b.folded=false
        return true
      }
    }
    return false
  }
  if(!$(key)&&revealHeading(note.blocks)){
    save()
    render()
  }
  if(innerWidth<=800)document.body.classList.add('closed')
  $(key)?.scrollIntoView({block:'start'})
}
function render(){
  $('blocks').replaceChildren()
  renderOutline(note,goToHeading)
  $('title').value=note.title
  $('title').readOnly=mode!=='write'
  paint(note.blocks,$('blocks'))
  resize();library()
}
function switchMode(value){
  mode=value
  for(const b of document.querySelectorAll('[data-mode]')){
    b.setAttribute('aria-pressed',b.dataset.mode===value)
    document.body.classList.toggle(b.dataset.mode,b.dataset.mode===value)
  }
  render()
}
function show(n){
  for(const url of urls.values())URL.revokeObjectURL(url)
  urls.clear()
  selected=null
  note=n
  baseline=structuredClone(n)
  recent=[n.id,...recent.filter(key=>key!==n.id)].slice(0,8)
  localStorage.recentNotes=JSON.stringify(recent)
  localStorage.last=n.id
  if(innerWidth<=800)document.body.classList.add('closed')
  switchMode('write')
  scrollTo(0,0)
}
// An unrecorded note fills an empty library and is not an undo step of its own.
function create(recorded=true){
  expandPanel('explorer')
  const n={id:id(),folder:current,title:'',blocks:[block()],updated:Date.now()}
  const returnTo=note?.id
  notes.push(n);$('search').value='';show(n)
  if(recorded){
    baseline=undefined
    save()
    if(returnTo)past.at(-1).returnTo=returnTo
  }else store()
  $('list').querySelector('.active')?.scrollIntoView({block:'nearest'})
  $('title').focus()
}
$('new').onclick=()=>create()
// Browsers keep Command+N, and Option+N alone types an accent on a Mac.
document.addEventListener('keydown',e=>{
  if(e.code!=='KeyN'||!e.altKey||e.shiftKey||e.metaKey===e.ctrlKey||e.repeat)return
  if(e.isComposing||e.getModifierState('AltGraph')||gesture||document.querySelector('dialog[open]'))return
  e.preventDefault()
  create()
})
$('search').oninput=()=>{expandPanel('explorer');library();$('explorerBody').scrollTop=0}
$('title').oninput=()=>{note.title=$('title').value;fit($('title'));save('title');library()}
$('title').onfocus=()=>{selected=null}
$('title').onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing&&mode==='write'){
    e.preventDefault()
    if(!note.blocks[0]||!document.getElementById(note.blocks[0].id)?.querySelector('textarea,input,.mixed'))insert('text')
    else focusBlock(note.blocks[0].id)
  }
}
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>switchMode(b.dataset.mode)
for(const name of ['chapter','section','text'])$(name).onclick=()=>insert(name)
// Keep the selection while the button is pressed.
$('tasks').onpointerdown=$('tasks').onmousedown=e=>e.preventDefault()
$('tasks').onclick=()=>{
  let field=$(selected)?.querySelector(':scope > textarea')
  if(!field)field=$(insert('text').id).querySelector('textarea')
  const {selectionStart:start,selectionEnd:end}=field
  const edit=toggleLines(field.value,start,end)
  field.focus()
  field.setRangeText(edit.text,edit.from,edit.to,start===end?'end':'select')
  commitField(field)
}
$('photo').onclick=()=>$('file').click()
function addPhotos(files){
  const images=[...files].filter(f=>f.type.startsWith('image/'))
  if(mode!=='write'||!images.length)return false
  const parts=images.map(file=>{
    const image=id()
    unsaved.set(image,file)
    return {image}
  })
  let target=locate(selected)?.b
  const field=document.getElementById(selected)?.querySelector(':scope > textarea,:scope > .mixed')
  if(target?.type==='text'&&field){
    const [before,after]=field.matches('.mixed')?splitRuns(field,activeRange(field)):
      [[field.value.slice(0,field.selectionStart)],[field.value.slice(field.selectionEnd)]]
    storeRuns(target,[...before,...parts,...after])
    save();render()
  }else target=insert('text',parts)
  caretAfter($(target.id).querySelector('.mixed'),parts.at(-1).image)
  return true
}
$('file').onchange=e=>{addPhotos(e.target.files);e.target.value=''}
document.addEventListener('paste',e=>{if(addPhotos(e.clipboardData.files))e.preventDefault()})
$('status').textContent='Local only'
if(live().length)show(live().find(n=>n.id===localStorage.last)||live()[0])
else create(false)

// Keep layout changes atomic. A two-column row has exactly two children.
function normalize(list){
  for(let i=list.length-1;i>=0;i--){
    const node=list[i]
    normalize(node.children)
    if(node.type==='pair'&&node.children.length<2)list.splice(i,1,...node.children)
  }
}
function arrange(change){
  change()
  normalize(note.blocks)
  if(!note.blocks.length)note.blocks.push(block())
  save();render()
}
function relocate(blocks,key,target,kind){
  const from=locate(key,blocks)
  from.list.splice(from.i,1)
  const to=locate(target,blocks)
  if(from.b.type==='heading')delete from.b.section
  if(kind==='inside')to.b.children.push(from.b)
  else if(kind==='left'||kind==='right'){
    const pair=block('pair')
    pair.children=kind==='left'?[from.b,to.b]:[to.b,from.b]
    to.list.splice(to.i,1,pair)
  }else to.list.splice(to.i+(kind==='after'?1:0),0,from.b)
}
function move(key,target,kind){
  const from=locate(key)
  if(!from||key===target||locate(target,from.b.children))return
  arrange(()=>relocate(note.blocks,key,target,kind))
}
let gesture
function clearGuide(){
  $('layoutPreview')?.remove()
  $('blocks').classList.remove('previewing')
  $('dropHint').hidden=true
  if(gesture)gesture.dest=null
}
// Hit-test the stationary original so reflow cannot toggle the target under the pointer.
function preview(dest,kind){
  if(gesture.dest===dest&&gesture.kind===kind)return
  clearGuide()
  if(!dest)return
  gesture.dest=dest
  gesture.kind=kind
  const blocks=structuredClone(note.blocks)
  relocate(blocks,gesture.el.id,dest.id,kind)
  normalize(blocks)
  const layer=document.createElement('div')
  layer.id='layoutPreview'
  layer.inert=true
  const original=$('blocks')
  original.after(layer)
  layer.style.top=original.offsetTop+'px'
  paint(blocks,layer)
  for(const unit of layer.querySelectorAll('.unit')){
    if(unit.id===gesture.el.id)unit.classList.add('landing')
    unit.removeAttribute('id')
  }
  for(const field of layer.querySelectorAll('textarea'))fit(field)
  original.classList.add('previewing')
}
function guide(x,y){
  const src=gesture.el
  const hit=document.elementFromPoint(x,y)
  if(!hit?.closest('#blocks'))return clearGuide()
  let dest=hit.closest('.unit')
  // Between blocks, prefer the nearest sibling boundary over the enclosing section.
  if(!dest||dest.matches('.heading')&&y>dest.querySelector('textarea,input,.mixed').getBoundingClientRect().bottom){
    const siblings=[...(dest||$('blocks')).children].filter(n=>n.matches('.unit')&&!src.contains(n))
    const distance=node=>{
      const box=node.getBoundingClientRect()
      return Math.min(Math.abs(y-box.top),Math.abs(y-box.bottom))
    }
    const nearest=siblings.sort((a,b)=>distance(a)-distance(b))[0]
    if(nearest&&distance(nearest)<22)dest=nearest
  }
  if(!dest||src.contains(dest))return clearGuide()
  const row=dest.parentElement.closest('.pair')
  if(row)dest=row
  if(src.contains(dest))return clearGuide()
  const rect=dest.getBoundingClientRect(),ratio=(x-rect.left)/rect.width
  let kind=y<rect.top+rect.height/2?'before':'after'
  const within=y>=rect.top&&y<=rect.bottom
  if(within&&!dest.contains(src)&&!dest.matches('.pair')&&!src.matches('.pair')&&innerWidth>800&&(ratio<.13||ratio>.87)){
    kind=ratio<.13?'left':'right'
  }else if(dest.matches('.heading')&&y>rect.top+9&&y<dest.querySelector('textarea,input,.mixed').getBoundingClientRect().bottom+4){
    kind='inside'
  }
  preview(dest,kind)
  const hint=$('dropHint')
  const field=dest.querySelector('textarea,input,.mixed')
  const name=(field?.value??field?.textContent??'').trim().slice(0,36)||dest.classList[1]
  hint.textContent=({before:'Before',after:'After',inside:'Nest under',left:'Left of',right:'Right of'})[kind]+' · '+name
  hint.hidden=false
}
function scrollNearEdge(){
  if(!gesture)return
  const {x,y}=gesture
  const delta=y<95?-12:y>innerHeight-55?12:0
  if(delta){scrollBy(0,delta);guide(x,y)}
  requestAnimationFrame(scrollNearEdge)
}
function handles(el,b,list){
  const grip=button('⠿',()=>{})
  grip.className='grip'
  grip.setAttribute('aria-label','Drag block')
  el.append(grip)
  grip.onpointerdown=e=>{
    if(e.button!==0||gesture)return
    e.preventDefault()
    grip.setPointerCapture(e.pointerId)
    gesture={el,x:e.clientX,y:e.clientY}
    el.classList.add('dragging')
    scrollNearEdge()
  }
  grip.onpointermove=e=>{
    if(gesture?.el!==el)return
    gesture.x=e.clientX;gesture.y=e.clientY;guide(e.clientX,e.clientY)
  }
  grip.onpointerup=()=>{
    if(!gesture)return
    const {dest,kind}=gesture
    el.classList.remove('dragging');clearGuide();gesture=null
    if(dest)move(b.id,dest.id,kind)
  }
  grip.onpointercancel=grip.onlostpointercapture=()=>{
    if(gesture?.el!==el)return
    el.classList.remove('dragging');clearGuide();gesture=null
  }
  const controls=document.createElement('div')
  controls.className='actions'
  const parent=el.parentElement
  const index=list.indexOf(b)
  const prior=list[index-1],next=list[index+1]
  const icons={
    up:'M12 20V4M5 11l7-7 7 7',
    down:'M12 4v16m-7-7 7 7 7-7',
    indent:'M3 5h18M3 19h18M13 10h8M13 14h8M4 9l3 3-3 3',
    outdent:'M3 5h18M3 19h18M13 10h8M13 14h8M7 9l-3 3 3 3',
    stack:'M3 4h18v6H3zM3 14h18v6H3z',
    trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7'
  }
  function action(icon,label,run){
    const control=button('',run)
    control.title=label
    control.setAttribute('aria-label',label)
    control.className=icon
    control.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[icon]+'"/></svg>'
    controls.append(control)
  }
  if(prior)action('up','Move up',()=>move(b.id,prior.id,'before'))
  if(next)action('down','Move down',()=>move(b.id,next.id,'after'))
  if(parent.matches('.heading')){
    const target=parent.parentElement.matches('.pair')?parent.parentElement:parent
    action('outdent','Move out one level',()=>move(b.id,target.id,'after'))
  }
  if(prior?.type==='heading'&&!parent.matches('.pair')){
    action('indent','Nest under previous heading',()=>move(b.id,prior.id,'inside'))
  }
  if(b.type==='pair')action('stack','Stack columns',()=>arrange(()=>list.splice(index,1,...b.children)))
  else action('trash',b.children.length?'Delete heading and contents':'Delete block',()=>{
    if(b.children.length&&!confirm('Delete this heading and everything inside it?'))return
    arrange(()=>list.splice(index,1))
  })
  el.append(controls)

}
document.addEventListener('keydown',e=>{if(e.key==='Escape'){gesture?.el.classList.remove('dragging');clearGuide();gesture=null}})
