// Full browser path from two local files to the downloaded master. The files
// are test tones with different out-of-selection guard bands. No music needed.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {browser} from './chrome.mjs'

process.env.PORT='0'
const remote=process.env.ORBITONE_PAGES_URL||process.env.ORBITONE_URL
const server=remote?null:(await import('../tools/preview-pages.mjs')).server
if(server&&!server.listening)await once(server,'listening')
const base=(remote||'http://127.0.0.1:'+server.address().port+'/Orbitone/').split('#')[0]
const dir='qa/duo/'+(process.env.DUO_SUITE||(!remote?'local':base.startsWith('file:')?'disk':'live'))
await mkdir(dir,{recursive:true})
const b=await browser()
const report={version:b.version(),checks:[],issues:[],exports:[]}
const check=(ok,name)=>{assert.ok(ok,name);console.log('PASS',name);report.checks.push(name)}
const sr=48000
function wave(name,total,start,end,hz,guard){
 const n=Math.round(sr*total),out=Buffer.alloc(44+2*n)
 out.write('RIFF');out.writeUInt32LE(out.length-8,4);out.write('WAVEfmt ',8);out.writeUInt32LE(16,16)
 out.writeUInt16LE(1,20);out.writeUInt16LE(1,22);out.writeUInt32LE(sr,24);out.writeUInt32LE(sr*2,28)
 out.writeUInt16LE(2,32);out.writeUInt16LE(16,34);out.write('data',36);out.writeUInt32LE(2*n,40)
 for(let k=0;k<n;k++){
   const t=k/sr,f=t>=start&&t<end?hz:guard
   out.writeInt16LE(Math.round(7900*Math.sin(2*Math.PI*t*f)),44+2*k)
 }
 return {name,mimeType:'audio/wav',buffer:out}
}
const one=wave('A-test.wav',1.3,.1,.8,800,2700)
const two=wave('B-test.wav',2.6,.4,1.9,1800,3100)

function analyze(file){
 const ff=spawnSync('ffmpeg',['-v','error','-xerror','-i',file,'-f','f32le','-acodec','pcm_f32le','-'],{maxBuffer:8*1024*1024})
 assert.equal(ff.status,0,ff.stderr?.toString())
 const samples=new Float32Array(ff.stdout.buffer,ff.stdout.byteOffset,ff.stdout.length/4)
 const level=(hz,time)=>{
   const start=Math.round(time*sr),count=sr/20
   return [0,1].map(channel=>{
     let x=0,y=0
     for(let i=0;i<count;i++){
       const angle=2*Math.PI*i*hz/sr,v=samples[(start+i)*2+channel]
       x+=v*Math.cos(angle);y+=v*Math.sin(angle)
     }
     return Math.hypot(x,y)*2/count
   })
 }
 const a0=level(800,.02),b0=level(1800,.02),a1=level(800,1.02),b1=level(1800,1.02)
 const a2=level(800,2.02),b2=level(1800,2.02)
 const guards=[.02,.35,.94,1.23,1.62,2.02].flatMap(t=>[...level(2700,t),...level(3100,t)])
 return {frames:samples.length/2,a0,b0,a1,b1,a2,b2,guard:Math.max(...guards)}
}

async function drag(page,locator,coords,touch){
 await locator.scrollIntoViewIfNeeded()
 const rect=await locator.boundingBox()
 const abs=([x,y])=>({x:rect.x+rect.width*x,y:rect.y+rect.height*y})
 let pos=abs(coords[0])
 const cdp=touch?await page.context().newCDPSession(page):null
 const send=(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]})
 if(touch)await send('touchStart',pos)
 else{await page.mouse.move(pos.x,pos.y);await page.mouse.down()}
 for(const target of coords.slice(1)){
   const next=abs(target)
   for(let j=1;j<=7;j++){
     const pt={x:pos.x+(next.x-pos.x)*j/7,y:pos.y+(next.y-pos.y)*j/7}
     if(touch)await send('touchMove',pt)
     else await page.mouse.move(pt.x,pt.y)
   }
   pos=next
 }
 if(touch){await send('touchEnd');await cdp.detach()}
 else await page.mouse.up()
}

async function verify(mobile){
 const name=mobile?'touch':'desktop'
 const p=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:940},
   isMobile:mobile,hasTouch:mobile,colorScheme:mobile?'light':'dark',
   reducedMotion:mobile?'reduce':'no-preference',acceptDownloads:true,offline:base.startsWith('file:')})
 p.setDefaultTimeout(remote?80000:19000)
 p.on('pageerror',e=>report.issues.push(e.message.slice(0,280)))
 p.on('request',r=>{
   if(!r.url().startsWith('http'))return
   if(r.method()!=='GET'||!r.url().startsWith(base)||r.url().includes('/models/')||r.url().includes('?'))
     report.issues.push('Unexpected request '+r.method()+' '+r.url().slice(0,124))
 })
 const el=id=>p.locator('#'+id)
 const tap=id=>mobile?el(id).tap():el(id).click()
 const press=id=>el(id).getAttribute('aria-pressed').then(x=>x==='true')
 const val=id=>el(id).inputValue()
 const set=async(id,v)=>{
   await el(id).focus();await el(id).fill(String(v));await el(id).press('Enter')
 }
 const gain=async(id,v)=>el(id).evaluate((e,n)=>{e.value=n;e.dispatchEvent(new Event('input',{bubbles:true}))},String(v))
 const spot=async k=>+(await el('duo'+k+'Wave').getAttribute('aria-valuenow'))
 const imported=async(k,file)=>{
   const [picker]=await Promise.all([p.waitForEvent('filechooser'),tap('duo'+k+'Import')])
   await picker.setFiles(file)
   await p.waitForFunction(([k,title])=>document.querySelector('#duo'+k+'Name')?.textContent===title&&document.querySelector('#duo'+k)?.getAttribute('aria-busy')==='false',[k,file.name.slice(0,-4)])
 }
 const ready=()=>el('duoPlay:enabled').waitFor()
 try{
   await p.goto(base+(mobile?'#duo':''),{waitUntil:'domcontentloaded'})
   if(!mobile){await el('duo:enabled').waitFor();await tap('duo')}
   await ready();await p.evaluate(()=>document.fonts.ready)
   check(await el('duoAName').textContent()==='Solar Drift'&&await el('duoBName').textContent()==='Still Harbor',name+' two different starter tracks')
   await p.screenshot({path:dir+'/'+name+'.png'})
   await tap('duoPlay')
   await p.waitForFunction(()=>Number(document.querySelector('#duoAWave').getAttribute('aria-valuenow'))>20.17)
   await tap('duoBPlay')
   await p.waitForFunction(()=>document.querySelector('#duoBPlay').getAttribute('aria-pressed')==='false')
   const oldA=await spot('A'),oldB=await spot('B')
   await p.waitForFunction(n=>Number(document.querySelector('#duoAWave').getAttribute('aria-valuenow'))>n+.21,oldA)
   check(Math.abs(await spot('B')-oldB)<.07,name+' pausing only B leaves A playing')
   await tap('duoBPlay')
   for(const k of ['alternate','counter','orbit','free']){
     await tap('duo-'+k);assert.equal(await press('duo-'+k),true)
   }
   await el('duoPath').selectOption('draw')
   await drag(p,el('duoRadar'),[[.18,.66],[.34,.27],[.7,.25],[.81,.65]],mobile)
   check((await el('duoCount').textContent()).includes('8 / 8'),name+' custom path records eight points')
   await tap('duoClear')
   check((await el('duoCount').textContent()).startsWith('0'),name+' first tap after drawing clears the route')
   await tap('duoUndo')
   await set('duoSeconds','3.5')
   await tap('duoPathB');await el('duoPath').selectOption('fly')
   await tap('duoReverse');await set('duoSeconds','6.2')
   await tap('duoPathA')
   check(await val('duoSeconds')==='3.5'&&await val('duoPath')==='draw'&&(await el('duoCount').textContent()).startsWith('8'),name+' independent paths, speed and undo')
   await tap('duo-orbit')
   await set('duoSeconds',2)
   await gain('duoSeparation',79)
   await tap('duoPlay')
   await drag(p,el('duoAWave'),[[.1,.5],[.34,.5]],mobile)
   const selected=await val('duoAStart')
   check(selected!=='00:20.00'&&selected!=='00:00.00'&&await val('duoBStart')==='00:12.00',name+' dragging A does not edit B')
   if(mobile){
     const [picker]=await Promise.all([p.waitForEvent('filechooser'),tap('duoAImport')])
     await picker.setFiles([one,two])
     await p.waitForFunction(()=>document.querySelector('#duoAName').textContent==='A-test'&&
       document.querySelector('#duoBName').textContent==='B-test'&&!document.querySelector('#duoExport').disabled)
     check(true,name+' one file picker accepts both songs')
   }else{
     await imported('A',one);await imported('B',two)
   }
   await set('duoAStart',.1);await set('duoAEnd',.8)
   await set('duoBStart',.4);await set('duoBEnd',1.9)
   await gain('duoAGain',70);await gain('duoBGain',90)
   await tap('duoAMute')
   check(await press('duoAMute')&&!await press('duoBMute')&&await val('duoBGain')==='90',name+' independent gain and mute')
   await tap('duoAMute')
   await tap('duoBLoop')
   check(await press('duoALoop')&&!await press('duoBLoop'),name+' loop only A')
   await tap('duoHome');await tap('duoPlay')
   await p.waitForFunction(()=>Number(document.querySelector('#duoBWave').getAttribute('aria-valuenow'))>=1.9)
   check(await spot('A')>=.1&&await spot('A')<.8&&await press('duoAPlay')&&!await press('duoBPlay'),name+' looping A continues after the longer B ends')
   await tap('duoPlay');await tap('duoHome')
   await tap('duoExport')
   await set('duoLength','120')
   await tap('duoSave');await tap('duoCancel')
   await el('duoSave:enabled').waitFor()
   check(await el('duoSaved').isHidden()&&await val('duoAEnd')==='00:00.80',name+' cancel render and keep selections')
   await set('duoLength','2.25')
   for(const format of mobile?['flac','wav']:['wav16','mp3']){
     await el('duoFormat').selectOption(format)
     const download=p.waitForEvent('download')
     await tap('duoSave')
     const file=dir+'/'+name+'.'+format
     await (await download).saveAs(file)
     const bytes=(await readFile(file)).length
     const q=analyze(file)
     report.exports.push({name,format,bytes,...q})
     check(Math.abs(q.frames-108000)<=(format==='mp3'?2304:0),name+' output duration within codec tolerance '+format)
     const {a0,b0,a1,b1,a2,b2,guard}=q
     check(a0[0]>2*a0[1]&&b0[1]>2*b0[0]&&a1[1]>2*a1[0]&&b1[0]>2*b1[1],
       name+' two distinct signals exchange ears in '+format)
     check(Math.max(...a2)>.02&&Math.max(...b2)<.002&&guard<.002,name+' selected clips only, with independent endpoints in '+format)
   }
   await tap('duoExport');await tap('dismiss')
   check(await el('title').innerText()==='Solar Drift'&&await val('boundA')==='00:20.00',name+' original project preserved')
   await p.reload({waitUntil:'domcontentloaded'});await el('duo:enabled').waitFor()
   if(!mobile){await tap('mixer');await tap('mixDuo')}
   await ready()
   check(await el('duoAName').innerText()==='A-test'&&await el('duoBName').innerText()==='B-test'&&
     await val('duoAEnd')==='00:00.80'&&await val('duoBStart')==='00:00.40'&&await val('duoAGain')==='70'&&
     !await press('duoBLoop')&&await val('duoSeconds')==='2'&&await val('duoSeparation')==='79',name+' two imports and independent settings survive reload')
   await tap('duo-free')
   check(await val('duoPath')==='draw'&&await val('duoSeconds')==='3.5'&&await el('duoKnots').locator('circle').count()===8,name+' custom sketch restored')
   await el('duoBPick').selectOption('solar')
   await p.waitForFunction(()=>document.querySelector('#duoBName')?.textContent==='Solar Drift')
   check(await el('duoAName').innerText()==='A-test',name+' replace from library without changing other track')
   await el('duoAFile').setInputFiles({name:'empty.wav',mimeType:'audio/wav',buffer:Buffer.alloc(0)})
   await el('notice.error').waitFor()
   check(await el('duoAName').innerText()==='A-test'&&await val('duoAEnd')==='00:00.80'&&
     await el('duoPlay').isEnabled(),name+' invalid replacement preserves the working mix')
   await tap('dismiss')
   await tap('play')
   await p.waitForFunction(()=>Number(document.querySelector('#wave').getAttribute('aria-valuenow'))>20.1)
   await tap('play')
   check(true,name+' main playback works after return')
 }catch(error){
   report.issues.push(String(error).slice(0,512))
   await p.screenshot({path:dir+'/'+name+'-error.png'}).catch(()=>{})
   throw error
 }finally{await p.close()}
}
try{
 if(!process.argv.includes('--desktop-only'))await verify(true)
 if(!process.argv.includes('--mobile-only'))await verify(false)
 check(report.issues.length===0,'no external runtime, upload, AI model or page error')
}finally{
 await writeFile(dir+'/checks.json',JSON.stringify(report,null,2)+'\n')
 await b.close();server?.close()
}
