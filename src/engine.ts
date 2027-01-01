import type {AudioData,Mix,Moment,Stats,Stereo,Analysis} from './model'
import {buffers,copyAudio,baseStats} from './model'
import type {DuoMessage,DuoState} from './duo'
import {routeDuo,type DuoMixer} from './duo-dsp'
import {Mixer} from './dsp'
import {readLocal} from './packed'
import {site} from './site'

export const initialMoment=():Moment=>({playing:false,ended:false,position:0,peakL:0,peakR:0})
export function makeWorker(script:string){
  if(site&&script.startsWith('./assets/'))return new Worker(script)
  const url=URL.createObjectURL(new Blob([script],{type:'text/javascript'}))
  try {return new Worker(url)}
  finally {URL.revokeObjectURL(url)}
}
export class Engine {
  private ctx?:AudioContext
  private out?:GainNode
  private analyser?:AnalyserNode
  private worklet?:AudioWorkletNode
  private legacy?:ScriptProcessorNode
  private mixer?:Mixer
  private pair?:DuoMixer
  private duoRevision=0
  onDuo?:(s:DuoState)=>void
  sendDuo(message:DuoMessage){
    if(this.worklet){
      const sources=message.action==='load'?message.sources:message.action==='replace'?[message.source]:[]
      const transfer=new Set<ArrayBuffer>()
      for(const item of sources)if(Array.isArray(item))
        for(const ch of item)transfer.add(ch.buffer as ArrayBuffer)
      this.worklet.port.postMessage({type:'duo',message,session:this.serial,revision:++this.duoRevision},[...transfer])
    }else if(this.mixer){
      // Keep the same plan snapshot semantics as postMessage without copying PCM.
      const snapshot='plan' in message?{...message,plan:structuredClone(message.plan)}:message
      this.pair=routeDuo(this.pair,this.mixer.data,snapshot)
      if(this.pair)this.onDuo?.(this.pair.state())
    }
  }
  private serial=0
  private sequence=0
  private intent=0
  private resuming=false
  get starting(){return this.resuming}
  private last=initialMoment()
  private startup?:Promise<void>
  private amp=.66
  private analysis?:Worker
  private cancelAnalyze?:()=>void
  onUpdate:(state:Moment)=>void=()=>{}
  onError:(err:Error)=>void=()=>{}
  get audio(){return this.ctx}
  get renderer(){return this.worklet?'AudioWorklet':this.legacy?'ScriptProcessor':'Web Audio'}
  get rate(){return this.ctx?.sampleRate??48000}
  get time(){return this.last.position}
  get playing(){return this.last.playing}
  get now(){return this.last}
  get analyzer(){return this.analyser}
  set volume(value:number){
    this.amp=value
    if(this.out&&this.ctx)this.out.gain.setTargetAtTime(value,this.ctx.currentTime,.012)
  }
  private emit(m:Moment){this.last=m;this.onUpdate(m)}
  async init(){
    if(!this.startup)this.startup=this.build().catch(err=>{this.startup=undefined;throw err})
    return this.startup
  }
  private async build(){
    const Context=window.AudioContext||window.webkitAudioContext!
    if(!Context)throw new Error('浏览器没有 Web Audio，请用新版 Chrome 或 Edge 打开。')
    let ctx:AudioContext
    try{ctx = new Context({sampleRate:48000,latencyHint:'interactive'})}
    catch {ctx=new Context()}
    this.ctx=ctx
    const out=this.out=ctx.createGain()
    out.gain.value=this.amp
    const tap=this.analyser=ctx.createAnalyser()
    tap.fftSize=1024;tap.smoothingTimeConstant=.77
    tap.connect(out);out.connect(ctx.destination)
    if(ctx.audioWorklet && window.AudioWorkletNode){
      const url=URL.createObjectURL(new Blob([ORBIT_WORKLET],{type:'text/javascript'}))
      try{
        const workletURL=location.protocol==='file:' ? 'data:text/javascript;charset=utf-8,'+encodeURIComponent(ORBIT_WORKLET) : url
        await ctx.audioWorklet.addModule(workletURL)
        const node=this.worklet=new AudioWorkletNode(ctx,'orbitone',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]})
        node.port.onmessage=({data:m})=>{
          if(m.session!==this.serial)return
          if(m.duo){
            if(m.revision===this.duoRevision)this.onDuo?.(m.duo)
          }else if(m.sequence===this.sequence)this.emit(m)
        }
        node.onprocessorerror=()=>this.onError(new Error('实时音频线程中断，请重新打开页面。'))
        node.connect(tap)
        return
      }catch(err){console.info('使用兼容音频引擎',err);this.worklet=undefined}
      finally {URL.revokeObjectURL(url)}
    }
    const processor=this.legacy=ctx.createScriptProcessor(2048,0,2)
    processor.onaudioprocess=(e)=>{
      if(this.pair){
        if(this.pair.playing){
          this.pair.process(e.outputBuffer.getChannelData(0),e.outputBuffer.getChannelData(1))
          this.onDuo?.(this.pair.state())
        }
        return
      }
      if(!this.mixer?.playing)return
      const l=e.outputBuffer.getChannelData(0),r=e.outputBuffer.getChannelData(1)
      this.mixer.process(l,r)
      this.emit(this.mixer.state())
    }
    processor.connect(tap)
  }
  async unlock(){
    if(!this.ctx)await this.init()
    if(this.ctx?.state!=='running')await this.ctx?.resume()
  }
  async decode(file:Blob):Promise<Stereo>{
    await this.init()
    if(file.size>450*1024**2)throw new Error('文件超过 450 MB，请先截取需要的片段。')
    let buffer:AudioBuffer
    try{buffer=await this.ctx!.decodeAudioData(await file.arrayBuffer())}
    catch(err){
      if(file.size<64)throw Error('无法读取音频。请确认文件已完整保存。')
      return this.compatDecode(file)
    }
    if(buffer.duration>1800)throw new Error('当前支持 30 分钟内的音频，请先截取需要的片段。')
    if(!buffer.length)throw new Error('这段音频没有可播放的内容。')
    const a=buffer.getChannelData(0),b=buffer.numberOfChannels>1?buffer.getChannelData(1):a
    // Fold down common surround layouts, retaining centre dialogue.
    if(buffer.numberOfChannels>2){
      const gain=.56
      for(let i=0;i<a.length;i++){a[i]*=gain;b[i]*=gain}
      for(let c=2;c<buffer.numberOfChannels;c++){
        const d=buffer.getChannelData(c)
        const lw=c===2?.4:c===3?.1:c%2===0?.33:0
        const rw=c===2?.4:c===3?.1:c%2===1?.33:0
        for(let i=0;i<a.length;i++){a[i]+=d[i]*lw;b[i]+=d[i]*rw}
      }
    }
    // Invalid samples are normalized by the analysis worker before playback.
    return [a,b]
  }
  private async compatDecode(file:Blob):Promise<Stereo>{
    const ctrl=new AbortController()
    let wasm:Uint8Array
    try{wasm=await readLocal('decoder',ctrl.signal)}
    catch{throw Error(site?'兼容解码器加载失败，请检查网络后重试，或导入 MP3、WAV 等格式。':'浏览器无法直接解码此格式，请使用带 models 文件夹的完整版。')}
    const bytes=await file.arrayBuffer()
    return new Promise<Stereo>((resolve,reject)=>{
      const worker=makeWorker(ORBIT_FALLBACK)
      const timer=window.setTimeout(()=>{worker.terminate();reject(Error('解码时间过长，请试试更短的音频。'))},125000)
      const close=()=>{clearTimeout(timer);worker.terminate()}
      worker.onmessage=e=>{
        close()
        if(e.data.error)reject(Error(e.data.error))
        else resolve(e.data.channels)
      }
      worker.onerror=()=>{close();reject(Error('兼容解码器无法处理此文件。'))}
      worker.postMessage({wasm,bytes,rate:this.rate,name:(file as File).name||'input.bin'},[wasm.buffer as ArrayBuffer,bytes])
    })
  }
  // Consumes the decoded buffers. Callers use the returned main for playback or export.
  analyze(pcm:Stereo,forPlayback=true,signal?:AbortSignal):Promise<{analysis:Analysis;main:Stereo;ready?:Stereo}>{
    signal?.throwIfAborted()
    this.cancelAnalyze?.()
    return new Promise((resolve,reject)=>{
      const worker=this.analysis=makeWorker(ORBIT_ANALYZER)
      const cancel=()=>{close();reject(new DOMException('已停止分析','AbortError'))}
      const close=()=>{signal?.removeEventListener('abort',cancel);worker.terminate();if(this.analysis===worker){this.analysis=undefined;this.cancelAnalyze=undefined}}
      this.cancelAnalyze=cancel
      signal?.addEventListener('abort',cancel,{once:true})
      worker.onmessage=e=>{close();resolve(e.data)}
      worker.onerror=()=>{close();reject(new Error('分析失败，请换一段较短的音频。'))}
      const msg={pcm,rate:this.rate,forPlayback,worklet:forPlayback&&!!this.worklet}
      try{worker.postMessage(msg,[...new Set(pcm.map(c=>c.buffer as ArrayBuffer))])}
      catch{
        // A few decoders expose channel buffers that cannot be detached.
        try{worker.postMessage(msg)}catch(err){close();reject(err)}
      }
    })
  }
  load(music:AudioData,settings:Mix,stats:Stats=baseStats,position=0,play=false,prepared?:Stereo|AudioData){
    this.resuming=false;this.pair=undefined
    this.serial++
    if(this.worklet){
      const data=prepared&&!Array.isArray(prepared)?prepared:copyAudio(music,prepared)
      this.worklet.port.postMessage({type:'load',music:data,session:this.serial,sequence:++this.sequence,settings,stats,position,play},buffers(data))
    }else{
      const m=this.mixer=new Mixer(music,settings,stats)
      m.seek(position)
      if(play)m.start()
    }
    this.emit({...initialMoment(),position,playing:play})
  }
  unload(){
    this.cancelAnalyze?.()
    this.worklet?.port.postMessage({type:'unload',session:this.serial})
    this.mixer=this.pair=undefined;this.serial++
    this.emit(initialMoment())
  }
  seek(position:number){
    this.worklet?.port.postMessage({type:'seek',position,session:this.serial,sequence:++this.sequence})
    this.mixer?.seek(position,true)
    this.emit({...this.last,position,ended:false})
  }
  apply(settings:Mix,stats?:Stats){
    this.worklet?.port.postMessage({type:'set',settings,stats,session:this.serial})
    if(this.mixer){
      this.mixer.set(settings,stats)
      if(this.last.position!==this.mixer.frame/this.rate)this.emit(this.mixer.state())
    }
  }
  async play(){
    const session=this.serial,intent=++this.intent
    this.resuming=true
    try{await this.unlock()}
    finally{if(intent===this.intent)this.resuming=false}
    if(this.serial!==session||intent!==this.intent)return
    this.worklet?.port.postMessage({type:'play',session,sequence:++this.sequence})
    this.mixer?.start()
    this.emit({...this.last,playing:true,ended:false})
  }
  pause(){
    this.intent++;this.resuming=false
    this.worklet?.port.postMessage({type:'pause',session:this.serial,sequence:++this.sequence})
    this.mixer?.pause()
    this.emit({...this.last,playing:false,peakL:0,peakR:0,ended:false})
  }
  async testEar(right:boolean){
    await this.unlock()
    const ctx=this.ctx!
    const osc=ctx.createOscillator(),gain=ctx.createGain(),pan=ctx.createStereoPanner(),n=ctx.currentTime
    pan.pan.value=right?1:-1
    osc.type='sine';osc.frequency.setValueAtTime(495,n);osc.frequency.exponentialRampToValueAtTime(675,n+.33)
    gain.gain.setValueAtTime(0,n);gain.gain.linearRampToValueAtTime(.16,n+.03)
    gain.gain.linearRampToValueAtTime(0,n+.48)
    osc.connect(gain);gain.connect(pan);pan.connect(this.out!)
    osc.onended=()=>{osc.disconnect();pan.disconnect();gain.disconnect()}
    osc.start(n);osc.stop(n+.52)
  }
}
