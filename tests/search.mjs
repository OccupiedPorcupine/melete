import assert from 'node:assert/strict'
import {searchNotes} from '../app/search.js'
const body=(id,text,children=[])=>({id,type:'text',text,children})
const heading=(id,text,children=[],folded=false)=>({id,type:'heading',text,children,folded})
const note=(id,title,...blocks)=>({id,title,blocks})
const notes=[
  note('a','Lecture 4',heading('a1','Volatility',[body('a2','The smile appears once\nstrikes move away from spot. Price (S*K) + 1.')])),
  note('b','Smile curves',body('b1','Nothing else')),
  note('c','',heading('c1','Outer',[heading('c2','Inner',[body('c3','A buried remark')],true)],true)),
  note('d','Columns',{id:'d1',type:'pair',text:'',children:[body('d2','Left'),body('d3','Right İstanbul café')]})
]
const run=query=>{
  const {titles,inside}=searchNotes(notes,query)
  return [titles.map(n=>n.id),inside.map(hit=>[hit.note.id,hit.block,hit.excerpt[1]])]
}
assert.deepEqual(run('smile'),[['b'],[['a','a2','smile']]])
assert.deepEqual(run('ONCE strikes'),[[],[['a','a2','once strikes']]])
assert.deepEqual(run('volatility'),[[],[['a','a1','Volatility']]])
assert.deepEqual(run('(s*k) +'),[[],[['a','a2','(S*K) +']]])
assert.deepEqual(run('buried'),[[],[['c','c1','buried']]])
assert.deepEqual(run('café'),[[],[['d','d3','café']]])
assert.deepEqual(run('.*'),[[],[]])
for(const char of '\\^$.*+?()[]{}|/-#&"<')assert.doesNotThrow(()=>run(char))
assert.deepEqual(run('   '),[['a','b','c','d'],[]])
const long=searchNotes([note('x','',body('y','start '.repeat(40)+'needle'+' end'.repeat(60)))],'needle').inside[0].excerpt
assert(long[0].startsWith('…start')&&long[0].length<30&&long[2].endsWith('…'))

const many=Array.from({length:1000},(_,i)=>note('n'+i,'Note '+i,...Array.from({length:20},(_,j)=>body(i+'-'+j,'ordinary words about options and markets '.repeat(8)))))
const start=performance.now()
assert.equal(searchNotes(many,'absent phrase').inside.length,0)
console.log('Search checks passed. 1,000 notes, '+Math.round(performance.now()-start)+' ms with no match')
