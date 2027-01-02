// Facts derived from a note record. Nothing here writes to the note.
function* walk(blocks){
  for(const b of blocks){
    yield b
    yield* walk(b.children)
  }
}

export function noteName(note){
  const title=note.title.trim()
  if(title)return title
  for(const b of walk(note.blocks)){
    for(const line of (b.text||'').split('\n')){
      const text=line.replace(/^\s*(?:[-•☐☑]|\d{1,8}\.)(?:\s+|$)/,'').trim()
      if(text)return text.length>80?text.slice(0,80).trimEnd()+'…':text
    }
  }
  return 'Untitled'
}

// Older libraries stored a standalone image under its block ID.
export function imageIds(note){
  const ids=new Set()
  for(const b of walk(note.blocks)){
    if(b.type==='image')ids.add(b.id)
    for(const part of b.parts||[])if(part.image)ids.add(part.image)
  }
  return ids
}

// Images that only the removed notes use.
export function orphanedImages(removed,kept){
  const used=new Set(kept.flatMap(note=>[...imageIds(note)]))
  return [...new Set(removed.flatMap(note=>[...imageIds(note)]))].filter(id=>!used.has(id))
}
