import type {Stereo} from './model'

export function weighting(rate:number){
  const s=Math.tan(Math.PI*1681.974450955533/rate)
  const q=s/.7071752369554196,norm=1/(1+q+s*s)
  const g=10**(3.999843853973347/20),v=g**.4996667741545416
  const p=(g+v*q+s*s)*norm,r=(s*s-g)*2*norm,z=(g-v*q+s*s)*norm
  const c=2*(s*s-1)*norm,d=(1-q+s*s)*norm
  const h=Math.tan(Math.PI*38.13547087602444/rate)
  const t=h/.5003270373238773,u=1/(1+t+h*h)
  const j=2*(h*h-1)*u,k=(1-t+h*h)*u
  return [p,r,z,c,d,j,k]
}
// ITU-R BS.1770-5 Annex 1 for two full-range channels: K-weighting,
// overlapping 400 ms blocks, absolute and relative energy gates. A short
// sound or a silent signal has no valid integrated reading.
export class Loudness {
  private coeff:number[]
  private hop:number
  private energy:number[]=[]
  private state=[new Float64Array(4),new Float64Array(4)]
  private left=0
  private sum=0
  frames=0
  constructor(rate:number){
    this.coeff=weighting(rate)
    this.left=this.hop=Math.round(rate/10)
  }
  private band(ch:Float32Array,first:number,end:number,id:number){
    const [p,r,z,c,d,j,k]=this.coeff,t=this.state[id]
    let [a,b,f,l]=t
    let sum=0
    for(let i=first;i<end;i++){
      const sample=ch[i],head=p*sample+a
      a=r*sample-c*head+b;b=z*sample-d*head
      const x=head+f
      f=l-2*head-j*x;l=head-k*x
      sum+=x*x
    }
    t[0]=a;t[1]=b;t[2]=f;t[3]=l
    return sum
  }
  write(l:Float32Array,r:Float32Array,n:number){
    this.frames+=n
    for(let i=0;i<n;){
      const end=Math.min(i+this.left,n)
      this.sum+=this.band(l,i,end,0)+this.band(r,i,end,1)
      this.left-=end-i;i=end
      if(!this.left){
        this.energy.push(this.sum)
        this.left=this.hop;this.sum=0
      }
    }
  }
  value(){
    const {hop,energy}=this
    let gate=10**((-70+.691)/10),mean=0
    for(let pass=0;pass<2;pass++){
      let n=0,sum=0
      for(let i=3;i<energy.length;i++){
        const e=(energy[i]+energy[i-1]+energy[i-2]+energy[i-3])/(4*hop)
        if(e>gate){sum+=e;n++}
      }
      if(!n)return
      mean=sum/n
      gate=Math.max(gate,mean*.1)
    }
    return 10*Math.log10(mean)-.691
  }
}
export function integrated(pcm:Stereo,rate:number){
  const meter=new Loudness(rate)
  meter.write(pcm[0],pcm[1],pcm[0].length)
  return meter.value()
}
