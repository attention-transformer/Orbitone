import {clamp,seconds,type Settings} from './model'
import {$,attr,visible,setText,label,pressed,disabled} from './screen'
import {icon} from './icons'
interface Host {
  settings:()=>Settings
  duration:()=>number
  seek:(time:number)=>void
  cancel:()=>void
  region:(a:number,b:number,finish:boolean)=>void
  position:()=>number
  pcm:()=>[Float32Array,Float32Array]
}
type Action={time:number,x:number,id:number,type:'a'|'b'|'scrub'|'draw',a:number,b:number}
export class Timeline {
  private canvas=$<HTMLCanvasElement>('wave')
  private ctx=this.canvas.getContext('2d')!
  private base=document.createElement('canvas')
  private hot=document.createElement('canvas')
  private peaks:Float32Array=new Float32Array(0)
  private w=0;private h=0
  private action?:Action
  private last=-1
  private left=0
  private raf=0
  private pendingX=0
  private zoom?:{from:number,to:number}
  private theme=this.colors()
  private colors(){
    const css=getComputedStyle(document.documentElement)
    return Object.fromEntries(['wave','wave-quiet','amber','accent','bright','ink','muted','faint','rule-2','paper','black'].map(k=>[k,css.getPropertyValue('--color-'+k).trim()]))
  }
  recolor(){
    this.theme=this.colors()
    this.prepare()
  }
  constructor(private host:Host){
    new ResizeObserver(()=>this.prepare()).observe(this.canvas)
    const area=$('wave-wrap')
    // Own only single-finger waveform drags. Suppress the browser's synthetic
    // tap/fling after a selection, without affecting scrolling off the wave.
    area.addEventListener('touchstart',e=>{if(e.touches.length===1 && e.cancelable)e.preventDefault()},{passive:false})
    area.onpointerdown=e=>{
      if(this.action)return
      if(e.button!==0||!this.peaks.length)return
      e.preventDefault()
      this.left=this.canvas.getBoundingClientRect().left
      const point=this.toTime(e.clientX)
      const {a,b}=host.settings()
      const grip=(e.target as HTMLElement).closest('.grip')
      // Stacked grab areas in short selections divide the hit target vertically.
      const type=grip?(grip.id==='aGrip'?'a':'b'):'scrub'
      this.action={time:point,x:e.clientX,id:e.pointerId,type,a,b}
      area.setPointerCapture(e.pointerId)
      if(!grip)visible('hoverTime',true)
    }
    area.onpointerenter=()=>{if(!this.action)this.left=this.canvas.getBoundingClientRect().left}
    area.onpointermove=e=>{
      if(!this.peaks.length||this.action&&this.action.id!==e.pointerId)return
      this.pendingX=e.clientX
      if(this.raf)return
      this.raf=requestAnimationFrame(()=>{
        this.raf=0
        const x=this.pendingX,t=this.toTime(x),action=this.action
        visible('hoverTime',true)
        setText('hoverTime',seconds(t,2))
        $('hoverTime').style.transform='translateX('+clamp(x-this.left-27,0,this.w-58)+'px)'
        if(!action)return
        if(action.type==='scrub' && Math.abs(x-action.x)>5)action.type='draw'
        this.move(action,t,false)
      })
    }
    area.onpointerup=e=>{
      const action=this.action
      if(!action||action.id!==e.pointerId)return
      this.stopFrame()
      const t=this.toTime(e.clientX)
      if(action.type==='scrub'&&Math.abs(e.clientX-action.x)>5)action.type='draw'
      if(action.type==='scrub')host.seek(t)
      else this.move(action,t,true)
      this.action=undefined
      if(area.hasPointerCapture(e.pointerId))area.releasePointerCapture(e.pointerId)
      visible('hoverTime',false)
    }
    area.onpointercancel=area.onlostpointercapture=e=>{
      if(this.action?.id===e.pointerId)this.cancel()
    }
    area.onpointerleave=()=>{if(!this.action){this.stopFrame();visible('hoverTime',false)}}
    for(const id of ['wave','aGrip','bGrip']){
      $(id).onkeydown=e=>{
        if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
        e.preventDefault();e.stopPropagation()
        const t=host.settings(),d=host.duration(),delta=(e.key==='ArrowRight'?1:-1)*(e.shiftKey?1:.1)
        const update=(p:number)=>e.key==='Home'?0:e.key==='End'?d:clamp(p+delta,0,d)
        if(id==='wave')host.seek(update(host.position()))
        else if(id==='aGrip')host.region(clamp(update(t.a),0,Math.max(0,t.b-.1)),t.b,true)
        else host.region(t.a,clamp(update(t.b),Math.min(d,t.a+.1),d),true)
      }
    }
  }
  private stopFrame(){
    if(this.raf)cancelAnimationFrame(this.raf)
    this.raf=0
  }
  get dragging(){return !!this.action}
  cancel(){
    this.stopFrame()
    const action=this.action
    if(!action)return false
    this.action=undefined
    visible('hoverTime',false)
    const area=$('wave-wrap')
    if(area.hasPointerCapture(action.id))area.releasePointerCapture(action.id)
    if(action.type!=='scrub')this.host.cancel()
    return true
  }
  private toTime(x:number){
    const from=this.zoom?.from??0, to=this.zoom?.to??this.host.duration()
    return from+clamp((x-this.left)/Math.max(1,this.w),0,1)*(to-from)
  }
  private move(action:Action,t:number,finish:boolean){
    const d=this.host.duration(),gap=Math.min(d,.10)
    let {a,b}=action
    if(action.type==='a')a=clamp(action.a+t-action.time,0,b-gap)
    else if(action.type==='b')b=clamp(action.b+t-action.time,a+gap,d)
    else if(action.type==='draw'){
      a=clamp(Math.min(action.time,t),0,d-gap);b=clamp(Math.max(action.time,t),a+gap,d)
    }else return
    this.host.region(a,b,finish)
  }
  set(peaks:Float32Array){
    this.stopFrame();this.peaks=peaks;this.action=undefined;this.zoom=undefined;this.syncZoom();this.prepare()
  }
  toggleZoom(){
    if(this.zoom)this.zoom=undefined
    else{
      const s=this.host.settings(),d=this.host.duration()
      if(!s.scoped||s.b-s.a>=.98*d)return
      const margin=Math.min((d-s.b+s.a)*.44,(s.b-s.a)*.18)
      this.zoom={from:Math.max(0,s.a-margin),to:Math.min(d,s.b+margin)}
    }
    this.syncZoom();this.prepare()
  }
  private syncZoom(){
    const on=!!this.zoom
    pressed('zoomWave',on);label('zoomWave',on?'查看完整波形（Z）':'放大选段（Z）')
    $('zoomWave').innerHTML=icon(on?'ZoomOut':'ZoomIn',16)
  }
  prepare(){
    this.w=this.canvas.clientWidth;this.h=this.canvas.clientHeight
    const w=this.w,h=this.h,total=this.host.duration()
    const origin=this.zoom?.from??0,duration=(this.zoom?.to??total)-origin
    if(!w||!h||!duration)return
    const dpr=Math.min(2,devicePixelRatio||1)
    const t=this.theme,data=this.peaks
    for(const layer of [this.canvas,this.base,this.hot]){
      layer.width=Math.round(w*dpr);layer.height=Math.round(h*dpr)
      layer.getContext('2d')!.setTransform(dpr,0,0,dpr,0,0)
    }
    const gap=w<500?2.68:3.22,barWidth=gap*.62
    const n=Math.floor(w/gap),mid=(h-22)*.5, extent=(h-33)*.5
    const bins=new Float32Array(n)
    const [left,right]=this.host.pcm()
    const startIndex=this.zoom?Math.floor(origin*left.length/total):0
    const count=this.zoom?Math.ceil(duration*left.length/total):data.length
    let max=1e-6
    for(let k=0;k<n;k++){
      const start=startIndex+Math.floor(k*count/n),end=Math.max(start+1,startIndex+Math.floor((k+1)*count/n))
      let sum=0,peak=0
      const stride=Math.max(1,Math.floor((end-start)/1600))
      for(let j=start;j<end;j+=stride){
        const v=this.zoom?Math.max(Math.abs(left[j]||0),Math.abs(right[j]||0)):data[j]||0
        sum+=v*v;peak=Math.max(peak,v)
      }
      bins[k]=Math.sqrt(sum/Math.ceil((end-start)/stride))*.7+peak*.3
      max=Math.max(max,bins[k])
    }
    for(const layer of [this.base,this.hot]){
      const g=layer.getContext('2d')!,hot=layer===this.hot
      const fill=g.createLinearGradient(0,0,0,h-22)
      fill.addColorStop(0,hot?t.bright:t.faint);fill.addColorStop(.5,hot?t.accent:t.wave)
      fill.addColorStop(1,hot?t.amber:t['wave-quiet'])
      g.fillStyle=fill;g.beginPath()
      for(let k=0;k<n;k++){
        const high=1+Math.pow(bins[k]/max,.83)*extent
        const x=(k+.5)*w/n-barWidth/2
        g.roundRect(x,mid-high,barWidth,high*2,barWidth/2)
      }
      g.fill()
    }
    const g=this.base.getContext('2d')!
    const target=duration/(w/(duration<5?100:82)),gapSec=[.01,.02,.05,.1,.25,.5,1,2,5,10,15,20,30,45,60,90,120,180,240,360,600].find(x=>x>=target)||900
    g.font='500 '+(w<500?'10.5':'11.5')+'px Figtree, sans-serif'
    g.textBaseline='bottom'
    const precision=gapSec<.1||this.zoom&&gapSec<1?2:gapSec<1||this.zoom?1:0
    for(let i=0;i<duration/gapSec;i++){
      const x=i*gapSec*w/duration
      if(w-x<(precision?90:66) && i!==0)break
      g.textAlign=i===0?'left':'center';g.fillStyle=t.faint
      g.fillText(seconds(origin+i*gapSec,precision),x,h)
      for(let j=1;j<5;j++){
        const u=(i+j*.2)*gapSec*w/duration
        if(w-u<24||u-x<21||gapSec*w/duration-(u-x)<21)continue
        g.fillStyle=t['rule-2'];g.fillRect(Math.round(u),h-8,1,3)
      }
    }
    g.textAlign='right';g.fillStyle=t.faint;g.fillText(seconds(origin+duration,precision),w,h)
    this.draw(true)
  }
  draw(force=false){
    const w=this.w,h=this.h,d=this.host.duration(),s=this.host.settings()
    if(!w||!h||!d)return
    const z=this.zoom
    if(z&&(!s.scoped||s.a<z.from-1e-6||s.b>z.to+1e-6)){
      this.zoom=undefined;this.syncZoom()
      if(s.scoped&&s.b-s.a<d*.98)this.toggleZoom()
      else this.prepare()
      return
    }
    if(force)disabled('zoomWave',!z&&(!s.scoped||s.b-s.a>=.98*d))
    const from=z?.from??0, to=z?.to??d,span=to-from
    const t=this.theme,position=this.host.position(),x=clamp((position-from)/span*w,1,w-1)
    if(!force && Math.abs(x-this.last)<.33)return
    this.last=x
    const g=this.ctx
    g.clearRect(0,0,w,h);g.drawImage(this.base,0,0,w,h)
    const l=(s.a-from)/span*w,r=(s.b-from)/span*w
    if(s.scoped){
      g.fillStyle=t.accent;g.globalAlpha=.10;g.fillRect(l,2,r-l,h-26)
      g.fillStyle=t.black;g.globalAlpha=.1;g.fillRect(0,2,l,h-26);g.fillRect(r,2,w-r,h-26)
      g.globalAlpha=1
    }
    g.save()
    g.beginPath()
    if(s.scoped)g.rect(l,0,r-l,h-21)
    else g.rect(0,0,x,h-21)
    g.clip();g.drawImage(this.hot,0,0,w,h)
    if(s.scoped && x>l){g.globalAlpha=.115;g.fillStyle=t.bright;g.fillRect(l,0,x-l,h-21)}
    g.restore()
    if(position>=from&&position<=to){
      g.fillStyle=t.ink;g.fillRect(x-.7,4,1.4,h-28)
      g.beginPath();g.moveTo(x-4,1);g.lineTo(x+4,1);g.lineTo(x+4,5);g.lineTo(x,10);g.lineTo(x-4,5);g.fill()
    }
    attr(this.canvas,'aria-valuemax',String(d))
    attr(this.canvas,'aria-valuenow',position.toFixed(4))
    attr(this.canvas,'aria-valuetext',seconds(position,1))
    if(!force)return
    $('wave-wrap').classList.toggle('tight',s.scoped&&r-l<36)
    for(const [id,val] of [['aGrip',s.a],['bGrip',s.b]] as const){
      visible(id,s.scoped)
      if(!s.scoped)continue
      $(id).style.translate=clamp((val-from)/span*w,0,w)+'px'
      const grip=$(id)
      attr(grip,'aria-valuemin',id==='aGrip'?'0':String(Math.min(d,s.a+.1)))
      attr(grip,'aria-valuemax',String(id==='aGrip'?Math.max(0,s.b-.1):d))
      attr(grip,'aria-valuenow',String(val));attr(grip,'aria-valuetext',seconds(val,2))
    }
  }
}
