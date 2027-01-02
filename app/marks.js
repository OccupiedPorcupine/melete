// Tasks and links stay plain text in the note. This module reads them and draws Read mode.
const task=/^([ \t]*)([☐☑]) /
const schemes=['http:','https:','mailto:']

function address(text){
  try{
    const url=new URL(text)
    return schemes.includes(url.protocol)?url.href:null
  }catch{return null}
}

// Leave sentence punctuation and an unmatched closing bracket outside the address.
function trimAddress(text){
  for(;;){
    const last=text.at(-1)
    if(/[.,;:!?'"”’…]/.test(last))text=text.slice(0,-1)
    else if(last===')'&&text.split(')').length>text.split('(').length)text=text.slice(0,-1)
    else return text
  }
}

// Each link carries its position so Write can find the one under the pointer.
export function findLinks(text){
  const links=[]
  const pattern=/\[([^\[\]\n]+)\]\(((?:[^\s()]|\([^\s()]*\))+)\)|(?:https?:\/\/|mailto:)[^\s<>]+/gi
  for(let match;(match=pattern.exec(text));){
    const raw=match[1]?match[0]:trimAddress(match[0])
    const href=address(match[1]?match[2]:raw)
    pattern.lastIndex=match.index+raw.length
    if(href)links.push({from:match.index,to:match.index+raw.length,label:match[1]||raw,href})
  }
  return links
}

export function hasMarks(text){
  return text.split('\n').some(line=>task.test(line))||findLinks(text).length>0
}

// Offset of the box when the line around `at` is a task.
export function taskAt(text,at){
  const from=text.lastIndexOf('\n',at-1)+1
  const match=task.exec(text.slice(from))
  return match?{box:from+match[1].length,indent:match[1],from}:null
}

export function toggleTask(text,box){
  return text.slice(0,box)+(text[box]==='☑'?'☐':'☑')+text.slice(box+1)
}

// Turn whole lines into tasks, or back to plain lines when all of them are tasks.
export function toggleLines(text,start,end){
  const from=text.lastIndexOf('\n',start-1)+1
  const last=end>start&&text[end-1]==='\n'?end-1:end
  const stop=text.indexOf('\n',last)
  const to=stop<0?text.length:stop
  const lines=text.slice(from,to).split('\n')
  const filled=lines.filter(line=>line.trim())
  const undo=filled.length>0&&filled.every(line=>task.test(line))
  const changed=lines.map(line=>{
    if(undo)return line.replace(task,'$1')
    if(task.test(line)||!line.trim()&&lines.length>1)return line
    return line.replace(/^([ \t]*)(?:(?:[-•]|\d{1,8}\.) )?/,'$1☐ ')
  }).join('\n')
  return {from,to,text:changed}
}

// Typing [] or [ ] and a space at the start of a line makes a box.
export function typedBox(before){
  const match=/(?:^|\n)[ \t]*((?:[-•] )?\[( ?|[xX])\] )$/.exec(before)
  return match&&{length:match[1].length,box:/x/i.test(match[2])?'☑ ':'☐ '}
}

function drawLinks(container,text){
  let at=0
  for(const link of findLinks(text)){
    container.append(text.slice(at,link.from))
    const a=document.createElement('a')
    a.href=link.href
    a.target='_blank'
    a.rel='noopener noreferrer'
    a.textContent=link.label
    a.title=link.href
    container.append(a)
    at=link.to
  }
  container.append(text.slice(at))
}

// toggle(box) receives the offset in this text. Toggling keeps the length, so offsets stay valid.
export function drawMarks(container,text,toggle){
  let offset=0
  text.split('\n').forEach((line,index)=>{
    if(index)container.append('\n')
    const match=task.exec(line)
    if(match){
      const content=line.slice(match[0].length)
      const box=document.createElement('input')
      const label=document.createElement('span')
      const at=offset+match[1].length
      box.type='checkbox'
      box.checked=match[2]==='☑'
      box.setAttribute('aria-label',content.trim()||'Task')
      box.onchange=()=>{label.classList.toggle('done',box.checked);toggle(at)}
      label.classList.toggle('done',box.checked)
      drawLinks(label,content)
      container.append(match[1],box,' ',label)
    }else drawLinks(container,line)
    offset+=line.length+1
  })
}
