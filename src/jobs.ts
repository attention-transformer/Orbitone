import { type AudioData, type Mix, type Stats, type Stereo, buffers, exportWindow, refillWindow } from './model'
import {offsets} from './stage'
import {sides,type DuoPlan,type Pair} from './duo'
import {prepareAudio} from './prepare'
import {makeWorker} from './engine'
import {readLocal} from './packed'
import {site} from './site'
import type {Format,Output} from './export-worker'

export type Report=(percent:number,stage:string)=>void
type Model='spleeter'|'apollo'|'quartet'

interface Prepared {weights:Record<string,Uint8Array>;pcm?:Stereo}
async function convert(pcm:Stereo,from:number,to:number,length=Math.round(pcm[0].length*to/from)):Promise<Stereo>{
  if(from===to)return [pcm[0].slice(0,length),pcm[1].slice(0,length)]
  const ctx=new OfflineAudioContext(2,Math.max(1,length),to)
  const buffer=ctx.createBuffer(2,pcm[0].length,from)
  buffer.getChannelData(0).set(pcm[0]);buffer.getChannelData(1).set(pcm[1])
  const node=ctx.createBufferSource()
  node.buffer=buffer;node.connect(ctx.destination);node.start()
  const audio=await ctx.startRendering()
  return [audio.getChannelData(0),audio.getChannelData(1)]
}
function work<T>(code:string,data:object,transfer:Transferable[],signal:AbortSignal,progress:Report):Promise<T>{
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return}
    const worker=makeWorker(code)
    const stop=()=>{signal.removeEventListener('abort',abort);worker.terminate()}
    const abort=()=>{stop();reject(signal.reason)}
    signal.addEventListener('abort',abort,{once:true})
    worker.onmessage=({data:m})=>{
      if(m.error){stop();reject(Object.assign(Error(m.error),{retry:m.retry}))}
      else if(m.audio||m.blob||m.frames){stop();resolve(m)}
      else if(m.stage)progress(m.value,m.stage)
      else progress(m.progress,'渲染音频')
    }
    worker.onerror=e=>{stop();reject(Error(e.message||(site?'任务未能完成，请检查网络或先处理较短的选段。':'音频任务中断，可能可用内存不足。')))}
    try{worker.postMessage(data,transfer)}catch(e){stop();reject(e)}
  })
}
export function inspectPrint(pcm:Stereo,rate:number,signal:AbortSignal){
  return work<{frames:number;max:number;level:number;over:number;lufs?:number}>(ORBIT_ANALYZER,{pcm,rate,checkPrint:true},
    [...new Set(pcm.map(c=>c.buffer as ArrayBuffer))],signal,()=>{})
}
export function runModel(kind:'quartet',pcm:Stereo,sr:number,signal:AbortSignal,report:Report,gpu?:boolean):Promise<Stereo[]>
export function runModel(kind:'spleeter'|'apollo',pcm:Stereo,sr:number,signal:AbortSignal,report:Report,gpu?:boolean):Promise<Stereo>
export function runModel(kind:Model,pcm:Stereo,sr:number,signal:AbortSignal,report:Report,gpu:boolean,prepared:Prepared|undefined):Promise<Stereo|Stereo[]>
export async function runModel(kind:Model,pcm:Stereo,sr:number,signal:AbortSignal,report:Report,gpu=true,prepared?:Prepared):Promise<Stereo|Stereo[]>{
  signal.throwIfAborted()
  report(0,site?'准备音频模型':'准备本地模型')
  const names=kind==='quartet'?['runtime','stem-vocals','stem-drums','stem-bass','stem-other']:kind==='spleeter'?['runtime','vocals','accompaniment']:['runtime','apollo']
  const weights:Record<string,Uint8Array>=prepared?.weights??{}
  const total=names.reduce((n,key)=>n+(site?.models[key].bytes??0),0)
  const setup=site?22:1
  let loaded=0
  for(const [i,name] of names.entries()){
    const bytes=site?.models[name].bytes||0
    const status=(fraction:number)=>{
      if(!site){report((i+fraction)/names.length,'准备模型 '+Math.floor(100*(i+fraction)/names.length)+'%');return}
      const done=loaded+fraction*bytes
      report(setup*done/total,'加载模型 '+Math.round(done/1e6)+' / '+Math.ceil(total/1e6)+' MB')
    }
    if(site)status(0)
    weights[name]??=await readLocal(name,signal,status)
    loaded+=bytes
  }
  signal.throwIfAborted()
  report(setup,'准备音频')
  const audio=prepared?.pcm??await convert(pcm,sr,44100)
  const transfer=[...Object.values(weights),...audio].map(x=>x.buffer as ArrayBuffer)
  let result:{audio:Stereo|Stereo[]}
  try{
    result=await work<{audio:Stereo|Stereo[]}>(ORBIT_AI,{kind,weights,pcm:audio,gpu},transfer,signal,
      site?(p,stage)=>report(setup+(98-setup)*p/100,stage):report)
  }catch(e){
    const message=String(e)
    if(!gpu||signal.aborted||/out of memory|memory allocation|allocated|内存|损坏|输出异常/i.test(message)||
      !/webgpu|gpu(backend|device|adapter|validation)|gpu device|device lost|no available backend|execution provider/i.test(message))throw e
    const cpu:Report=(percent,stage)=>report(percent,'显卡不兼容，已切换 CPU · '+stage)
    return runModel(kind,pcm,sr,signal,cpu,false,(e as {retry?:Prepared}).retry)
  }
  report(98,'对齐采样点')
  if(kind==='quartet'){
    const split=result.audio as Stereo[]
    for(let i=0;i<split.length;i++){
      signal.throwIfAborted()
      split[i]=await convert(split[i],44100,sr,pcm[0].length)
    }
    signal.throwIfAborted()
    return split
  }
  const out=await convert(result.audio as Stereo,44100,sr,pcm[0].length)
  signal.throwIfAborted()
  return out
}
const renderer=(format:Format)=>format==='flac'?(site?ORBIT_FLAC:ORBIT_FLAC+'\n;\n'+ORBIT_RENDER):ORBIT_RENDER

// Loop the selected source frames inside the worker, never allocate a tiled
// copy. A 15-second export must not transfer both 30-minute originals.
export async function renderDuo(input:Pair<Stereo>,settings:DuoPlan,rate:number,duration:number,format:Format,signal:AbortSignal,report:Report){
  const plan=structuredClone(settings),frames=Math.round(duration*rate)
  const sources:Pair<Stereo>=[input[0],input[1]]
  const transfer:Transferable[]=[]
  for(const i of sides){
    signal.throwIfAborted()
    const p=plan.tracks[i],start=Math.round(p.start*rate)
    const end=Math.min(start+frames,Math.round(p.end*rate))
    const [l,r]=input[i],left=l.subarray(start,end)
    const main:Stereo=[left,l===r?left:r.subarray(start,end)]
    const data=await prepareAudio({kind:'original',main,rate},signal)
    sources[i]=data.main
    transfer.push(...buffers(data))
    p.start=0;p.end=left.length/rate
  }
  return work<{blob:Blob,peak:number}>(renderer(format),{duo:true,format,rate,frames,sources,plan},transfer,signal,report)
}

export async function renderFile(input:AudioData,settings:Mix,stats:Stats,format:Format,from:number,to:number,output:Output,signal:AbortSignal,report:Report,cycles=1,softEdges=false,protect=true,trim=1,meter=false){
  signal.throwIfAborted()
  const shifts=input.stage&&offsets(input.stage,settings.stage,input.rate)
  const music=exportWindow(input,from,to,output==='mix'&&cycles===1,cycles===1,shifts)
  const code=renderer(format)
  const transfer:Transferable[]=buffers(music)
  const pipe=music.endFrame?new MessageChannel():undefined
  if(pipe){
    transfer.push(pipe.port2)
    pipe.port1.onmessage=e=>{
      try{
        const slot=refillWindow(input,e.data,shifts)
        pipe.port1.postMessage(slot,buffers(slot))
      }catch{pipe.port1.postMessage(null)}
    }
  }
  try{
    return await work<{blob:Blob,peak:number,reduction:number,lufs?:number}>(code,{music,settings,stats,format,from,to,output,
      cycles,softEdges,protect,trim,meter,source:pipe?.port2},transfer,signal,report)
  }finally{pipe?.port1.close()}
}
export function archive(entries:{name:string;blob:Blob}[],signal:AbortSignal,report:Report){
  return work<{blob:Blob}>(ORBIT_ZIP,{entries},[],signal,report)
}
export function save(blob:Blob,name:string){
  const a=document.createElement('a'),url=URL.createObjectURL(blob)
  a.href=url;a.download=name
  document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
