// Matching runs over notes already in memory. Results carry plain text, never HTML.
export function compile(query){
  const words=query.trim().split(/\s+/).filter(Boolean)
  if(!words.length)return null
  return new RegExp(words.map(word=>word.replace(/[\\^$.*+?()[\]{}|/]/g,'\\$&')).join('\\s+'),'iu')
}

// Show a little context first so the match stays visible in a narrow sidebar.
function excerpt(text,match){
  const from=Math.max(0,match.index-24)
  const end=match.index+match[0].length
  let before=text.slice(from,match.index)
  if(from)before='…'+before.replace(/^\S*\s+/,'')
  const after=text.slice(end,end+80)+(text.length>end+80?'…':'')
  return [before,match[0],after].map(part=>part.replace(/\s+/g,' '))
}

// Reading order. A hit inside a folded section points at the outermost folded heading.
function findBlock(blocks,pattern,folded){
  for(const b of blocks){
    const text=b.text||''
    const match=pattern.exec(text)
    if(match)return {block:folded||b.id,excerpt:excerpt(text,match)}
    const hit=findBlock(b.children,pattern,folded||(b.folded?b.id:undefined))
    if(hit)return hit
  }
}

export function searchNotes(notes,query){
  const pattern=compile(query)
  const titles=[],inside=[]
  if(!pattern)return {titles:[...notes],inside}
  for(const note of notes){
    if(pattern.test(note.title)){titles.push(note);continue}
    const hit=findBlock(note.blocks,pattern)
    if(hit)inside.push({note,...hit})
  }
  return {titles,inside}
}
