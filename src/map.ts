
import {clamp,type Settings} from './model'
import {locate,rad,trackAudible,type ObjectMix,type Point} from './stage'
import {$,attr,pressed} from './screen'

function xy(p:Point){
  const k=clamp((p.dist-.5)/3.5,0,1)*.76+.24
  return [Math.sin(p.az*rad)*k,-Math.cos(p.az*rad)*k]
}
// The map is a plan view. Height is edited separately to avoid confusing
// a source directly above the head with a source very close to the listener.
export class StageMap {
  private width=1;private height=1
  private resize=new ResizeObserver(([item])=>{
    if(!this.chart.isConnected)return
    this.width=item.contentRect.width
    this.height=item.contentRect.height
    this.paint(this.lastTime)
  })
  dispose(){this.resize.disconnect()}
  private reduced=matchMedia('(prefers-reduced-motion: reduce)')
  private pins:HTMLElement[]
  private drag?:{id:number;rect:DOMRect;index:number;start:Point;offset:number;time:number}
  private chart=$('stageMap')
  constructor(private read:()=>Settings,select:(i:number)=>void,
    private move:(change:Partial<ObjectMix>,commit:boolean)=>void,private cancel:()=>void){
    this.pins=read().stage!.tracks.map((_,i)=>{
      const pin=$('pin'+i)
      pin.onclick=()=>select(i)
      return pin
    })
    const c=this.chart
    this.resize.observe(c)
    // Pointer events own the map. On touch, a lingering compatibility tap
    // after drag/cancel can otherwise swallow the next tap on a real control.
    c.addEventListener('touchstart',e=>{
      if(e.cancelable&&e.touches.length===1)e.preventDefault()
    },{passive:false})
    c.onpointerdown=e=>{
      if(this.drag||!e.isPrimary||e.button!==0)return
      const el=(e.target as HTMLElement).closest<HTMLElement>('.map-pin')
      const chosen=el?Number(el.dataset.voice):read().stage!.focus
      select(chosen)
      const settings=read(),t=settings.stage!.tracks[chosen]
      const now=this.lastTime
      const p=locate(t,settings,now)
      this.drag={id:e.pointerId,rect:c.getBoundingClientRect(),index:chosen,start:p,offset:p.az-t.az,time:now}
      c.setPointerCapture(e.pointerId)
      c.classList.add('dragging')
      if(!el)this.update(e,false)
    }
    c.onpointermove=e=>this.update(e,false)
    c.onpointerup=e=>{
      if(e.pointerId!==this.drag?.id)return
      if(this.moved)this.update(e,true)
      this.end()
    }
    c.onlostpointercapture=c.onpointercancel=e=>{if(this.drag?.id===e.pointerId)this.abort()}
  }
  private moved=false
  private lastTime=0
  get active(){return !!this.drag}
  private end(){
    this.chart.classList.remove('dragging')
    this.drag=undefined;this.moved=false
  }
  abort(){
    this.end()
    this.cancel()
  }
  private update(e:PointerEvent,commit:boolean){
    const d=this.drag
    if(!d||d.id!==e.pointerId)return
    const box=d.rect
    const x=((e.clientX-box.left)/box.width-.5)*360/147
    const y=((e.clientY-box.top)/box.height-.5)*224/88
    const radius=Math.hypot(x,y)
    const s=this.read(),t=s.stage!.tracks[d.index]
    const az=radius<.06?d.start.az:Math.atan2(x,-y)/rad
    const dist=clamp(Math.round((.5+(radius-.24)*3.5/.76)*20)/20,.5,4)
    const base=t.path==='draw'?az:az-d.offset
    const a=Math.round(base-360*Math.floor((base+180)/360))
    this.moved=true
    this.move({az:a,dist},commit)
  }
  paint(time:number){
    const s=this.read(),mix=s.stage!
    const origin=s.scoped?s.a:0
    this.lastTime=this.reduced.matches?origin:time
    const halfX=this.width/2,halfY=this.height/2
    if(halfX<40||halfY<40)return
    const dots:{x:number;y:number;px:number;py:number}[]=[]
    for(let i=0;i<this.pins.length;i++){
      const t=mix.tracks[i],selected=i===mix.focus
      const at=this.drag?.index===i?this.drag.time:this.lastTime
      const p=selected&&t.path==='draw'&&(this.drag||!t.points||t.points.length<2)?t:locate(t,s,at)
      const [x,y]=xy(p),pin=this.pins[i]
      const px=x*147*this.width/360,py=y*88*this.height/224
      dots.push({px,py,x:px,y:py})
      pin.classList.toggle('is-quiet',!trackAudible(mix,i)||!t.gain)
      pressed(pin.id,selected)
    }
    // Spread only the labels where sources meet. The leader points to the
    // unmodified source. Geometry and timing always come from locate().
    const locked=this.moved?this.drag?.index:-1
    for(let pass=0;pass<14;pass++){
      let clear=true
      for(let i=0;i<dots.length;i++){
        const a=dots[i]
        for(let j=0;j<i;j++){
          const b=dots[j],dx=a.x-b.x,dy=a.y-b.y
          const r=Math.hypot(dx,dy)
          if(r>=36)continue
          const push=(36.2-r)*(locked===i||locked===j?1:.5)
          const x=push*(r?dx/r:Math.cos(i*2.4)),y=push*(r?dy/r:Math.sin(i*2.4))
          if(i!==locked){a.x+=x;a.y+=y}
          if(j!==locked){b.x-=x;b.y-=y}
          clear=false
        }
        if(i!==locked){
          const r=Math.hypot(a.x,a.y)
          if(r<30&&r>0){a.x*=30/r;a.y*=30/r;clear=false}
        }
        a.x=clamp(a.x,19-halfX,halfX-19);a.y=clamp(a.y,19-halfY,halfY-19)
      }
      if(clear)break
    }
    for(let i=0;i<dots.length;i++){
      const {x,y,px,py}=dots[i],pin=this.pins[i],line=$('leader'+i)
      const tx='translate3d('+x.toFixed(2)+'px,'+y.toFixed(2)+'px,0)'
      if(pin.dataset.tx!==tx){pin.style.transform=tx;pin.dataset.tx=tx}
      const leader=Math.hypot(x-px,y-py)>16
      if(leader){
        attr(line,'x1',(px*360/this.width).toFixed(1));attr(line,'y1',(py*224/this.height).toFixed(1))
        attr(line,'x2',(x*360/this.width).toFixed(1));attr(line,'y2',(y*224/this.height).toFixed(1))
      }
      attr(line,'opacity',leader?'1':'0')
    }
  }
  path(){
    const m=this.read().stage!,t=m.tracks[m.focus]
    const n=t.path==='draw'?t.points?.length??0:0
    const coords=n?[...t.points!,t.points![0]].map(p=>{
      const [x,y]=xy(p)
      return (x*147).toFixed(1)+','+(y*88).toFixed(1)
    }).join(' '):'0,0'
    attr($('routeLine'),'points',coords)
  }
}
