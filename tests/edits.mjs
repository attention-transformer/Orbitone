// Rehearse canceled gestures, reloads and deliberate identity collisions on an isolated offline origin.
import {browser} from './chrome.mjs'
import {out} from '../tools/bundle.mjs'
import {pathToFileURL} from 'node:url'
import {readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
if(!existsSync('qa/mono.wav'))await import('./fixtures.mjs')
const target=process.env.ORBITONE_URL||pathToFileURL(out+'/index.html').href
const b=await browser(),errors=[],results=[]
const page=await b.newPage({viewport:{width:1440,height:960},offline:true})
page.setDefaultTimeout(6000)
page.on('pageerror',e=>errors.push(e.message))
const $=id=>page.locator('#'+id)
const click=id=>$(id).click()
const val=id=>$(id).inputValue()
const fill=async(id,v)=>{await $(id).fill(v);await $(id).press('Enter')}
const ready=async()=>{await page.waitForFunction(()=>document.querySelector('#title')?.textContent&&document.querySelector('#loading')?.hidden)}
const reload=async()=>{await page.reload();await ready()}
const waitSave=()=>page.waitForTimeout(520)
const library=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
 const request=indexedDB.open('orbitone-workstation')
 request.onsuccess=()=>{
   const db=request.result,r=db.transaction('tracks').objectStore('tracks').getAll()
   r.onsuccess=()=>{db.close();resolve(r.result)}
   r.onerror=()=>reject(r.error)
 }
}))
const selected=async()=>{const id=await page.evaluate(()=>JSON.parse(localStorage.getItem('orbitone.v1.current')));return (await library()).find(x=>x.id===id)}
async function test(name,run){
 try{await run();results.push(name);console.log('PASS',name)}
 catch(e){errors.push(name+' '+e.message.slice(0,240));console.log('FAIL',errors.at(-1))}
 finally{if(await $('dialog').isVisible())await page.keyboard.press('Escape')}
}
const setup=async()=>{
 await click('editBounds');await $('edit-a').fill('20');await $('edit-b').fill('40');await click('applyRange');await waitSave()
}
const range=async(id,value)=>$('r-'+id).evaluate((el,value)=>{el.value=String(value);el.dispatchEvent(new Event('input',{bubbles:true}))},value)
try{
 await page.goto(target);await ready()
 await test('failed audio cannot attach its lyrics to the selected song',async()=>{
   await $('files').setInputFiles([{name:'bad.ncm',mimeType:'application/octet-stream',buffer:Buffer.of(1)},
    {name:'bad.lrc',mimeType:'text/plain',buffer:Buffer.from('[00:00]wrong target')}])
   await $('retryImport').waitFor();await page.keyboard.press('Escape');await reload()
   assert.ok(!(await selected()).lyrics)
 })
 await test('a second press cancels a pending audio unlock',async()=>{
   await page.evaluate(()=>{
     const original=AudioContext.prototype.resume
     AudioContext.prototype.resume=async function(){
       await new Promise(r=>setTimeout(r,240))
       return original.call(this)
     }
     const btn=document.querySelector('#play')
     btn.click();btn.click()
   })
   await waitSave()
   assert.match(await $('play').getAttribute('aria-label'),/^播放/)
   assert.equal(await $('play').getAttribute('aria-busy'),null)
   await reload()
 })
 await test('dismissing a three-second trial leaves saved A and B intact',async()=>{
   await setup()
   await click('mastering');await click('restoreAI');await click('chooseShort');await click('dismiss')
   await waitSave();await reload()
   assert.equal(await val('boundB'),'00:40.00')
 })
 await test('close precise editor discards the transition draft',async()=>{
   await setup()
   const fade=(await selected()).settings.fade
   await click('editBounds');await range('fade',1.8);await page.keyboard.press('Escape');await waitSave()
   assert.equal((await selected()).settings.fade,fade)
 })
 await test('canceled drag never reaches disk even across autosave',async()=>{
   const r=await $('wave').boundingBox()
   await page.mouse.move(r.x+r.width*.1,r.y+40);await page.mouse.down()
   await page.mouse.move(r.x+r.width*.59,r.y+40,{steps:6})
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
   await $('wave-wrap').dispatchEvent('pointercancel',{pointerId:1})
   await page.mouse.up();await waitSave();await reload()
   assert.deepEqual([await val('boundA'),await val('boundB')],['00:20.00','00:40.00'])
 })
 await test('cancel and invalid A preserve sub-centisecond selection and original monitor',async()=>{
   await fill('boundA','20.1234');await click('original')
   await $('boundA').fill('25');await $('boundA').press('Escape')
   await fill('boundA','39.96');await waitSave()
   const {settings}=await selected()
   assert.equal(settings.a,20.1234);assert.equal(settings.b,40)
   assert.equal(await $('original').getAttribute('aria-pressed'),'true')
   await click('effect');await fill('boundA','20')
 })
 await test('Esc rolls speed back in display, audio controls and storage',async()=>{
   const previous=await val('cycleValue')
   await $('cycleValue').press('ArrowUp');await $('cycleValue').press('Escape');await click('ccw');await waitSave()
   assert.equal(await val('cycleValue'),previous);assert.equal((await selected()).settings.period,+previous)
 })
 await test('fixed mode has independent strength and room settings',async()=>{
   await click('crossMode');await range('strength',72);await range('room',29)
   await click('lockSides');await click('lockSides')
   assert.deepEqual([await val('r-strength'),await val('r-room')],['72','29'])
 })
 await test('a superseded reset cannot undo a later edit',async()=>{
   await fill('cycleValue','12.5');await click('reset');await fill('cycleValue','2.5')
   if(await $('undoReset').isVisible())await click('undoReset')
   assert.equal(await val('cycleValue'),'2.5')
 })
 await test('recommended audition never overwrites a manual selection until adopted',async()=>{
   await setup()
   await $('editBounds').click();await $('edit-a').fill('5');await $('edit-b').fill('7.5');await click('applyRange')
   await waitSave();const old=await selected()
   await click('chorus');await waitSave()
   assert.equal(await $('repeatPart').getAttribute('aria-pressed'),'true')
   assert.notEqual(await val('boundA'),'00:05.00')
   assert.equal((await selected()).settings.a,5)
   await click('nextSuggestion');await click('undoSuggestion');await waitSave()
   assert.deepEqual([await val('boundA'),await val('boundB')],['00:05.00','00:07.50'])
   assert.equal((await selected()).settings.repeat,old.settings.repeat)
   await click('chorus');await waitSave();await reload()
   assert.equal(await val('boundB'),'00:07.50')
 })
 await test('different audio with identical file metadata survives reimport',async()=>{
   const wav=await readFile('qa/mono.wav')
   await page.evaluate(bytes=>{
     const list=new DataTransfer(),a=Uint8Array.from(bytes)
     for(const flag of [0,1,1]){
       const data=a.slice();data[data.length-20]^=flag
       list.items.add(new File([data],'collision.wav',{type:'audio/wav',lastModified:1200}))
     }
     const input=document.querySelector('#files');input.files=list.files;input.dispatchEvent(new Event('change'))
   },Array.from(wav.subarray(0,Math.min(wav.length,70000))))
   await page.waitForFunction(()=>document.title.includes('collision'));await waitSave();await reload()
   assert.equal((await library()).filter(x=>x.fileName==='collision.wav').length,2)
 })
 await test('restore aux undo persists both media and mixer settings',async()=>{
   await click('mixer')
   await page.setInputFiles('#pairFile','qa/mono.wav');await $('dropAux').waitFor()
   await range('gainB',47);await click('dropAux');await click('undoAux')
   await click('mixClose');await waitSave();await reload()
   assert.equal((await selected()).hasMix,true)
   await click('mixer');assert.equal(await val('r-gainB'),'47');await click('mixClose')
 })
 await test('replacing an existing auxiliary track can be canceled before decoding',async()=>{
   await click('mixer');await page.setInputFiles('#pairFile','qa/fixture.wav')
   await click('no');await click('mixer')
   assert.match(await page.locator('.mix-track').last().innerText(),/mono/)
   assert.equal(await val('r-gainB'),'47')
   await click('mixClose')
 })
 await test('a rejected mix transaction cannot commit a stray hasMix flag',async()=>{
   await page.evaluate(()=>{
     const put=IDBObjectStore.prototype.delete
     IDBObjectStore.prototype.delete=function(...args){
       if(this.name==='mixes'){this.transaction.abort();throw new Error('intentional failed write')}
       return put.apply(this,args)
     }
   })
   await click('mixer');await click('dropAux');await click('mixClose');await click('cw')
   const current=await $('title').textContent()
   await waitSave();await click('next');await click('no')
   assert.equal(await $('title').textContent(),current)
   assert.equal((await selected()).hasMix,true)
   await reload()
   await click('mixer');assert.equal(await val('r-gainB'),'47');await click('mixClose')
 })
 await test('lyrics can be cleared, restored and reloaded',async()=>{
   await $('lrcFile').setInputFiles({name:'lrc.lrc',mimeType:'text/plain',buffer:Buffer.from('[00:00]restored caption')})
   await click('lyrics');await click('forgetLyrics');await click('undoLyrics');await click('dismiss')
   await waitSave();await reload()
   assert.equal((await selected()).lyrics,'[00:00]restored caption')
 })
 await test('a synchronous file-write exception cannot leave orphaned track metadata',async()=>{
   const rows=(await library()).length
   await page.evaluate(()=>{
     const put=IDBObjectStore.prototype.put
     IDBObjectStore.prototype.put=function(...args){
       if(this.name==='originals')throw new DOMException('test','QuotaExceededError')
       return put.apply(this,args)
     }
   })
   await $('files').setInputFiles({name:'only-here.wav',mimeType:'audio/wav',buffer:await readFile('qa/mono.wav')})
   await page.waitForFunction(()=>document.title.includes('only-here')&&!document.getElementById('import').disabled)
   await waitSave()
   assert.equal((await library()).length,rows)
   await reload()
   assert.ok(!(await library()).find(x=>x.fileName==='only-here.wav'))
 })
}finally{await b.close()}
console.log(results.length,'passed',errors.length,'errors')
assert.deepEqual(errors,[])
