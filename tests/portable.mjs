// Check file:// and loopback separately. Extra Playwright engines are optional.
import {webkit,firefox} from 'playwright'
import {out} from '../tools/bundle.mjs'
import {existsSync} from 'node:fs'
import {browser} from './chrome.mjs'
import {pathToFileURL} from 'node:url'
import {once} from 'node:events'
import {writeFile,mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
if(!existsSync('qa/fixture.wav'))await import('./fixtures.mjs')
process.env.PORT='0'
const {server}=await import('../tools/serve.mjs')
if(!server.listening)await once(server,'listening')
const local='http://127.0.0.1:'+server.address().port+'/'
const testFile=pathToFileURL(out+'/index.html').href
const checks=[]
if(!server.address()?.port)throw Error('No local test server')
try{
 for(const name of (process.env.ENGINES||'chromium').split(',')){
 const b= name==='chromium'?await browser():await ({webkit,firefox}[name]).launch({headless:true,...(name==='firefox'?{firefoxUserPrefs:{'media.volume_scale':'0.0'}}:{})})
 for(const mode of ['file','http']){
 const width=mode==='file'?390:1440
 const row={name,v:b.version(),mode,width,errors:[]};checks.push(row)
 const p=await b.newPage({viewport:{width,height:width===390?844:900},hasTouch:width===390,offline:mode==='file',colorScheme:width===390?'light':'dark',reducedMotion:'no-preference',acceptDownloads:true})
 p.setDefaultTimeout(12000)
 const el=id=>p.locator('#'+id),click=id=>el(id).click(),read=id=>el(id).textContent()
 const status=()=>p.evaluate(()=>({title:document.getElementById('title')?.innerText,dialog:document.querySelector('dialog[open]')?.innerText?.slice(0,120),warn:document.getElementById('toast')?.innerText?.slice(0,120),loading:document.getElementById('loading')?.innerText?.slice(0,80),wide:document.documentElement.scrollWidth-innerWidth}))
 p.on('pageerror',e=>row.errors.push(e.message.slice(0,100)))
 p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(local))row.errors.push('non-local request')})
 await p.addInitScript(()=>{try{localStorage.setItem('orbitone.v1.volume','0')}catch{}})
 try{
  await p.goto(mode==='file'?testFile:local,{timeout:22000})
  row.audio=await p.evaluate(()=>!!(window.AudioContext||window.webkitAudioContext))
  if(!row.audio){
    await el('retryAudio').waitFor();row.fallback=await p.locator('h1').textContent();row.wide=(await status()).wide
    assert.match(row.fallback,/音频/);assert.ok(row.wide<=1)
    await p.screenshot({path:'qa/fallback-'+mode+'.png'})
    await Promise.all([p.waitForEvent('load'),click('retryAudio')]);await el('retryAudio').waitFor();row.retry=true
    console.log(JSON.stringify(row));await p.close();continue
  }
  await p.waitForFunction(()=>document.getElementById('loading')?.hidden&&document.getElementById('play')&&!document.getElementById('play').disabled)
  row.ready=await status();assert.equal(row.ready.title,'Solar Drift');assert.ok(row.ready.wide<=1)
  await el('volume').evaluate(x=>{x.value='0';x.dispatchEvent(new Event('input',{bubbles:true}))})
  const t=Number(await el('wave').getAttribute('aria-valuenow'))
  await click('play')
  await p.waitForFunction(t=>Number(document.getElementById('wave').getAttribute('aria-valuenow'))>t+.15,t)
  row.playing=true;await click('play')
  await click('ccw');await click('swingMode');await click('theme')
  await el('cycleValue').fill('5.8');await el('cycleValue').press('Enter')
  row.period=await el('cycleValue').inputValue()
  await p.waitForTimeout(510);await p.reload()
  await p.waitForFunction(()=>document.getElementById('loading')?.hidden&&document.getElementById('play')&&!document.getElementById('play').disabled)
  row.restored=await el('cycleValue').inputValue()==='5.8'&&await el('swingMode').getAttribute('aria-pressed')==='true'
  await click('export');await click('fmt-wav');await click('exp-part')
  const d=p.waitForEvent('download',{timeout:25000});await click('startExport')
  const dl=await d;const payload=await dl.createReadStream()
  let bytes=0;for await(const c of payload)bytes+=c.length
  row.bytes=bytes;assert.ok([48000,44100].some(rate=>bytes===44+rate*20*6))
  await click('doneResult')
  await el('files').setInputFiles(['qa/fixture.wav','qa/fixture.lrc'])
  await p.waitForFunction(()=>document.getElementById('title').textContent==='fixture'&&document.getElementById('loading').hidden)
  row.import=true
  await p.waitForTimeout(640)
  await p.reload()
  await p.waitForFunction(()=>document.getElementById('loading')?.hidden&&document.getElementById('play')&&!document.getElementById('play').disabled)
  row.persisted=await read('title')==='fixture'
  assert.ok(row.restored&&row.persisted)
  if(mode==='http'&&name==='chromium'){
    await click('produce')
    await el('savePrint').waitFor({timeout:150000})
    row.quartet=await el('stageMode').getAttribute('aria-pressed')==='true'&&
      (await read('modal')).includes('4 轨混音')
    assert.ok(row.quartet,'loopback must also load all four stem models')
  }
 }catch(e){row.error=e.message.slice(0,195);row.state=await status().catch(()=>null)}
 console.log(JSON.stringify(row))
 await p.close()
 }
 await b.close()
 }
}finally{
 server.close()
 await mkdir('qa',{recursive:true})
 await writeFile('qa/portable.json',JSON.stringify(checks,null,2))
}
assert.ok(checks.every(row=>!row.error&&!row.errors.length&&(row.audio||row.retry)))
assert.ok(checks.some(row=>row.playing&&row.bytes))
