import {modes,exportLimit,longest,type DuoPlan,type Pair} from './duo'
import {clamp,parseTime,safeName,seconds,type Stereo} from './model'
import type {Format} from './export-worker'
import {renderDuo,save} from './jobs'
import {fileShare} from './site'
import {problem,toast} from './dialog'
import {$,attr,bind,disabled,field,setText,visible,pressed} from './screen'
import {bindInput} from './duo-wave'

const text=(v:number)=>seconds(v,v%1?2:0)
export class DuoOutput {
  private duration=0
  private custom=false
  private loading=false
  private running?:AbortController
  private revision=0
  constructor(private plan:DuoPlan,private rate:number,private read:()=>Pair<Stereo>,private title:()=>string){
    bind('duoExport',()=>{
      const show=!!$('duoOutput').hidden
      visible('duoOutput',show)
      pressed('duoExport',show)
      attr($('duoExport'),'aria-expanded',String(show))
      if(show)this.sync()
    })
    bindInput('duoLength',()=>text(this.duration),raw=>{
      const limit=exportLimit(plan),v=parseTime(raw)
      if(!Number.isFinite(v)||v<=0||v>limit+.005||limit===0)return false
      this.custom=true;this.duration=clamp(v,Math.min(.1,limit),limit)
      this.changed();return true
    },'请输入有效时长。需要延长时，请为至少一首歌开启循环。')
    field('duoFormat').onchange=()=>this.changed()
    bind('duoSave',()=>void this.start())
    bind('duoCancel',()=>this.running?.abort())
  }
  pending(loading:boolean){
    this.loading=loading
    disabled('duoExport',loading||!!this.running)
    disabled('duoSave',loading||!this.duration)
  }
  changed(){
    this.revision++
    visible('duoSaved',false);$('duoAgain').onclick=$('duoShare').onclick=null
    if(!$('duoOutput').hidden)this.sync()
  }
  private sync(){
    const limit=exportLimit(this.plan)
    this.duration=this.custom&&this.duration?Math.min(limit,this.duration):longest(this.plan)
    if(document.activeElement!==field('duoLength'))field('duoLength').value=text(this.duration)
    disabled('duoSave',this.loading||!this.duration)
    setText('duoExportHint',!this.duration?'至少保留一首有音量的歌曲。':
      '两曲从选段起点开始，保留循环和静音。暂停仅影响试听。最长 '+text(limit)+'。')
  }
  private async start(){
    if(this.loading||this.running||!this.duration)return
    const ctrl=this.running=new AbortController(),v=this.revision
    const format=field('duoFormat').value as Format
    const name=safeName(this.title()+' - '+modes[this.plan.mode])+'.'+(format==='wav16'?'wav':format)
    visible('duoFormatRow',false);visible('duoSaved',false);visible('duoProgress',true)
    disabled('duoExport',true)
    const progress=$<HTMLProgressElement>('duoPct')
    progress.value=0
    try{
      const {blob}=await renderDuo(this.read(),this.plan,this.rate,this.duration,format,ctrl.signal,n=>{progress.value=n})
      ctrl.signal.throwIfAborted()
      save(blob,name)
      const share=fileShare(blob,name)
      visible('duoSaved',v===this.revision);visible('duoShare',!!share)
      bind('duoAgain',()=>save(blob,name))
      if(share)bind('duoShare',()=>share().catch(e=>{
        if(e.name!=='AbortError')toast('无法分享，请点「再次保存」。',true)
      }))
      toast(v===this.revision?'已请求保存，可在浏览器下载列表查找。':'已导出开始时的版本。新的编辑仍在保留。')
    }catch(e){
      if(!ctrl.signal.aborted)problem(e)
    }finally{
      if(this.running===ctrl){
        this.running=undefined
        disabled('duoExport',this.loading);visible('duoFormatRow',true);visible('duoProgress',false)
        this.sync()
      }
    }
  }
  destroy(){
    if(!this.running)return
    this.running.abort();this.running=undefined
    toast('双曲导出已取消，选段和音效已保留。')
  }
}
