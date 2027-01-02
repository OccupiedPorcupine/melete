import assert from 'node:assert/strict'
import {noteName} from '../app/notes.js'
const body=(text,children=[],extra={})=>({type:'text',text,children,...extra})
const note=(title,...blocks)=>({title,blocks})
assert.equal(noteName(note(' Title ',body('Text'))),'Title')
assert.equal(noteName(note('',body('\n  \nFirst line\nSecond'))),'First line')
assert.equal(noteName(note('  ',body('- '),body('☐ Buy milk'))),'Buy milk')
assert.equal(noteName(note('',body('12. Twelfth'))),'Twelfth')
assert.equal(noteName(note('',body('2024 plan'))),'2024 plan')
assert.equal(noteName(note('',{type:'pair',children:[{type:'heading',text:'',children:[body('Nested')]}]})),'Nested')
assert.equal(noteName(note('',body('',[],{parts:[{image:'a'}]}))),'Untitled')
assert.equal(noteName(note('',body('x'.repeat(200)))).length,81)
console.log('Note checks passed')
