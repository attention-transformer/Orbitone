import {site} from './site'
import {Rows} from './rows'
import type {Studio} from './app'
import { $,all,bind,checked,disabled,field,label,pressed,setText,visible,rangeFill } from './screen'
import {icon,btn,toggle,slider,esc,type Glyph} from './icons'
import {toast,close,problem,undoable,confirmPanel,onPanelExit,openPanel,dialogPage} from './dialog'
import {type Song,cover,local} from './library'
import {tones,repeats,clamp,seconds,parseTime,type Tone,type Repeat} from './model'

const choices=(names:Record<string,string>,group:string)=>'<div class="segmented choices" role="group" aria-label="'+group+'">'+
  Object.entries(names).map(([key,name])=>'<button id="opt-'+key+'" data-option="'+key+'">'+esc(name)+'</button>').join('')+'</div>'
const detail=(k:string,value:string)=>'<div class="datum"><dt>'+esc(k)+'</dt><dd>'+esc(value)+'</dd></div>'
const listAction=(id:string,symbol:Glyph,title:string,hint:string)=>'<button class="list-action" id="'+id+'">'+icon(symbol,20)+'<span><strong>'+esc(title)+'</strong><small>'+esc(hint)+'</small></span>'+icon('ChevronRight',17)+'</button>'
export class Panels {
  private filter:'all'|'star'|'local'='all'
  private query=''
  private tracks:Song[]=[]
  private current?:Song
  private songs?:Rows
  private returnTo?:HTMLElement
  private lyricRows?:Rows
  private lyricIndices=new Map<number,number>()
  private lyricHold=0
  private earTimers:number[]=[]
  constructor(private app:Studio){}
  wire(){
    const a=this.app
    bind('navStudio',()=>this.showLibrary(false));bind('navLibrary',()=>this.showLibrary(!a.isLibrary))
    bind('queue',()=>this.showLibrary(!a.isLibrary))
    bind('help',()=>this.help());bind('headphoneTest',()=>this.headphones())
    bind('info',()=>this.info(a.song))
    bind('beatSync',()=>this.tempo())
    bind('lyrics',()=>this.lyrics());bind('lyricLine',()=>this.lyrics())
    bind('mastering',()=>this.mastering());bind('masterChevron',()=>this.mastering())
    bind('mixer',()=>this.mixer());bind('quickMix',()=>this.mixer())
    bind('repeat',()=>this.repeat());bind('editBounds',()=>this.bounds())
    $('dialog').addEventListener('close',()=>{for(const t of this.earTimers)clearTimeout(t);this.earTimers=[]})
  }
  showLibrary(on:boolean){
    if(on===this.app.isLibrary)return
    if(on)this.returnTo=document.activeElement as HTMLElement
    if(on && document.body.classList.contains('immersive'))this.app.immersive()
    if(on)this.app.field.suspend()
    visible('library',on)
    $('navStudio').removeAttribute('aria-current');$('navLibrary').removeAttribute('aria-current')
    $(on?'navLibrary':'navStudio').setAttribute('aria-current','page')
    label('navLibrary',on?'音乐库，返回工作台':'音乐库')
    pressed('queue',on)
    for(const selector of ['.now','.visual','.timeline']){
      const el=document.querySelector<HTMLElement>(selector)!
      el.inert=on;el.style.visibility=on?'hidden':''
    }
    if(on){
      $('library').innerHTML=[
        '<div class="section-head"><h2>音乐库</h2><span class="count" id="count"></span><div class="push"></div>',
        btn('libHelp','CircleHelp','使用帮助'),btn('libClose','X','返回工作台'),'</div>',
        '<div class="lib-tools">',choices({all:'全部',star:'收藏',local:'本地'},'音乐库分类'),
        '<label class="search">'+icon('Search',16)+'<input id="search" type="search" placeholder="搜索歌曲或歌手" autocomplete="off" aria-label="搜索歌曲或歌手"></label></div>',
        '<div class="song-list" id="list"></div>',
        '<div class="lib-foot"><span>'+icon('CloudOff',15)+(this.app.library.saved?'仅保存在当前浏览器':'本次会话有效')+'</span><button class="text-btn" id="libBatch">'+icon('Download',15)+'批量导出</button></div>'
      ].join('')
      field('search').value=this.query
      bind('libHelp',()=>this.help());bind('libClose',()=>this.showLibrary(false))
      bind('libBatch',()=>this.app.tasks.exportDialog(true))
      field('search').oninput=()=>{this.query=field('search').value;this.list()}
      for(const b of all('[data-option]',$('library')))b.onclick=()=>{this.filter=b.dataset.option as typeof this.filter;this.list()}
      this.list()
      $('libClose').focus({preventScroll:true})
    }else{
      this.songs?.destroy();this.songs=undefined;this.tracks=[]
      $('library').innerHTML=''
      const target=this.returnTo?.isConnected&&this.returnTo!==document.body?this.returnTo:$('navLibrary')
      target.focus({preventScroll:true});this.returnTo=undefined
      this.app.timeline.draw(true);this.app.field.draw(this.app.mix,this.app.engine.now,this.app.engine.analyzer,true);this.app.updateLyrics(true)
    }
  }
  like(song:Song){
    song.favorite=!song.favorite
    void this.app.library.put(song)
    if(song===this.app.song)this.app.renderSong()
    if(!this.app.isLibrary)return
    const i=this.tracks.indexOf(song),button=$('like-'+i)
    if(this.filter==='star'&&!song.favorite){
      this.list()
      const next=$('like-'+Math.min(this.tracks.length-1,i))
      if(this.songs)this.songs.reveal(Math.min(this.tracks.length-1,i),false)
      ;(next||$('like-'+Math.min(this.tracks.length-1,i))||$('emptyAction')||$('search')).focus({preventScroll:true})
    }else if(button){
      pressed(button.id,song.favorite);label(button.id,song.favorite?'取消收藏':'加入收藏')
      button.innerHTML=icon('Heart',17,song.favorite)
    }
  }
  list(){
    const a=this.app
    if(!a.isLibrary)return
    for(const key of ['all','star','local'])pressed('opt-'+key,this.filter===key)
    const query=this.query.trim().toLowerCase()
    const items=a.library.items.filter(x=>(this.filter==='all'||this.filter==='star'&&x.favorite||this.filter==='local'&&!x.demo) &&
       (x.title+' '+x.artist+' '+x.fileName).toLowerCase().includes(query))
    setText('count',items.length+' 首')
    if(this.current===a.song&&this.songs&&items.length===this.tracks.length&&items.every((x,i)=>x===this.tracks[i]))return
    const list=$('list'),scroll=list.scrollTop
    this.songs?.destroy();this.songs=undefined;this.tracks=items;this.current=a.song
    if(!items.length){
      list.removeAttribute('role')
      $('list').innerHTML='<div class="empty">'+icon(this.filter==='star'?'Heart':'Music',26)+'<p>'+(query?'没有找到匹配的歌曲':this.filter==='star'?'点歌名旁的爱心收藏音乐':'从本机添加第一首歌')+'</p><button id="emptyAction" class="action neutral">'+(query||this.filter==='star'?'显示全部':'导入音频')+'</button></div>'
      bind('emptyAction',()=>{
        if(query||this.filter==='star'){this.query='';this.filter='all';field('search').value='';this.list()}
        else field('files').click()
      });return
    }
    this.songs=new Rows(list,items.length,78,i=>{
      const x=items[i],current=x===a.song
      const row=document.createElement('div')
      row.className='song-row'+(current?' current':'')
      row.innerHTML='<button class="open-song" id="open-'+i+'" title="进入工作台"><img src="'+esc(cover(x))+'" alt="" loading="lazy"><span><strong dir="auto">'+esc(x.title)+'</strong><small>'+esc(x.artist)+(x.demo?'　原创试听':'')+'</small></span></button>'+
        '<span class="num song-time">'+(x.duration?seconds(x.duration):esc(x.format))+'</span>'+
        btn('like-'+i,'Heart',x.favorite?'取消收藏':'加入收藏','icon-btn',17,x.favorite)+
        btn('row-'+i,current&&a.engine.playing?'Pause':'Play','播放或暂停 '+esc(x.title),'icon-btn row-play',17,true)+
        btn('more-'+i,'Ellipsis','歌曲信息和操作','icon-btn',19)
      const button=(k:string)=>row.querySelector<HTMLButtonElement>('#'+k+'-'+i)!
      button('like').setAttribute('aria-pressed',String(x.favorite))
      button('like').onclick=()=>this.like(x);button('more').onclick=()=>this.info(x)
      button('open').onclick=async()=>{
        if(a.busy)return
        if(x!==a.song && !await a.load(x,a.engine.playing))return
        this.showLibrary(false)
      }
      button('row').onclick=()=>{if(!a.busy)void(x===a.song?a.playPause():a.load(x,true))}
      return row
    })
    list.scrollTop=Math.min(scroll,list.scrollHeight)
  }
  updatePlaying(){
    this.updatePlayingButtons()
    const b=document.querySelector('.current .row-play')
    if(b)b.innerHTML=icon(this.app.engine.playing?'Pause':'Play',17,true)
  }
  info(song:Song){
    const a=this.app
    openPanel('info','歌曲信息','Disc3',[
      '<div class="song-info"><img alt="" src="'+esc(cover(song))+'"><div><strong dir="auto">'+esc(song.title)+'</strong><p>'+esc(song.artist)+'</p></div></div>',
      '<dl class="details">',
      detail('来源',song.demo?'Orbitone 原创试听，使用 Sound 生成':'本机导入'),detail('文件',song.fileName),
      detail('时长',song.duration?seconds(song.duration,2):'播放时读取'),
      detail('格式',[song.format,song.quality,song.sourceRate?song.sourceRate/1000+' kHz':''].filter(Boolean).join(' / ')),
      detail('大小',(song.size/(1024*1024)).toFixed(2)+' MB'),
      song.album?detail('专辑',song.album):'',
      song.channels?detail('声道',song.channels===2?'立体声':song.channels===1?'单声道':song.channels+' 声道'):'',
      song===a.song?detail('处理采样率',a.engine.rate/1000+' kHz'):'','</dl>',
      '<div class="form-actions">',
      song.demo?'':'<button id="removeSong" class="text-btn danger">'+icon('Trash2',16)+'移出音乐库</button>',
      '<button id="addLrc" class="action neutral">'+icon('Captions',16)+'同步歌词</button>',
      '<button id="goWork" class="action primary">工作台</button></div>'
    ].join(''))
    const select=async()=>{
      close()
      if(song!==a.song&&!await a.load(song,false))return false
      this.showLibrary(false);return true
    }
    bind('goWork',()=>void select());bind('addLrc',async()=>{if(await select())this.lyrics()})
    bind('removeSong',async()=>{
      if(a.tasks.locked){toast('任务进行中，请先取消任务。',true);return}
      if(!await confirmPanel('移出音乐库','将清除《'+song.title+'》在此浏览器中的副本、歌词和设置。电脑上的源文件会保留。','移出','Trash2'))return
      try{
        if(a.song===song){
          const demo=a.library.items.find(t=>t.demo)!
          if(!await a.load(demo,false))return
        }
        await a.library.delete(song);this.list();toast('歌曲已移出音乐库')
      }catch(e){problem(e)}
    })
  }
  tempo(){
    const a=this.app,pulse=a.analysis.pulse
    let beats=a.s.beats||8,taps:number[]=[]
    openPanel('tempo','按节拍环绕','Activity',[
      '<p class="hint">'+(pulse?'检测到约 '+pulse.bpm+' BPM。':'没有检测到稳定节拍。')+'可手动填入曲速，或播放音乐，跟着鼓点按几次「打拍子」。</p>',
      '<div class="tempo-row"><label for="tempoBpm">曲速</label><input type="number" min="40" max="240" step="0.1" inputmode="decimal" id="tempoBpm" value="'+(a.s.bpm||pulse?.bpm||120)+'"><span>BPM</span><button class="action neutral" id="tapTempo">打拍子</button></div>',
      '<div class="block"><h3>每轮拍数</h3><div class="segmented choices">',
      ...[4,8,16,32].map(v=>'<button id="beats'+v+'">'+v+' 拍</button>'),
      '</div><p class="hint" id="tempoHint" aria-live="polite"></p></div>',
      '<div class="form-actions"><button id="tempoPlay" class="text-btn"></button><button class="action primary" id="setTempo">应用速度</button></div>'
    ].join(''))
    const input=field('tempoBpm')
    const update=()=>{
      const bpm=Number(input.value), period=beats*60/bpm
      const wrong=!Number.isFinite(bpm)||bpm<40||bpm>240
      for(const n of [4,8,16,32])pressed('beats'+n,n===beats)
      setText('tempoHint',wrong?'曲速范围为 40 至 240 BPM。':period>32?'每轮超过 32 秒，请减少拍数。':'每 '+period.toFixed(2)+' 秒完成一轮，音乐本身的播放速度保持不变。')
      disabled('setTempo',wrong||period>32||period<1)
    }
    input.oninput=()=>{taps=[];update()}
    for(const n of [4,8,16,32])bind('beats'+n,()=>{beats=n;update()})
    bind('tapTempo',()=>{
      const now=performance.now()
      if(taps.length&&now-taps[taps.length-1]>1660)taps=[]
      taps.push(now);if(taps.length>9)taps.shift()
      if(taps.length>1){
        input.value=clamp(60000*(taps.length-1)/(now-taps[0]),40,240).toFixed(1)
        update()
      }else setText('tempoHint','跟着节拍继续点，至少再点 1 次。')
    })
    bind('setTempo',()=>{
      const bpm=Number(input.value)
      a.change({beats,bpm,period:beats*60/bpm,spatial:true})
      close();toast('已设为每 '+beats+' 拍一轮')
    })
    bind('tempoPlay',()=>void a.playPause())
    update();this.updatePlayingButtons()
  }
  repeat(){
    const a=this.app
    const items=Object.entries(repeats) as [Repeat,string][]
    const hint={off:'从当前歌曲播到列表末尾',track:'从头重复这首歌',queue:'播到末尾后回到第一首',region:'在 A 和 B 之间重复播放'}
    openPanel('repeat','播放模式','Repeat','<div class="choose-list">'+items.map(([k,v])=>
      '<button id="rep-'+k+'" aria-pressed="'+(a.s.repeat===k)+'"><span><strong>'+v+'</strong><small>'+hint[k]+'</small></span>'+icon('Check',18)+'</button>').join('')+'</div>')
    for(const [key] of items)bind('rep-'+key,()=>{
      close()
      if(key==='region'&&!a.s.scoped)a.setScope(true)
      a.change({repeat:key},false);toast(repeats[key])
    })
  }
  bounds(){
    const a=this.app
    openPanel('interval','精确选段','Scissors',[
      '<p class="hint">在选段内自动启用空间音效与增强。淡入淡出控制效果的过渡时间。</p>',
      '<div class="time-editor">',
      ...(['a','b'] as const).map(k=>'<label>'+(k==='a'?'A　起点':'B　终点')+'<input type="text" id="edit-'+k+'" value="'+seconds(a.s[k],3)+'"><button class="text-btn" id="at-'+k+'">取当前时间</button></label>'),'</div>',
      slider('fade','效果淡入淡出',0,5,.05,'秒'),
      '<p class="hint">可输入 01:02.500 或 62.5，过渡最长为片段的一半。时间轴上也可以直接拖动 A 和 B。</p>',
      '<div class="form-actions"><button class="action neutral" id="intervalFull">切回全曲</button><button class="action primary" id="applyRange">应用选段</button></div>'
    ].join(''))
    const fade=field('r-fade')
    fade.removeAttribute('data-setting')
    const draft=()=>{
      rangeFill(fade)
      setText('v-fade',Number(fade.value).toFixed(2)+' 秒')
      fade.setAttribute('aria-valuetext',Number(fade.value).toFixed(2)+' 秒')
    }
    fade.value=String(a.s.fade);fade.oninput=draft;draft()
    for(const key of ['a','b'])bind('at-'+key,()=>{field('edit-'+key).value=seconds(a.engine.time,3)})
    bind('intervalFull',()=>{a.setScope(false);close()})
    bind('applyRange',()=>{
      const start=parseTime(field('edit-a').value),end=parseTime(field('edit-b').value)
      if(!Number.isFinite(start+end)||start<0||end-start<Math.min(.0999,a.duration)||end>a.duration+.001){
        toast('请检查起止时间。选段需在曲长内，至少 0.1 秒。',true);return
      }
      a.change({a:start,b:end,scoped:true,fade:Number(fade.value)})
      if(!a.engine.playing)a.seek(a.s.a)
      close()
    })
  }
  mastering(){
    const a=this.app
    openPanel('tone','音质增强','Sparkles',[
      '<div class="switch-line"><strong>实时增强</strong>'+toggle('eqEnabled','实时增强')+'</div>',
      choices(tones,'均衡风格'),
      '<p id="toneNote" class="hint"></p>',
      slider('toneAmount','增强量',0,100,1,'%'),
      '<div class="tone-grid">',slider('bass','低频',-8,8,.5,'dB'),slider('presence','清晰度',-8,8,.5,'dB'),slider('air','高频',-8,8,.5,'dB'),slider('width','立体声宽度',0,150,1,'%'),'</div>',
      '<div class="switch-line"><div><strong>匹配试听响度</strong><p class="hint">对比原声和效果时，自动调低较响的一侧。仅影响试听。</p></div>'+toggle('matchLevel','匹配试听响度')+'</div>',
      '<div class="rule"></div>',listAction('restoreAI','WandSparkles',a.restoration?'已使用 Apollo 修复':'AI 深度修复',a.restoration||'适合受压缩的音乐，可单独修复选段'),
      '<div class="form-actions"><button id="toneReset" class="text-btn">'+icon('RotateCcw',15)+'重置增强</button><button class="action neutral" id="tonePlay"></button><button class="action primary" id="toneClose">完成</button></div>'
    ].join(''))
    this.update();a.renderRanges($('dialog'));this.updatePlayingButtons()
    checked('matchLevel',a.matchLevel);bind('matchLevel',()=>a.toggleMatch())
    bind('eqEnabled',()=>a.change({enhance:!a.s.enhance}))
    for(const key of Object.keys(tones))bind('opt-'+key,()=>a.change({tone:key as Tone,enhance:true}))
    bind('restoreAI',()=>a.tasks.restoreDialog())
    bind('toneReset',()=>a.change({enhance:true,tone:'auto',bass:0,presence:0,air:0,toneAmount:65,width:108}))
    bind('tonePlay',()=>void a.playPause());bind('toneClose',close)
  }
  mixer(){
    if(this.app.music.stage){this.app.soundstage.open();return}
    const a=this.app,[left,right]=a.pairLabels
    const original=a.music.kind==='original'
    const description=original?(a.song.channels===1||a.music.main[0]===a.music.main[1]?'这首是单声道，左右内容相同。想听来回移动可选「左右往返」，也可分离人声或导入 B 轨。':'当前使用原曲的左、右声道。可以分离人声与伴奏，或再导入一首音频作为 B 轨。'):a.music.kind==='vocals'?'人声来自本机 Spleeter 分离，伴奏由原曲减去人声得到，部分声音可能串入另一轨。':'两条音轨从开头对齐，以 A 轨时长为准。B 轨较短时，结尾留空。'
    openPanel('mix','双轨混音','Layers',[
      '<p class="hint">'+description+'</p>',
      ...([['A',left],['B',right]] as const).map(([k,v])=>
        '<div class="mix-track"><div class="track-title"><strong>'+k+'</strong><span title="'+esc(v)+'">'+esc(v)+'</span><button class="text-btn" id="solo'+k+'">独听</button>'+
        btn('mute'+k,'Volume2','静音 '+k+' 轨')+'</div>'+slider('gain'+k,k+' 轨音量',0,150,1,'%')+'</div>'),
      '<div class="mix-modes">'+choices({cross:'双轨交叉',fixed:'固定左右',orbit:'整体环绕'},'双轨模式')+'</div>',
      '<div class="rule"></div>',
      a.music.kind!=='pair'?listAction('splitFour','Layers','AI 分离四轨','人声、鼓组、贝斯和其他乐器可独立混音'):'',
      listAction('mixDuo','Orbit','双曲环绕','两首歌分别选段、循环和调速'),
      listAction('importLayers','FileUp','添加多条音轨','自动安排起点，含当前音轨最多 6 轨'),
      original?listAction('splitAI','Mic2','AI 分离人声与伴奏','Spleeter 在浏览器本地运行'):'',
      listAction('importPair','FileAudio',original?'导入 B 轨':'替换 B 轨','选择另一份可编辑的音频'),
      '<div class="form-actions">'+(original?'':'<button id="dropAux" class="text-btn">'+icon('Undo2',15)+'恢复原双声道</button>')+
      '<button id="mixPlay" class="action neutral"></button><button id="mixClose" class="action primary">完成</button></div>'
    ].join(''))
    this.update();a.renderRanges($('dialog'));this.updatePlayingButtons()
    bind('muteA',()=>a.change({muteA:!a.s.muteA}));bind('muteB',()=>a.change({muteB:!a.s.muteB}))
    bind('soloA',()=>a.change({muteA:false,muteB:!a.s.muteB||a.s.muteA}))
    bind('soloB',()=>a.change({muteB:false,muteA:!a.s.muteA||a.s.muteB}))
    for(const mode of ['cross','fixed','orbit'] as const)bind('opt-'+mode,()=>a.change({mode,spatial:true}))
    bind('mixDuo',()=>a.duo.open())
    bind('splitFour',()=>void a.soundstage.split());bind('importLayers',()=>field('layersFile').click())
    bind('importPair',()=>field('pairFile').click());bind('splitAI',()=>a.tasks.splitDialog())
    bind('dropAux',()=>{
      if(a.tasks.locked)return
      const {music,pairTitle,s,song}=a
      a.music={...music,kind:'original',aux:undefined}
      a.pairTitle=''
      a.reattach({muteA:false,muteB:false,gainA:100,gainB:100})
      this.mixer()
      undoable('已恢复原双声道','undoAux',()=>{
        if(a.song!==song||a.tasks.locked)return
        a.music=music;a.pairTitle=pairTitle
        a.reattach(s);this.mixer()
      })
    })
    bind('mixPlay',()=>void a.playPause());bind('mixClose',close)
  }
  private updatePlayingButtons(){
    for(const id of ['tonePlay','mixPlay','lyricPlay','tempoPlay']){
      const play=this.app.engine.playing
      if($(id))$(id).innerHTML=icon(play?'Pause':'Play',14,true)+(play?'暂停':'试听')
    }
  }
  update(){
    const a=this.app
    if(dialogPage()==='tone'){
      const note={auto:'根据本曲的低频、清晰度和响度自动调节，保留动态余量。',vocal:'适当降低低频，突出人声与歌词的清晰度。',warm:'增加低频厚度，柔化偏亮的高频。',clear:'轻提中高频，让鼓点和弦乐的细节更明显。'}
      for(const key of Object.keys(tones))pressed('opt-'+key,key===a.s.tone)
      checked('eqEnabled',a.s.enhance)
      setText('toneNote',note[a.s.tone])
    }else if(dialogPage()==='mix'){
      for(const id of ['cross','fixed','orbit'])pressed('opt-'+id,a.s.mode===id)
      for(const k of ['A','B'] as const){
        const muted=a.s[k==='A'?'muteA':'muteB']
        $('mute'+k).innerHTML=icon(muted?'VolumeX':'Volume2',17)
        label('mute'+k,(muted?'取消静音 ':'静音 ')+k+' 轨');pressed('mute'+k,muted)
      }
      pressed('soloA',!a.s.muteA&&a.s.muteB)
      pressed('soloB',!a.s.muteB&&a.s.muteA)
    }
  }
  lyrics(){
    const a=this.app
    const words=a.lines.map((line,i)=>({line,i})).filter(row=>row.line.text)
    const lines=words.length
    openPanel('lyrics','同步歌词','Captions',[
      '<div class="switch-line"><strong class="truncate">'+esc(a.song.title)+'</strong>'+toggle('lyricOn','在工作台显示当前歌词')+'</div>',
      lines?'<div id="lyricList" class="lyric-list" aria-label="歌词列表"></div>':'<p class="hint">选择带时间标签的 LRC 文件。歌词会跟随本曲播放，点任意一句就能跳转。也可以将同名歌词和音频一起拖进网页。</p>',
      '<div class="form-actions">'+(lines?'<button id="forgetLyrics" class="text-btn">清除歌词</button>':'')+
        '<button id="lyricPlay" class="action neutral"></button><button class="action primary" id="selectLrc">'+icon('FileUp',16)+(lines?'替换歌词':'导入 LRC')+'</button></div>'
    ].join(''))
    checked('lyricOn',a.showLyrics);disabled('lyricOn',!lines)
    if(lines){
      const box=$('lyricList')
      this.lyricHold=0
      for(const kind of ['wheel','pointerdown','keydown'])box.addEventListener(kind,()=>this.lyricHold=performance.now()+3500,{passive:true})
      words.forEach(({i},n)=>this.lyricIndices.set(i,n))
      this.lyricRows=new Rows(box,lines,48,n=>{
        const {i,line}=words[n],row=document.createElement('div')
        row.innerHTML='<button id="lyr-'+i+'" data-time="'+line.time+'"><span>'+seconds(line.time)+'</span><strong dir="auto">'+esc(line.text)+'</strong></button>'
        const b=row.querySelector('button')!
        b.classList.toggle('active',i===a.lyricIndex)
        b.onclick=()=>{this.lyricHold=0;a.seek(line.time)}
        return row
      })
      onPanelExit(()=>{this.lyricRows?.destroy();this.lyricRows=undefined;this.lyricIndices.clear()})
    }
    this.followLyrics(a.lyricIndex);this.updatePlayingButtons()
    bind('selectLrc',()=>field('lrcFile').click())
    bind('lyricOn',()=>{a.showLyrics=!a.showLyrics;checked('lyricOn',a.showLyrics);a.updateLyrics(true);a.refresh()})
    bind('forgetLyrics',()=>{
      const song=a.song,lyrics=song.lyrics
      a.lines=[];delete song.lyrics;a.updateLyrics(true);a.persist();a.refresh();this.lyrics()
      undoable('已清除本曲歌词','undoLyrics',()=>{if(song===a.song&&lyrics&&!song.lyrics){a.addLyrics(lyrics);this.lyrics()}})
    })
    bind('lyricPlay',()=>void a.playPause())
  }
  followLyrics(i:number){
    if(dialogPage()!=='lyrics'||!this.lyricRows)return
    const index=this.lyricIndices.get(i)
    if(index!==undefined&&this.lyricHold<=performance.now()&&!$('lyricList').contains(document.activeElement))this.lyricRows.reveal(index)
    for(const b of all('.lyric-list .active'))b.classList.remove('active')
    $('lyr-'+i)?.classList.add('active')
  }
  headphones(){
    const a=this.app
    openPanel('ears','左右声道测试','Headphones',
      '<p class="hint">戴上耳机，先把音量调低。点击左右两侧，确认提示音来自对应的耳朵。若两个方向完全相同，请检查设备是否开启了单声道。</p>'+
      '<div class="ear-test"><button id="testLeft"><b>L</b>左耳</button><button id="testRight"><b>R</b>右耳</button></div>'+
      '<div class="form-actions"><button class="action neutral" id="testHelp">使用帮助</button><button class="action primary" id="testClose">完成</button></div>')
    for(const k of ['testLeft','testRight'])bind(k,async()=>{
      if(a.muted||!a.volume){toast('播放器已静音，请先调高播放音量。',true);return}
      a.engine.pause();pressed(k,true);try{await a.engine.testEar(k==='testRight')}catch(e){problem(e)}
      this.earTimers.push(window.setTimeout(()=>pressed(k,false),530))
    })
    bind('testClose',close);bind('testHelp',()=>this.help())
  }
  help(){
    const a=this.app
    openPanel('help','使用帮助','CircleHelp',[
      '<div class="switch-line"><strong>外观跟随系统</strong>'+toggle('systemTheme','外观跟随系统')+'</div>',
      '<div class="help-copy">',
      site?'<h3>在手机上使用</h3><p>点顶部的「＋」导入本机音频。播放和普通环绕无需加载 AI 模型。首次使用四轨时需加载约 78 MB，建议使用无线网络。选段制作可减少内存占用。保存后在浏览器下载列表中查找，也可在支持的手机上点「分享文件」。</p>':'',
      '<h3>一键制作</h3><p>导入歌曲后，点「一键制作」或按 P。默认制作整曲。只想处理一段，请先在波形上选中它。制作完成后可以对比原声、保存 24 位 FLAC 或撤销。重要作品请及时保存，切歌或刷新会清除本次制作的撤销记录。</p>',
      '<h3>调节多轨</h3><p>人声、鼓组、贝斯和其他乐器可以分别调整。拖动声场里的圆点改变方位和距离，再调高度和运动方式。添加自己的音轨后，可让它从 A 点或播放位置开始，最多同时混合 6 轨。歌曲超过 7 分钟时，先选较短的一段就能分轨。</p>',
      '<h3>先听空间效果</h3><p>戴上耳机，点击播放。切换「原声」和「效果」做对比。光点显示声源方向，点秒数可输入每轮 1 至 32 秒，数值越小转得越快。点 BPM 或「跟拍」可设置每轮拍数。建议关闭设备上其他空间音效，避免重复处理。</p>',
      '<h3>让副歌自动环绕</h3><p>点「试听推荐」循环试听。按 C 切到下一段，点「采用」保留选段，按 Esc 还原。重复处也可能是前奏或间奏。拖动波形选段，点放大镜微调，或输入 A、B 时间。关闭「片段循环」后，歌曲会继续播放，离开选段时恢复原来的声场。</p>',
      '<h3>让两首歌独立循环</h3><p>点耳机图下方的「双曲环绕」，在 A、B 各选一首歌。拖动波形选段，点循环或输入起止时间。左右交替在前方往返，双星环绕保持相对，反向交错迎面经过。自由轨迹可给两曲单独设路线和周期。点「一起播放」试听，点「导出」设置成品时长。关闭双曲窗口会暂停试听。</p>',
      '<h3>让两条音轨互换左右</h3><p>「双轨交叉」默认使用左右声道。打开「双轨混音」可导入 B 轨或分离人声。浏览器会保存分轨和修复结果，重要作品请另行导出。</p>',
      '<h3>文件与隐私</h3><p>拖入可编辑的 MP3、FLAC、WAV 等文件，解码能力由浏览器决定。单个文件上限 450 MB、30 分钟。无法读取 .ncm 等平台加密文件。音频、收藏和设置只保存在本浏览器，清理站点数据会移除本地副本。</p>',
      '<h3>键盘操作</h3><div class="shortcuts">',
      ...[['空格','播放或暂停'],['← / →','前后 5 秒'],['Shift + ← / →','上下一首'],['B','原声对比'],['P','一键制作或查看成品'],['C','试听推荐或下一段'],['L','片段循环'],['Z','放大选段或还原'],['[ / ]','设置起止点'],['I / E','导入或导出'],['F','沉浸模式'],['M','静音']].map(([k,v])=>'<div><kbd>'+k+'</kbd><span>'+v+'</span></div>'),
      '</div><p class="credits">Orbitone '+ORBIT_BUILD+'　'+a.engine.renderer+'<br>双耳测量由 Bill Gardner 和 Keith Martin 提供，MIT Media Laboratory，1994。分轨采用 Deezer Spleeter，深度修复采用 Kai Li 和 Yi Luo 的 Apollo。'+(site?'<a href="./THIRD-PARTY.md" target="_blank" rel="noopener">组件来源</a> · <a href="./licenses/INDEX.txt" target="_blank" rel="noopener">许可清单</a>':'详见随附的第三方许可文件。')+'</p></div>',
      '<div class="form-actions"><button class="action neutral" id="helpEars">'+icon('Headphones',16)+'测试耳机</button><button class="action primary" id="helpDone">知道了</button></div>'
    ].join(''))
    checked('systemTheme',local<string>('theme','system')==='system')
    bind('systemTheme',()=>a.useSystemTheme())
    bind('helpEars',()=>this.headphones());bind('helpDone',close)
  }
}
