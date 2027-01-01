import {clamp,seconds,type Stereo} from './model'
import {$,attr,field} from './screen'
import {toast} from './dialog'
import type {Deck} from './duo'

export function bindInput(id:string,read:()=>string,write:(raw:string)=>boolean,hint:string){
  const el=field(id)
  el.onfocus=()=>el.select()
  el.onkeydown=e=>{
    if(e.key==='Escape'||e.key==='Enter'){
      e.preventDefault()
      if(e.key==='Escape')el.value=read()
      el.blur()
    }
  }
  el.onblur=()=>{
    if(!el.isConnected)return
    if(el.value!==read()&&!write(el.value.trim()))toast(hint,true)
    el.value=read()
  }
}

// Cache a compact envelope once per file. The playhead uses a transform,
// so no waveform samples are inspected while the user listens.
function envelope([l,r]:Stereo){
  const bins=new Float32Array(Math.min(l.length,2048)),step=l.length/bins.length
  const skip=Math.max(1,Math.floor(step/160))
  let max=.00001
  for(let i=0;i<bins.length;i++){
    const end=Math.min(l.length,Math.floor((i+1)*step))
    let v=0
    for(let j=Math.floor(i*step);j<end;j+=skip)v=Math.max(v,Math.abs(l[j]),Math.abs(r[j]))
    max=Math.max(max,v);bins[i]=v
  }
  return bins.map(v=>Math.sqrt(v/max))
}

export class DuoWave {
  private root:HTMLElement
  private canvas:HTMLCanvasElement
  private needle:HTMLElement
  private bins=new Float32Array()
  private resize:ResizeObserver
  private duration=1
  private start=0
  private end=1
  private time=0
  private drag?:{id:number;type:'start'|'end'|'range';x:number;first:number;last:number;moved:boolean}
  constructor(private key:string,private choose:(a:number,b:number)=>void,seek:(v:number)=>void){
    const el=this.root=$(key+'Wave')
    this.canvas=el.querySelector('canvas')!
    this.needle=el.querySelector('.duo-needle')!
    this.resize=new ResizeObserver(()=>this.draw())
    this.resize.observe(el)
    // Keep a completed swipe from swallowing the next tap on mobile.
    el.addEventListener('touchstart',e=>{if(e.cancelable&&e.touches.length===1)e.preventDefault()},{passive:false})
    el.onkeydown=e=>{
      if(!['Home','End','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape'].includes(e.key))return
      if(e.key==='Escape'){
        if(!this.drag)return
        this.cancel()
      }else{
        const step=e.shiftKey?5:.1
        const v=e.key==='Home'?this.start:e.key==='End'?this.end:
          this.time+(e.key==='ArrowLeft'||e.key==='ArrowDown'?-step:step)
        seek(clamp(v,this.start,this.end))
      }
      e.preventDefault()
    }
    el.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0||this.drag)return
      const x=this.value(e),margin=(e.pointerType==='mouse'?9:16)/el.clientWidth*this.duration
      const a=Math.abs(x-this.start),b=Math.abs(x-this.end)
      const type=Math.min(a,b)<=margin?(a<=b?'start':'end'):'range'
      this.drag={id:e.pointerId,x,first:this.start,last:this.end,type,moved:false}
      el.setPointerCapture(e.pointerId)
      el.classList.add('adjusting')
    }
    el.onpointermove=e=>this.update(e)
    el.onpointerup=e=>{
      const d=this.drag
      if(!d||d.id!==e.pointerId)return
      this.update(e)
      this.drag=undefined;el.classList.remove('adjusting')
      if(d.moved){
        this.choose(d.first,d.last)
        // Selecting a new range cues it immediately, even if already playing inside it.
        if(d.type==='range')seek(d.first)
      }else seek(clamp(this.value(e),this.start,this.end))
    }
    el.onlostpointercapture=el.onpointercancel=e=>{if(e.pointerId===this.drag?.id)this.cancel()}
  }
  private value(e:PointerEvent){
    const box=this.root.getBoundingClientRect()
    return clamp((e.clientX-box.left)/box.width,0,1)*this.duration
  }
  private update(e:PointerEvent){
    const d=this.drag
    if(!d||e.pointerId!==d.id)return
    const v=this.value(e),gap=Math.min(.1,this.duration)
    if(!d.moved&&Math.abs(v-d.x)*this.root.clientWidth<3*this.duration)return
    d.moved=true
    if(d.type==='start')d.first=clamp(v,0,d.last-gap)
    else if(d.type==='end')d.last=clamp(v,d.first+gap,this.duration)
    else{
      d.first=clamp(Math.min(v,d.x),0,this.duration-gap)
      d.last=clamp(Math.max(v,d.x),d.first+gap,this.duration)
    }
    this.mark(d.first,d.last)
  }
  private mark(a:number,b:number){
    this.root.style.setProperty('--from',a/this.duration*100+'%')
    this.root.style.setProperty('--to',b/this.duration*100+'%')
    field(this.key+'Start').value=seconds(a,2)
    field(this.key+'End').value=seconds(b,2)
    this.draw(a,b)
  }
  private draw(a=this.drag?.first??this.start,b=this.drag?.last??this.end){
    const c=this.canvas,w=c.clientWidth,h=c.clientHeight
    if(!w||!h||!this.bins.length)return
    const scale=Math.min(3,window.devicePixelRatio||1)
    const width=Math.round(w*scale),height=Math.round(h*scale)
    if(c.width!==width||c.height!==height){c.width=width;c.height=height}
    const ctx=c.getContext('2d')!
    ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,w,h)
    const css=getComputedStyle(this.root),live=css.getPropertyValue('--voice'),quiet=css.getPropertyValue('--color-wave')
    const n=Math.floor(w/3),stride=this.bins.length/n
    for(let i=0;i<n;i++){
      const f=(i+.5)/n
      let value=0
      for(let j=Math.floor(i*stride);j<(i+1)*stride&&j<this.bins.length;j++)value=Math.max(value,this.bins[j])
      const height=Math.max(1,Math.round(value*h*.86))
      const selected=f*this.duration>=a&&f*this.duration<b
      ctx.globalAlpha=selected?.95:.52;ctx.fillStyle=selected?live:quiet
      ctx.fillRect(Math.floor(f*w)-1,Math.round((h-height)/2),2,height)
    }
  }
  load(pcm:Stereo,duration:number,t:Deck){
    this.drag=undefined;this.duration=duration;this.bins=envelope(pcm)
    this.set(t);this.position(t.start)
  }
  set(t:Deck){
    this.cancel(false)
    this.start=t.start;this.end=t.end;this.mark(t.start,t.end)
    attr(this.root,'aria-valuemin',String(t.start))
    attr(this.root,'aria-valuemax',String(t.end))
  }
  position(t:number){
    this.time=clamp(t,this.start,this.end)
    this.needle.style.transform='translateX('+(100*this.time/this.duration)+'%)'
    attr(this.root,'aria-valuenow',String(this.time))
    attr(this.root,'aria-valuetext',seconds(this.time,1))
  }
  cancel(revert=true){
    if(!this.drag)return
    this.drag=undefined;this.root.classList.remove('adjusting')
    if(revert)this.mark(this.start,this.end)
  }
  destroy(){this.resize.disconnect()}
}
