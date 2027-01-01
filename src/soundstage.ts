import {prepareAudio} from './prepare'
import type {Studio} from './app'
import {seconds,clamp,type Settings} from './model'
import {arrange,extraFrom,MAX_TRACKS,point,trackAudible,type Look,type Motion,type ObjectMix,type StageMix} from './stage'
import {addFiles,buildStage,dropTrack} from './layers'
import {maxSplitSeconds,quartet} from './production'
import {stageView,scales,type Scale} from './stage-view'
import {StageMap} from './map'
import {icon,slider} from './icons'
import {$,field,bind,checked,disabled,pressed,visible,setText,rangeFill,attr} from './screen'
import {close,confirmPanel,dialogPage,onPanelExit,openPanel,toast,undoable} from './dialog'

const keys=Object.keys(scales) as Scale[]
const baseline={gainA:100,gainB:100,muteA:false,muteB:false}
const selected=(s:StageMix)=>s.tracks[s.focus]
type ModeUndo=Pick<Settings,'stage'|'spatial'|'mode'>
const previous=(s:Settings):ModeUndo=>({stage:s.stage,spatial:s.spatial,mode:s.mode})
const mark=(el:HTMLInputElement,value:number,name:string)=>{
  if(el.valueAsNumber!==value)el.value=String(value)
  rangeFill(el);attr(el,'aria-valuetext',name)
}

export class Soundstage {
  private canvas?:StageMap
  private draft?:ModeUndo
  private history:ModeUndo[]=[]
  private moving=false
  constructor(private a:Studio){}
  wire(){
    bind('heightMode',()=>this.height())
    const input=field('layersFile')
    input.onchange=()=>{
      const files=Array.from(input.files??[])
      input.value=''
      if(files.length)void this.add(files)
    }
  }
  private height(){
    const a=this.a
    openPanel('height','环绕高度','Orbit',
      '<p class="hint">高度决定声音在耳朵上方还是下方。增加起伏，每绕一圈就会升高、落下。</p>'+
      slider('elevation','声源高度',-40,90,1,'°')+slider('tilt','上下起伏',0,90,1,'°')+
      '<div class="form-actions"><button id="flatOrbit" class="text-btn">回到水平</button>'+
      '<button id="orbitListen" class="action neutral"></button><button id="orbitOk" class="action primary">完成</button></div>')
    bind('flatOrbit',()=>a.change({elevation:0,tilt:0}))
    bind('orbitOk',close);bind('orbitListen',()=>void a.playPause())
    a.renderRanges($('modal'));this.transport()
  }
  async split(){
    const a=this.a
    if(!a.ready||a.busy||a.music.stage||a.tasks.locked||a.music.kind==='pair')return
    const m=a.music,partial=a.duration>maxSplitSeconds
    if(partial&&(!a.s.scoped||a.s.b-a.s.a>maxSplitSeconds)){
      toast('长音频请先选择不超过 7 分钟的片段。',true);return
    }
    if(m.aux&&!await confirmPanel('重新分轨？','四轨分离完成后将替换当前的人声与伴奏。','开始分轨','Layers'))return
    const from=partial?a.s.a:0,to=partial?a.s.b:a.duration,rev=a.edits.version
    await a.tasks.job('AI 分离四轨',async(signal,report)=>{
      const audio=buildStage(m,await quartet(m,from,to,signal,report))
      report(99,'准备多轨工程')
      return {audio,prepared:a.engine.renderer==='AudioWorklet'?await prepareAudio(audio,signal):undefined}
    },({audio,prepared},showing)=>{
      a.music=audio;a.pairTitle=''
      a.reattach({...baseline,stage:arrange('studio',4,true),mode:'stage',spatial:true},rev,prepared)
      if(showing)this.open()
      else toast('已分成人声、鼓组、贝斯和其他乐器')
    })
  }
  private async add(files:File[]){
    const a=this.a
    if(!a.ready||a.busy||a.tasks.locked)return
    const m=a.music,settings=a.s,rev=a.edits.version,pair=a.pairTitle
    await a.tasks.job('添加音轨',async(signal,report)=>{
      const result=await addFiles(a,files,signal,report)
      const audio=buildStage(m,result.stage)
      return {...result,audio,prepared:a.engine.renderer==='AudioWorklet'?await prepareAudio(audio,signal):undefined}
    },({stage,audio,prepared,layout,trimmed,cued},showing)=>{
      const live=a.s.stage
      if(live&&live!==settings.stage)layout.tracks.splice(0,live.tracks.length,...live.tracks)
      a.music=audio;a.pairTitle=''
      a.reattach({...baseline,mode:a.edits.untouched(rev,{mode:'stage'}).mode??a.s.mode,spatial:true,stage:layout},undefined,prepared)
      if(showing)this.open()
      const edited=a.music,after=a.edits.version
      undoable('已添加 '+files.length+' 轨'+(cued?'，短轨对齐 A 点':trimmed?'，末尾按主轨截取':''),'undoLayers',()=>{
        if(a.tasks.locked||edited!==a.music||after!==a.edits.version)return
        a.music=m;a.pairTitle=pair;a.reattach({...settings,stage:settings.stage})
        if(m.stage)this.open();else a.panels.mixer()
      })
    })
  }
  repair(){
    const a=this.a
    openPanel('stage-repair',a.music.reference?'已应用深度修复':'多轨音源','WandSparkles',
      '<p class="hint">深度修复会改变分轨依据。要修改原录音，可先导出分轨，再从多轨混音里「还原单曲」。调整单轨音色可以直接使用每轨的均衡。</p>'+
      '<div class="form-actions"><button id="openStage" class="action neutral">多轨混音</button><button id="saveLayers" class="action primary">导出分轨</button></div>')
    bind('openStage',()=>this.open());bind('saveLayers',()=>a.tasks.exportDialog(false,true))
  }
  private async remove(all:boolean){
    const a=this.a,m=a.music,s=a.s,st=m.stage!,layout=s.stage!
    const i=layout.focus
    const next=all?undefined:dropTrack(st,layout,i)
    const question=next?'移除这条音轨？':'还原为单曲？'
    const text=next?'将从当前混音中移除「'+st.names[i]+'」。':'将移除分轨和添加的音轨，保留主轨、选段和已有修复。'
    if(!await confirmPanel(question,text+'磁盘上的文件会保留。',next?'移除音轨':'还原单曲','Layers')){
      if(!dialogPage()&&a.music===m)this.open()
      return
    }
    if(a.tasks.locked||a.music!==m)return
    if(next){
      a.music=buildStage(m,next.stage)
      a.reattach({stage:next.layout})
      this.open()
    }else{
      a.music={...m,stage:undefined}
      a.reattach({...baseline,stage:undefined,mode:'orbit'})
    }
    const after=a.music
    undoable(next?'已移除音轨':'已还原单曲','restoreStage',()=>{
      if(a.tasks.locked||a.music!==after)return
      a.music=m;a.reattach(s);this.open()
    })
  }
  private get mix(){return this.a.s.stage!}
  private get current(){return selected(this.mix)}
  private cancel(){
    if(!this.draft)return
    this.a.cancelDraft();this.draft=undefined
    if(dialogPage()==='stage')this.sync()
  }
  private edit(layout:StageMix,commit=true,engage=true){
    const a=this.a
    const before=this.draft??previous(a.s)
    if(commit){
      if(this.history.length===32)this.history.shift()
      this.history.push(before)
      this.draft=undefined
    }else this.draft=before
    a.change(engage?{stage:layout,mode:'stage',spatial:true}:{stage:layout},true,commit)
    this.sync()
  }
  private update(patch:Partial<ObjectMix>,commit=true,i=this.mix.focus,engage=true){
    const s=this.mix
    const tracks=s.tracks.slice()
    tracks[i]={...tracks[i],...patch}
    this.edit({...s,tracks,focus:i},commit,engage)
  }
  private focus(i:number){
    if(this.mix.focus===i)return
    this.a.change({stage:{...this.mix,focus:i}},false)
    this.sync()
  }
  private slider(id:string,move:(value:number,commit:boolean)=>void){
    const input=field(id)
    let dragging=false,dirty=false
    input.onpointerdown=()=>{dragging=true;dirty=false}
    input.oninput=()=>{dirty=dragging;move(input.valueAsNumber,!dragging)}
    input.onpointerup=()=>{dragging=false;if(dirty)move(input.valueAsNumber,true);dirty=false}
    input.onlostpointercapture=input.onpointercancel=()=>{
      if(dragging&&dirty)this.cancel()
      dragging=dirty=false
    }
  }

  open(){
    const a=this.a,st=a.music.stage
    if(!st||!a.s.stage)return
    openPanel('stage','多轨混音','Layers',stageView(st),true)
    this.history=[];this.moving=false
    this.canvas=new StageMap(()=>a.s,i=>this.focus(i),(p,commit)=>this.update(p,commit),()=>this.cancel())
    const dialog=$<HTMLDialogElement>('dialog')
    dialog.oncancel=e=>{
      e.preventDefault()
      if(this.canvas?.active)this.canvas.abort()
      else if(this.draft)this.cancel()
      else close()
    }
    onPanelExit(()=>{
      this.canvas?.dispose();this.canvas=undefined
      if(this.draft){this.draft=undefined;a.cancelDraft()}
      this.history=[]
    })
    bind('stageUndo',()=>{
      const prior=this.history.pop()
      if(prior){a.change(prior);this.sync()}
    })
    bind('stagePlay',()=>void a.playPause())
    bind('stageRaw',()=>{a.compare(true);this.sync()})
    bind('stageWet',()=>{a.change({mode:'stage',spatial:true});this.sync()})
    bind('stageAdd',()=>field('layersFile').click())
    bind('stageOutputs',()=>a.tasks.exportDialog(false,true))
    bind('stageDone',close)
    bind('stageReset',()=>void this.remove(true))
    bind('removeVoice',()=>void this.remove(false))
    bind('stageBass',()=>this.edit({...this.mix,anchor:!this.mix.anchor}))
    const seek=field('stageSeek')
    seek.max=String(a.duration)
    seek.onpointerdown=()=>{this.moving=true}
    seek.oninput=()=>{
      if(this.moving){this.time(seek.valueAsNumber);this.canvas?.paint(seek.valueAsNumber)}
      else a.seek(seek.valueAsNumber)
    }
    seek.onpointerup=()=>{this.moving=false;a.seek(seek.valueAsNumber)}
    seek.onpointercancel=seek.onlostpointercapture=()=>{this.moving=false;this.transport()}
    st.names.forEach((_,i)=>{
      bind('select'+i,()=>this.focus(i))
      bind('silence'+i,()=>{
        const t=this.mix.tracks[i]
        this.update({mute:!t.mute,solo:false},true,i,false)
      })
      bind('isolate'+i,()=>{
        const t=this.mix.tracks[i]
        this.update({solo:!t.solo,mute:false},true,i,false)
      })
      this.slider('gain'+i,(gain,commit)=>this.update({gain,mute:false},commit,i,false))
      field('gain'+i).ondblclick=()=>this.update({gain:100,mute:false},true,i,false)
    })
    const preset=(look:Look)=>arrange(look,st.names.length,st.source==='quartet')
    field('placement').onchange=()=>{
      const layout=preset(field('placement').value as Look)
      layout.focus=this.mix.focus;layout.anchor=this.mix.anchor
      layout.tracks.forEach((v,i)=>{
        const {gain,mute,solo,start,low,mid,high}=this.mix.tracks[i]
        Object.assign(v,{gain,mute,solo,start,low,mid,high})
      })
      this.edit(layout)
    }
    field('route').onchange=()=>{
      const path=field('route').value as Motion
      const {az,el,dist,points}=this.current
      this.update({path,points:path==='draw'&&!points?.length?[point(az,el,dist)]:points})
    }
    for(const k of keys)this.slider('layer-'+k,(v,commit)=>this.update({[k]:v},commit))
    bind('trackSync',()=>this.update({period:this.current.period?0:a.s.period}))
    bind('trackReverse',()=>this.update({reverse:!this.current.reverse}))
    bind('pointAdd',()=>{
      const {az,el,dist,points=[]}=this.current
      if(points.length<8)this.update({points:[...points,point(az,el,dist)]})
    })
    bind('pointUndo',()=>this.update({points:this.current.points?.slice(0,-1)}))
    bind('pointClear',()=>this.update({points:[]}))
    bind('resetVoice',()=>this.update({...preset(this.mix.look).tracks[this.mix.focus],points:undefined}))
    const place=(x:number)=>{
      if(!Number.isFinite(x)||this.mix.focus<extraFrom(st)){this.sync();return}
      const length=st.parts[this.mix.focus-1][0].length/a.music.rate
      this.update({start:clamp(x,-length+1/a.music.rate,a.duration-1/a.music.rate)},true,this.mix.focus,false)
    }
    bind('clipA',()=>place(a.s.a));bind('clipZero',()=>place(0))
    bind('clipNow',()=>place(a.engine.time))
    const start=field('clipStart')
    start.onchange=()=>place(start.valueAsNumber)
    start.onkeydown=e=>{if(e.key==='Enter')start.blur()}
    bind('trackFlat',()=>{
      const {width,send}=preset(this.mix.look).tracks[this.mix.focus]
      this.update({low:0,mid:0,high:0,width,send})
    })
    this.sync()
  }
  private sync(){
    const a=this.a,m=this.mix,t=this.current,st=a.music.stage!
    const i=m.focus,n=t.points?.length??0
    checked('stageBass',m.anchor)
    disabled('stageUndo',!this.history.length)
    visible('stageAdd',m.tracks.length<MAX_TRACKS)
    const file=i>=extraFrom(st)
    visible('removeVoice',file);visible('placeClip',file)
    if(file){
      visible('clipA',a.s.scoped)
      const start=field('clipStart')
      if(document.activeElement!==start)start.value=String(Number(t.start.toFixed(3)))
      const length=st.parts[i-1][0].length/a.music.rate
      const clipped=t.start+length>a.duration||t.start<0
      setText('clipSpan',seconds(Math.max(0,t.start),2)+' – '+seconds(Math.min(a.duration,t.start+length),2)+
        (clipped?' · 超出主轨的部分不播放':''))
    }
    setText('selectedIndex',String(i+1));setText('selectedName',st.names[i])
    $('selectedIndex').dataset.voice=String(i)
    field('placement').value=m.look
    field('route').value=t.path
    m.tracks.forEach((v,j)=>{
      pressed('select'+j,i===j)
      $('strip'+j).classList.toggle('is-current',i===j)
      $('strip'+j).classList.toggle('is-quiet',!trackAudible(m,j)||v.gain===0)
      pressed('isolate'+j,v.solo)
      const id='silence'+j
      if($(id).getAttribute('aria-pressed')!==String(v.mute)){
        pressed(id,v.mute);$(id).innerHTML=icon(v.mute?'VolumeX':'Volume2',17)
      }
      mark(field('gain'+j),v.gain,v.gain+'%');setText('level'+j,v.gain+'%')
    })
    visible('routeTools',t.path!=='still');visible('waypoints',t.path==='draw')
    setText('pointAdd','记下位置 '+n+' / 8')
    disabled('pointAdd',n>=8);disabled('pointUndo',!n);disabled('pointClear',!n)
    pressed('trackSync',!t.period);pressed('trackReverse',t.reverse)
    pressed('stageRaw',a.bypass);pressed('stageWet',!a.bypass)
    for(const k of keys){
      const v=k==='period'?(t.period||a.s.period):t[k]
      const value=Number(v.toFixed(2))+scales[k][4]
      setText('value-'+k,value)
      mark(field('layer-'+k),v,value)
    }
    const partial=st.from>0||st.to<a.music.main[0].length
    const hint=partial?'分轨范围为 '+seconds(st.from/a.music.rate)+' – '+seconds(st.to/a.music.rate)+'，其余归入其他乐器。':
      st.source==='quartet'?'四轨由本机分离，独听时可能有少量串音。':'混音以主轨时长为准，添加的音轨可单独调整起点。'
    setText('stageHint',t.path==='draw'?'拖动编号或调整滑杆，记下至少两个不同位置，就会依次循环。':
      a.bypass?'正在听原声，点「混音」返回空间试听。':
      a.s.mode!=='stage'||!a.s.spatial?'点「混音」启用多轨空间。调整位置也会自动开启。':
      '拖动图中编号调整位置。'+hint)
    this.canvas?.path()
    this.transport()
  }
  private time(t:number){
    const seek=field('stageSeek')
    setText('stageTime',seconds(Math.floor(t)))
    mark(seek,t,seconds(t,1))
  }
  transport(){
    const page=dialogPage()
    if(page!=='stage'&&page!=='height')return
    const a=this.a,play=a.engine.playing
    const el=$(page==='stage'?'stagePlay':'orbitListen')
    if(!el)return
    if(el.dataset.playing!==String(play)){
      el.dataset.playing=String(play)
      el.innerHTML=icon(play?'Pause':'Play',16,true)+(play?'暂停':'试听')
    }
    if(page==='stage'&&!this.moving&&!document.hidden&&this.canvas){
      this.time(a.engine.time)
      this.canvas.paint(a.engine.time)
    }
  }
}
