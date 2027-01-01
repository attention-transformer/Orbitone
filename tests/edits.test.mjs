import {test} from 'node:test'
import assert from 'node:assert/strict'
import {load} from './modules.mjs'
const {Edits,defaults,changed,cleanSettings}=await load(['model'])
test('a background split only fills unedited fields, even if a listener turned the dial back',()=>{
 const edits=new Edits(),token=edits.version
 edits.record({mode:'swing',strength:98});edits.record({mode:'orbit',reverse:true})
 assert.deepEqual(edits.untouched(token,{mode:'cross',strength:90,spatial:true,gainA:100}),{spatial:true,gainA:100})
})
test('fixed and moving sides keep separate values across a clean load and reset',()=>{
 const set=(s,p)=>changed(s,p,30),s=set(defaults(30),{mode:'cross',strength:72,room:29})
 const lock=set(s,{mode:'fixed'})
 assert.equal(lock.strength,100)
 const old=cleanSettings({mode:'fixed',strength:100,room:0},30)
 assert.equal(set(old,{mode:'swing'}).strength,78)
 const cross=set(cleanSettings(set(lock,{room:5,strength:95}),30),{mode:'cross'})
 assert.equal(cross.room,29);assert.equal(cross.strength,72)
 assert.equal(set(cross,{mode:'fixed'}).room,5)
 assert.deepEqual(set(lock,defaults(30)),defaults(30))
})
