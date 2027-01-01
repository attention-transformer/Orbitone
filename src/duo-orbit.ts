import {duoPoint,modes,sides,velocity,type DuoMode,type DuoPlan,type DuoState,type Side} from './duo'
import {clamp} from './model'
import {point,rad,type Motion,type Point} from './stage'
import {$,attr,bind,disabled,field,label,pressed,rangeFill,setText,visible} from './screen'
import {icon} from './icons'
import {toast} from './dialog'
import {bindInput} from './duo-wave'

const compass=(p:Point)=>{
  const r=.36+.64*Math.sqrt((p.dist-.5)/3.5)
  return {x:130+107*r*Math.sin(p.az*rad),y:113-90*r*Math.cos(p.az*rad)}
}
const spot=(e:PointerEvent,rect:DOMRect,el:number)=>{
  const x=(260*(e.clientX-rect.left)/rect.width-130)/107
  const y=(113-226*(e.clientY-rect.top)/rect.height)/90
  return point(Math.round(Math.atan2(x,y)/rad),el,Math.round((.5+3.5*clamp((Math.hypot(x,y)-.36)/.64,0,1)**2)*10)/10)
}
function shape(points:Point[]){
  return points.map((p,i)=>{const {x,y}=compass(p);return (i?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)}).join('')
}
export function setRange(id:string,value:number){
  const el=field(id)
  el.value=String(value);rangeFill(el)
}
const info:Record<DuoMode,string>={
  alternate:'从前方左右往返',orbit:'相隔 180° 同向环绕',counter:'相向而行，前后交会',free:'两首歌分别设置路线和速度'
}
const presets=[2,4,8,12,20]
const short=(n:number)=>String(Number(n.toFixed(2)))
type Stroke={id:number;from:DOMRect;points:Point[]}

export class DuoOrbit {
  private focus:Side=0
  private stroke?:Stroke
  private histories:[Point[][],Point[][]]=[[],[]]
  private reduced=matchMedia('(prefers-reduced-motion: reduce)')
  private lastTurns:[number,number]=[0,0]
  private get free(){return this.plan.mode==='free'}
  private get t(){return this.plan.tracks[this.focus]}
  private get period(){return this.free&&this.t.period||this.plan.period}
  constructor(private plan:DuoPlan,private change:()=>void){
    for(const mode of Object.keys(modes) as DuoMode[])bind('duo-'+mode,()=>{
      if(mode===plan.mode)return
      this.cancel();plan.mode=mode;this.lastTurns=[0,0]
      if(mode==='free')for(const t of plan.tracks)t.period||=plan.period
      this.commit()
    })
    for(const i of sides)bind(i?'duoPathB':'duoPathA',()=>{
      this.cancel();this.focus=i;this.sync()
    })
    bind('duoDirection',()=>{plan.reverse=!plan.reverse;this.commit()})
    bind('duoReverse',()=>{this.t.reverse=!this.t.reverse;this.commit()})
    field('duoPeriod').oninput=()=>this.speed(+field('duoPeriod').value)
    bindInput('duoSeconds',()=>short(this.period),v=>{
      const n=Number(v.replace(/[,，。]/g,'.'))
      if(n<1||n>32||!Number.isFinite(n))return false
      this.speed(Math.round(n*100)/100);return true
    },'每轮可设 1 到 32 秒。')
    for(const n of presets)bind('duoPreset'+n,()=>this.speed(n))
    field('duoSeparation').oninput=()=>{
      plan.separation=+field('duoSeparation').value
      this.separation();this.change()
    }
    field('duoPath').onchange=()=>{
      this.cancel();this.t.path=field('duoPath').value as Motion;this.commit()
    }
    for(const [key,id] of [['az','Az'],['el','El'],['dist','Dist']] as const){
      const input=field('duo'+id)
      input.oninput=()=>{
        this.t[key]=+input.value
        this.commit()
      }
    }
    bind('duoPoint',()=>this.addPoint(point(this.t.az,this.t.el,this.t.dist)))
    bind('duoUndo',()=>{const points=this.histories[this.focus].pop();if(points){this.t.points=points;this.commit()}})
    bind('duoClear',()=>this.record([]))
    const map=$('duoRadar')
    map.addEventListener('touchstart',e=>{
      if(this.free&&this.t.path==='draw'&&e.cancelable&&e.touches.length===1)e.preventDefault()
    },{passive:false})
    map.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0||!this.free||this.t.path!=='draw'||this.stroke)return
      const from=map.getBoundingClientRect()
      map.setPointerCapture(e.pointerId)
      this.stroke={id:e.pointerId,from,points:[spot(e,from,this.t.el)]}
    }
    map.onpointermove=e=>{
      const d=this.stroke
      if(!d||e.pointerId!==d.id)return
      const p=spot(e,d.from,this.t.el),a=compass(p),b=compass(d.points[d.points.length-1])
      if(Math.hypot(a.x-b.x,a.y-b.y)<4)return
      d.points.push(p);attr($('duoSketch'),'d',shape(d.points))
    }
    map.onpointerup=e=>{
      const d=this.stroke
      if(!d||e.pointerId!==d.id)return
      this.cancel()
      const list=d.points
      if(list.length<3)this.addPoint(list[0])
      else{
        const count=Math.min(list.length,8)
        this.record(Array.from({length:count},(_,k)=>list[Math.round(k*(list.length-1)/(count-1))]))
      }
    }
    map.onpointercancel=map.onlostpointercapture=()=>this.cancel()
    this.sync()
  }
  cancel(){this.stroke=undefined;attr($('duoSketch'),'d','')}
  private addPoint(p:Point){
    const list=this.t.points||[]
    if(list.length>=8){toast('每条路线最多 8 个点。可撤销、清空或直接重新描画。');return}
    this.record([...list,p])
  }
  private record(points:Point[]){
    const history=this.histories[this.focus]
    history.push(this.t.points||[]);if(history.length>30)history.shift()
    this.t.points=points;this.commit()
  }
  private speed(value:number){
    if(this.free)this.t.period=value
    else this.plan.period=value
    this.syncSpeed();this.draw(this.lastTurns);this.change()
  }
  private syncSpeed(){
    const v=this.period
    setText('duoSpeedLabel',this.free?(this.focus?'B 曲周期':'A 曲周期'):'运动周期')
    setRange('duoPeriod',v)
    if(document.activeElement!==field('duoSeconds'))field('duoSeconds').value=short(v)
    for(const n of presets)pressed('duoPreset'+n,n===v)
    setText('duoExplain',info[this.plan.mode])
    setText('duoInterval',this.free?'':'每 '+String(Number((v/2).toFixed(3)))+' 秒换边')
  }
  private separation(){
    setRange('duoSeparation',this.plan.separation)
    setText('duoSeparationOut',this.plan.separation+'%')
  }
  private commit(){this.sync();this.change()}
  sync(){
    const plan=this.plan,t=this.t,draw=this.free&&t.path==='draw'
    for(const key of Object.keys(modes))pressed('duo-'+key,key===plan.mode)
    visible('duoFree',this.free);visible('duoDraw',draw);visible('duoDirection',!this.free)
    visible('duoSpeed',!this.free||t.path!=='still')
    const map=$('duoRadar')
    map.classList.toggle('drawing',draw)
    map.dataset.voice=String(this.focus)
    $('duoFree').dataset.voice=String(this.focus)
    $('duoSpeed').dataset.voice=this.free?String(this.focus):'0'
    if(this.free){
      pressed('duoPathA',this.focus===0);pressed('duoPathB',this.focus===1)
      field('duoPath').value=t.path
      const count=t.points?.length||0
      setText('duoCount',count+' / 8 点')
      setText('duoDrawHint',count===1?'再加一个位置就能循环。':count>=8?'已连接 8 个位置，可重新描画或撤销。':
        count>1?'下方滑杆设置下一个点，也可在图上重新描画。':'在声场图上描线或点按 2–8 个位置，也可调好滑杆再记录。')
      disabled('duoUndo',!this.histories[this.focus].length)
      disabled('duoClear',!count);disabled('duoPoint',count>=8)
      disabled('duoReverse',t.path==='still')
      label('duoReverse',t.reverse?'当前为反向，切回正向':'当前为正向，切换反向')
      pressed('duoReverse',t.reverse)
      $('duoReverse').innerHTML=icon(t.reverse?'RotateCcw':'RotateCw',17)
      for(const [name,v,unit] of [['Az',t.az,'°'],['El',t.el,'°'],['Dist',t.dist,' m']] as const){
        setRange('duo'+name,v);setText('duo'+name+'Out',short(v)+unit)
      }
    }
    const selected=draw?t.points||[]:[]
    $('duoKnots').innerHTML=selected.map(p=>{
      const {x,y}=compass(p);return '<circle cx="'+x+'" cy="'+y+'" r="3"/>'
    }).join('')
    const flip=plan.mode==='alternate'
    setText('duoDirectionText',flip?(plan.reverse?'A 从右侧开始':'A 从左侧开始'):(plan.reverse?'A 逆时针':'A 顺时针'))
    pressed('duoDirection',plan.reverse)
    this.syncSpeed();this.separation()
    for(const i of sides){
      const pts=Array.from({length:73},(_,k)=>duoPoint(plan,i,k/72))
      attr($('duoRing'+i),'d',shape(pts))
    }
    this.draw(this.lastTurns)
  }
  update(state:DuoState){
    this.lastTurns=state.turns
    this.draw(state.turns)
  }
  private draw(turns:[number,number]){
    const plan=this.plan
    const a=compass(duoPoint(plan,0,turns[0])),b=compass(duoPoint(plan,1,turns[1]))
    const push=Math.max(0,36-Math.hypot(a.x-b.x,a.y-b.y))*.5
    for(const i of sides){
      const dot=$('duoDot'+i),p=i?b:a
      const trail=this.reduced.matches?'':shape(Array.from({length:9},(_,k)=>
        duoPoint(plan,i,turns[i]-(8-k)*.009*Math.sign(velocity(plan,i)))))
      attr($('duoTail'+i),'d',trail)
      dot.style.left=(p.x/2.6)+'%';dot.style.top=((p.y+(i?-push:push))/2.26)+'%'
    }
  }
}
