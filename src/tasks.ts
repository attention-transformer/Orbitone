import {fileShare,site} from './site'
import {Rows} from './rows'
import type {Studio} from './app'
import {clamp,safeName,seconds,type Stereo} from './model'
import {$,field,bind,disabled,setText,visible,pressed} from './screen'
import {icon,esc} from './icons'
import {toast,close,problem,openPanel,dialogPage,statusJob,onPanelExit,confirmPanel} from './dialog'
import {type Song,protectedFile,basename,local,keep} from './library'
import {archive,runModel,renderFile,save,type Report} from './jobs'
import type {Output,Format} from './export-worker'
const formats={wav:['WAV','24 bit'],flac:['FLAC','24 bit'],mp3:['MP3','320 kbps'],wav16:['WAV','16 bit']}
const sleepTick=()=>new Promise(r=>setTimeout(r,25))
const abortable=(e:unknown)=>e instanceof DOMException&&e.name==='AbortError'
interface Result {blob:Blob;name:string}
const packBudget={estimateMiB:530,maximumBytes:640*1024**2}
export class Tasks {
  private controller?:AbortController
  private status={title:'',stage:'',pct:0,started:0}
  private jobTimer=0
  private last?:{result:Result;failures:string[];reduction:number;overload:boolean}
  private pending=false
  constructor(private a:Studio){}
  get locked(){return !!this.controller||this.pending}
  wire(){
    bind('export',()=>this.exportDialog())
    bind('showJob',()=>this.show())
    bind('cancelJob',()=>this.cancel())
    field('pairFile').onchange=()=>{
      const input=field('pairFile'),file=input.files?.[0]
      input.value=''
      if(file)void this.addPair(file)
    }
  }
  show(){
    if(!this.controller)return
    openPanel('job',this.status.title,'Activity','<div class="job"><div class="switch-line"><span id="jobState"></span><strong class="num" id="jobPercent"></strong></div>'+
      '<progress value="0" max="100" id="jobProgress"></progress><p id="jobTime" class="hint"></p></div>'+
      (site?'<p class="hint">音频只在本机处理。首次使用会联网加载所需组件，请保持页面打开。</p>':'<p class="hint">任务在本机运行。可以隐藏此窗口继续试听，请保留页面，完成前避免切换歌曲。</p>')+
      '<div class="form-actions"><button class="text-btn" id="stopWork">取消任务</button><button id="hideWork" class="action neutral">后台处理</button></div>')
    bind('stopWork',()=>this.cancel());bind('hideWork',close);this.update()
  }
  private update(){
    const {title,stage,pct,started}=this.status
    statusJob(title,stage,pct)
    const elapsed=Math.max(0,(performance.now()-started)/1000)
    let text='已用 '+seconds(Math.floor(elapsed))
    if(pct>12 && pct<97 && elapsed>5&&!stage.includes('切换')&&!stage.includes('加载模型'))text+='　预计还需 '+seconds((100-pct)*elapsed/pct)
    setText('jobTime',text)
  }
  private cancel(){
    this.controller?.abort()
  }
  async job<T>(title:string,run:(signal:AbortSignal,report:Report)=>Promise<T>,done:(result:T,visible:boolean)=>void){
    if(this.locked){this.show();return}
    const controller=this.controller=new AbortController()
    const signal=controller.signal
    this.status={title,stage:'准备中',pct:0,started:performance.now()}
    this.show();visible('dock',true)
    this.jobTimer=window.setInterval(()=>this.update(),1000)
    const report=(p:number,stage:string)=>{
      if(!signal.aborted){this.status.pct=clamp(p,this.status.pct,100);this.status.stage=stage;this.update()}
    }
    try{
      await sleepTick()
      signal.throwIfAborted()
      const output=await run(signal,report)
      signal.throwIfAborted()
      report(100,'已完成')
      const showing=dialogPage()==='job'
      if(showing)close()
      done(output,showing)
    }catch(err){
      if(dialogPage()==='job')close()
      if(abortable(err)||signal.aborted)toast('已取消，原来的音频保持不变')
      else problem(err)
    }finally{
      clearInterval(this.jobTimer);visible('dock',false);this.controller=undefined
    }
  }
  private async addPair(file:File){
    const a=this.a
    if(this.locked||!a.ready)return
    if(protectedFile(file.name)){toast('请选择可编辑的标准音频文件。',true);return}
    if(a.music.stage){a.soundstage.open();return}
    if(a.music.aux){
      const message=a.music.kind==='vocals'?'替换后会清除当前人声与伴奏分轨。':'替换后原来的 B 轨会从当前混音中移除。'
      if(!await confirmPanel('替换 B 轨',message+'源文件会保留。','替换','Layers'))return
    }
    const revision=a.edits.version
    this.pending=true;disabled('importPair',true)
    try{
      const pair=await a.engine.decode(file)
      for(const ch of new Set(pair))for(let i=0;i<ch.length;i++)if(!Number.isFinite(ch[i]))ch[i]=0
      a.music={...a.music,aux:pair,kind:'pair'};a.pairTitle=basename(file.name)
      a.reattach({mode:'cross',strength:100,spatial:true,gainA:100,gainB:100,muteA:false,muteB:false},revision)
      if(dialogPage()==='mix')a.panels.mixer()
      toast('已添加 B 轨，从 00:00 对齐')
    }catch(e){problem(e)}
    finally{this.pending=false;disabled('importPair',false)}
  }
  splitDialog(){
    const a=this.a
    if(a.music.stage){a.soundstage.open();return}
    if(this.locked){this.show();return}
    openPanel('split','AI 分离人声与伴奏','Mic2',[
      '<p class="hint">本机运行 Spleeter，将整首歌分成人声和伴奏。完成后 A 轨与 B 轨会在左右耳之间交叉移动。</p>',
      '<div class="info-callout"><strong>'+esc(a.song.title)+'</strong><p>处理时长 '+seconds(a.duration)+'，无需上传。'+(a.song.demo?'这首试听曲是纯器乐，人声轨可能接近无声。':'合唱、混响或乐器可能出现在人声轨里。')+'</p></div>',
      '<p class="hint">分轨结果会保存在本浏览器。可以单独导出人声与伴奏，也可随时恢复原声道。</p>',
      '<label class="gpu-choice"><input type="checkbox" id="splitGpu" '+(('gpu' in navigator)?(a.duration>=20?'checked':''):'disabled')+'>优先使用显卡加速</label>',
      '<div class="form-actions"><button id="splitBack" class="action neutral">返回混音</button><button id="doSplit" class="action primary">'+icon('Layers',16)+'开始分轨</button></div>'
    ].join(''))
    bind('splitBack',()=>a.panels.mixer())
    const splitGpu=field('splitGpu')
    const revision=a.edits.version
    bind('doSplit',()=>void this.job('AI 分轨',async(signal,report)=>{
      const vocals=await runModel('spleeter',a.music.main,a.music.rate,signal,report,splitGpu.checked)
      let power=0
      for(const c of vocals)for(let i=0;i<c.length;i+=4)power+=c[i]*c[i]
      const quiet=Math.sqrt(2*power/vocals[0].length)<.035*a.analysis.stats.rms
      return {vocals,quiet}
    },({vocals,quiet},show)=>{
      a.music={...a.music,kind:'vocals',aux:vocals}
      a.reattach({mode:'cross',spatial:true,strength:90,gainA:100,gainB:100,muteA:false,muteB:false},revision)
      if(show || dialogPage()==='mix')a.panels.mixer()
      toast(quiet?'已分轨，这首曲子里几乎没有检测到人声':'分轨完成，可以独听或导出两轨',false,5200)
    }))
  }
  restoreDialog(short=false,useGpu='gpu' in navigator){
    const a=this.a
    if(a.music.stage){a.soundstage.repair();return}
    if(this.locked){this.show();return}
    if(a.music.reference){
      openPanel('restored','深度修复已应用','Check','<p class="hint">'+esc(a.restoration)+'。可切到原声对比，或撤回此次修复。若已分轨，撤回将同时清除本次分轨结果。</p>'+
        '<div class="form-actions"><button id="removeRestore" class="action neutral">'+icon('Undo2',16)+'撤回修复</button><button class="action primary" id="keepRestore">保留</button></div>')
      bind('keepRestore',close);bind('removeRestore',()=>{
        const drop=a.music.kind==='vocals'
        a.music={...a.music,main:a.music.reference!,reference:undefined,...(drop?{kind:'original',aux:undefined}:{})}
        a.restoration=''
        a.reattach(drop?{gainA:100,gainB:100,muteA:false,muteB:false}:{})
        close();toast('已撤回深度修复')
      });return
    }
    const start=a.s.scoped?a.s.a:0,end=a.s.scoped?a.s.b:a.duration
    const from=short?clamp(a.engine.time,start,Math.max(start,end-3)):start,to=short?Math.min(end,from+3):end
    const length=to-from,source=a.analysis.stats.bandwidth
    const blurb=source>=17000?'这个音源的高频比较完整，通常保留原音更自然。':'可尝试修复高频缺失和有损压缩产生的失真。'
    openPanel('restore','AI 深度修复','WandSparkles',[
      '<p class="hint">Apollo 会根据模型估计受损频段，结果可能改变音色，无法还原已经丢失的录音细节。</p>',
      '<div class="info-callout"><strong>'+(short?'试听范围':a.s.scoped?'选段':'整曲')+'　'+seconds(from,1)+' – '+seconds(to,1)+'</strong><p>'+blurb+'</p></div>',
      '<label class="gpu-choice"><input type="checkbox" id="gpu" '+(('gpu' in navigator)?'checked':'disabled')+'>优先使用显卡加速</label>',
      '<p class="hint">显卡不可用时会切换到 CPU，可能需要较长时间。建议先试 3 秒，完成后可撤回。'+(a.music.kind==='vocals'?'修复会移除这首歌的分轨，请先导出需要的结果。':'')+'</p>',
      '<div class="form-actions"><button id="chooseShort" class="action neutral">'+(short?'返回原范围':'选 3 秒试听')+'</button><button id="applyRestore" class="action primary">'+(short?'修复试听范围':'修复'+(a.s.scoped?'选段':'整曲'))+'</button></div>'
    ].join(''))
    const gpu=field('gpu')
    gpu.checked=useGpu&&!gpu.disabled
    bind('chooseShort',()=>this.restoreDialog(!short,gpu.checked))
    const revision=a.edits.version
    bind('applyRestore',()=>void this.job('AI 深度修复',async(signal,report)=>{
      const pcm=a.music.main,sr=a.engine.rate,first=Math.round(from*sr),last=Math.round(to*sr)
      const source:Stereo=[pcm[0].subarray(first,last),pcm[1].subarray(first,last)]
      const restored=await runModel('apollo',source,sr,signal,report,gpu.checked)
      const out:Stereo=[pcm[0].slice(),pcm[1].slice()]
      const edge=Math.min(Math.round(sr*.08),Math.floor(length*sr/3))
      for(let c=0;c<2;c++)for(let k=first;k<last;k++){
        const ratio=clamp(Math.min(k-first,last-1-k)/Math.max(1,edge),0,1)
        out[c][k]+=ratio*ratio*(3-2*ratio)*(restored[c][k-first]-out[c][k])
      }
      return out
    },(out,showing)=>{
      const drop=a.music.kind==='vocals'
      a.restoration='Apollo 修复　'+seconds(from,1)+' – '+seconds(to,1)
      a.music={...a.music,main:out,reference:a.music.main,...(drop?{kind:'original',aux:undefined}:{})}
      a.reattach(drop?{gainA:100,gainB:100,muteA:false,muteB:false}:{},revision)
      if(showing&&!a.engine.playing&&a.edits.version===revision+1)a.seek(from)
      toast('修复完成。可切换原声对比，或在音质增强中撤回。',false,5100)
    }))
  }
  exportDialog(batch=false,stems=false){
    if(this.locked){this.show();return}
    const a=this.a
    if(!a.ready||a.busy)return
    const countTracks=a.music.stage?.names.length??2
    let mode=batch?'batch':a.s.scoped?'part':'full'
    let fmt:Format=stems?'wav':local<Format>('format','wav')
    if(!Object.hasOwn(formats,fmt))fmt='wav'
    let output:'mix'|'stems'=stems?'stems':'mix'
    let cycles=1
    const repeatCount=()=>mode==='part'&&output==='mix'?cycles:1
    let softEdges=local('softEdges',true),protect=local('peakProtection',true)
    let rows:Rows|undefined
    const selection=new Set(a.library.items.map(x=>x.id))
    const choice=(id:string,name:string,active:boolean)=>'<button id="'+id+'" aria-pressed="'+active+'">'+name+'</button>'
    const songs=a.library.items.slice()
    const renderBatch=()=>{
      if(rows)return
      rows=new Rows($('batchList'),songs.length,38,i=>{
        const s=songs[i],row=document.createElement('div')
        row.innerHTML='<label><input type="checkbox" id="exportRow'+i+'"><span>'+esc(s.title)+'</span><small>'+esc(s.artist)+'</small></label>'
        const input=row.querySelector('input')!
        input.checked=selection.has(s.id)
        input.onchange=()=>{if(input.checked)selection.add(s.id);else selection.delete(s.id);update()}
        return row
      })
    }
    const update=()=>{
      const part=mode==='part',batch=mode==='batch'
      for(const key of ['full','part','batch'])pressed('exp-'+key,key===mode)
      for(const key of Object.keys(formats))pressed('fmt-'+key,key===fmt)
      visible('batchSelect',batch)
      if(batch)renderBatch()
      visible('peakRow',output==='mix')
      visible('outputs',!batch&&(!!a.music.stage||a.music.kind!=='original'))
      pressed('out-mix',output==='mix');pressed('out-stems',output==='stems')
      const looping=part&&output==='mix', times=repeatCount()
      visible('repeatExport',looping)
      visible('softRow',looping&&times===1)
      setText('lengthEstimate',seconds((a.s.b-a.s.a)*times,2))
      const secondsTotal=batch?songs.filter(s=>selection.has(s.id)).reduce((k,s)=>k+s.duration,0):(part?(a.s.b-a.s.a)*times:a.duration)*(output==='stems'?countTracks:1)
      const size=secondsTotal*(fmt==='mp3'?40000:a.engine.rate*(fmt==='wav16'?4:6)*(fmt==='flac'?.7:1))/1048576
      const big=(batch||output==='stems')&&size>packBudget.estimateMiB
      const tooLong=times>1&&secondsTotal>1800
      const count=batch?'共 '+selection.size+' 首':output==='stems'?countTracks+' 条干声轨':part?(times>1?times+' 遍':seconds(a.s.a,2)+' – '+seconds(a.s.b,2)):seconds(a.duration,2)
      const text=batch?'用本工作台的音效参数处理所选歌曲全曲，逐首导出到同一个 ZIP。其他歌曲使用原始双声道。':output==='stems'?'将 '+countTracks+' 条轨道分别保存到 ZIP，不叠加空间音效、均衡或音量调节。':part?(times>1?'按当前选段连续播放 '+times+' 遍，每遍重启环绕轨迹，接缝处做 4 毫秒淡入淡出。':'导出 A 到 B 一遍，包含选段的音效过渡。'):a.s.scoped?'导出整首，只有 A 到 B 启用空间与增强效果。':'导出整首歌曲，保留当前音效设置。'
      const interval=part?seconds(a.s.a,2)+' – '+seconds(a.s.b,2):''
      const runs=part&&a.s.spatial&&a.s.mode!=='fixed'&&a.s.mode!=='stage'&&output==='mix'?String(+((a.s.b-a.s.a)/a.s.period).toFixed(3)):''
      const summary=part?interval+'　·　'+seconds((a.s.b-a.s.a)*times,2)+'　·　'+times+' 遍'+
        (runs?'　·　每遍 '+runs+(a.s.mode==='orbit'?' 圈':' 轮'):''):''
      visible('fileScope',part);setText('fileScope',summary)
      const outside=mode==='full'&&a.s.scoped&&output==='mix'&&a.mix.mixedSource?'选段外保留各轨音量和静音设置。':''
      const repair=a.music.reference&&mode==='full'?'已应用的修复仍会保留。':''
      setText('exportInfo',tooLong?'循环成品最长为 30 分钟，请减少次数或缩短选段。':big?'预计超过 '+packBudget.estimateMiB+' MiB，请减少曲目或改用 MP3。':text+outside+repair)
      setText('codecNote',fmt==='mp3'?'MP3 编码预留 1 dB 峰值余量。':'')
      setText('estimate',(part&&output==='mix'?'':count+'　/　')+'约 '+size.toFixed(1)+' MiB')
      disabled('startExport',tooLong||big||batch&&!selection.size)
    }
    openPanel('export','导出音频','Download',[
      '<div class="song-info mini"><img alt="" src="'+esc($<HTMLImageElement>('cover').src)+'"><div><strong>'+esc(a.song.title)+'</strong><p>立体声　'+a.engine.rate/1000+' kHz</p></div></div>',
      '<div class="block"><h3>导出范围</h3><div class="segmented choices">',
      choice('exp-full','整曲',false),choice('exp-part','仅选段',false),choice('exp-batch','批量',false),'</div></div>',
      '<div id="batchSelect" class="batch" hidden><div class="switch-line"><button class="text-btn" id="selectAll">全选</button><button class="text-btn" id="deselect">清空选择</button></div>',
      '<div class="batch-list" id="batchList" aria-label="批量导出曲目"></div></div>',
      '<div id="outputs" class="segmented choices">'+choice('out-mix','混合效果',true)+choice('out-stems',a.music.stage?'分别保存 '+countTracks+' 轨':'分别保存两轨',false)+'</div>',
      '<div class="switch-line export-cycles" id="repeatExport" hidden><label for="exportCount">播放次数</label><div><button id="cyclesDown" aria-label="减少播放次数">−</button><input type="number" id="exportCount" min="1" max="99" step="1" value="1" inputmode="numeric"><button id="cyclesUp" aria-label="增加播放次数">+</button></div><span class="num" id="lengthEstimate"></span></div>',
      '<label id="softRow" class="gpu-choice" hidden><input type="checkbox" id="softEdges">首尾各淡化 6 毫秒，减少切口杂音</label>',
      '<div id="fileScope" class="scope-summary num" hidden></div>',
      '<div class="block"><h3>文件格式</h3><div class="formats">',
      ...Object.entries(formats).map(([k,[n,v]])=>'<button id="fmt-'+k+'"><b>'+n+'</b><small>'+v+'</small></button>'),
      '</div></div>',
      '<label id="peakRow" class="gpu-choice"><input type="checkbox" id="peakProtection">保护混音峰值，减少播放时的失真风险</label>',
      '<p class="hint" id="exportInfo"></p>',
      '<p class="hint small"><span id="codecNote"></span>导出使用音效设置，试听音量、静音键和「原声」对比开关不影响文件。</p>',
      this.last?'<button class="text-btn" id="lastResult">'+icon('Save',15)+'上一次导出 · 再次保存</button>':'',
      '<div class="form-actions"><span id="estimate" class="num"></span><button class="action primary" id="startExport">'+icon('Download',16)+'开始导出</button></div>'
    ].join(''))
    onPanelExit(()=>rows?.destroy())
    bind('lastResult',()=>this.showResult())
    const peak=field('peakProtection')
    peak.checked=protect;peak.onchange=()=>{protect=peak.checked;keep('peakProtection',protect)}
    const soft=field('softEdges')
    soft.checked=softEdges
    soft.onchange=()=>{softEdges=soft.checked;keep('softEdges',softEdges)}
    const countField=field('exportCount')
    const setRepeats=(n:number,commit:boolean)=>{
      cycles=clamp(Math.round(n)||1,1,99)
      if(commit)countField.value=String(cycles)
      disabled('cyclesDown',cycles===1);disabled('cyclesUp',cycles===99)
      update()
    }
    countField.oninput=()=>setRepeats(Number(countField.value),false)
    countField.onchange=()=>setRepeats(Number(countField.value),true)
    countField.onkeydown=e=>{if(e.key==='Enter')countField.blur()}
    bind('cyclesDown',()=>setRepeats(cycles-1,true))
    bind('cyclesUp',()=>setRepeats(cycles+1,true))
    disabled('cyclesDown',true)
    disabled('exp-part',!a.s.scoped)
    for(const value of ['full','part','batch'])bind('exp-'+value,()=>{mode=value;if(mode==='batch')output='mix';update()})
    for(const value of Object.keys(formats))bind('fmt-'+value,()=>{fmt=value as Format;keep('format',fmt);update()})
    for(const value of ['mix','stems'] as const)bind('out-'+value,()=>{output=value;update()})
    const pick=(all:boolean)=>{
      selection.clear()
      if(all)for(const song of songs)selection.add(song.id)
      for(const box of $('batchList').querySelectorAll<HTMLInputElement>('input'))box.checked=all
      update()
    }
    bind('selectAll',()=>pick(true));bind('deselect',()=>pick(false))
    bind('startExport',()=>void this.export(fmt,mode,output,mode==='batch'?songs.filter(t=>selection.has(t.id)):[a.song],repeatCount(),softEdges&&mode==='part',protect))
    update()
  }
  private async export(fmt:Format,mode:string,what:'mix'|'stems',songs:Song[],cycles:number,softEdges:boolean,protect:boolean){
    const a=this.a,original={...a.mix}
    const kind=mode==='batch'?'批量导出':what==='stems'?(a.music.stage?'导出多轨':'导出双轨'):'导出音频'
    const ext=fmt==='wav16'?'wav':fmt
    const outputs:Output[]=what==='mix'?['mix']:a.music.stage?a.music.stage.names.map((_,i)=>i):['a','b']
    const n=songs.length*outputs.length
    const zip=mode==='batch'||what==='stems'
    this.last=undefined
    await this.job(kind,async(signal,report)=>{
      let result:Result|undefined,idx=0,total=0,reduction=0,overload=false
      const entries:Result[]=[]
      const failures:string[]=[]
      for(const song of songs){
        signal.throwIfAborted()
        try{
          let music=a.music,stats=a.analysis.stats,settings=original
          if(song.id!==a.song.id){
            report(98*idx/n,'读取 '+song.title)
            const decoded=await a.engine.decode(await a.library.read(song))
            const {main,analysis}=await a.engine.analyze(decoded,false,signal)
            music={kind:'original',main,rate:a.engine.rate}
            stats=analysis.stats
          }
          const length=music.main[0].length/music.rate
          if(mode==='batch')settings={...original,...(!music.stage&&original.mode==='stage'?{mode:'orbit' as const,stage:undefined,mixedSource:false}:{}),scoped:false,a:0,b:length,repeat:'off',gainA:100,gainB:100,muteA:false,muteB:false}
          for(const output of outputs){
            signal.throwIfAborted()
            const part=mode==='part'
            const job=await renderFile(music,settings,stats,fmt,part?settings.a:0,part?settings.b:length,output,signal,
              p=>report(98*(idx+p/100)/n,n===1?'渲染 '+formats[fmt][0]:'正在处理 '+(idx+1)+' / '+n+'　'+song.title),cycles,softEdges,protect)
            reduction=Math.max(reduction,job.reduction)
            overload||=job.peak>1
            signal.throwIfAborted()
            const marker=typeof output==='number'?music.stage!.names[output]:output==='mix'?'Orbitone':(output==='a'?'A-':'B-')+a.pairLabels[output==='a'?0:1]
            const name=(zip?String(idx+1).padStart(2,'0')+' ':'')+safeName(song.title+' - '+marker+(part?' 选段'+(cycles>1?' × '+cycles:''):''))+'.'+ext
            if(!zip)result={name,blob:job.blob}
            else{
              total+=job.blob.size
              if(total>packBudget.maximumBytes)throw Error('打包内容过大，请减少本次选择的曲目。')
              entries.push({name,blob:job.blob})
            }
            idx++
          }
        }catch(e){
          if(abortable(e)||mode!=='batch'||total>packBudget.maximumBytes)throw e
          failures.push(song.title);idx++
        }
      }
      if(zip){
        if(!entries.length)throw Error('所选音频均无法解码，请先确认可以播放。')
        report(98,'打包文件');signal.throwIfAborted()
        const {blob}=await archive(entries,signal,report)
        result={name:(what==='stems'?safeName(a.song.title)+(a.music.stage?' - 多轨':' - 双轨'):'Orbitone - 批量导出')+'.zip',blob}
      }
      if(!result)throw Error('未生成文件。')
      return {result,failures,reduction,overload}
    },(completed,showing)=>{
      this.last=completed
      save(completed.result.blob,completed.result.name)
      if(showing)this.showResult()
      else toast(completed.failures.length?'导出完成，部分音频被跳过。打开导出可查看详情。':'已交给浏览器保存。打开导出可再次保存。',!!completed.failures.length,5500)
    })
  }
  private showResult(){
      if(!this.last)return
      const {result,failures,reduction,overload}=this.last
      const share=fileShare(result.blob,result.name)
      openPanel('result','导出完成','CircleCheck','<div class="result"><strong>'+esc(result.name)+'</strong><span>'+ (result.blob.size/1048576).toFixed(2)+' MB</span></div>'+
        '<p class="hint">已交给浏览器保存。可在下载列表中查找，如果没有开始下载，请再次保存。</p>'+
        (reduction>.005?'<p class="hint">峰值保护最大衰减 '+reduction.toFixed(2)+' dB，左右声道同步调整。</p>':'')+
        (overload?'<p class="danger">部分采样在编码前超出满刻度，可能出现失真。请检查原始音轨或降低混音增益。</p>':'')+
        (failures.length?'<p class="danger">跳过 '+failures.length+' 首无法解码的文件　'+esc(failures.join('、'))+'</p>':'')+
        '<div class="form-actions">'+(share?'<button id="shareFile" class="text-btn">分享文件</button>':'')+'<button id="saveAgain" class="action neutral">再次保存</button><button id="doneResult" class="action primary">完成</button></div>')
      if(share)bind('shareFile',()=>share().catch(e=>{if(e.name!=='AbortError')toast('无法分享，请用「再次保存」下载文件。',true)}))
      bind('saveAgain',()=>save(result.blob,result.name))
      bind('doneResult',()=>{this.last=undefined;close()})
  }
}
