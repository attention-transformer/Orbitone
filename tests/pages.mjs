/** Mobile & desktop checks under the real project subpath. Test media comes
 * from this repository. A public URL is tested without login or stored cookies. */
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {browser} from './chrome.mjs'

process.env.PORT='0'
const remote=process.env.ORBITONE_PAGES_URL
const server=remote?null:(await import('../tools/preview-pages.mjs')).server
if(server&&!server.listening)await once(server,'listening')
const base=remote||'http://127.0.0.1:'+server.address().port+'/Orbitone/'
const src=new URL(base)
assert.ok(src.pathname.endsWith('/Orbitone/'))
const output='qa/pages/'+(remote?'live':'local')
const target=process.argv.includes('--mobile-only')?'mobile':process.argv.includes('--desktop-only')?'desktop':''
await mkdir(output,{recursive:true})
const b=await browser()
const report={base,chrome:b.version(),checks:[],errors:[],requests:[]}
const check=(title,ok)=>{assert.ok(ok,title);report.checks.push(title);console.log('PASS',title)}
const pack=/\/models\/.+\.bin$/
async function fresh(mobile){
 const page=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900},
   isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1,acceptDownloads:true,
   colorScheme:mobile?'light':'dark',reducedMotion:mobile?'reduce':'no-preference'})
 page.setDefaultTimeout(remote?90000:18000)
 await page.addInitScript(()=>{try{localStorage.setItem('orbitone.v1.volume','0')}catch{}})
 page.on('pageerror',e=>report.errors.push(e.message.slice(0,200)))
 page.on('request',r=>{
   const u=new URL(r.url())
   if(!/^https?:$/.test(u.protocol))return
   if(r.method()!=='GET'||u.origin!==src.origin||!u.pathname.startsWith(src.pathname)||u.search)
     report.errors.push('Unexpected request: '+r.method()+' '+u.origin+u.pathname)
   report.requests.push(u.pathname)
 })
 return page
}
async function bringInFile(p){
 const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#import').tap()])
 await picker.setFiles('assets/harbor.mp3')
}
// Inject faults only on the loopback server. One invalid chunk has the
// correct length, so the digest check must reject it. The next attempt fails
// at the network layer. The third request should recover.
async function damageOnePart(p){
 let damaged='',hits=0
 await p.route('**/models/runtime-*.bin',async route=>{
   const url=route.request().url()
   damaged||=url
   if(url===damaged){
     hits++
     if(hits===1){
       const original=await route.fetch()
       const data=await original.body()
       data[0]^=1
       return route.fulfill({response:original,body:data})
     }
     if(hits===2)return route.abort('connectionreset')
   }
   await route.continue()
 })
 return async()=>{
   check('a corrupted model and a failed transfer recover on the third try',hits===3)
   await p.unroute('**/models/runtime-*.bin')
   return damaged
 }
}
async function test(mobile){
 const device=mobile?'mobile':'desktop'
 const p=await fresh(mobile),start=Date.now(),index=report.requests.length
 const el=id=>p.locator('#'+id)
 const tap=id=>mobile?el(id).tap():el(id).click()
 const ready=()=>p.locator('#play:enabled').waitFor()
 const response=await p.goto(base,{waitUntil:'domcontentloaded'})
 check(device+' entry returns HTML',response?.ok()&&response.headers()['content-type'].includes('text/html'))
 await ready()
 await p.evaluate(()=>document.fonts.ready)
 const initial=report.requests.slice(index)
 report[device]={readyMs:Date.now()-start,initialRequests:initial.length}
 check(device+' initial selection',await el('title').innerText()==='Solar Drift'&&await el('boundA').inputValue()==='00:20.00'&&await el('boundB').inputValue()==='00:40.00')
 check(device+' no secondary music or AI/encoder on first open',!initial.some(x=>pack.test(x)||/\/(harbor|ai|fallback|flac|render)-[^/]*\.(mp3|js)$/.test(x)))
 await p.screenshot({path:output+'/'+device+'.png'})
 const time=Number(await el('wave').getAttribute('aria-valuenow'))
 await tap('play')
 await p.waitForFunction(t=>Number(document.querySelector('#wave').getAttribute('aria-valuenow'))>t+.12,time)
 await tap('play')
 await tap('original');check(device+' original and spatial monitor',await el('original').getAttribute('aria-pressed')==='true')
 await tap('effect')
 if(mobile){
   for(const width of [320,360,375,384,390,412,430,480,641,768,844,960]){
     await p.setViewportSize({width,height:width===844?390:844})
     const issues=await p.evaluate(()=>{
       const head=document.querySelector('.header-inner')
       const rect=e=>e.getBoundingClientRect()
       const logo=rect(head.querySelector('img'))
       const list=[...head.querySelectorAll('.brand img,.brand span,button')].filter(n=>n.clientWidth&&getComputedStyle(n).visibility==='visible').map(rect)
       return logo.width<24||document.documentElement.scrollWidth>innerWidth+1||head.scrollWidth>head.clientWidth+1||
        list.some((box,i)=>box.x<0||box.right>innerWidth+1||(i>0&&box.left<list[i-1].right-1))
     })
     assert.ok(!issues,'Controls overlap at '+width)
   }
   check('12 viewport sizes, including landscape',true)
   await p.setViewportSize({width:390,height:844})
   await tap('swingMode')
   await el('cycleValue').fill('5.8');await el('cycleValue').press('Enter')
   check('touch rotation period',await el('cycleValue').inputValue()==='5.8')
   await tap('orbitMode')
 }
 check(device+' no models for playback or motion',!report.requests.slice(index).some(x=>pack.test(x)))
 const fault=mobile&&!remote?await damageOnePart(p):null
 if(mobile&&!remote)await p.evaluate(()=>{
   // Never invoke an actual share target during QA.
   window.shared=[]
   Object.defineProperty(navigator,'canShare',{value:d=>d.files.length===1})
   Object.defineProperty(navigator,'share',{value:async({files:[f]})=>{
     window.shared.push({name:f.name,size:f.size,gesture:navigator.userActivation.isActive})
     throw new DOMException('User dismissed the sheet','AbortError')
   }})
 })
 const begin=Date.now()
 await tap('produce')
 await el('savePrint').waitFor({timeout:remote?600000:150000})
 report[device].productionMs=Date.now()-begin
 const summary=await el('modal').innerText()
 report[device].result=summary.slice(0,220)
 check(device+' four stems and decoded master',summary.includes('4 轨混音')&&summary.includes('已回读验证')&&summary.includes('LUFS'))
 await p.screenshot({path:output+'/'+device+'-result.png'})
 await tap('abOriginal');await tap('abMade')
 const dl=p.waitForEvent('download')
 await tap('savePrint')
 const path=output+'/'+device+'.flac'
 await (await dl).saveAs(path)
 const data=await readFile(path)
 const fmt=data.readUInt32BE(18)
 check(device+' FLAC 24 bit, stereo, 48 kHz, 20 s',data.toString('ascii',0,4)==='fLaC'&&((fmt>>4)&31)===23&&((fmt>>9)&7)===1&&(fmt>>>12)===48000&&data.readUInt32BE(22)===960000)
 const damaged=fault&&await fault()
 if(mobile&&!remote){
   check('no automatic sharing',await p.evaluate(()=>window.shared.length===0))
   await tap('sharePrint')
   const share=await p.evaluate(()=>window.shared[0])
   check('explicit share uses the saved FLAC and cancel keeps the mix',share?.name.endsWith('.flac')&&share.size===data.length&&share.gesture&&await el('savePrint').isVisible())
 }
 await tap('adjustPrint')
 await tap('select1');await tap('isolate1')
 check(device+' independent track',await el('isolate1').getAttribute('aria-pressed')==='true')
 await tap('stageUndo')
 check(device+' undo',await el('isolate1').getAttribute('aria-pressed')==='false')
 await tap('stageDone')
 if(mobile){
   await bringInFile(p)
   await p.waitForFunction(()=>document.getElementById('title').textContent==='Still Harbor'&&!document.getElementById('play').disabled)
   await tap('play');await tap('play')
   const beforeReload=report.requests.length
   await p.reload({waitUntil:'domcontentloaded'});await ready()
   check('local music restored without a media request',await el('title').innerText()==='Still Harbor'&&!report.requests.slice(beforeReload).some(x=>x.endsWith('.mp3')))
   if(damaged){
     const found=await p.evaluate(async url=>{
       const cache=await caches.open('orbitone-models-v1')
       if(!await cache.match(url))return false
       await cache.put(url,new Response('truncated'))
       return true
     },damaged)
     check('model chunks persisted between songs',found)
     const start=report.requests.length
     await tap('produce')
     await el('savePrint').waitFor({timeout:150000})
     const transfers=report.requests.slice(start).filter(path=>pack.test(path))
     check('second song replaces only the damaged cached part',transfers.length===1&&transfers[0]===new URL(damaged).pathname&&(await el('modal').innerText()).includes('4 轨混音'))
   }
 }
 await p.close()
}
async function interruptions(){
 const p=await fresh(true)
 let entered
 const started=new Promise(ok=>{entered=ok})
 await p.route('**/solar-*.mp3',async r=>{entered();await r.abort()})
 await p.goto(base)
 await started
 await p.locator('#retryDemo').waitFor()
 check('network error offers a retry and a local file',await p.locator('#firstImport').isVisible())
 await p.unroute('**/solar-*.mp3')
 let proceed,signal
 const gate=new Promise(ok=>{proceed=ok}),pending=new Promise(ok=>{signal=ok})
 await p.route('**/solar-*.mp3',async r=>{signal();await gate;await r.continue().catch(()=>{})})
 await p.locator('#retryDemo').tap()
 await pending
 try{
   await bringInFile(p)
   await p.locator('#play:enabled').waitFor()
 }finally{proceed()}
 check('an import wins over a slow demo',await p.locator('#title').innerText()==='Still Harbor')
 await p.close()
}
try{
 if(!remote)await interruptions()
 if(target!=='desktop')await test(true)
 if(target!=='mobile')await test(false)
 check('no runtime errors, external requests or uploads',report.errors.length===0)
 console.log(JSON.stringify({mobile:report.mobile,desktop:report.desktop}))
}finally{
 await writeFile(output+'/checks'+(target?'-'+target:'')+'.json',JSON.stringify(report,null,2))
 await b.close()
 server?.close()
}
