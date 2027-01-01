// Repeatable offline profiling on synthetic fixtures and the two included originals.
// node tests/performance.mjs <drag|frames|library|lyrics|long|ai> [rounds]
// The JSON keeps measurements separate. Event Timing below 16 ms is censored by the browser.
import {browser} from './chrome.mjs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const task=process.argv[2]||'drag'
const runs=Number(process.argv[3]||1)
assert.ok(Number.isInteger(runs)&&runs>0&&runs<=50)
if(!existsSync('qa/tiny.wav'))await import('./fixtures.mjs')
if(task==='long'&&!existsSync('qa/long.mp3'))throw Error('Run node tests/long.mjs --fixture first')
const records=[]
const record=row=>{records.push(row);console.log(task,records.length)}
const url=process.env.ORBITONE_URL||pathToFileURL(resolve('dist/Orbitone/index.html')).href, errors=[]
const b=await browser({args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--mute-audio','--enable-precise-memory-info']})
const open=async(opts={})=>{
 const p=await b.newPage({viewport:{width:1440,height:900},offline:true,acceptDownloads:true,...opts})
 p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));p.on('request',req=>{if(req.url().startsWith('http'))errors.push(req.url().slice(0,120))})
 const c=await p.context().newCDPSession(p);await c.send('Performance.enable');p.c=c
 const st=performance.now()
 await p.goto(url,{waitUntil:'domcontentloaded'})
 await p.waitForFunction(()=>document.querySelector('#loading')?.hidden&&!document.querySelector('#play')?.disabled)
 p.ready=+(performance.now()-st).toFixed(1)
 return p
}
async function cd(p){const raw=await p.c.send('Performance.getMetrics');const picked=['LayoutCount','RecalcStyleCount','LayoutDuration','RecalcStyleDuration','TaskDuration','ScriptDuration','Nodes','JSEventListeners'];return Object.fromEntries(raw.metrics.filter(x=>picked.includes(x.name)).map(x=>[x.name,x.value]))}
function diff(s,t){return Object.fromEntries(Object.keys(s).map(k=>[k,+((t[k]-s[k])*(k.endsWith('Duration')?1000:1)).toFixed(2)]))}
async function heap(p){let u=await p.c.send('Runtime.getHeapUsage');return Object.fromEntries(Object.keys(u).map(k=>[k,+(u[k]/1048576).toFixed(2)]))}
import {ready,importLong,perfinit,mark,start,click,press,range,saveClip} from './workflow.mjs'
const watchWebAudio=async p=>{const contexts=[];p.c.on('WebAudio.contextCreated',x=>contexts.push(x.context))
 await p.c.send('WebAudio.enable');await p.waitForTimeout(50);return contexts}
const readAudio=async(p,arr)=>{let r=arr.find(x=>x.contextType==='realtime');return r?p.c.send('WebAudio.getRealtimeData',{contextId:r.contextId}).catch(e=>String(e).slice(0,120)):undefined}


async function drag(){
  for(const rate of [1,4]){
  const p=await open({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3})
  const ctx=await watchWebAudio(p);await p.c.send('Emulation.setCPUThrottlingRate',{rate})
  await p.tap('#play');await p.waitForTimeout(400)
  let out={rate,audioBefore:await readAudio(p,ctx)}
  const act=async(name,what)=>{
   const base=await cd(p)
   await p.evaluate(()=>{
    let log=window.epoch={frames:[],changes:0,attrs:0,input:[],ws:0,start:performance.now(),longs:[]}
    let last=null;window.ticks=()=>{const t=performance.now();if(last)log.frames.push(+(t-last).toFixed(2));last=t;window.rid=requestAnimationFrame(window.ticks)};window.ticks()
    window.mobs=new MutationObserver(list=>{for(const x of list){if(x.target.id==='wave'&&x.attributeName==='aria-valuenow')log.ws++; if(x.type==='attributes')log.attrs++;else log.changes+=x.addedNodes.length+x.removedNodes.length}})
    window.mobs.observe(document.body,{subtree:true,childList:true,attributes:true})
    window.pp=new PerformanceObserver(q=>log.longs.push(...q.getEntries().map(t=>Math.round(t.duration))))
    window.pp.observe({type:'longtask'})
    window.inspect=ev=>{log.input.push([ev.type,Math.round(performance.now()-ev.timeStamp)])}
    for(let k of ['pointermove','input'])window.addEventListener(k,window.inspect,true)
   })
   await what();await p.waitForTimeout(100)
   const results=await p.evaluate(()=>{
   let a=window.epoch
   window.mobs.disconnect();window.pp.disconnect();cancelAnimationFrame(window.rid)
   for(let k of ['pointermove','input'])window.removeEventListener(k,window.inspect,true)
   let frames=a.frames.sort((x,y)=>x-y),p=r=>frames[Math.floor(r*frames.length)]
   let q=id=>document.getElementById(id)
   return {dt:Math.round(performance.now()-a.start),nn:frames.length,median:p(.5),p95:p(.95),max:frames.at(-1),over16:frames.filter(d=>d>16.8).length,over25:frames.filter(d=>d>25).length,longs:a.longs,ws:a.ws,attr:a.attrs,child:a.changes,pointer:a.input.filter(x=>x[0]==='pointermove').length,inputs:a.input.filter(x=>x[0]==='input').length,late:Math.max(0,...a.input.map(x=>x[1])),actual:[q('boundA').value,q('boundB').value,q('cycleValue').value,q('play').getAttribute('aria-label')]}
   })
   out[name]={...results,cd:diff(base,await cd(p))}
  }
  await act('playing',()=>p.waitForTimeout(1900))
  const drag=async(id,f)=>{
   const box=await p.locator('#'+id).boundingBox()
   const touch=(type,x)=>p.c.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x:box.x+box.width*x,y:box.y+box.height*.4,id:5}]})
   await touch('touchStart',f(0))
   for(let j=1;j<=90;j++){await touch('touchMove',f(j));await p.waitForTimeout(5)}
   await touch('touchEnd')
  }
  await act('wave',()=>drag('wave',i=>.08+.8*i/90))
  await p.locator('#r-period').scrollIntoViewIfNeeded();await p.waitForTimeout(200)
  await act('speed',()=>drag('r-period',i=>.2+.6*i/90))
  out.audioAfter=await readAudio(p,ctx)
  assert.ok(out.wave.pointer>55&&out.speed.inputs>50,'insufficient touch inputs')
  record(out);await p.close()
  }
}

async function library(){
  const raw=await readFile('qa/tiny.wav')
  for(let i=0;i<runs;i++){
  const p=await open();p.setDefaultTimeout(60000)
  let shots=[]
  await p.evaluate(()=>{
    const events=window.metrics={events:[],longs:[],frames:[],layout:[],paint:[],lcp:[],first:[],inputs:[]}
    document.addEventListener('input',e=>{let k=e.target.id,ts=performance.now(),label=e.target.value;const r={ts,k,label,dispatch:0,raf:0};events.inputs.push(r);queueMicrotask(()=>r.dispatch=+(performance.now()-ts).toFixed(2));requestAnimationFrame(()=>r.raf=+(performance.now()-ts).toFixed(2))},true)
    for(const type of ['event','longtask','layout-shift','paint','largest-contentful-paint','first-input']){
     new PerformanceObserver(l=>{for(const t of l.getEntries()){
     switch(type){
     case 'event':if(t.interactionId)events.events.push([t.startTime,t.name,t.duration,t.target?.id,t.interactionId]);break
     case 'longtask':events.longs.push([t.startTime,t.duration]);break
     case 'layout-shift':events.layout.push([t.startTime,t.value,t.hadRecentInput]);break
     case 'paint':events.paint.push([t.name,t.startTime]);break
     case 'largest-contentful-paint':events.lcp.push([t.startTime,t.element?.id]);break
     case 'first-input':events.first.push([t.startTime,t.duration]);break
     }}
     }).observe({type,buffered:true,durationThreshold:16})
    }
  })
  await p.waitForTimeout(60)
  const perf=async(label,op)=>{
   const start=await p.evaluate(()=>performance.now());await op();await p.waitForTimeout(110);let end=await p.evaluate(()=>performance.now());shots.push([label,start,end])
  }
  const data=async()=>p.evaluate(()=>window.metrics)
  await perf('play',()=>p.click('#play'))
  await perf('expand',()=>p.click('#expand'))
  await perf('contract',()=>p.click('#expand'))
  await perf('pause',()=>p.click('#play'))
  const files=Array.from({length:1000},(_,n)=>({name:'UserLab_'+String(n).padStart(4,'0')+'.wav',mimeType:'audio/wav',buffer:raw}))
  await p.setInputFiles('#files',files);await ready(p,'userlab');await p.waitForFunction(()=>!document.querySelector('#import').disabled)
  await p.waitForTimeout(230)
  await perf('open',()=>p.click('#navLibrary'))
  await p.waitForFunction(()=>document.querySelector('#count').textContent.includes('1002'))
  const rendered=await p.locator('.song-row').count()
  assert.ok(rendered<60,'mounted too many rows')
  await p.click('#search')
  for(let ch of ['u','s','e','r','l','a','b'])await perf('key'+ch,()=>p.keyboard.press(ch))
  await perf('star',()=>p.click('#like-0'))
  await p.waitForTimeout(150)
  const r=await data()
  const focus=()=>p.evaluate(()=>document.activeElement.id)
  assert(await focus()==='like-0','favorite lost focus')
  if(i===0){
   await p.keyboard.press('End');await p.waitForTimeout(100)
   assert(await focus()==='like-999','End')
   await p.keyboard.press('PageUp');assert(await focus()!=='like-999','PgUp')
   await p.keyboard.press('Home');assert(await focus()==='like-0','Home')
   for(let j=0;j<20;j++) {await p.keyboard.press('Enter');assert(await focus()==='like-0','keyboard favorite')}
   await p.keyboard.press('Escape')
   assert(await focus()==='navLibrary','close focus')
  }
  const unpack=shots.map(([k,a,b])=>[k,...['events','longs','inputs'].map(x=>
   r[x].filter(t=>(t[0]||t.ts)>=a&&(t[0]||t.ts)<b).map(z=>x==='events'?[z[1],z[2]]:x==='longs'?z[1]:[z.label,z.raf]))])
  const shifts=r.layout.filter(x=>!x[2]).map(x=>x[1])
  record({i,rendered,v:b.version(),ready:p.ready,paint:r.paint,lcp:r.lcp,untriggeredShifts:shifts,events:unpack,overflow:await p.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth))})
  await p.close()
  }
}

async function lyrics(){
  const p=await open();
  for(let n of [100,1000,5000]){
  const buffer=Buffer.from(Array.from({length:n},(_,i)=>{return '['+String(Math.floor(i/60)).padStart(2,'0')+':'+String(i%60).padStart(2,'0')+'.00] QA '+String(i).padStart(4,'0')+' 测试员 这是用于界面换行和时间定位的非音乐测试文本 仅第 '+n+' 组'}).join('\n'))
  await p.setInputFiles('#lrcFile',{name:'Solar Drift.lrc',mimeType:'text/plain',buffer})
  await p.waitForFunction(n=>document.getElementById('lyricLine')?.textContent.includes('第 '+n+' 组'),n)
  const measure=await p.evaluate(async n=>{
  const q=id=>document.getElementById(id),rows=[]
  for(let i=0;i<3;i++){
  await new Promise(requestAnimationFrame)
  let st=performance.now();q('lyrics').click();let script=performance.now()-st
  let list=document.querySelector('.lyric-list')
  let h=list.scrollHeight
  let layout=performance.now()-st
  await new Promise(requestAnimationFrame)
  let t=performance.now()-st
  rows.push({script:+script.toFixed(2),layout:+layout.toFixed(2),next:+t.toFixed(2),height:h,nodes:list.querySelectorAll('*').length,displayH:list.clientHeight,horiz:list.scrollWidth-list.clientWidth});q('dismiss').click()}
  return rows},n)
  assert.ok(measure.every(x=>x.nodes<200&&x.horiz===0))
  record({n,measure,bytes:buffer.length})
  }
  await p.close()
}

async function frames(){
  for(const opts of [{},{isMobile:true,hasTouch:true,viewport:{width:390,height:844},deviceScaleFactor:3},{viewport:{width:1920,height:1080},deviceScaleFactor:1.5},{reducedMotion:'reduce',colorScheme:'light'}]){
  const p=await open(opts)
  await p.waitForTimeout(200)
  let report={opts,ready:p.ready}
  for(const mode of ['idle','play','adjust','spectrum','zoom','drawer']){
  if(mode==='play')await p.click('#play')
  if(mode==='spectrum')await p.click('#viewSwitch')
  if(mode==='zoom')await p.click('#zoomWave')
  if(mode==='drawer')await p.click('#mastering')
  await p.waitForTimeout(250)
  let base=await cd(p)
  let r=await p.evaluate(async mode=>{
  let ar=[],ws=0,attr=0,changed=0,ops=[],longs=[],slider=document.querySelector('input[data-setting=strength]'),start=performance.now(),last=start
  const obs=new MutationObserver(list=>{for(const x of list){if(x.target.id==='wave'&&x.attributeName==='aria-valuenow')ws++; if(x.type==='attributes')attr++;else changed+=x.addedNodes.length+x.removedNodes.length}})
  obs.observe(document.body,{subtree:true,childList:true,attributes:true})
  const prof=new PerformanceObserver(l=>longs.push(...l.getEntries().map(e=>e.duration)));prof.observe({type:'longtask'})
  await new Promise(done=>requestAnimationFrame(function frame(t){
     if(last!==start)ar.push(t-last);last=t
     if(mode==='adjust'){const ts=performance.now();slider.value=String(30+Math.round(25*Math.sin(ar.length*.15)));slider.dispatchEvent(new Event('input',{bubbles:true}));ops.push(performance.now()-ts)}
     if(t-start>2200){done()}else requestAnimationFrame(frame)
  }))
  obs.disconnect();prof.disconnect()
  let q=(x,r)=>Math.round(10*(x.sort((x,y)=>x-y)[Math.min(x.length-1,Math.floor(x.length*r))]||0))/10
  return {n:ar.length,p50:q(ar,.5),p95:q(ar,.95),max:q(ar,1),over25:ar.filter(a=>a>25).length,over50:ar.filter(a=>a>50).length,attr,changed,ws,longs,op95:q(ops,.95),sec:+((performance.now()-start)/1000).toFixed(2)}
  },mode)
  report[mode]={...r,cd:diff(base,await cd(p))}
  }
  record(report);await p.close()
  }
}

async function long(){
  for(let i=0;i<runs;i++){
  const p=await open();p.setDefaultTimeout(25000);const contexts=await watchWebAudio(p)
  const measure={trial:i,ready:p.ready,nav:await p.evaluate(()=>{let n=performance.getEntriesByType('navigation')[0];return [n.responseEnd,n.domInteractive,n.domContentLoadedEventEnd,n.loadEventEnd].map(Math.round)})}
  await p.waitForTimeout(200);await perfinit(p)
  measure.bootBacking=(await heap(p)).backingStorageSize
  await mark(p,'import')
  const imp=await start(p);await importLong(p)
  measure.import=+((await start(p))-imp).toFixed(1)
  await mark(p,'ready')
  measure.heap=await heap(p)
  await p.waitForTimeout(120)
  await click(p,'play');await p.waitForTimeout(300)
  measure.audio=await readAudio(p,contexts)
  await click(p,'play');await click(p,'chorus');measure.a=await p.inputValue('#boundA')
  await range(p,'01:00','01:20')
  await p.waitForTimeout(140)
  await mark(p,'export20')
  measure.ex20=await saveClip(p,'part','wav')
  await mark(p,'range1');await press(p,'boundB','01:01')
  await mark(p,'export1');measure.ex1=await saveClip(p,'part','wav')
  await mark(p,'export0.1');await press(p,'boundB','01:00.10');measure.ex01=await saveClip(p,'part','wav')
  if(i<3){
   await mark(p,'full');await press(p,'boundB','01:20');measure.full=await saveClip(p,'full',i===2?'flac':'wav')
  }
  await mark(p,'end')
  measure.series=await p.evaluate(()=>window.runProfile);measure.endHeap=await heap(p)
  let x=performance.now();await p.reload({waitUntil:'domcontentloaded'});await ready(p);measure.reload=+(performance.now()-x).toFixed(1)
  record(measure)
  await p.close()
  }
}

async function ai(){
  for(const gpu of [process.env.ORBITONE_CPU!=='1']){
   const p=await open();p.setDefaultTimeout(260000)
   await p.setInputFiles('#files','qa/fixture.wav');await p.waitForFunction(()=>document.getElementById('loading').hidden&&document.getElementById('title').textContent==='fixture')
   await p.waitForTimeout(200)
   const active=await watchWebAudio(p);await perfinit(p)
   let trial={gpu,gpuAvailable:await p.evaluate(()=>!!navigator.gpu),isolated:await p.evaluate(()=>window.crossOriginIsolated),before:await heap(p)}
   await click(p,'mastering');await click(p,'restoreAI');await click(p,'chooseShort')
   await p.locator('#gpu').setChecked(gpu)
   await mark(p,'applyRestore')
   let st=performance.now()
   await click(p,'applyRestore')
   await p.waitForFunction(()=>document.getElementById('dock').hidden)
   trial.apolloMs=Math.round(performance.now()-st);trial.restore=await p.innerText('#profile');await mark(p,'restoreDone')
   trial.restoredHeap=await heap(p)
   await p.waitForTimeout(250)
   await click(p,'play')
   await click(p,'mixer');await click(p,'splitAI');await p.locator('#splitGpu').setChecked(gpu)
   await mark(p,'split')
   st=performance.now();await click(p,'doSplit');await click(p,'hideWork')
   await p.waitForTimeout(65);await click(p,'swingMode');await click(p,'original')
   await p.waitForFunction(()=>document.getElementById('dock').hidden)
   trial.splitMs=Math.round(performance.now()-st);await mark(p,'splitDone')
   trial.final=await p.evaluate(()=>({c:document.getElementById('crossMode').getAttribute('aria-pressed'),s:document.getElementById('swingMode').getAttribute('aria-pressed'),mix:document.getElementById('stemName').textContent}))
   assert.equal(trial.restore,'已修复');assert.equal(trial.final.s,'true');assert.equal(trial.final.mix,'人声与伴奏')
   assert.equal(await p.getAttribute('#original','aria-pressed'),'true')
   trial.last=await heap(p);trial.audio=await readAudio(p,active)
   trial.series=await p.evaluate(()=>window.runProfile)
   record(trial);await p.close()
  }
}

try{
 const tasks={drag,frames,library,lyrics,long,ai}
 assert.ok(Object.hasOwn(tasks,task),'Unknown test '+task)
 const rounds=task==='library'||task==='long'?1:runs
 for(let i=0;i<rounds;i++)await tasks[task]()
 assert.deepEqual(errors,[])
}finally{
 await mkdir('qa',{recursive:true})
 await writeFile('qa/perf-'+task+'.json',JSON.stringify({browser:b.version(),errors,records},null,2))
 await b.close()
}
