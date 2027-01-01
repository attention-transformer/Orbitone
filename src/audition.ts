import type {Studio} from './app'
import type {Settings} from './model'
import {bind,$,label,visible,pressed} from './screen'
import {icon} from './icons'
import {toast} from './dialog'

type Selection=Pick<Settings,'a'|'b'|'repeat'|'scoped'>
export class Audition {
  private previous?:{range:Selection;position:number;playing:boolean;bypass:boolean}
  private index=0
  private shown=''
  constructor(private app:Studio){}
  get active(){return !!this.previous}
  get position(){return this.previous?.position}
  forSave(settings:Settings){return {...settings,...this.previous?.range}}
  wire(){
    bind('chorus',()=>this.active?void this.app.playPause():this.begin())
    bind('nextSuggestion',()=>this.begin())
    bind('acceptSuggestion',()=>this.finish(true))
    bind('undoSuggestion',()=>this.finish(false))
  }
  begin(){
    const a=this.app,items=a.analysis.regions
    if(!a.ready||a.busy)return
    if(!items.length){a.panels.bounds();return}
    a.cancelDraft()
    if(!this.previous){
      const {a:start,b,repeat,scoped}=a.s
      this.previous={range:{a:start,b,repeat,scoped},playing:a.engine.playing,position:a.engine.time,bypass:a.bypass}
      this.index=0
    }else this.index=(this.index+1)%items.length
    const region=items[this.index]
    a.field.cue=region.confidence<.3?'试听能量较高的片段':'试听重复片段'
    a.change({a:region.start,b:region.end,scoped:true,repeat:'region'},true,true,undefined,true)
    a.engine.seek(region.start)
    if(!a.engine.playing&&!a.engine.starting)void a.playPause()
  }
  discard(){this.previous=undefined;this.app.field.cue=''}
  finish(keep:boolean){
    if(!this.previous)return
    const previous=this.previous,a=this.app
    this.discard()
    if(keep){
      a.refresh()
      toast('已采用选段，继续循环试听',false,1800)
    }else{
      if(!previous.playing)a.engine.pause()
      a.bypass=previous.bypass
      a.change(previous.range,false)
      a.engine.seek(previous.position)
      if(previous.playing&&!a.engine.playing&&!a.engine.starting)void a.playPause()
      toast('已还原选段和播放位置',false,1800)
    }
    a.persist();$('chorus').focus({preventScroll:true})
  }
  update(){
    const count=this.app.analysis.regions.length,on=this.active,playing=this.app.engine.playing
    const key=[on,count,on?this.index:0,on&&playing].join('/')
    if(this.shown===key)return
    this.shown=key
    const primary=$('chorus')
    primary.innerHTML=on?icon(playing?'Pause':'Play',15,true)+'<span class="num">'+(this.index+1)+' / '+count+'</span>':
      icon(count?'ScanLine':'Scissors',16)+(count?'试听推荐':'手动选段')
    label('chorus',on?(playing?'暂停试听':'继续试听')+'，'+(this.index+1)+' / '+count:
      count?'循环试听推荐片段（C），保留当前选段':'手动选段，未找到可靠推荐')
    pressed('chorus',on&&playing)
    visible('suggestionActions',on);visible('nextSuggestion',on&&count>1)
    visible('repeatPart',!on);visible('repeatDivider',!on)
  }
}
