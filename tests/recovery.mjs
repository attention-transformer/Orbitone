// Offline recovery drills. Each page gets a temporary browser profile and synthetic files.
import {browser} from './chrome.mjs'
import {out} from '../tools/bundle.mjs'
import {pathToFileURL} from 'node:url'
import {copyFile,readFile,mkdtemp,unlink,rmdir} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
if(!existsSync('qa/fixture.wav')||!existsSync('qa/fixture.wma'))await import('./fixtures.mjs')
const b=await browser()
const problem=[],folder=await mkdtemp('qa/版本 升级-'),entry=folder+'/index.html'
const standard=process.env.ORBITONE_URL||pathToFileURL(out+'/index.html').href
async function use(url,init){
 const p=await b.newPage({offline:true,acceptDownloads:true})
 p.setDefaultTimeout(15000)
 p.on('request',r=>{if(/^https?:/.test(r.url()))problem.push(r.url())})
 p.on('pageerror',e=>problem.push(e.message))
 if(init)await p.addInitScript(init)
 await p.goto(url)
 const ready=()=>p.waitForFunction(()=>document.querySelector('#loading').hidden)
 await ready()
 const el=id=>p.locator('#'+id),click=id=>el(id).click()
 const load=async()=>{
   await el('files').setInputFiles(['qa/fixture.wav','qa/fixture.lrc'])
   await p.waitForFunction(()=>document.title.includes('fixture')&&!document.getElementById('import').disabled&&document.getElementById('loading').hidden)
 }
 return {p,ready,click,el,load}
}
try{
 const version=process.argv.includes('--v11')?'1.1':'1.0'
 const old='dist/Orbitone-'+version+'/Orbitone/index.html'
 const legacy=existsSync(old)
 await copyFile(legacy?old:out+'/index.html',entry)
 {
   const {p,ready,click,el,load}=await use(pathToFileURL(entry).href)
   await load()
   await click('part');await el('boundB').fill('6.45');await el('boundB').press('Enter')
   await click('ccw');await click('favorite')
   await click('mixer');await el('pairFile').setInputFiles('qa/mono.wav')
   await el('dropAux').waitFor()
   await el('r-gainB').evaluate(e=>{e.value=48;e.dispatchEvent(new Event('input',{bubbles:true}))})
   await click('mixClose');await p.waitForTimeout(800)
   await copyFile(out+'/index.html',entry)
   await p.reload();await ready()
   assert.equal(await el('title').textContent(),'fixture')
   assert.equal(await el('boundB').inputValue(),'00:06.45')
   assert.equal(await el('ccw').getAttribute('aria-pressed'),'true')
   assert.equal(await el('favorite').getAttribute('aria-pressed'),'true')
   assert.equal(await el('lyrics').getAttribute('aria-pressed'),'true')
   await click('mixer');assert.equal(await el('r-gainB').inputValue(),'48')
   console.log('PASS persisted original, lyrics, direction, bounds and mix from',legacy?version:'same version')
   await click('dropAux');await click('splitAI');await click('doSplit')
   await p.waitForFunction(()=>document.getElementById('toast').innerText.includes('models'))
   await el('dock').waitFor({state:'hidden',timeout:1800})
   await click('play');await p.waitForFunction(()=>document.getElementById('play').getAttribute('aria-label').includes('暂停'))
   await click('play');await p.close()
   console.log('PASS missing component leaves playback usable')
 }
 {
   const {p,load,click,el}=await use(standard,()=>{
     // Inject one device loss at the worker boundary. The CPU run is real.
     const send=Worker.prototype.postMessage
     window.inputs=[]
     Worker.prototype.postMessage=function(data,transfer){
       if(data.kind==='spleeter'&&data.weights){
         window.inputs.push(data.gpu)
         if(data.gpu){
           const retry=structuredClone({weights:data.weights,pcm:data.pcm},{transfer})
           setTimeout(()=>this.dispatchEvent(new MessageEvent('message',{data:{error:'WebGPU device lost',retry}})),0)
           return
         }
       }
       return send.call(this,data,transfer)
     }
     window.components=[]
     const original=document.head
     new MutationObserver(entries=>{
       for(const event of entries)for(const el of event.addedNodes){
         if(el.nodeName==='SCRIPT'&&el.src.includes('/models/'))window.components.push(el.src)
       }
     }).observe(original||document,{childList:true,subtree:true})
   })
   await load()
   await click('mixer');await click('splitAI');await el('splitGpu').check();await click('doSplit')
   await el('dropAux').waitFor({timeout:90000})
   const [runs,n,distinct]=await p.evaluate(()=>[window.inputs,window.components.length,new Set(window.components).size])
   assert.deepEqual(runs,[true,false]);assert.ok(n>10);assert.equal(n,distinct)
   console.log('PASS single CPU fallback without rereading',n,'already loaded components')
   await p.close()
 }
 {
   const {p,load,click,el,ready}=await use(standard)
   await load()
   await p.evaluate(()=>new Promise((resolve,reject)=>{
     const r=indexedDB.open('orbitone-workstation')
     r.onsuccess=()=>{
       const tx=r.result.transaction(['tracks','originals'],'readwrite')
       tx.objectStore('tracks').put({id:'broken',title:'Broken item',artist:'QA',format:'WAV',quality:'',duration:2,size:7,fileName:'invalid.wav',added:Date.now(),favorite:false})
       tx.objectStore('originals').put(new Blob(['invalid']),'broken')
       tx.oncomplete=()=>{r.result.close();resolve()}
       tx.onabort=()=>reject(tx.error)
     }
   }))
   await p.reload();await ready()
   await click('export');await click('exp-batch');await click('deselect')
   await click('exportRow0');await click('exportRow1')
   const save=p.waitForEvent('download')
   await click('startExport')
   const dl=await save,packed=unzipSync(await readFile(await dl.path()))
   assert.equal(Object.keys(packed).length,1)
   assert.match(await el('modal').innerText(),/Broken item/)
   await click('doneResult')
   console.log('PASS partial batch includes exactly one valid track and names the skipped file')
   await click('part');await click('export');await el('exportCount').fill('9')
   // Hold only the completion notification. Fast exports used to finish
   // between two real clicks, skipping the background scenario entirely.
   await p.evaluate(()=>{
     const Base=Worker
     window.finishGate=new Promise(res=>window.releaseExport=res)
     window.Worker=class extends Base {
       constructor(...args){
         super(...args)
         this.addEventListener('message',event=>{
           if(event.data?.blob&&!this.released){
             event.stopImmediatePropagation()
             window.finishGate.then(()=>{this.released=true;this.dispatchEvent(new MessageEvent('message',{data:event.data}))})
           }
         })
       }
     }
   })
   const dl2=p.waitForEvent('download',{timeout:60000})
   await click('startExport');await click('hideWork')
   await click('mastering');await p.evaluate(()=>window.releaseExport());await dl2
   assert.equal(await el('restoreAI').isVisible(),true)
   await click('dismiss');await click('export');await click('lastResult')
   assert.equal(await el('saveAgain').isVisible(),true)
   await click('doneResult')
   console.log('PASS background result leaves active editor intact and can be reopened')
   await p.close()
 }
 {
   const {p,click,el}=await use(standard,()=>{
     const send=MessagePort.prototype.postMessage
     window.refills=[]
     MessagePort.prototype.postMessage=function(data,...args){
       if(data?.endFrame&&data?.main?.[0] instanceof Float32Array)
         window.refills.push({size:data.main[0].byteLength,offset:data.offset})
       return send.call(this,data,...args)
     }
   })
   const downloads=[]
   p.on('download',file=>downloads.push(file))
   await click('play')
   await click('export');await click('fmt-wav');await click('exp-full')
   await click('startExport');await p.waitForFunction(()=>window.refills.length>0)
   await click('stopWork');await el('dock').waitFor({state:'hidden'})
   assert.match(await el('play').getAttribute('aria-label'),/暂停/)
   assert.equal(downloads.length,0)
   await p.evaluate(()=>window.refills=[])
   await click('export');await click('exp-part')
   const download=p.waitForEvent('download')
   await click('startExport')
   const file=await download,stream=await file.createReadStream()
   let length=0
   for await(const chunk of stream)length+=chunk.length
   const refills=await p.evaluate(()=>window.refills)
   assert.equal(refills.length,2)
   assert.ok(refills.every(x=>x.size<=442368*4))
   assert.ok(refills[1].offset>refills[0].offset)
   assert.equal(downloads.length,1);assert.ok([44100,48000].some(hz=>length===20*hz*6+44))
   await click('doneResult');await p.close()
   console.log('PASS cancel during a PCM refill keeps playback and clean retry yields one complete file')
 }
 {
   const {p,el}=await use(standard,()=>{
     Object.defineProperty(Uint8Array,'fromBase64',{value:undefined})
     Object.defineProperty(window,'DecompressionStream',{value:undefined})
   })
   await el('files').setInputFiles('qa/fixture.wma')
   await p.waitForFunction(()=>document.getElementById('format').textContent==='WMA'&&document.getElementById('loading').hidden)
   assert.equal(await el('title').textContent(),'fixture')
   await p.close()
   console.log('PASS multi-piece decoder fallback without native Base64 or gzip helpers')
 }
 assert.deepEqual(problem,[])
}finally{
 await b.close()
 if(existsSync(entry))await unlink(entry)
 await rmdir(folder)
}
