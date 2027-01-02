// The trash dialog. The app owns storage, history and choosing the next note.
const dialog=document.getElementById('trash')
const rows=document.getElementById('trashList')
const problem=document.getElementById('trashError')

function control(text,label,run){
  const b=document.createElement('button')
  b.textContent=text
  b.setAttribute('aria-label',label)
  b.onclick=run
  return b
}

// items() returns {id,name,detail}. restore and remove resolve to an error message or nothing.
export function openTrash({items,restore,remove}){
  async function attempt(action){
    dialog.inert=true
    const message=await action.catch(()=>'Nothing was deleted. The change could not be saved.')
    dialog.inert=false
    paint()
    problem.textContent=message||''
  }
  function paint(){
    const entries=items()
    if(!entries.length)return dialog.close()
    rows.replaceChildren(...entries.map(({id,name,detail})=>{
      const row=document.createElement('li')
      const text=document.createElement('div')
      const info=document.createElement('small')
      text.textContent=name
      info.textContent=detail
      text.append(info)
      const erase=control('Delete forever','Delete '+name+' forever',()=>{
        if(confirm('Delete “'+name+'” forever? This cannot be undone.'))attempt(remove([id]))
      })
      erase.className='erase'
      row.append(text,control('Restore','Restore '+name,()=>attempt(restore(id))),erase)
      return row
    }))
  }
  document.getElementById('emptyTrash').onclick=()=>{
    const ids=items().map(item=>item.id)
    if(confirm('Delete '+(ids.length===1?'1 note':ids.length+' notes')+' forever? This cannot be undone.'))attempt(remove(ids))
  }
  problem.textContent=''
  paint()
  dialog.showModal()
}
document.getElementById('closeTrash').onclick=()=>dialog.close()
