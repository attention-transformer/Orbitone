// Measured MIT KEMAR spectra on a sphere. The bundled 16-bit data is shared
// across all emitters in each execution context. AudioWorklet has no atob().
import bank from '../assets/height.json'
import {rad,type Point} from './stage'
const taps=64
const stride=128
const bases=bank.counts.map((_,i)=>bank.counts.slice(0,i).reduce((a,b)=>a+b,0)*taps)
const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const tables=new Map<number,Float32Array>()
function filters(rate:number){
  let result=tables.get(rate)
  if(result)return result
  const {data,scale}=rate===44100?bank[44100]:bank[48000]
  result=new Float32Array(bank.counts.reduce((a,b)=>a+b,0)*taps)
  let n=0,v=0,bits=0,a=-1
  for(let i=0;i<data.length;i++){
    const code=chars.indexOf(data[i])
    if(code<0)continue
    v=(v<<6)|code;bits+=6
    if(bits>=8){
      bits-=8
      const b=(v>>bits)&255
      if(a===-1)a=b
      else {result[n++]=(((b<<8|a)<<16)>>16)*scale;a=-1}
    }
  }
  if(n!==result.length)throw Error('空间滤波器长度异常')
  tables.set(rate,result)
  return result
}
function earRing(data:Float32Array,layer:number,turn:number,weight:number,kernel:Float32Array){
  const count=bank.counts[layer],f=(turn-Math.floor(turn))*count
  const i=Math.min(count-1,Math.floor(f)),start=bases[layer],a=start+i*taps,b=start+((i+1)%count)*taps
  const w=(f-i)*weight
  for(let j=0;j<taps;j++)kernel[j]+=data[a+j]*(weight-w)+data[b+j]*w
}
// Compose the fractional delay with the interpolated spectral filter only once
// per control quantum. The sample loop has one contiguous dot product per ear.
class Ear {
  private target=new Float32Array(stride)
  private coeffs=new Float32Array(stride)
  private delta=new Float32Array(stride)
  private kernel=new Float32Array(taps)
  private begin=0
  private end=0
  private left=0
  aim(data:Float32Array,ring:number,turn:number,delay:number,steps:number,init:boolean){
    const k=Math.min(12,ring|0),h=ring-k
    const a=this.coeffs,b=this.target,c=this.kernel
    c.fill(0)
    if(h<1)earRing(data,k,turn,1-h,c)
    if(h>0)earRing(data,k+1,turn,h,c)
    const offset=Math.floor(delay),f=delay-offset
    // Third-order Lagrange delay. A zero delay is always sample-aligned.
    const prev=f>0&&offset>0?f*(1-f)*(f-2)/6:0
    const next2=offset>0?-f*(1-f)*(1+f)/6:0
    const center=1-f-2*prev+next2, next=f+prev-2*next2
    b.fill(0)
    for(let i=0;i<taps;i++){
      const j=i+offset,v=c[i]
      if(prev)b[j-1]+=v*prev
      b[j]+=v*center;b[j+1]+=v*next;b[j+2]+=v*next2
    }
    if(init)a.set(b)
    let start=stride,end=0,moving=false
    for(let i=0;i<stride;i++){
      const x=b[i]-a[i]
      if(x!==0)moving=true
      if(b[i]!==0||a[i]!==0){start=Math.min(start,i);end=i+1}
      this.delta[i]=x/steps
    }
    this.begin=start;this.end=end;this.left=moving?steps:0
  }
  run(line:Float32Array,at:number){
    let v=0
    const a=this.coeffs
    if(this.left){
      const d=this.delta
      for(let i=this.begin;i<this.end;i++)v+=line[at-i]*(a[i]+=d[i])
      if(!--this.left)a.set(this.target)
    }else for(let i=this.begin;i<this.end;i++)v+=line[at-i]*a[i]
    return v
  }
}
export class Sphere {
  private data:Float32Array
  private left=new Ear()
  private right=new Ear()
  private buf=new Float32Array(2*stride)
  private index=0
  private init=true
  private delay=0
  private az=Infinity
  private el=0
  private distance=0
  l=0;r=0
  constructor(private rate:number){this.data=filters(rate)}
  reset(){this.buf.fill(0);this.init=true;this.az=Infinity;this.l=this.r=0}
  aim(p:Point,frames:number){
    if(!this.init&&p.az===this.az&&p.el===this.el&&p.dist===this.distance)return
    const turn=p.az/360,ring=Math.max(0,Math.min(13,(p.el+40)/10))
    // Spherical-head ITD uses the lateral component only. Approaching
    // the pole, the delay converges to zero continuously for all headings.
    const x=Math.max(-1,Math.min(1,Math.sin(p.az*rad)*Math.cos(p.el*rad)))
    const target=(Math.asin(x)+x)*this.rate*.000255*(1+(.9-p.dist)*.045)
    const diff=target-this.delay
    const delta=this.init?diff:Math.max(-1.35,Math.min(1.35,diff))
    this.distance=delta===diff?p.dist:-1
    this.delay+=delta
    this.az=p.az;this.el=p.el
    this.left.aim(this.data,ring,turn,Math.max(0,this.delay),frames,this.init)
    this.right.aim(this.data,ring,-turn,Math.max(0,-this.delay),frames,this.init)
    this.init=false
  }
  sample(input:number){
    const i=this.index=(this.index+1)&(stride-1)
    const p=i+stride
    this.buf[i]=this.buf[p]=input
    this.l=this.left.run(this.buf,p)
    this.r=this.right.run(this.buf,p)
  }
}
