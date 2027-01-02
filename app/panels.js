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
