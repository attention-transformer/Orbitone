import { Mp3Encoder } from '@breezystack/lamejs'
import {Loudness} from './meter'
import { PeakGuard } from './peaks'
import {stemSample} from './stage-bus'
import { Mixer } from './dsp'
import {DuoMixer} from './duo-dsp'
import type {DuoPlan,Pair} from './duo'
import type {Stereo} from './model'
import { gaplessHeader } from './mp3'
import { buffers, clamp, renderBlock, type AudioData, type Mix, type Stats } from './model'
export type Format='wav'|'wav16'|'mp3'|'flac'
export type Output='mix'|'a'|'b'|number
interface RenderJob {
  music:AudioData
  source?:MessagePort
  settings:Mix
  stats:Stats
  format:Format
  from:number
  to:number
  output:Output
  cycles:number
  softEdges:boolean
  protect:boolean
  trim?:number
  meter?:boolean
}
type FlacInfo={min_framesize:number,max_framesize:number,total_samples:number,md5sum:string}
declare const Flac:{
  isReady():boolean
  create_libflac_encoder(sr:number,ch:number,bits:number,level:number,frames:number,verify:boolean):number
  init_encoder_stream(handle:number,write:(d:Uint8Array)=>void,meta:(m:FlacInfo)=>void):number
  FLAC__stream_encoder_process_interleaved(handle:number,d:Int32Array,len:number):boolean
  FLAC__stream_encoder_finish(handle:number):boolean
  FLAC__stream_encoder_delete(handle:number):void
}
function header(frames:number,sr:number,bits:number){
  const h=new ArrayBuffer(44), view=new DataView(h),stride=bits/4
  function text(i:number,v:string){for(let k=0;k<v.length;k++)view.setUint8(i+k,v.charCodeAt(k))}
  const put=(i:number,n:number)=>view.setUint32(i,n,true)
  text(0,'RIFF');put(4,frames*stride+36);text(8,'WAVE');text(12,'fmt ');put(16,16)
  view.setUint16(20,1,true);view.setUint16(22,2,true);put(24,sr);put(28,sr*stride)
  view.setUint16(32,stride,true);view.setUint16(34,bits,true);text(36,'data');put(40,frames*stride)
  return h
}
// A lossy decoder may overshoot an input peak. Leave one dB of room.
const mp3Gain=10**(-1/20)
function q24(x:number){return clamp(Math.round(x*8388608),-8388608,8388607)}
// Round in the coding domain. Do not round the residual a fourth time.
function residue(main:number,parts:NonNullable<AudioData['stage']>['parts'],c:number,f:number){
  return (q24(main)-q24(parts[0][c][f])-q24(parts[1][c][f])-q24(parts[2][c][f]))/8388608
}
class Sink {
  private parts:BlobPart[]=[]
  private handle=0
  private mp3?:Mp3Encoder
  private info?:FlacInfo
  private seed=39175085
  // Keep only one writable PCM chunk. Blob snapshots are immutable, so its
  // storage can be reused without retaining another full track in JS memory.
  private pcm?:Uint8Array<ArrayBuffer>
  private used=0
  private flushPcm(){
    if(!this.pcm||!this.used)return
    this.parts.push(new Blob([this.pcm.subarray(0,this.used)]))
    this.used=0
  }
  constructor(private format:Format,private frames:number,private rate:number){
    if(format==='mp3')this.mp3=new Mp3Encoder(2,rate,320)
    else if(format==='flac'){
      this.handle=Flac.create_libflac_encoder(rate,2,24,5,frames,false)
      if(!this.handle||Flac.init_encoder_stream(this.handle,d=>this.parts.push(d.slice()),m=>this.info=m)!==0)throw Error('无法初始化 FLAC 编码器。')
    }else this.parts.push(header(frames,rate,format==='wav16'?16:24))
  }
  private random(){
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0
    return this.seed/4294967296
  }
  private q16(x:number){
    return x===0?0:clamp(Math.round(x*32768+this.random()-this.random()),-32768,32767)
  }
  add(l:Float32Array,r:Float32Array,n:number){
    if(this.mp3){
      const a=new Int16Array(n),b=new Int16Array(n)
      for(let i=0;i<n;i++){a[i]=this.q16(l[i]*mp3Gain);b[i]=this.q16(r[i]*mp3Gain)}
      const bytes=this.mp3.encodeBuffer(a,b)
      if(bytes.length)this.parts.push(bytes.slice())
    }else if(this.handle){
      const pcm=new Int32Array(n*2)
      for(let i=0;i<n;i++){
        pcm[2*i]=q24(l[i])
        pcm[2*i+1]=q24(r[i])
      }
      if(!Flac.FLAC__stream_encoder_process_interleaved(this.handle,pcm,n))throw Error('FLAC 编码失败。')
    }else{
      const use16=this.format==='wav16',stride=use16?4:6
      const bytes=this.pcm??=new Uint8Array(Math.min(this.frames*stride,1024*1024))
      if(this.used+n*stride>bytes.length)this.flushPcm()
      let p=this.used
      for(let i=0;i<n;i++){
        for(let k=0;k<2;k++){
          const s=k===0?l[i]:r[i]
          const v=use16?this.q16(s):q24(s)
          bytes[p++]=v;bytes[p++]=v>>8
          if(!use16)bytes[p++]=v>>16
        }
      }
      this.used=p
    }
  }
  finish(){
    this.flushPcm()
    if(this.mp3){
      this.parts.push(this.mp3.flush().slice())
      const h=gaplessHeader(this.parts as Uint8Array[],this.frames,this.rate)
      if(h)this.parts.unshift(h)
    }
    if(this.handle){
      const status=Flac.FLAC__stream_encoder_finish(this.handle)
      Flac.FLAC__stream_encoder_delete(this.handle)
      if(!status || !this.parts.length)throw Error('FLAC 文件写入失败。')
      if(this.info){
        const bytes=new Uint8Array(42)
        let skipped=0
        for(const part of this.parts as Uint8Array[]){
          bytes.set(part.subarray(0,42-skipped),skipped)
          skipped+=part.length
          if(skipped>=42)break
        }
        const put24=(off:number,v:number)=>{bytes[off]=v>>16;bytes[off+1]=v>>8;bytes[off+2]=v}
        put24(12,this.info.min_framesize);put24(15,this.info.max_framesize)
        new DataView(bytes.buffer).setUint32(22,this.frames)
        const md5=this.info.md5sum
        if(typeof md5==='string' && md5.length===32)for(let i=0;i<16;i++)bytes[26+i]=parseInt(md5.slice(2*i,2*i+2),16)
        const stream=new Blob(this.parts)
        this.parts=[bytes,stream.slice(42)]
      }
    }
    return new Blob(this.parts,{type:this.format==='flac'?'audio/flac':this.mp3?'audio/mpeg':'audio/wav'})
  }
}
const send = (value:unknown)=>self.postMessage(value)
// One window in flight. Each round trip hands the same buffers back for refill.
function takeNext(port:MessagePort,music:AudioData){
  return new Promise<AudioData>((resolve,reject)=>{
    const fail=()=>reject(Error('读取下一段音频失败，请重新导出。'))
    port.onmessage=e=>e.data?.main?.[0]?.length?resolve(e.data):fail()
    port.onmessageerror=fail
    port.postMessage(music,buffers(music))
  })
}
async function render(job:RenderJob){
  const {music,settings,stats,format,from,to,output}=job
  const start=Math.max(0, Math.round(from*music.rate))
  const repeats=output==='mix'?clamp(Math.round(job.cycles)||1,1,99):1
  let offset=music.offset??0
  const frames=(Math.min(music.endFrame??(offset+music.main[0].length),Math.round(to*music.rate))-start)*repeats
  if(frames>music.rate*1800)throw Error('循环成品最长为 30 分钟，请减少次数。')
  if(frames<=0)throw Error('导出片段没有长度。')
  const writer=new Sink(format,frames,music.rate)
  const mixer=new Mixer(music,{...settings,bypass:false,matchLevel:false,repeat:repeats>1?'region':'off',a:repeats>1?from:settings.a,b:repeats>1?to:settings.b},stats)
  const block=renderBlock, l=new Float32Array(block), r=l.slice()
  // Warm up the filters so the first sample of a selection sounds like playback.
  if(output==='mix'){
    const pre=repeats>1?start:Math.max(0,start-Math.round(music.rate*2))
    mixer.seek(pre/music.rate,repeats>1)
    mixer.start(false)
    for(let i=pre;i<start;i+=block)mixer.process(l,r,0,Math.min(block,start-i))
  }
  const edge=job.softEdges&&output==='mix'&&repeats===1?Math.min(Math.round(.006*music.rate),Math.floor(frames/3)):0
  const meter=job.meter?new Loudness(music.rate):undefined
  let peak=0,lastReport=-1
  const write=(left:Float32Array,right:Float32Array,len:number)=>{
    if(job.trim&&job.trim<1)for(let j=0;j<len;j++){left[j]*=job.trim;right[j]*=job.trim}
    for(let j=0;j<len;j++)peak=Math.max(peak,Math.abs(left[j]),Math.abs(right[j]))
    meter?.write(left,right,len)
    writer.add(left,right,len)
  }
  const mixed=!!settings.mixedSource||music.kind==='pair'||settings.gainA!==100||settings.gainB!==100||settings.muteA||settings.muteB
  const guard=job.protect&&output==='mix'&&(mixed||settings.enhance||settings.spatial)?new PeakGuard(block,write):undefined
  const crop=settings.scoped&&!mixed&&repeats===1
  const begin=crop?clamp(Math.ceil(settings.a*music.rate)-start,0,frames):0
  const stop=crop?clamp(Math.ceil(settings.b*music.rate)-start,begin,frames):frames
  const cycle=frames/repeats
  // The intro has a different fade. After the first wrap, all DSP and peak state
  // reset on every cycle. Only 24-bit WAV is stateless and has no random dither.
  const copies=format==='wav'?Math.max(0,repeats-2):0
  const renderFrames=frames-copies*cycle
  const direct=output==='mix'&&music.kind==='original'&&!mixed&&repeats===1
  for(let i=0;i<renderFrames;i+=block){
    if(job.source&&start+i===offset+music.main[0].length){
      Object.assign(music,await takeNext(job.source,music))
      offset=music.offset!
    }
    const len=Math.min(block,renderFrames-i)
    if(direct&&((i>=stop&&(start+i)/music.rate>=settings.b)||(!settings.enhance&&!settings.spatial))){
      // Past the final active sample no filter history is needed again.
      const f=start-offset+i
      l.set(music.main[0].subarray(f,f+len))
      r.set(music.main[1].subarray(f,f+len))
    }else if(output==='mix')mixer.process(l,r,0,len)
    else{
      const a=music.main,b=music.aux
      for(let j=0;j<len;j++){
        const f=start-offset+i+j
        if(output===3&&music.stage?.source==='quartet'&&(format==='wav'||format==='flac')){
          l[j]=residue(a[0][f],music.stage.parts,0,f)
          r[j]=residue(a[1][f],music.stage.parts,1,f)
        }else if(typeof output==='number'&&music.stage){
          l[j]=stemSample(music.stage,output,0,f,a[0][f]);r[j]=stemSample(music.stage,output,1,f,a[1][f])
        }else if(!b){l[j]=r[j]=a[output==='a'?0:1][f]}
        else if(music.kind==='pair'){
          const source=output==='a'?a:b
          l[j]=source[0][f]||0;r[j]=source[1][f]||0
        }else{
          l[j]=output==='a'?b[0][f]:a[0][f]-b[0][f]
          r[j]=output==='a'?b[1][f]:a[1][f]-b[1][f]
        }
      }
    }
    if(edge&&(i<edge||i+len>=frames-edge)){
      for(let j=0;j<len;j++){
        const k=Math.min(i+j,frames-1-i-j)
        if(k>=edge)continue
        const v=.5-.5*Math.cos(Math.PI*k/edge)
        l[j]*=v;r[j]*=v
      }
    }
    // Split at exact region and cycle boundaries. Dry sections never enter the guard.
    let j=0
    while(j<len){
      const t=i+j,active=guard&&t>=begin&&t<stop
      const boundary=t<begin?begin:t>=stop?frames:Math.min(stop,(Math.floor(t/cycle)+1)*cycle)
      const count=Math.min(len-j,boundary-t)
      const left=l.subarray(j,j+count),right=r.subarray(j,j+count)
      if(active)guard.push(left,right,count,t+count===boundary)
      else write(left,right,count)
      j+=count
    }
    const pct=Math.floor((i+len)*100/renderFrames)
    if(pct!==lastReport){lastReport=pct;send({progress:pct})}
  }
  let blob=writer.finish()
  if(copies){
    const body=blob.slice(-cycle*6)
    blob=new Blob([blob,...Array<Blob>(copies).fill(body)],{type:blob.type})
  }
  if(meter&&meter.frames!==frames)throw Error('电平检查与文件长度不一致，请重新制作。')
  send({blob,lufs:meter?.value(),peak:format==='mp3'?peak*mp3Gain:peak,reduction:guard?-20*Math.log10(guard.minimum):0})
}
function mixDuo(job:{plan:DuoPlan,sources:Pair<Stereo>,rate:number,frames:number,format:Format}){
  const {plan,sources,rate,frames,format}=job
  if(!(frames>0&&frames<=rate*1800))throw Error('请设置 30 分钟以内的导出时长。')
  const mixer=new DuoMixer(rate,sources,plan)
  const out=new Sink(format,frames,rate)
  const guard=new PeakGuard(renderBlock,(a,b,n)=>out.add(a,b,n))
  const l=new Float32Array(renderBlock),r=l.slice()
  const edge=Math.min(Math.floor(frames/2),Math.round(rate*.006))
  let peak=0,last=-1
  mixer.command({action:'play'})
  for(let at=0;at<frames;at+=renderBlock){
    const n=Math.min(frames-at,renderBlock)
    mixer.process(l,r,n)
    for(let j=0;j<n;j++){
      const distance=Math.min(at+j,frames-1-at-j)
      if(distance<edge){
        const gain=.5-.5*Math.cos(Math.PI*distance/edge)
        l[j]*=gain;r[j]*=gain
      }
      peak=Math.max(peak,Math.abs(l[j]),Math.abs(r[j]))
    }
    guard.push(l,r,n,at+n===frames)
    const progress=Math.floor(100*(at+n)/frames)
    if(progress!==last){last=progress;send({progress})}
  }
  if(!Number.isFinite(peak)||peak<1e-7)throw Error('导出没有可听声音，请检查音量、静音和选段。')
  send({blob:out.finish(),peak})
}
self.onmessage=async e=>{
  try{
    if(e.data.format==='flac'){
      const start=performance.now()
      while(!Flac.isReady()){
        if(performance.now()-start>8000)throw Error('未能启动 FLAC 编码器。')
        await new Promise(r=>setTimeout(r,25))
      }
    }
    if(e.data.duo)mixDuo(e.data)
    else await render(e.data)
  }catch(err){send({error:(err as Error).message})}
}
