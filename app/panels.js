// Layout preferences are per device and never change note revisions.
const byId=id=>document.getElementById(id)
const split=byId('panelSplit')
const panels=['recent','explorer','outline']
function size(value){
  const percent=Math.max(20,Math.min(80,Math.round(value)))
  byId('explorerPanel').style.flexGrow=percent
  byId('outlinePanel').style.flexGrow=100-percent
  split.setAttribute('aria-valuenow',percent)
  localStorage.panelRatio=percent
}
export function expandPanel(name,open=true){
  byId(name+'Toggle').setAttribute('aria-expanded',String(open))
  byId(name+'Body').hidden=!open
  byId(name+'Panel').classList.toggle('shut',!open)
  split.hidden=byId('explorerBody').hidden||byId('outlineBody').hidden
  localStorage[name+'Closed']=String(!open)
}
for(const name of panels){
  expandPanel(name,localStorage[name+'Closed']!=='true')
  byId(name+'Toggle').onclick=()=>expandPanel(name,byId(name+'Body').hidden)
}
size(Number(localStorage.panelRatio)||62)
split.onpointerdown=e=>split.setPointerCapture(e.pointerId)
split.onpointermove=e=>{
  if(!split.hasPointerCapture(e.pointerId))return
  const top=byId('explorerBody').getBoundingClientRect().top
  const height=byId('explorerBody').offsetHeight+byId('outlineBody').offsetHeight
  if(height)size(100*(e.clientY-top)/height)
}
split.onkeydown=e=>{
  if(!['ArrowDown','ArrowUp'].includes(e.key))return
  e.preventDefault()
  size(Number(localStorage.panelRatio)+(e.key==='ArrowDown'?5:-5))
}
split.ondblclick=()=>size(62)

// Outline placement is a device preference. The same DOM stays mounted during
// preview, preserving the current heading, note selection and scroll containers.
const bar=byId('outlineBar'), grip=byId('outlineGrip'), menu=byId('dockMenu')
const targets=byId('dockTargets')
const narrow=matchMedia('(max-width:800px)')
const reduced=matchMedia('(prefers-reduced-motion:reduce)')
const places=['stacked','solo','beside']
let saved=places.includes(localStorage.outlineDock)?localStorage.outlineDock:'stacked'
let drag,ignoreClick=false
const effective=()=>narrow.matches&&saved==='beside'?'stacked':saved
function layout(place){
  if(document.body.dataset.dock===place)return
  const animate=document.body.dataset.dock&&!reduced.matches
  const parts=[bar,byId('outlineBody'),byId('explorerBody'),document.querySelector('main > header'),document.querySelector('article')]
  const before=animate&&parts.map(el=>el.getBoundingClientRect())
  document.body.dataset.dock=place
  if(!animate)return
  parts.forEach((el,i)=>{
    for(const motion of el.getAnimations())if(motion.id==='dock')motion.cancel()
    const start=before[i],end=el.getBoundingClientRect()
    if(!end.width)return
    const x=start.width?start.left-end.left:0
    const y=start.width?start.top-end.top:6
    el.animate([
      {transform:'translate('+x+'px,'+y+'px)',opacity:start.width ? .76 : 0},
      {transform:'translate(0,0)',opacity:1}
    ],{id:'dock',duration:235,easing:'cubic-bezier(.2,.85,.25,1)'})
  })
}
function commit(place){
  localStorage.outlineDock=saved=place
  expandPanel('outline')
  layout(effective())
}
layout(effective())
byId('returnLibrary').onclick=()=>{commit('stacked');grip.focus()}
grip.onclick=()=>{
  if(menu.matches(':popover-open'))return menu.hidePopover()
  for(const button of menu.children)button.setAttribute('aria-pressed',String(button.dataset.place===effective()))
  menu.showPopover()
  const rect=grip.getBoundingClientRect()
  menu.style.left=Math.max(8,rect.right-menu.offsetWidth)+'px'
  menu.style.top=Math.min(rect.bottom+5,innerHeight-menu.offsetHeight-8)+'px'
  menu.querySelector('[aria-pressed=true]').focus()
}
menu.onbeforetoggle=e=>grip.setAttribute('aria-expanded',String(e.newState==='open'))
for(const button of menu.children)button.onclick=()=>{
  menu.hidePopover()
  commit(button.dataset.place)
  grip.focus({preventScroll:true})
}
menu.onkeydown=e=>{
  if(!['ArrowUp','ArrowDown'].includes(e.key))return
  e.preventDefault()
  const options=[...menu.children].filter(el=>el.offsetWidth)
  options[(options.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1)+options.length)%options.length].focus()
}
// Freeze target coordinates on press. Previewing another dock must never move
// the boundary under a stationary pointer.
bar.onpointerdown=e=>{
  if(e.button!==0||drag||e.target.closest('#returnLibrary'))return
  ignoreClick=false
  const handle=e.target.closest('button')||bar
  handle.setPointerCapture(e.pointerId)
  const width=narrow.matches?bar.closest('aside').offsetWidth:byId('divider').offsetLeft+4
  const extra=Math.min(288,Math.max(176,innerWidth*.18))
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,width,extra,active:false}
  targets.style.setProperty('--first',width/2+'px')
  targets.style.setProperty('--second',width+extra/2+'px')
}
function destination(x,y){
  if(x<0||y<0||y>innerHeight)return null
  if(x<=drag.width)return y<innerHeight*.55?'solo':'stacked'
  if(!narrow.matches&&x<=drag.width+drag.extra)return 'beside'
  return null
}
bar.onpointermove=e=>{
  if(!drag||e.pointerId!==drag.id)return
  if(!drag.active){
    if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return
    drag.active=true
    targets.hidden=false
    document.body.classList.add('docking')
  }
  const place=destination(e.clientX,e.clientY)
  if(place===drag.over)return
  drag.over=place
  for(const badge of targets.children)badge.classList.toggle('target',badge.dataset.zone===place)
  layout(place||effective())
}
function finish(place){
  if(!drag)return
  ignoreClick=drag.active
  drag=null
  targets.hidden=true
  document.body.classList.remove('docking')
  if(ignoreClick&&place)commit(place)
  else layout(effective())
}
bar.onpointerup=e=>{
  if(drag?.id===e.pointerId)finish(destination(e.clientX,e.clientY))
}
bar.onlostpointercapture=bar.onpointercancel=e=>{
  if(drag?.id===e.pointerId)finish()
}
bar.addEventListener('click',e=>{
  if(ignoreClick&&e.detail){e.preventDefault();e.stopPropagation()}
  ignoreClick=false
},true)
document.addEventListener('keydown',e=>{if(e.key==='Escape')finish()})
window.addEventListener('blur',()=>finish())
window.addEventListener('resize',()=>{finish();layout(effective())})
