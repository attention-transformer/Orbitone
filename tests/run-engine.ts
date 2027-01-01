import {Engine} from '../src/engine'
import {defaults} from '../src/model'
import {arrange} from '../src/stage'
import {runModel,renderFile} from '../src/jobs'
async function test(model:string, seconds:number){
  const engine=new Engine()
  const blob=await fetch((window as any).song).then(r=>r.blob())
  const {main:pcm,analysis:{stats,regions}}=await engine.analyze(await engine.decode(blob))
  console.log('analysis',JSON.stringify({stats,regions,renderer:engine.renderer}))
  const at=(window as any).calibration?0:12
  const short=pcm.map(c=>c.slice(at*engine.rate,(at+seconds)*engine.rate)) as typeof pcm
  const music={main:short,kind:'original' as const,rate:engine.rate}
  const settings={...defaults(seconds),bypass:false}
  engine.load(music,settings,stats)
  await engine.play()
  await new Promise(r=>setTimeout(r,400))
  console.log('Time',engine.time,engine.now.peakL,engine.now.peakR)
  engine.pause()
  const report=(v:number,s:string)=>{ if(s!=='渲染音频')console.log(v.toFixed(1),s)}
  const ctrl=new AbortController()
  if(model){
   const start=performance.now()
   if(model==='duet-dry'){
     const main=await runModel('spleeter',short,engine.rate,ctrl.signal,report)
     const plain={...settings,spatial:false,enhance:false}
     const out=await renderFile({...music,main},plain,stats,'wav',0,seconds,'mix',ctrl.signal,report,1,false,false)
     await (window as any).saveResult(model,out.blob)
     return
   }
   if(model.startsWith('quartet')){
     const parts=await runModel('quartet',short,engine.rate,ctrl.signal,report,!model.endsWith('-cpu'))
     const stage={source:'quartet' as const,parts,names:['人声','鼓组','贝斯','其他乐器'],from:0,to:short[0].length}
     const ms=Math.round(performance.now()-start)
     const rms=parts.map(c=>Math.sqrt(c[0].reduce((n,x)=>n+x*x,0)/c[0].length))
     console.log(model,'ms',ms,'input seconds',seconds,'rms',rms.join('/'))
     const scene={...settings,mode:'stage' as const,stage:arrange('cinema',4,true,false)}
     const flat={...scene,spatial:false,enhance:false}
     for(const [tag,source] of [['dry',music],['sum',{...music,stage}]] as const){
       const res=await renderFile(source,flat,stats,'wav',0,seconds,'mix',ctrl.signal,report,1,false,false)
       await (window as any).saveResult(model+'-'+tag,res.blob)
     }
     for(const id of [0,1,2,3,'mix'] as const){
       const res=await renderFile({...music,stage},scene,stats,'wav',0,seconds,id,ctrl.signal,report)
       await (window as any).saveResult(model+'-'+id,res.blob)
     }
     return
   }
   const output=await runModel(model.replace('-cpu','') as 'spleeter'|'apollo',short,engine.rate,ctrl.signal,report,!model.endsWith('-cpu'))
   const power=output.map(c=>Math.sqrt(c.reduce((n,x)=>n+x*x,0)/c.length))
   console.log(model,'ms',Math.round(performance.now()-start),'input seconds',seconds,'rms',power.join('/'))
   await (window as any).saveResult(model,(await renderFile({...music,main:output},settings,stats,'wav',0,seconds,'mix',ctrl.signal,report)).blob)
  }else{
   for(const fmt of ['wav','mp3','flac','wav16'] as const){
    const f=await renderFile(music,settings,stats,fmt,0,seconds,'mix',ctrl.signal,report)
    console.log(fmt,f.blob.size,f.peak)
    await (window as any).saveResult(fmt,f.blob)
   }
  }
}
;(window as any).run=test
