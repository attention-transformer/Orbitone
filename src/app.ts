import {site} from './site'
import {arrange,drySum,mixedStage} from './stage'
import {prepareAudio} from './prepare'
import {Production} from './session'
import {DuoStudio} from './duo-studio'
import {Soundstage} from './soundstage'
import {Audition} from './audition'
import {importFiles} from './imports'
import {Engine} from './engine'
import {tones,repeats,clamp,cleanSettings,defaults,durationOf,seconds,parseTime,baseStats,isDual,changed,Edits,type Mix,type Settings,type AudioData,type Analysis,type Moment,type Stereo} from './model'
import {Field} from './visualizer'
import {Timeline} from './timeline'
import { $,all,attr,bind,checked,disabled,field,label,pressed,rangeFill,screen,setText,visible } from './screen'
import {Library,audioFile,protectedFile,cover,local,keep,parseLrc,lineAt,readLrc,type Song,type Line} from './library'
import {icon,esc} from './icons'
import {toast,problem,dialogPage,undoable,dismissUndo,confirmPanel} from './dialog'
import {Panels} from './panels'
import {Tasks} from './tasks'

const empty:Stereo=[new Float32Array(1),new Float32Array(1)]
export class Studio {
  library=new Library()
  engine=new Engine()
  song=this.library.items[0]
  music:AudioData={main:empty,rate:48000,kind:'original'}
  analysis:Analysis={peaks:new Float32Array(0),stats:baseStats,regions:[]}
  s:Settings=defaults(100)
  bypass=false
  matchLevel=local('matchLevel',false)
  volume=clamp(Number(local('volume',66)),0,100)
  muted=false
  busy=false
  ready=false
  importing=false
  serial=0
  pairTitle=''
  restoration=''
  lines:Line[]=[]
  lyricIndex=-2
  showLyrics=true
  field=new Field()
  timeline=new Timeline({
    settings:()=>this.s, duration:()=>this.duration, pcm:()=>this.music.main, position:()=>this.engine.time,
    seek:t=>this.seek(t), cancel:()=>this.cancelDraft(),region:(a,b,finish)=>this.setRegion(a,b,finish)
  })
  panels=new Panels(this)
  tasks=new Tasks(this)
  production=new Production(this)
  soundstage=new Soundstage(this)
  duo=new DuoStudio(this)
  edits=new Edits()
  audition=new Audition(this)
  private preview?:{settings:Settings,bypass:boolean,position:number}
  private priorPlay?:boolean
  private rememberTimer=0
  private rememberedAt=0
  private ended=false
  private paint=0
  private waveChanged=false
  private fieldChanged=false
  private fieldVisible=true
  private clockText=''
  get duration(){return this.ready?durationOf(this.music):this.song.duration||1}
  get mix():Mix{
    const s=this.s
    return {...s,bypass:this.bypass,matchLevel:this.matchLevel,restoredSource:!!this.music.reference,
      mixedSource:this.music.stage?!drySum(this.music.stage)||mixedStage(s.stage):
        this.music.kind==='pair'||s.muteA||s.muteB||s.gainA!==100||s.gainB!==100}
  }
  get isLibrary(){return !$('library').hidden}
  get pairLabels(){
    return this.music.kind==='vocals'?['人声','伴奏']:this.music.kind==='pair'?[this.song.title,this.pairTitle]:['左声道','右声道']
  }
  async boot(){
    this.engine.onUpdate=m=>this.tick(m)
    this.engine.onError=problem
    this.wire()
    new IntersectionObserver(([entry])=>{
      this.fieldVisible=entry.isIntersecting
      if(!this.fieldVisible)this.field.suspend()
      else if(this.ready)this.drawSoon(false,true)
    }).observe($('visual'))
    this.syncVolume()
    this.loading(true)
    await this.library.open()
    const selected=this.library.items.find(t=>t.id===local('current',''))||this.library.items[0]
    if(!await this.load(selected,false,true) && !selected.demo)await this.load(this.library.items.find(t=>t.id==='solar')!)
    if(!this.library.saved)toast('浏览器未开放本地存储，导入内容仅在当前页面有效。',false,5400)
    document.fonts.ready.then(()=>this.timeline.prepare())
    if(location.hash==='#duo'&&this.ready&&!dialogPage())this.duo.open()
  }
  loading(value:boolean,text='正在分析音频'){
    this.busy=value;setText('loadingText',text)
    visible('loading',value)
    if(site)visible('demoRetry',!value&&!this.ready&&!this.importing)
    for(const key of ['play','produce','export','previous','next','duo'])disabled(key,value||!this.ready)
    $('inspector').inert=value||!this.ready
    $('loading').setAttribute('aria-busy',String(value))
  }
  private intro?:AbortController
  private saveSoon(){
    clearTimeout(this.rememberTimer)
    const id=this.song.id
    this.rememberTimer=window.setTimeout(()=>{if(id===this.song.id)this.persist()},350)
  }
  persist(){
    if(!this.ready)return
    clearTimeout(this.rememberTimer)
    this.song.settings=this.audition.forSave(this.preview?.settings??this.s)
    this.song.position=this.audition.position??this.preview?.position??(this.engine.now.ended?0:this.engine.time)
    keep('current',this.song.id)
    void this.library.put(this.song)
  }
  async load(song:Song,play=false,initial=false,buffer?:Stereo):Promise<boolean>{
    if(this.tasks.locked){toast('当前任务正在使用这首歌，请先完成或取消任务。',true);return false}
    dismissUndo()
    const token=++this.serial
    const previous=this.song
    const discard=this.ready&&!await this.library.settled(previous)
    if(discard&&!await confirmPanel('当前混音还没保存','切换歌曲会丢失本次修复或分轨。取消后可先导出音频。','仍然切换','TriangleAlert'))return false
    if(token!==this.serial||this.tasks.locked)return false
    if(this.ready){this.cancelDraft();this.persist()}
    this.engine.pause()
    const intro=site&&song.demo&&!this.ready?new AbortController():undefined
    this.intro=intro
    this.loading(true,intro?'正在加载试听曲，可直接导入音频':'读取音频与分析重复段')
    if(play)void this.engine.unlock().catch(problem)
    try {
      if(song.duration>1800)throw Error('当前支持 30 分钟内的音频，请先截取需要的片段。')
      const source=buffer?undefined:await this.library.read(song,intro?.signal)
      if(token!==this.serial)return false
      if(intro)setText('loadingText','正在生成波形')
      const decoded=buffer??await this.engine.decode(source!)
      if(token!==this.serial)return false
      const frames=decoded[0].length
      const [{analysis,main,ready},restore,oldSettings]=await Promise.all([
        this.engine.analyze(decoded),this.library.readMix(song,frames,this.engine.rate).catch(()=>undefined),
        discard?this.library.previousSettings(previous):undefined
      ])
      const saved=restore?.(main)
      const prepared=saved&&ready?await prepareAudio(saved.music,undefined,ready):ready
      if(token!==this.serial)return false
      if(discard)this.library.discardChanges(previous,oldSettings)
      this.audition.discard()
      this.production.clear()
      this.music=saved?.music||{main,kind:'original',rate:this.engine.rate}
      this.ready=true
      this.song=song;this.song.duration=this.duration
      this.analysis=analysis
      const s=this.s=cleanSettings(song.settings||{},this.duration)
      if(this.music.stage){
        const st=this.music.stage
        if(s.stage?.tracks.length!==st.names.length)s.stage=arrange('studio',st.names.length,st.source==='quartet')
      }else {s.stage=undefined;if(s.mode==='stage')s.mode='orbit'}
      this.pairTitle=saved?.pairTitle||'';this.restoration=saved?.restoration||'';this.bypass=false
      if(song.hasMix&&!saved){
        Object.assign(s,{muteA:false,muteB:false,gainA:100,gainB:100})
        toast('未找到上次的分轨或修复数据，已加载原始音频。',true)
      }
      this.lines=parseLrc(song.lyrics||'');this.lyricIndex=-2;this.showLyrics=true
      let position=initial?clamp(song.position||0,0,this.duration):0
      if(position>=this.duration-.01)position=0
      // Cue one built-in demonstration at the first detected refrain.
      // Imported songs always start in full-track mode unless edited.
      if(!song.settings && song.id==='solar'&&analysis.regions[0]){
        const r=analysis.regions[0]
        s.a=r.start;s.b=r.end;s.scoped=true;s.repeat='region'
      }
      if(s.repeat==='region'&&(position<s.a||position>=s.b))position=s.a
      this.ended=false;this.priorPlay=undefined
      this.engine.load(this.music,this.mix,analysis.stats,position,false,prepared)
      this.timeline.set(analysis.peaks)
      this.renderSong()
      this.refresh()
      this.persist()
      if(this.isLibrary)this.panels.list()
      if(play)await this.engine.play().catch(problem)
      return true
    } catch(e) {
      if(token===this.serial){
        if(!this.ready)this.ready=false
        problem(e)
      }
      return false
    } finally {
      if(intro===this.intro)this.intro=undefined
      if(token===this.serial)this.loading(false)
    }
  }
  renderSong(){
    const song=this.song
    setText('title',song.title);$('title').title=song.title
    setText('artist',song.demo?'Orbitone 原创试听':song.artist);setText('format',song.format);setText('quality',song.quality)
    const src=cover(song)
    const art=$<HTMLImageElement>('cover')
    if(art.getAttribute('src')!==src)art.src=src
    setText('total',seconds(this.duration))
    pressed('favorite',song.favorite);label('favorite',song.favorite?'取消收藏':'加入收藏')
    document.title=song.title+' — Orbitone'
    if('mediaSession' in navigator&&'MediaMetadata' in window){
      try{navigator.mediaSession.metadata=new MediaMetadata({title:song.title,artist:song.artist,album:song.album||'Orbitone',artwork:[{src}]})}catch{}
    }
  }
  syncVolume(){
    this.engine.volume=this.muted?0:this.volume/100
    field('volume').value=String(this.muted?0:this.volume);rangeFill(field('volume'))
    const silent=this.muted||!this.volume
    const sound=silent?'VolumeX':this.volume>48?'Volume2':'Volume1'
    if($('mute').dataset.sound!==sound){$('mute').dataset.sound=sound;$('mute').innerHTML=icon(sound,20)}
    label('mute',silent?'取消静音（M）':'静音（M）')
    if(!this.muted)keep('volume',this.volume)
  }
  flipMute(){
    if(this.volume===0){this.volume=55;this.muted=false}else this.muted=!this.muted
    this.syncVolume()
  }
  async playPause(){
    if(!this.ready||this.busy)return
    try{
      if(this.engine.playing||this.engine.starting){this.engine.pause();this.persist()}
      else {
        const pending=window.setTimeout(()=>{
          if(this.engine.starting){attr($('play'),'aria-busy','true');label('play','正在启动，点按取消')}
        },85)
        try{await this.engine.play()}finally{clearTimeout(pending)}
      }
    }catch(e){problem(e)}
    finally{
      if(!this.engine.starting){
        $('play').removeAttribute('aria-busy')
        label('play',this.engine.playing?'暂停（空格）':'播放（空格）')
      }
    }
  }
  async step(dir:number,automatic=false){
    if(this.busy||!this.ready)return
    if(automatic&&!await this.library.settled(this.song)){
      toast('混音尚未保存，已暂停自动切歌。请先导出需要的结果。',true)
      return
    }
    const items=this.library.items,j=items.findIndex(t=>t.id===this.song.id)+dir
    if(automatic && (this.tasks.locked || j===items.length&&this.s.repeat!=='queue')){
      this.engine.seek(0);this.persist();return
    }
    const next=items[(j+items.length)%items.length]
    if(next===this.song){this.seek(0);await this.engine.play();return}
    const queue=this.s.repeat==='queue'
    const loaded=await this.load(next,true)
    if(loaded && queue && this.s.repeat!=='region')this.change({repeat:'queue'},false)
  }
  seek(t:number){
    if(!this.ready||this.busy)return
    t=clamp(t,0,this.duration)
    if(this.s.repeat==='region'&&(t<this.s.a||t>=this.s.b))this.change({repeat:'off'},false)
    this.edits.record({});this.engine.seek(t);this.drawSoon(true,true);this.saveSoon()
  }
  private beginDraft(){
    this.preview??={settings:this.s,bypass:this.bypass,position:this.engine.time}
  }
  cancelDraft(){
    if(!this.preview)return
    const {settings,bypass,position}=this.preview
    this.preview=undefined;this.s=settings;this.bypass=bypass
    this.engine.apply(this.mix)
    if(!this.engine.playing)this.engine.seek(position)
    this.refresh()
  }
  change(partial:Partial<Settings>,monitor=true,save=true,slider?:keyof Settings,audition=false){
    const before=this.s,wasBypassed=this.bypass
    if(save){
      this.preview=undefined;dismissUndo()
      if(!audition&&(partial.a!==undefined||partial.b!==undefined||partial.scoped!==undefined||partial.repeat!==undefined))
        this.audition.discard()
      this.edits.record(partial)
    }else this.beginDraft()
    if(monitor)this.bypass=false
    this.s=changed(this.s,partial,this.duration)
    this.engine.apply(this.mix)
    const stable=before.scoped===this.s.scoped&&this.bypass===wasBypassed&&before.spatial===this.s.spatial&&
      before.enhance===this.s.enhance&&before.muteA===this.s.muteA&&before.muteB===this.s.muteB
    if(stable&&!save&&partial.stage){
      this.drawSoon(false,!this.engine.playing)
    }else if(stable&&!save&&partial.a!==undefined){
      this.setBounds()
      if(!this.isLibrary&&!document.hidden)this.timeline.draw(true)
      this.drawSoon(false,false)
    }else if(stable&&slider&&before.beats===this.s.beats){
      this.renderRanges(document,slider)
      if(slider==='period')this.updatePresets()
      this.drawSoon(false,!this.engine.playing)
    }else this.refresh()
    if(save)this.saveSoon()
  }
  setRegion(a:number,b:number,finish=true){
    this.change({scoped:true,a,b},true,finish)
    if(finish&&!this.engine.playing)this.seek(this.s.a)
  }
  setScope(on:boolean){
    if(!on){
      this.change({scoped:false,repeat:this.s.repeat==='region'?'off':this.s.repeat});return
    }
    if(this.s.a<=0 && this.s.b>=this.duration){
      const start=clamp(this.engine.time,0,Math.max(0,this.duration-.5))
      this.setRegion(start,Math.min(this.duration,start+20))
    }else this.change({scoped:true})
  }

  loopRegion(){
    if(!this.s.scoped)this.setScope(true)
    const on=this.s.repeat!=='region'
    this.change({repeat:on?'region':'off'},false)
    if(on&&(this.engine.time<this.s.a||this.engine.time>=this.s.b))this.engine.seek(this.s.a)
  }
  renderRanges(root:ParentNode=document,only?:keyof Settings){
    const s=this.s
    setText('heightText',s.tilt?'立体轨迹':s.elevation?s.elevation+'°':'水平')
    const ranges=only?[field('r-'+only)]:all<HTMLInputElement>('input[data-setting]',root)
    for(const el of ranges){
      const key=el.dataset.setting as keyof Settings
      const value=Number(this.s[key]);if(!Number.isFinite(value))continue
      if(Number(el.value)!==value)el.value=String(value)
      rangeFill(el)
      let n=key==='fade'?value.toFixed(2):Number(el.step)<1?value.toFixed(1):String(value)
      if(el.dataset.unit==='dB'&&value>0)n='+'+n
      const unit=key==='period'&&this.s.mode!=='orbit'?'秒/轮':el.dataset.unit
      if(key==='period'){
        if(Math.abs(value-Number(n))>.0001)n=value.toFixed(2)
        if(document.activeElement!==field('cycleValue'))field('cycleValue').value=n
        setText('cycleUnit',unit||'')
      }else if($('v-'+key)){
        const v=$('v-'+key),markup=n+(unit==='%'?'%':'<small>'+esc(unit||'')+'</small>')
        if(v.innerHTML!==markup)v.innerHTML=markup
      }
      attr(el,'aria-valuetext',n+' '+(unit||''))
      if(el.oninput)continue
      let gesture=false,move:Partial<Settings>|undefined
      el.onpointerdown=()=>{gesture=true;move=undefined}
      el.onpointerup=()=>{
        gesture=false
        if(move)this.change(move,true,true,key)
        move=undefined
      }
      el.onpointercancel=el.onlostpointercapture=()=>{
        if(gesture&&move)this.cancelDraft()
        gesture=false;move=undefined
      }
      el.oninput=()=>{
        const delta:Partial<Settings>={[key]:Number(el.value)}
        if(['period','distance','strength','room','elevation','tilt'].includes(key))delta.spatial=true
        if(['toneAmount','width','bass','air','presence'].includes(key))delta.enhance=true
        if(key==='gainA')delta.muteA=false
        if(key==='gainB')delta.muteB=false
        if(gesture)move=delta
        this.change(delta,true,!gesture,key)
      }
      el.ondblclick=()=>{
        const value=defaults(this.duration)[key]
        this.change({[key]:value})
      }
    }
  }
  refresh(){
    const s=this.s,dual=isDual(s.mode),fixed=s.mode==='fixed',surround=s.mode==='orbit'||s.mode==='stage'
    for(const [id,on] of Object.entries({effect:!this.bypass,original:this.bypass,full:!s.scoped,part:s.scoped,repeatPart:s.repeat==='region',
      cw:!s.reverse,ccw:s.reverse,stageMode:s.mode==='stage',orbitMode:s.mode==='orbit',swingMode:s.mode==='swing',crossMode:dual,lockSides:fixed,
      repeat:s.repeat!=='off',lyrics:!!this.lines.length&&this.showLyrics}))pressed(id,on)
    checked('matchLevel',this.matchLevel)
    label('original',this.matchLevel?'原声对比，已匹配试听音量（B）':'原声对比（B）')
    checked('spatial',s.spatial);checked('enhance',s.enhance)
    $('spaceOptions').classList.toggle('inactive',!s.spatial)
    visible('fixedRow',dual)
    visible('bounds',s.scoped)
    visible('field-period',!fixed)
    visible('field-distance',surround)
    visible('stageMode',!!this.music.stage)
    visible('heightMode',s.mode==='orbit')
    $('modes').classList.toggle('arranged',!!this.music.stage)
    setText('mixTitle',this.music.stage?'多轨混音':'双轨混音')
    setText('produceTitle',this.production.hasResult?'制作结果':'一键制作')
    this.production.sync()
    visible('field-strength',true)
    setText('quickMix',this.music.stage?'第一轨 / 其余轨':this.music.kind==='vocals'?'人声 / 伴奏':this.music.kind==='pair'?'音轨 A / 音轨 B':'左声道 / 右声道')
    setText('directionLabel',surround?'旋转方向':fixed?'声道分配':'起始方向')
    if($('directionLabel').dataset.mode!==s.mode){
      $('directionLabel').dataset.mode=s.mode
      $('cw').innerHTML=icon(surround?'RotateCw':'ArrowLeft',14)+'<span>'+(surround?'顺时针':fixed?'A 左':'从左')+'</span>'
      $('ccw').innerHTML=icon(surround?'RotateCcw':'MoveRight',14)+'<span>'+(surround?'逆时针':fixed?'A 右':'从右')+'</span>'
      $('field-period').querySelector('label')!.textContent=s.mode==='stage'?'全局速度':s.mode==='orbit'?'旋转速度':s.mode==='swing'?'往返速度':'交换速度'
      $('field-strength').querySelector('label')!.textContent=surround?'环绕强度':dual?'分离强度':'摆动幅度'
    }
    const bpm=s.bpm||this.analysis.pulse?.bpm
    setText('tempoDisplay',s.beats?s.beats+' 拍':bpm?Math.round(bpm)+' BPM':'跟拍')
    $('beatSync').classList.toggle('linked',!!s.beats)
    label('beatSync',$('tempoDisplay').textContent+'，'+(s.beats?'已按 '+bpm+' BPM 跟拍，点此调整':'按音乐节拍设置运动速度'))
    setText('profile',this.restoration?'已修复':s.enhance?tones[s.tone]:'已关闭')
    setText('stemName',this.music.stage?this.music.stage.names.length+' 条音轨':this.music.kind==='vocals'?'人声与伴奏':this.music.kind==='pair'?'两条音轨':this.song.channels===1?'单声道':'原始声道')
    if($('repeat').dataset.repeat!==s.repeat){
      $('repeat').dataset.repeat=s.repeat
      $('repeat').innerHTML=icon(s.repeat==='track'?'Repeat1':s.repeat==='off'?'ListStart':'Repeat',19)
    }
    label('repeat',repeats[s.repeat]+'，切换播放模式')
    this.audition.update()
    this.updatePresets()
    this.setBounds()
    this.renderRanges()
    this.panels.update()
    this.drawSoon(true,true)
  }
  private setBounds(){
    for(const [key,v] of [['boundA',this.s.a],['boundB',this.s.b]] as const){
      const el=field(key),value=seconds(v,2)
      if(document.activeElement!==el&&el.value!==value)el.value=value
    }
  }
  private updatePresets(){
    for(const item of all('[data-period]'))attr(item,'aria-pressed',String(Number(item.dataset.period)===this.s.period))
  }
  private drawSoon(wave:boolean,field:boolean){
    if(document.hidden||this.isLibrary)return
    this.waveChanged||=wave;this.fieldChanged||=field
    if(this.paint)return
    this.paint=requestAnimationFrame(()=>{
      this.paint=0
      if(document.hidden||this.isLibrary)return
      const m=this.engine.now
      if(this.waveChanged||!this.timeline.dragging)this.timeline.draw(this.waveChanged)
      if(this.fieldVisible)this.field.draw(this.mix,m,this.engine.analyzer,this.fieldChanged)
      this.waveChanged=false;this.fieldChanged=false
    })
  }
  private tick(m:Moment){
    if(!this.ready)return
    if(m.playing!==this.priorPlay){
      $('play').innerHTML=icon(m.playing?'Pause':'Play',26,true)
      label('play',m.playing?'暂停（空格）':'播放（空格）')
      this.priorPlay=m.playing
      if('mediaSession' in navigator)navigator.mediaSession.playbackState=m.playing?'playing':'paused'
      this.panels.updatePlaying()
      this.production.sync()
      this.audition.update()
    }
    this.soundstage.transport()
    const text=seconds(Math.floor(m.position))
    if(text!==this.clockText){setText('elapsed',text);this.clockText=text}
    if(!document.hidden){
      this.drawSoon(false,!m.playing)
      if(!this.isLibrary||dialogPage()==='lyrics')this.updateLyrics()
    }
    if(m.playing && Date.now()-this.rememberedAt>6500){this.rememberedAt=Date.now();this.saveSoon()}
    if(m.ended && !this.ended && !this.busy){
      this.ended=true
      queueMicrotask(()=>{if(this.ended&&!this.engine.playing)this.step(1,true).catch(problem)})
    }else if(!m.ended)this.ended=false
  }
  updateLyrics(force=false){
    const i=lineAt(this.lines,this.engine.time)
    if(!force&&this.lyricIndex===i)return
    this.lyricIndex=i
    const line=this.showLyrics?this.lines[i]?.text:''
    setText('lyricLine',line||'')
    visible('lyricLine',!!line)
    visible('signalNote',!line&&!!$('signalNote').textContent)
    this.panels.followLyrics(i)
  }
  addLyrics(text:string){
    const lines=parseLrc(text)
    if(!lines.length){toast('未找到时间标签，请导入带 [分:秒] 的 LRC 歌词。',true);return}
    this.lines=lines;this.song.lyrics=text;this.showLyrics=true
    this.updateLyrics(true);this.refresh();this.persist();toast('已添加 '+lines.length+' 行同步歌词')
  }
  reattach(partial:Partial<Settings>={},since=this.edits.version,prepared?:AudioData){
    const m=this.engine.now
    const defaults=this.edits.untouched(since,partial)
    if(this.edits.version===since)this.bypass=false
    this.edits.record(defaults)
    this.s=changed(this.s,defaults,this.duration)
    if(this.preview)this.preview.settings=changed(this.preview.settings,defaults,this.duration)
    this.engine.load(this.music,this.mix,this.analysis.stats,m.position,m.playing,prepared)
    this.refresh()
    this.song.settings=this.audition.forSave(this.preview?.settings??this.s)
    const key=this.song.id
    this.library.saveMix(this.song,this.music,this.pairTitle,this.restoration).then(ok=>{
      if(!ok&&this.song.id===key)toast('本机存储空间不足，当前混音只保留到换歌前，请及时导出。',true,6400)
    }).catch(problem)
    keep('current',this.song.id)
  }
  async importFiles(files:File[]){
    // An explicit local import takes priority over the first network demo.
    if(this.intro&&!this.importing&&files.some(f=>f.size&&audioFile(f)&&!protectedFile(f.name))){
      this.serial++;this.intro.abort();this.intro=undefined
      this.loading(false)
      visible('demoRetry',false)
    }
    try{await importFiles(this,files)}
    finally{if(site&&!this.ready&&!this.busy&&!this.importing)visible('demoRetry',true)}
  }
  private systemTheme=matchMedia('(prefers-color-scheme: light)')
  private applyTheme(){
    const choice=local<string>('theme','system')
    const light=choice==='light'||choice!=='dark'&&this.systemTheme.matches
    const theme=light?'light':'dark'
    const root=document.documentElement
    if(root.dataset.theme!==theme){
      root.dataset.theme=theme
      this.field.recolor();this.timeline.recolor()
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',light?'#f7f6f3':'#0d0e10')
    $('theme').innerHTML=icon(light?'Moon':'Sun',19)
    label('theme',light?'切换到深色外观':'切换到浅色外观')
    checked('systemTheme',choice==='system')
  }
  useSystemTheme(){
    const mode=local<string>('theme','system')
    keep('theme',mode==='system'?document.documentElement.dataset.theme:'system')
    this.applyTheme()
  }
  private wire(){
    const compact=matchMedia('(max-width:640px)')
    const placeSpeed=()=>{
      const period=$('field-period'),options=$('spaceOptions')
      const dest=compact.matches?options.firstElementChild:$('field-strength')
      if(period===dest||period.nextElementSibling===dest)return
      if(options.moveBefore)options.moveBefore(period,dest)
      else if(period.contains(document.activeElement))period.addEventListener('focusout',placeSpeed,{once:true})
      else options.insertBefore(period,dest)
    }
    placeSpeed();compact.addEventListener('change',placeSpeed)
    this.applyTheme()
    this.systemTheme.addEventListener('change',()=>this.applyTheme())
    bind('theme',()=>{
      keep('theme',document.documentElement.dataset.theme==='light'?'dark':'light')
      this.applyTheme()
    })
    bind('play',()=>void this.playPause());bind('previous',()=>void this.step(-1));bind('next',()=>void this.step(1))
    bind('original',()=>this.compare(true));bind('effect',()=>this.compare(false))
    bind('favorite',()=>this.panels.like(this.song))
    bind('full',()=>this.setScope(false));bind('part',()=>this.setScope(true));bind('repeatPart',()=>this.loopRegion())
    this.audition.wire()
    bind('zoomWave',()=>this.timeline.toggleZoom())
    bind('spatial',()=>this.change({spatial:!this.s.spatial}))
    bind('enhance',()=>this.change({enhance:!this.s.enhance}))
    bind('reset',()=>this.reset())
    for(const x of all('[data-mode]'))x.onclick=()=>this.change({spatial:true,mode:x.dataset.mode as Settings['mode']})
    for(const x of all('[data-period]'))x.onclick=()=>this.change({spatial:true,period:Number(x.dataset.period)})
    const cycle=field('cycleValue')
    let canceled=false
    cycle.onfocus=()=>{canceled=false;cycle.select()}
    cycle.onkeydown=e=>{
      if(e.key==='Enter'||e.key==='Escape'){
        e.preventDefault()
        canceled=e.key==='Escape'
        if(canceled)this.cancelDraft()
        cycle.blur()
      }
      if(e.key==='ArrowUp'||e.key==='ArrowDown'){
        e.preventDefault()
        const delta=(e.key==='ArrowUp'?1:-1)*(e.shiftKey?1:.1)
        cycle.value=clamp((Number(cycle.value)||this.s.period)+delta,1,32).toFixed(1)
        this.change({period:Number(cycle.value),spatial:true},true,false)
      }
    }
    cycle.onblur=()=>{
      const value=Number(cycle.value.trim().replace(/[,，。]/g,'.'))
      if(!canceled){
        if(value>=1&&value<=32){
          if(this.preview||Math.abs(value-this.s.period)>.005)this.change({period:Math.round(value*100)/100,spatial:true})
        }else{this.cancelDraft();toast('每轮可以设置 1 到 32 秒，数值越小转得越快。',true)}
      }
      cycle.value=this.s.period.toFixed(this.s.period*10%1?2:1)
    }
    bind('cw',()=>this.change({reverse:false,spatial:true}));bind('ccw',()=>this.change({reverse:true,spatial:true}))
    bind('lockSides',()=>this.change(this.s.mode==='fixed'?{mode:'cross'}:{mode:'fixed',spatial:true}))
    bind('viewSwitch',()=>this.field.toggle())
    bind('duo',()=>this.duo.open())
    window.addEventListener('hashchange',()=>{if(location.hash==='#duo'&&this.ready&&!dialogPage())this.duo.open()})
    bind('expand',()=>this.immersive())
    bind('import',()=>field('files').click())
    if(site){
      bind('firstImport',()=>field('files').click())
      bind('retryDemo',()=>{if(!this.importing&&!this.busy)void this.load(this.library.items.find(t=>t.id==='solar')!,false,true)})
    }
    field('files').onchange=()=>{const f=field('files');void this.importFiles(Array.from(f.files||[])).catch(problem);f.value=''}
    field('lrcFile').onchange=async()=>{
      const f=field('lrcFile'),file=f.files?.[0];f.value=''
      if(file)try{this.addLyrics(await readLrc(file));if(dialogPage()==='lyrics')this.panels.lyrics()}catch(e){problem(e)}
    }
    const vol=field('volume')
    vol.oninput=()=>{this.muted=false;this.volume=Number(vol.value);this.syncVolume()}
    bind('mute',()=>{
      const little=matchMedia('(max-width:640px)').matches
      if(little&&!vol.parentElement!.classList.contains('popped')){vol.parentElement!.classList.add('popped');return}
      this.flipMute()
    })
    document.addEventListener('pointerdown',e=>{if(!(e.target as HTMLElement).closest('.volume'))vol.parentElement?.classList.remove('popped')})
    for(const id of ['boundA','boundB']){
      const el=field(id),start=id==='boundA'
      const clock=()=>seconds(start?this.s.a:this.s.b,2)
      el.onfocus=()=>el.select()
      el.onkeydown=e=>{
        if(e.key==='Enter'){e.preventDefault();el.blur()}
        if(e.key==='Escape'){e.preventDefault();el.value=clock();el.blur()}
      }
      el.onchange=()=>{
        if(el.value===clock())return
        const x=parseTime(el.value),gap=Math.min(this.duration,.1)
        if(!Number.isFinite(x)||x<0||x>this.duration+.005||(start?x>=this.s.b:x<=this.s.a))
          toast('请输入曲长内的有效时间，起点需早于终点。',true)
        else if((start?this.s.b-x:x-this.s.a)<gap-.005)
          toast('选段至少需要 0.1 秒，请调整起点或终点。',true)
        else this.setRegion(start?Math.min(x,this.s.b-gap):this.s.a,start?this.s.b:x)
        el.value=clock()
      }
    }
    window.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();if(!dialogPage())visible('drop',true)}})
    window.addEventListener('dragleave',e=>{if(!e.relatedTarget)visible('drop',false)})
    window.addEventListener('drop',e=>{
      e.preventDefault();visible('drop',false)
      if(!dialogPage()&&e.dataTransfer)void this.importFiles(Array.from(e.dataTransfer.files)).catch(problem)
    })
    document.addEventListener('keydown',e=>this.key(e))
    window.addEventListener('pagehide',()=>this.persist())
    window.addEventListener('blur',()=>this.timeline.cancel())
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){this.field.suspend();this.persist()}
      else if(this.ready){this.drawSoon(true,true);this.updateLyrics(true)}
    })
    if('mediaSession' in navigator){
      const register=(type:MediaSessionAction,f:MediaSessionActionHandler)=>{
        try{navigator.mediaSession.setActionHandler(type,d=>{if(dialogPage()==='duo')this.duo.media(type);else f(d)})}catch{}
      }
      register('play',()=>void this.engine.play().catch(problem));register('pause',()=>this.engine.pause())
      register('previoustrack',()=>void this.step(-1));register('nexttrack',()=>void this.step(1))
      register('seekto',d=>this.seek(d.seekTime??0))
      register('seekbackward',()=>this.seek(this.engine.time-5));register('seekforward',()=>this.seek(this.engine.time+5))
    }
    this.panels.wire();this.tasks.wire();this.production.wire();this.soundstage.wire()
  }
  private key(e:KeyboardEvent){
    if(e.ctrlKey||e.metaKey||e.altKey||dialogPage())return
    const node=e.target as HTMLElement
    if(node.closest('input,textarea,select,[contenteditable]'))return
    if(e.code==='Escape'){
      if(this.timeline.cancel())return
      if(this.audition.active){this.audition.finish(false);return}
      if(document.body.classList.contains('immersive'))this.immersive()
      else if(this.isLibrary)this.panels.showLibrary(false)
      return
    }
    if(e.key==='?'){this.panels.help();return}
    if(!this.ready||this.busy)return
    if(e.code==='Space'){
      if(e.repeat || (node.tagName==='BUTTON'&&node.matches(':focus-visible')))return
      void this.playPause()
    }else if(e.code==='ArrowRight'||e.code==='ArrowLeft'){
      const direction=e.code==='ArrowRight'?1:-1
      if(e.shiftKey)void this.step(direction);else this.seek(this.engine.time+5*direction)
    }else if(e.code==='KeyM')this.flipMute()
    else if(e.code==='KeyC')this.audition.begin()
    else if(e.code==='KeyL')this.loopRegion()
    else if(e.code==='KeyZ'){if(!this.s.scoped)this.setScope(true);this.timeline.toggleZoom()}
    else if(e.code==='KeyB')this.compare(!this.bypass)
    else if(e.code==='KeyF')this.immersive()
    else if(e.code==='KeyI')field('files').click()
    else if(e.code==='KeyP')this.production.start()
    else if(e.code==='KeyE')this.tasks.exportDialog()
    else if(e.code==='BracketLeft')this.setRegion(this.engine.time,Math.max(this.s.b,this.engine.time+.1))
    else if(e.code==='BracketRight')this.setRegion(Math.min(this.s.a,this.engine.time-.1),this.engine.time)
    else return
    e.preventDefault()
  }
  toggleMatch(){
    this.matchLevel=!this.matchLevel;keep('matchLevel',this.matchLevel)
    this.engine.apply(this.mix);this.refresh()
  }
  compare(original:boolean){this.edits.record({});this.bypass=original;this.engine.apply(this.mix);this.refresh()}
  immersive(){
    this.panels.showLibrary(false)
    const on=document.body.classList.toggle('immersive')
    $('expand').innerHTML=icon(on?'Minimize':'Maximize',18)
    label('expand',on?'退出沉浸模式（Esc）':'展开沉浸模式（F）')
    window.scrollTo({top:0,behavior:'instant'})
  }
  reset(){
    const previous={...this.s}, id=this.song.id
    const {a,b,scoped,repeat,fade}=this.s
    const st=this.music.stage
    const scene=st?{mode:'stage' as const,stage:arrange('studio',st.names.length,st.source==='quartet')}:{}
    this.change({...defaults(this.duration),...scene,a,b,scoped,repeat,fade})
    undoable('已重置音效，保留选段和音源','undoReset',()=>{if(this.song.id===id)this.change(previous)})
  }
}
const available=!!(window.AudioContext||window.webkitAudioContext)
screen(available)
if(available)void new Studio().boot().catch(problem)
