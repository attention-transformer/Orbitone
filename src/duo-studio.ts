import type {Studio} from './app'
import {clamp,parseTime,seconds,type Stereo} from './model'
import {duoPlan,secondsIn,sides,type DuoPlan,type DuoState,type InputSource,type Pair,type Side} from './duo'
import {DuoOrbit,setRange} from './duo-orbit'
import {DuoOutput} from './duo-output'
import {DuoWave,bindInput} from './duo-wave'
import {duoView} from './duo-view'
import {prepareAudio,sanitizeAudio} from './prepare'
import {audioFile,cover,describe,keep,local,protectedFile,type Song} from './library'
import {onPanelExit,openPanel,problem,toast} from './dialog'
import {icon} from './icons'
import {$,attr,bind,disabled,field,label,pressed,setText,visible} from './screen'

const keys=['duoA','duoB']
const names=['A','B']
interface SavedPair {ids:Pair<string>;plan:DuoPlan}
interface Source {id:string;title:string;art?:string;pcm:Stereo;ready?:InputSource}
const artwork=(song:Song,pcm:Stereo):Source=>({id:song.id,title:song.title,art:cover(song),pcm})

export class DuoStudio {
  private current?:Session
  constructor(private a:Studio){}
  open(){
    const a=this.a
    if(this.current||!a.ready||a.busy)return
    if(a.tasks.locked||a.importing){toast('请等当前音频处理完成后再打开双曲环绕。');return}
    a.cancelDraft();a.engine.pause();a.persist()
    openPanel('duo','双曲环绕','Orbit',duoView(),true)
    const view=this.current=new Session(a)
    onPanelExit(()=>{view.close();this.current=undefined})
  }
  media(type:MediaSessionAction){
    if(type==='play'||type==='pause')this.current?.transport(type)
  }
}

class Session {
  private plan:DuoPlan
  private preview?:DuoState
  private sources:Pair<Source|undefined>=[undefined,undefined]
  private waves:Pair<DuoWave>
  private orbit:DuoOrbit
  private output:DuoOutput
  private lifetime=new AbortController()
  private requests:Pair<AbortController|undefined>=[undefined,undefined]
  private paint=0
  private saveTimer=0
  private installed=false
  private key:string
  private rate:number
  private playing=false
  constructor(private a:Studio){
    this.rate=a.music.rate
    this.key='duo.'+a.song.id
    const saved=local<SavedPair|undefined>(this.key,undefined)
    this.plan=duoPlan([1800,1800],saved?.plan)
    this.waves=sides.map(i=>new DuoWave(keys[i],(x,y)=>this.bounds(i,x,y),time=>this.seek(i,time))) as Pair<DuoWave>
    this.orbit=new DuoOrbit(this.plan,()=>this.change())
    this.output=new DuoOutput(this.plan,this.rate,()=>[this.sources[0]!.pcm,this.sources[1]!.pcm],
      ()=>this.sources[0]!.title+' + '+this.sources[1]!.title)
    this.wire()
    this.options()
    this.buttons()
    const other=a.music.kind==='pair'&&a.music.aux?'@pair':a.song.id==='harbor'?'solar':'harbor'
    const defaults=[a.song.id,other]
    for(const i of sides){
      const old=saved?.ids?.[i]
      const restore=!!old&&(old==='@pair'?other==='@pair':!!this.find(old))
      const id=restore?old:defaults[i]
      if(old&&!restore)toast(names[i]+' 曲已不在音乐库，现用可用曲目代替。',true)
      void this.load(i,id,restore,!old)
    }
  }
  private find(id:string){return this.a.library.items.find(s=>s.id===id)}
  private options(){
    for(const i of sides){
      const el=$<HTMLSelectElement>(keys[i]+'Pick')
      const list=this.a.library.items.map(t=>new Option(t.title+' · '+t.artist,t.id))
      if(this.a.music.kind==='pair')list.push(new Option(this.a.pairTitle+' · 工作台 B 轨','@pair'))
      el.replaceChildren(new Option('从音乐库选歌',''),...list)
      el.value=this.sources[i]?.id||''
    }
  }
  private async read(input:string|File,signal:AbortSignal):Promise<Source>{
    const {music,library,engine,song}=this.a
    if(input===song.id)return artwork(song,music.main)
    if(input==='@pair'&&music.kind==='pair'&&music.aux)return {id:input,title:this.a.pairTitle,pcm:music.aux}
    if(typeof input!=='string'){
      if(protectedFile(input.name))throw Error('请选择可编辑的 MP3、WAV 或 FLAC 文件。')
      if(!audioFile(input)||!input.size)throw Error('请选择有效的音频文件。')
      if(input.size>450*1024**2)throw Error('单个文件最多 450 MB，请先截取一段。')
    }
    const known=typeof input==='string'?this.find(input):await library.match(input)
    signal.throwIfAborted()
    if(typeof input==='string'&&!known)throw Error('曲目不可用，请重新选择。')
    if(known?.id===song.id)return artwork(song,music.main)
    const item=known||await describe(input as File)
    const cached=this.sources.find(x=>x?.id===item.id)
    if(cached)return artwork(item,cached.pcm)
    if(item.duration>1800)throw Error('单曲最长 30 分钟，请选取较短的音频。')
    const raw=typeof input==='string'?await library.read(item,signal):input
    signal.throwIfAborted()
    const pcm=await engine.decode(raw)
    signal.throwIfAborted()
    await sanitizeAudio(pcm,signal)
    if(!known){
      item.duration=secondsIn(pcm,this.rate)
      const saved=await library.add(item,raw)
      signal.throwIfAborted()
      this.options()
      if(!saved)toast('浏览器未保存这首歌，关闭网页前请导出。',true)
    }
    return artwork(item,pcm)
  }
  private async load(i:Side,input:string|File,restore=false,initial=false){
    const k=keys[i]
    this.requests[i]?.abort()
    const controller=this.requests[i]=new AbortController()
    const {signal}=controller
    this.output.pending(true)
    this.status(i,'正在读取 '+names[i]+' 曲…')
    if(this.sources[i]){
      const cancel=document.createElement('button')
      cancel.textContent='取消';cancel.className='text-btn'
      cancel.onclick=()=>{
        controller.abort();this.requests[i]=undefined;this.status(i,'')
        field(k+'Pick').value=this.sources[i]!.id
        this.buttons()
      }
      $(k+'Status').append(cancel)
    }
    try{
      const next=await this.read(input,signal)
      signal.throwIfAborted()
      const a=this.a
      if(next.pcm===a.music.main)next.ready='main'
      else if(next.pcm===a.music.aux)next.ready='aux' // Reuse a paired track already loaded in the worklet.
      else next.ready=a.engine.renderer==='AudioWorklet'?
        (await prepareAudio({main:next.pcm,kind:'original',rate:this.rate},signal)).main:next.pcm
      signal.throwIfAborted()
      const length=secondsIn(next.pcm,this.rate)
      const prior=this.plan.tracks[i]
      const t=restore?duoPlan([length,length],this.plan).tracks[i]:
        {...prior,start:0,end:length,loop:this.sources[i]?prior.loop:true}
      // Only the bundled example comes with a suggested second interval.
      // New files start at zero, and opening a project never rewrites its selections.
      if(initial&&i===0&&a.s.scoped){t.start=a.s.a;t.end=a.s.b}
      if(initial&&i===1&&a.song.id==='solar'&&next.id==='harbor'&&length>=28){t.start=12;t.end=28}
      this.plan.tracks[i]=t;this.sources[i]=next
      if(this.installed){
        a.engine.sendDuo({action:'replace',side:i,source:next.ready,plan:this.plan})
        next.ready=undefined
      }else if(this.sources[0]?.ready&&this.sources[1]?.ready){
        const [one,two]=this.sources
        a.engine.onDuo=m=>this.update(m)
        a.engine.sendDuo({action:'load',sources:[one!.ready!,two!.ready!],plan:this.plan})
        one!.ready=two!.ready=undefined
        this.installed=true
      }
      this.status(i,'')
      setText(k+'Name',next.title);$(k+'Name').title=next.title
      setText(k+'Total',seconds(length,0));setText(k+'Now',seconds(t.start))
      const art=$<HTMLImageElement>(k+'Cover')
      if(next.art)art.src=next.art
      art.hidden=!next.art
      visible(k+'Edit',true)
      this.waves[i].load(next.pcm,length,t)
      this.level(i);this.range(i);this.orbit.sync()
      this.schedule();this.output.changed()
    }catch(error){
      if(signal.aborted)return
      if(this.sources[i]){this.status(i,'');problem(error)}
      else{
        this.status(i,'歌曲未能加载，请重试或换歌。')
        const retry=document.createElement('button')
        retry.textContent='重试';retry.className='text-btn';retry.onclick=()=>void this.load(i,input,restore,initial)
        $(k+'Status').append(retry)
        problem(error)
      }
    }finally{
      if(!signal.aborted){
        this.requests[i]=undefined
        field(k+'Pick').value=this.sources[i]?.id||''
        this.buttons()
      }
    }
  }
  private status(i:Side,text:string){
    const k=keys[i]
    $(k+'Status').replaceChildren(text)
    visible(k+'Status',!!text)
    attr($(k),'aria-busy',String(text.startsWith('正在')))
  }
  private bounds(i:Side,start:number,end:number){
    const t=this.plan.tracks[i]
    t.start=start;t.end=end
    this.waves[i].set(t);this.range(i);this.change()
  }
  private range(i:Side){
    const t=this.plan.tracks[i],k=keys[i]
    pressed(k+'All',t.start===0&&t.end===this.duration(i))
    pressed(k+'Loop',t.loop)
  }
  private duration(i:Side){return secondsIn(this.sources[i]!.pcm,this.rate)}
  private level(i:Side){
    const k=keys[i],t=this.plan.tracks[i]
    setRange(k+'Gain',t.gain)
    setText(k+'Level',Math.round(t.gain)+'%')
    pressed(k+'Mute',t.mute)
    label(k+'Mute',names[i]+' 曲'+(t.mute?'取消静音':'静音'))
    $(k+'Mute').innerHTML=icon(t.mute||!t.gain?'VolumeX':'Volume2',17)
  }
  private seek(side:Side,time:number){if(this.installed)this.a.engine.sendDuo({action:'jump',side,time})}
  private save=()=>{
    if(!this.installed)return
    keep(this.key,{ids:this.sources.map(t=>t!.id),plan:this.plan})
  }
  private schedule(){
    clearTimeout(this.saveTimer)
    this.saveTimer=window.setTimeout(this.save,180)
  }
  private change(){
    if(this.installed)this.a.engine.sendDuo({action:'set',plan:this.plan})
    this.output.changed();this.schedule()
  }
  private buttons(){
    disabled('duoHome',!this.installed)
    disabled('duoPlay',!this.installed)
    this.output.pending(!this.installed||this.requests.some(Boolean))
    const play=$('duoPlay'),p=this.preview
    const resume=p?.active.filter(Boolean).length===1
    const mode=this.playing?'暂停':resume?'继续播放':'一起播放'
    if(play.dataset.mode!==mode){
      play.dataset.mode=mode
      play.innerHTML=icon(this.playing?'Pause':'Play',17,true)+mode
    }
    for(const i of sides){
      const id=keys[i]+'Play',item=$(id),active=this.playing&&!!p?.active[i]
      const title=names[i]+' 曲'+(active?'暂停':this.playing?'播放':'单独播放')
      if(item.title!==title){
        label(id,title);pressed(id,active);item.innerHTML=icon(active?'Pause':'Play',15,true)
      }
      disabled(id,!this.installed)
    }
    const muted=this.a.muted||!this.a.volume
    const mute=$('duoMute')
    if(mute.dataset.silent!==String(muted)){
      mute.dataset.silent=String(muted)
      mute.innerHTML=icon(muted?'VolumeX':'Volume2',19)
      label('duoMute',muted?'取消监听静音':'监听静音')
    }
  }
  private update(m:DuoState){
    const changed=!this.preview||this.playing!==m.playing||this.preview.active[0]!==m.active[0]||this.preview.active[1]!==m.active[1]
    this.preview=m;this.playing=m.playing
    if(changed)this.buttons()
    if(this.paint)return
    this.paint=requestAnimationFrame(()=>{
      this.paint=0
      const s=this.preview!
      this.orbit.update(s)
      setText('duoTime',seconds(s.elapsed,1))
      for(const i of sides){
        setText(keys[i]+'Now',seconds(s.positions[i]))
        this.waves[i].position(s.positions[i])
        $('duoDot'+i).classList.toggle('inactive',!s.active[i]||this.plan.tracks[i].mute||!this.plan.tracks[i].gain)
      }
    })
  }
  transport(action:'play'|'pause'|'home',side?:Side){
    if(!this.installed)return
    if(action==='play')void this.a.engine.unlock().catch(problem)
    if(side===undefined&&action!=='home'){
      this.playing=action==='play'
      this.buttons()
    }
    this.a.engine.sendDuo(side===undefined?{action}:{action:'toggle',side})
  }
  private importFiles(i:Side,input:FileList|null){
    const files=Array.from(input||[])
    if(files.length>2){toast('一次可选择一首或两首歌。',true);return}
    if(files[0])void this.load(i,files[0])
    if(files[1])void this.load(i?0:1,files[1])
  }
  private wire(){
    const signal=this.lifetime.signal
    window.addEventListener('pagehide',this.save,{signal})
    window.addEventListener('blur',()=>{this.waves.forEach(w=>w.cancel());this.orbit.cancel()},{signal})
    $('dialog').addEventListener('keydown',e=>{
      if(e.code!=='Space'||(e.target as HTMLElement).closest('input,select,button:focus-visible')||e.repeat)return
      e.preventDefault();this.transport(this.playing?'pause':'play')
    },{signal})
    bind('duoPlay',()=>this.transport(this.playing?'pause':'play'))
    bind('duoHome',()=>this.transport('home'))
    bind('duoMute',()=>{this.a.flipMute();this.buttons()})
    for(const i of sides){
      const k=keys[i],file=field(k+'File')
      bind(k+'Import',()=>file.click())
      file.onchange=()=>{
        this.importFiles(i,file.files);file.value=''
      }
      field(k+'Pick').onchange=()=>{
        const id=field(k+'Pick').value
        if(id)void this.load(i,id)
        else field(k+'Pick').value=this.sources[i]?.id||''
      }
      const area=$(k)
      area.ondragover=e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();area.classList.add('over')}}
      area.ondragleave=e=>{if(!area.contains(e.relatedTarget as Node))area.classList.remove('over')}
      area.ondrop=e=>{
        e.preventDefault();area.classList.remove('over')
        this.importFiles(i,e.dataTransfer?.files||null)
      }
      bind(k+'Play',()=>this.transport('play',i))
      bind(k+'Mute',()=>{const t=this.plan.tracks[i];t.mute=!t.mute;this.level(i);this.change()})
      field(k+'Gain').oninput=()=>{
        const t=this.plan.tracks[i]
        t.gain=+field(k+'Gain').value;t.mute=false;this.level(i);this.change()
      }
      bind(k+'Loop',()=>{const t=this.plan.tracks[i];t.loop=!t.loop;this.range(i);this.change()})
      bind(k+'All',()=>this.bounds(i,0,this.duration(i)))
      for(const side of ['start','end'] as const){
        const id=k+(side==='start'?'Start':'End')
        bindInput(id,()=>seconds(this.plan.tracks[i][side],2),raw=>{
          const n=parseTime(raw),t=this.plan.tracks[i],duration=this.duration(i)
          if(!Number.isFinite(n)||n>duration+.005)return false
          let v=clamp(n,0,duration)
          if(Math.abs(v-duration)<.005)v=duration
          const first=side==='start'?v:t.start,last=side==='end'?v:t.end
          if(last-first<Math.min(.1,duration)-1e-8)return false
          this.bounds(i,first,last)
          if(side==='start')this.seek(i,first)
          return true
        },'输入曲长内的时间，起点和终点至少相隔 0.1 秒。')
      }
    }
  }
  close(){
    this.lifetime.abort()
    cancelAnimationFrame(this.paint);clearTimeout(this.saveTimer)
    this.requests.forEach(r=>r?.abort())
    this.waves.forEach(w=>w.destroy())
    this.save()
    this.a.engine.onDuo=undefined
    if(this.installed)this.a.engine.sendDuo({action:'exit'})
    this.output.destroy()
  }
}
