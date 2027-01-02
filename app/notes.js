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
