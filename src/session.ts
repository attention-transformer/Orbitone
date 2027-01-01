import {fileShare} from './site'
import {prepareAudio} from './prepare'
import type {Studio} from './app'
import {masterFile,maxSplitSeconds,produce,type RecordMix} from './production'
import {changed,safeName,seconds,type AudioData,type Settings} from './model'
import {looks,type Look} from './stage'
import {inspectPrint,save,type Report} from './jobs'
import {bind,$,pressed,setText} from './screen'
import {esc,icon} from './icons'
import {close,confirmPanel,dialogPage,openPanel,toast} from './dialog'

interface Snapshot {
  music:AudioData;settings:Settings;position:number;playing:boolean
  bypass:boolean;pair:string;repair:string
}
interface Master {
  result:RecordMix;settings:Settings;file:Blob;name:string
  quality:string;previous?:Snapshot
}
const signature=(s:Settings)=>JSON.stringify({...s,repeat:'off',stage:s.stage&&{...s.stage,focus:0}})
function capture(a:Studio):Snapshot{
  return {music:a.music,settings:a.audition.forSave(a.s),position:a.audition.position??a.engine.time,
    playing:a.engine.playing,bypass:a.bypass,pair:a.pairTitle,repair:a.restoration}
}
// STREAMINFO is checked even on long recordings that should not be decoded
// into a second complete in-memory copy.
export function checkHeader(header:DataView,rate:number,frames:number){
  if(header.byteLength<42||header.getUint32(0)!==0x664c6143||(header.getUint8(4)&127)!==0||
    (header.getUint32(18)>>>12)!==rate||((header.getUint16(20)>>>9)&7)!==1||
    ((header.getUint16(20)>>>4)&31)!==23||header.getUint32(22)!==frames)
    throw Error('导出的采样率、时长或声道异常，已保留制作前的设置。')
}
async function finish(a:Studio,result:RecordMix,settings:Settings,signal:AbortSignal,report:Report){
  const rate=result.music.rate
  const frames=settings.scoped?Math.round(settings.b*rate)-Math.round(settings.a*rate):result.music.main[0].length
  const name=safeName(a.song.title+' - '+looks[result.look]+(settings.scoped?' 选段':''))+'.flac'
  let trim=1
  for(let pass=0;pass<2;pass++){
    const out=await masterFile(result.music,settings,a.analysis.stats,signal,pass?()=>{}:report,trim)
    signal.throwIfAborted()
    report(97,pass?'重新核对电平':'核对导出的声道、时长和电平')
    checkHeader(new DataView(await out.blob.slice(0,42).arrayBuffer()),rate,frames)
    if(!Number.isFinite(out.peak)||out.peak<1e-7)
      throw Error('成品没有可听信号。请检查独听、静音和选段。')
    let quality='已核对格式和时长'
    if(frames>rate*maxSplitSeconds){
      quality='已核对渲染电平'+(out.lufs===undefined?'':' · '+out.lufs.toFixed(1)+' LUFS')+' · 采样峰值 '+(20*Math.log10(out.peak)).toFixed(1)+' dBFS'
    }else{
      const pcm=await a.engine.decode(out.blob)
      const m=await inspectPrint(pcm,rate,signal)
      if(m.frames!==frames||!Number.isFinite(m.level)||m.level<1e-7)
        throw Error('成品没有可听信号或长度异常。请检查独听、静音和选段。')
      if(m.over){
        trim*=10**(-1.4/20)/m.over
        report(98,'留出峰值余量，重新渲染')
        continue
      }
      quality='已回读验证'+(m.lufs===undefined?'':' · '+m.lufs.toFixed(1)+' LUFS')+' · 采样峰值 '+(20*Math.log10(m.max)).toFixed(1)+' dBFS'
    }
    return {file:out.blob,name,quality,result,settings}
  }
  throw Error('成品峰值偏高，已保留原混音。请降低轨道音量后重试。')
}

export class Production {
  private last?:Master
  constructor(private a:Studio){}
  get hasResult(){return !!this.last}
  wire(){bind('produce',()=>this.start())}
  clear(){this.last=undefined}
  start(){
    const a=this.a
    if(a.tasks.locked){a.tasks.show();return}
    if(!a.ready||a.busy)return
    if(this.last)this.open()
    else this.create()
  }
  create(style?:Look){
    const a=this.a
    if(!a.ready||a.busy||a.tasks.locked)return
    a.cancelDraft()
    void a.engine.unlock().catch(()=>{})
    const before=capture(a),revision=a.edits.version,settings=a.s,id=a.song.id
    const input={music:a.music,song:a.song,analysis:a.analysis,settings,style,pairTitle:a.pairTitle}
    void a.tasks.job('一键制作',async(signal,report)=>{
      const result=await produce(input,signal,report)
      const target=changed(settings,result.patch,a.duration)
      const value=await finish(a,result,target,signal,report)
      report(99,'准备试听与多轨工程')
      const prepared=dialogPage()==='job'&&revision===a.edits.version&&a.engine.renderer==='AudioWorklet'
        ?await prepareAudio(result.music,signal):undefined
      return {value,prepared}
    },({value,prepared},showing)=>{
      if(a.song.id!==id)return
      this.last=value
      // A background job never takes over a mix the listener changed while waiting.
      if(showing&&revision===a.edits.version&&a.music===before.music)this.apply(value,before,true,prepared)
      else a.refresh()
      if(showing)this.open()
      else toast('制作完成，可从「制作结果」试听和保存',false,5200)
    })
  }
  private apply(m:Master,previous:Snapshot,play:boolean,prepared?:AudioData){
    const a=this.a
    m.previous=previous
    a.cancelDraft();a.audition.discard()
    a.music=m.result.music;a.pairTitle=''
    a.restoration=m.result.restored||previous.repair
    a.reattach({...m.settings,stage:m.settings.stage},undefined,prepared)
    if(play){
      a.engine.seek(m.result.listen)
      if(!a.engine.playing&&!a.engine.starting)void a.playPause()
    }
  }
  private async undo(m:Master){
    const a=this.a,p=m.previous
    if(!p)return
    if(this.updated(m)&&!await confirmPanel('撤销这次制作？','将恢复制作前的音轨和位置，后续的混音调整也会撤销。已导出的文件不受影响。','恢复','Undo2')){
      if(this.last===m&&!dialogPage())this.open()
      return
    }
    if(m!==this.last||a.tasks.locked)return
    this.clear();close();a.cancelDraft();a.audition.discard()
    a.music=p.music;a.restoration=p.repair;a.pairTitle=p.pair
    if(!p.playing)a.engine.pause()
    a.reattach({...p.settings,stage:p.settings.stage})
    if(p.bypass)a.compare(true)
    a.engine.seek(p.position)
    if(p.playing&&!a.engine.playing)void a.playPause()
    toast('已恢复制作前的混音')
  }
  private updated(m:Master){
    return this.a.music!==m.result.music||signature(this.a.s)!==signature(m.settings)
  }
  sync(){
    const a=this.a
    const hint=this.last?'查看制作结果（P）':(a.s.scoped?'一键制作选段':'一键制作整曲')+'（P）'
    if($('produce').title!==hint)$('produce').title=hint
    if(dialogPage()!=='production')return
    pressed('abOriginal',a.bypass);pressed('abMade',!a.bypass)
    setText('printPlayText',a.engine.playing?'暂停':'试听')
    $('printPlayIcon').innerHTML=icon(a.engine.playing?'Pause':'Play',16,true)
  }
  private open(){
    const a=this.a,m=this.last
    if(!m)return
    const {result:r,settings:s}=m,changed=this.updated(m),active=!!m.previous
    const zone=s.scoped?seconds(s.a,1)+' – '+seconds(s.b,1):'整曲 '+seconds(a.duration)
    const count=r.music.stage?.names.length
    const share=fileShare(m.file,m.name)
    openPanel('production','制作结果','WandSparkles',`
      <section class="result-heading">
        <h3>${esc(looks[r.look])}</h3>
        <span>${count?count+' 轨混音':'立体声'} · ${zone}</span>
      </section>
      <p class="result-song" dir="auto">${esc(a.song.title)}</p>
      <ul class="decisions">${r.notes.map(t=>'<li>'+esc(t)+'</li>').join('')}</ul>
      <div class="result-audit">${icon('CircleCheck',18)}<span>FLAC · 24 bit · ${a.music.rate/1000} kHz<br>${esc(m.quality)}</span></div>
      <div class="listen-row" ${active&&!changed?'':'hidden'}>
        <button id="printPlay" class="action neutral"><span id="printPlayIcon"></span><span id="printPlayText">试听</span></button>
        <div class="ab-select" role="group" aria-label="试听对比"><button id="abOriginal">原声</button><button id="abMade">制作后</button></div>
      </div>
      <p class="hint" ${active&&!changed?'hidden':''}>${!active?'已保留你正在用的混音，随时可以应用成品。':'你已调整混音。这里保留的是一键制作完成时的版本。'}</p>
      <div class="result-actions">
        <button id="savePrint" class="action primary">${icon('Download',17)}保存${active&&changed?'初版 ':''} FLAC</button>
        <button id="applyPrint" class="action neutral" ${active?'hidden':''}>应用并试听</button>
        <button id="newPrint" class="action neutral" ${active&&changed?'':'hidden'}>导出当前混音</button>
        <button id="adjustPrint" class="action neutral" ${active&&a.music.stage&&!changed?'':'hidden'}>${icon('SlidersHorizontal',16)}调节多轨</button>
      </div>
      <div class="result-footer"><button id="undoPrint" class="text-btn" ${active?'':'hidden'}>${icon('Undo2',15)}撤销制作</button>
${share?'<button id="sharePrint" class="text-btn">分享文件</button>':''}
      <button id="redoPrint" class="text-btn">重新制作</button></div>`)
    bind('applyPrint',()=>{this.apply(m,capture(a),true);this.open()})
    bind('undoPrint',()=>void this.undo(m));bind('redoPrint',()=>this.create())
    if(share)bind('sharePrint',()=>share().catch(e=>{if(e.name!=='AbortError')toast('无法分享，请点「保存 FLAC」存到本机。',true)}))
    bind('savePrint',()=>{save(m.file,m.name);toast('已请求保存到浏览器下载目录')})
    bind('newPrint',()=>a.tasks.exportDialog())
    bind('adjustPrint',()=>a.soundstage.open())
    bind('printPlay',()=>void a.playPause())
    bind('abOriginal',()=>a.compare(true));bind('abMade',()=>a.compare(false))
    this.sync()
  }
}
