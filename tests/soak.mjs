// Real-time, muted, offline AudioWorklet run on the built-in 20 s loop.
// Count graph frames, silent runs and missing quanta. Never record the user's output.
import {browser} from './chrome.mjs'
import {pathToFileURL} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const duration=Number(process.argv[2]||1800)
assert.ok(Number.isFinite(duration)&&duration>=2&&duration<=7200)
const b=await browser()
const interactive=process.argv.includes('--interact')
const multitrack=process.argv.includes('--stage')
const actions=multitrack?[
 ['mixer','select3','trackReverse','stageDone'],['theme'],['original'],['effect'],
 ['swingMode'],['crossMode'],['stageMode'],['mixer','silence1','stageDone'],
 ['viewSwitch'],['ccw'],['mixer','silence1','select0','stageDone'],
 ['orbitMode'],['stageMode'],['viewSwitch'],['cw'],['theme']
]:[['theme'],['viewSwitch'],['swingMode'],['ccw'],['crossMode'],['original'],['effect'],
  ['orbitMode'],['viewSwitch'],['mastering','matchLevel','toneClose'],['cw'],['theme']]
const p=await b.newPage({offline:true,...(interactive
  ? {viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2}
  : {viewport:{width:1280,height:800},reducedMotion:'reduce'})})
const errors=[]
p.on('pageerror',e=>errors.push(e.message))
const observer=`
class Probe extends AudioWorkletProcessor{
  constructor(){
    super()
    this.start=this.expected=-1
    this.blocks=this.gaps=this.frames=this.zero=this.longest=this.nans=this.peak=0
    this.next=sampleRate
  }
  process(inputs){
    const channels=inputs[0],l=channels[0],r=channels[1]
    if(!l||!r)return true
    if(this.start<0){if(!l.some(x=>x!==0)&&!r.some(x=>x!==0))return true;this.start=currentFrame}
    if(this.expected!==-1&&this.expected!==currentFrame)this.gaps++
    this.expected=currentFrame+l.length
    this.frames+=l.length;this.blocks++
    for(let i=0;i<l.length;i++){
      const a=Math.max(Math.abs(l[i]),Math.abs(r[i]))
      if(!Number.isFinite(a))this.nans++
      else if(a>this.peak)this.peak=a
      if(a===0){this.zero++;if(this.zero>this.longest)this.longest=this.zero}
      else this.zero=0
    }
    if(this.frames>=this.next){
      this.next+=sampleRate
      const {frames,blocks,gaps,longest,nans,peak}=this
      this.port.postMessage({sampleRate,frames,blocks,gaps,longest,nans,peak,seconds:frames/sampleRate})
    }
    return true
  }
}
registerProcessor('orbitone-probe',Probe)`
try{
 await p.addInitScript(()=>{
   const Original=window.AudioWorkletNode
   window.AudioWorkletNode=class extends Original{
     constructor(ctx,name,options){
       super(ctx,name,options)
       if(name==='orbitone')window.orbitSource=this
     }
   }
 })
 await p.goto(process.env.ORBITONE_URL||pathToFileURL('dist/Orbitone/index.html').href)
 await p.waitForFunction(()=>document.querySelector('#loading').hidden)
 if(multitrack){
   await p.click('#mixer')
   await p.click('#splitFour')
   await p.locator('#stageDone').waitFor({timeout:150000})
   await p.click('#stageDone')
   assert.equal(await p.locator('#stemName').textContent(),'4 条音轨')
 }
 await p.evaluate(async code=>{
   const node=window.orbitSource,ctx=node.context
   await ctx.audioWorklet.addModule('data:text/javascript;charset=utf-8,'+encodeURIComponent(code))
   const probe=window.probe=new AudioWorkletNode(ctx,'orbitone-probe',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]})
   probe.port.onmessage=e=>window.report=e.data
   node.connect(probe);probe.connect(ctx.destination)
 },observer)
 const initial=await p.evaluate(()=>{const ctx=window.orbitSource.context;return (ctx.playbackStats||ctx.playoutStats)?.toJSON?.()??null})
 const start=Date.now()
 await p.click('#play')
 const checkpoints=[]
 await p.waitForFunction(()=>window.report?.seconds>=1,null,{timeout:30000})
 const first=await p.evaluate(()=>{const ctx=window.orbitSource.context;return (ctx.playbackStats||ctx.playoutStats)?.toJSON?.()??null})
 console.log('Startup playback statistics',JSON.stringify({initial,first}))
 const interval=interactive?Math.min(60,Math.max(1,Math.floor(duration/actions.length))):60
 for(let t=Math.min(interval,duration);;t=Math.min(t+interval,duration)){
   await p.waitForFunction(sec=>window.report?.seconds>=sec,t,{timeout:85000,polling:250})
   const sample=await p.evaluate(()=>{
     const ctx=window.orbitSource.context,stats=ctx.playbackStats||ctx.playoutStats
     return {...window.report,ctx:ctx.state,playout:stats?.toJSON?.()??null}
   })
   const next=interactive&&t<duration?actions[checkpoints.length%actions.length]:[]
   checkpoints.push({...sample,next,wallSeconds:(Date.now()-start)/1000})
   console.log(JSON.stringify(checkpoints.at(-1)))
   if(multitrack)await writeFile('qa/soak-stage-progress.json',JSON.stringify(checkpoints.at(-1)))
   if(t===duration)break
   for(const id of next)await p.tap('#'+id,{timeout:4000})
 }
 await p.click('#play');await mkdir('qa',{recursive:true})
 await writeFile('qa/soak-'+duration+(multitrack?'-stage':'')+(interactive?'-interactive':'')+'.json',JSON.stringify({browser:b.version(),duration,initial,first,checkpoints,errors},null,2))
 const last=checkpoints.at(-1)
 assert.deepEqual(errors,[])
 assert.equal(last.gaps,0)
 assert.equal(last.nans,0)
 assert.ok(last.longest<last.sampleRate*.05,'unexpected silence >50 ms')
 assert.ok(last.peak>0&&last.peak<=1)
}finally{await b.close()}
