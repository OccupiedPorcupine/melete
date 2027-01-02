import {caretAfter,readRuns,splitRuns,storeRuns} from './inline.js'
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
let previous,note,mode='write',selected,serial=0
const unsaved=new Map(), urls=new Map()
function save(){
  const revision=++serial
  note.updated=Date.now()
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
let browsing=localStorage.libraryView==='files'
let current=folders.some(f=>f.id===localStorage.folder)?localStorage.folder:''
const findFolder=key=>folders.find(f=>f.id===key)
function path(key){
  const parts=[]
  for(let f=findFolder(key);f;f=findFolder(f.parent))parts.unshift(f.name)
  return ['Library',...parts].join(' / ')
}
function navigate(key){
  current=key
  localStorage.folder=key
  $('search').value=''
  $('folderForm').hidden=true
  library()
}
// Ordering belongs to this device's sidebar, not to the note revision.
let order=JSON.parse(localStorage.noteOrder||'[]')
let dragging=null
function orderedNotes(){
  const rank=new Map(order.map((key,index)=>[key,index]))
  return [...notes].sort((a,b)=>(rank.get(a.id)??-1)-(rank.get(b.id)??-1)||b.updated-a.updated)
}
function reorder(source,target,after){
  if(source===target)return
  const ids=orderedNotes().filter(n=>n!==source).map(n=>n.id)
  ids.splice(ids.indexOf(target.id)+Number(after),0,source.id)
  localStorage.noteOrder=JSON.stringify(ids)
  order=ids
  library()
}
function moveNote(n,folder){
  if((n.folder||'')===folder)return
  const original=n.folder
  n.folder=folder
  const tx=db.transaction('notes','readwrite')
  tx.objectStore('notes').put(n)
  tx.oncomplete=()=>{library();$('moveStatus').textContent='Moved to '+path(folder)}
  tx.onabort=()=>{n.folder=original;library();$('moveStatus').textContent='Move failed'}
}
function dropTarget(el,folder){
  el.ondragover=e=>{
    if(!dragging)return
    e.preventDefault()
    el.classList.add('inside')
  }
  el.ondragleave=()=>el.classList.remove('inside')
  el.ondrop=e=>{
    el.classList.remove('inside')
    if(!dragging)return
    e.preventDefault()
    moveNote(dragging,folder)
  }
}
function noteRow(n,visible){
  const row=document.createElement('div')
  row.className='noteRow'
  const b=button(n.title||'Untitled',()=>show(n))
  b.title=path(n.folder)
  b.classList.toggle('active',n===note)
  b.draggable=true
  b.ondragstart=e=>{
    dragging=n
    e.dataTransfer.setData('application/x-melete-note',n.id)
    e.dataTransfer.effectAllowed='move'
  }
  b.ondragend=()=>{dragging=null}
  const below=e=>e.clientY>row.getBoundingClientRect().top+row.offsetHeight/2
  const clear=()=>row.classList.remove('before','after')
  row.ondragover=e=>{
    if(!dragging||dragging===n)return
    e.preventDefault()
    clear()
    row.classList.add(below(e)?'after':'before')
  }
  row.ondragleave=clear
  row.ondrop=e=>{
    clear()
    if(!dragging)return
    e.preventDefault()
    reorder(dragging,n,below(e))
    dragging=null
  }
  const actions=button('⋯',()=>{
    const dialog=$('noteActions')
    $('actionTitle').textContent=n.title||'Untitled'
    const i=visible.indexOf(n)
    for(const [key,offset] of [['earlier',-1],['later',1]]){
      const target=visible[i+offset]
      $(key).disabled=!target
      $(key).onclick=()=>{dialog.close();reorder(n,target,offset>0)}
    }
    const destinations=['',...folders.map(f=>f.id)]
    $('destination').replaceChildren(...destinations.map(key=>new Option(path(key),key)))
    $('destination').value=n.folder||''
    $('confirmMove').onclick=()=>{dialog.close();moveNote(n,$('destination').value)}
    dialog.showModal()
  })
  actions.setAttribute('aria-label','Move or reorder '+(n.title||'Untitled'))
  actions.title='Move or reorder'
  row.append(b,actions)
  return row
}
$('cancelMove').onclick=()=>$('noteActions').close()
$('cancelFolder').onclick=()=>$('folderForm').hidden=true
function library(){
  $('moveStatus').textContent=''
  $('notesTab').setAttribute('aria-pressed',String(!browsing))
  $('filesTab').setAttribute('aria-pressed',String(browsing))
  $('files').hidden=!browsing
  $('list').replaceChildren()
  const q=$('search').value.toLowerCase()
  if(browsing){
    $('path').textContent=path(current)
    dropTarget($('path'),current)
    dropTarget($('up'),findFolder(current)?.parent||'')
    $('up').disabled=!current
    $('move').disabled=(note.folder||'')===current
    $('move').textContent='Move “'+(note.title||'Untitled')+'” here'
    for(const f of folders.filter(f=>f.parent===current).sort((a,b)=>a.name.localeCompare(b.name))){
      const child=button('▸  '+f.name,()=>navigate(f.id))
      child.className='folder'
      dropTarget(child,f.id)
      $('list').append(child)
    }
  }
  const visible=orderedNotes().filter(n=>
    (!browsing||(n.folder||'')===current)&&n.title.toLowerCase().includes(q))
  for(const n of visible)$('list').append(noteRow(n,visible))
  if(!$('list').childElementCount)$('list').textContent=q?'No matching notes':'Empty folder'
}
for(const tab of ['notesTab','filesTab'])$(tab).onclick=()=>{
  browsing=tab==='filesTab'
  localStorage.libraryView=browsing?'files':'notes'
  navigate(browsing?note.folder||'':current)
}
$('up').onclick=()=>navigate(findFolder(current)?.parent||'')
$('move').onclick=()=>moveNote(note,current)
$('addFolder').onclick=()=>{
  if(!browsing){
    browsing=true
    localStorage.libraryView='files'
    navigate('')
  }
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
  tx.oncomplete=()=>{folders.push(folder);navigate(folder.id)}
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
  for(const part of b.parts){
    if(typeof part==='string')field.append(document.createTextNode(part))
    else picture(part.image,field)
  }
  field.oninput=()=>{
    storeRuns(b,readRuns(field))
    save()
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
      field.oninput=()=>{b.text=field.value;if(!heading)fit(field);save()}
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
          const item=line.match(/^(\s*)(?:([0-9]{1,8})\.|•) (.*)$/)
          if(!item)return
          if(!item[3]&&(end===value.length||value[end]==='\n'))replace(offset,end,'')
          else replace(start,end,'\n'+item[1]+(item[2]?Number(item[2])+1+'.':'•')+' ')
        }
      }
      field.onkeydown=e=>editKey(e,e.key,e.metaKey||e.ctrlKey)
      field.onbeforeinput=e=>{
        if(!e.cancelable)return
        if(e.inputType==='insertLineBreak')editKey(e,'Enter')
        if(e.inputType==='deleteContentBackward')editKey(e,'Backspace')
        if(e.inputType==='deleteContentForward')editKey(e,'Delete')
      }
      if(!heading)field.addEventListener('input',e=>{
        if(e.isComposing||e.data!==' ')return
        const end=field.selectionStart
        if(/(^|\n)[ \t]*[-*] $/.test(field.value.slice(0,end))){
          field.setRangeText('• ',end-2,end,'end')
          field.oninput()
        }
      })
      el.append(field)
      if(b.type==='heading'){
        const link=button(b.text||'Heading',()=>el.scrollIntoView())
        link.style.paddingLeft=(10+depth*12)+'px'
        $('outline').append(link)
        field.addEventListener('input',()=>link.textContent=b.text||'Heading')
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
function render(){
  $('blocks').replaceChildren()
  $('outline').replaceChildren()
  $('title').value=note.title
  $('title').readOnly=mode!=='write'
  paint(note.blocks,$('blocks'))
  resize();library()
}
function switchMode(value){
  previous=null;$('undo').disabled=true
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
  localStorage.last=n.id
  if(innerWidth<=800)document.body.classList.add('closed')
  switchMode('write')
  scrollTo(0,0)
}
function create(){
  const n={id:id(),folder:browsing?current:'',title:'',blocks:[block()],updated:Date.now()}
  notes.push(n);$('search').value='';show(n);save();$('title').focus()
}
$('new').onclick=create
$('search').oninput=library
$('title').oninput=()=>{note.title=$('title').value;fit($('title'));save();library()}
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
if(notes.length)show(notes.find(n=>n.id===localStorage.last)||notes[0])
else create()

// Keep layout changes atomic. A two-column row has exactly two children.
function normalize(list){
  for(let i=list.length-1;i>=0;i--){
    const node=list[i]
    normalize(node.children)
    if(node.type==='pair'&&node.children.length<2)list.splice(i,1,...node.children)
  }
}
function arrange(change){
  const snapshot=structuredClone(note.blocks)
  change()
  normalize(note.blocks)
  if(!note.blocks.length)note.blocks.push(block())
  previous=snapshot
  $('undo').disabled=false
  save();render()
}
function move(key,target,kind){
  const from=locate(key)
  if(!from||key===target||locate(target,from.b.children))return
  arrange(()=>{
    from.list.splice(from.i,1)
    const to=locate(target)
    if(from.b.type==='heading')delete from.b.section
    if(kind==='inside')to.b.children.push(from.b)
    else if(kind==='left'||kind==='right'){
      const pair=block('pair')
      pair.children=kind==='left'?[from.b,to.b]:[to.b,from.b]
      to.list.splice(to.i,1,pair)
    }else to.list.splice(to.i+(kind==='after'?1:0),0,from.b)
  })
}
let gesture
function clearGuide(){
  if(gesture?.dest)gesture.dest.classList.remove(gesture.kind)
  $('dropHint').hidden=true
}
function guide(x,y){
  clearGuide()
  const src=gesture.el
  const hit=document.elementFromPoint(x,y)
  gesture.dest=null
  if(!hit?.closest('#blocks'))return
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
  if(!dest||src.contains(dest))return
  const row=dest.parentElement.closest('.pair')
  if(row)dest=row
  if(src.contains(dest))return
  const rect=dest.getBoundingClientRect(),ratio=(x-rect.left)/rect.width
  let kind=y<rect.top+rect.height/2?'before':'after'
  const within=y>=rect.top&&y<=rect.bottom
  if(within&&!dest.contains(src)&&!dest.matches('.pair')&&!src.matches('.pair')&&innerWidth>800&&(ratio<.13||ratio>.87)){
    kind=ratio<.13?'left':'right'
  }else if(dest.matches('.heading')&&y>rect.top+9&&y<dest.querySelector('textarea,input,.mixed').getBoundingClientRect().bottom+4){
    kind='inside'
  }
  gesture.dest=dest;gesture.kind=kind;dest.classList.add(kind)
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
    clearGuide();gesture=null
    if(dest)move(b.id,dest.id,kind)
  }
  grip.onlostpointercapture=()=>{el.classList.remove('dragging');clearGuide();gesture=null}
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
$('undo').onclick=()=>{
  if(!previous)return
  note.blocks=previous;previous=null;$('undo').disabled=true;save();render()
}
