// A mixed body stores text and image references, never HTML or transient blob URLs.
export function readRuns(root){
  const parts=[]
  function text(value){
    if(!value)return
    if(typeof parts.at(-1)==='string')parts[parts.length-1]+=value
    else parts.push(value)
  }
  function walk(node){
    if(node.nodeType===Node.TEXT_NODE)text(node.data)
    else if(node.matches?.('img[data-image]'))parts.push({image:node.dataset.image})
    else if(node.nodeName==='BR'){
      if(node.nextSibling)text('\n')
    }else{
      if(node!==root&&node.nodeName==='DIV'&&node.previousSibling)text('\n')
      node.childNodes.forEach(walk)
    }
  }
  walk(root)
  return parts
}

export function splitRuns(root,selection){
  if(!selection||!root.contains(selection.commonAncestorContainer))return [readRuns(root),[]]
  const before=document.createRange(),after=document.createRange()
  before.selectNodeContents(root)
  before.setEnd(selection.startContainer,selection.startOffset)
  after.selectNodeContents(root)
  after.setStart(selection.endContainer,selection.endOffset)
  return [readRuns(before.cloneContents()),readRuns(after.cloneContents())]
}

export function storeRuns(body,parts){
  body.text=parts.filter(part=>typeof part==='string').join('')
  if(parts.some(part=>typeof part!=='string'))body.parts=parts
  else delete body.parts
}

export function caretAfter(editor,imageId){
  editor.focus()
  const img=[...editor.querySelectorAll('img')].find(img=>img.dataset.image===imageId)
  if(!img)return
  const range=document.createRange()
  range.setStartAfter(img)
  range.collapse(true)
  const selection=getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
}
