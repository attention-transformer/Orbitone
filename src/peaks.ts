// Offline, stereo-linked look-ahead. Preserve the audio clock and never normalize a quiet
// passage upward. This is a 4x inter-sample estimate, not a claim of BS.1770 certification.
const half=16, hop=256
const cutoff=10**(-1.3/20)
function phase(offset:number){
  const h=new Float64Array(half*2)
  let sum=0
  for(let k=0;k<h.length;k++){
    const t=k+1-half-offset,p=t*Math.PI/half
    const window=.42+.5*Math.cos(p)+.08*Math.cos(2*p)
    h[k]=window*Math.sin(t*Math.PI)/(t*Math.PI)
    sum+=h[k]
  }
  return h.map(x=>x/sum)
}
const taps=[phase(.25),phase(.5),phase(.75)]
const bound=Math.max(...taps.map(h=>h.reduce((a,b)=>a+Math.abs(b),0)))
// Summation by parts bounds the side lobes by the largest adjacent difference.
// The two central weights after accumulation are nonnegative and add to one.
const slopeBound=Math.max(...taps.map(kernel=>{
  let left=0,right=0,sum=0
  for(let i=0;i<half-1;i++){
    left+=kernel[i];right+=kernel[2*half-1-i]
    sum+=Math.abs(left)+Math.abs(right)
  }
  return sum
}))
function peak(x:Float32Array,at:number,n:number){
  let max=0
  for(let i=at+1-half;i<at+n+half;i++)max=Math.max(max,Math.abs(x[i]))
  if(max*bound<=cutoff)return max
  let safe=cutoff-1e-10
  for(let i=at+2-half;i<at+n+half;i++){
    safe=Math.min(safe,cutoff-1e-10-slopeBound*Math.abs(x[i]-x[i-1]))
    if(safe<=0)break
  }
  if(max<=safe)return max
  let p=0
  const a=taps[0],b=taps[1],c=taps[2]
  for(let i=at,end=at+n;i<end;i++){
    if(safe>0&&Math.max(Math.abs(x[i]),Math.abs(x[i+1]))<=safe)continue
    let u=0,v=0,w=0
    const start=i+1-half
    for(let k=0;k<2*half;k+=2){
      const s=x[start+k],t=x[start+k+1]
      u+=s*a[k];v+=s*b[k];w+=s*c[k]
      u+=t*a[k+1];v+=t*b[k+1];w+=t*c[k+1]
    }
    p=Math.max(p,Math.abs(x[i]),Math.abs(u),Math.abs(v),Math.abs(w))
  }
  return p
}
// A second pass on decoded delivery audio. The fast bound can understate
// peaks below the safety threshold, so use this only as an over-limit test.
export function overLimit(channels:Float32Array[]){
  const tmp=new Float32Array(hop+2*half)
  let worst=0
  for(const c of channels)for(let at=0;at<c.length;at+=hop){
    const n=Math.min(hop,c.length-at)
    tmp.fill(0)
    tmp.set(c.subarray(Math.max(0,at-half),at+n+half),Math.max(0,half-at))
    worst=Math.max(worst,peak(tmp,half,n))
  }
  return worst>10**(-1/20)?worst:0
}
export type WriteAudio=(l:Float32Array,r:Float32Array,n:number)=>void
export class PeakGuard {
  private left:Float32Array
  private right:Float32Array
  private outL:Float32Array
  private outR:Float32Array
  private levels:Float64Array
  private pending=0
  private gain=1
  private first=true
  minimum=1
  constructor(capacity:number,private write:WriteAudio){
    const n=capacity+hop*3+half*2
    this.left=new Float32Array(n);this.right=new Float32Array(n)
    this.outL=new Float32Array(n);this.outR=new Float32Array(n)
    this.levels=new Float64Array(Math.ceil(n/hop)+1)
  }
  push(l:Float32Array,r:Float32Array,n:number,finish=false){
    const x=this.left,y=this.right,targets=this.levels
    x.set(l.subarray(0,n),half+this.pending);y.set(r.subarray(0,n),half+this.pending)
    const total=this.pending+n
    if(finish){x.fill(0,half+total,2*half+total);y.fill(0,half+total,2*half+total)}
    const available=finish?total:Math.max(0,Math.floor((total-half)/hop)-1)*hop
    if(!available){this.pending=total;return}
    const count=Math.ceil(available/hop)
    for(let k=0;k<(finish?count:count+1);k++){
      const i=k*hop,len=Math.min(hop,total-i)
      const p=Math.max(peak(x,i+half,len),peak(y,i+half,len))
      targets[k]=p>cutoff?cutoff/p:1
    }
    if(finish)targets[count]=1
    if(this.first){this.gain=targets[0];this.first=false}
    for(let k=0;k<count;k++){
      const end=Math.min(targets[k],targets[k+1],this.gain+.035)
      this.minimum=Math.min(this.minimum,end,this.gain)
      const start=k*hop,len=Math.min(hop,available-start),inc=(end-this.gain)/len
      for(let j=0;j<len;j++){
        const i=start+j,v=this.gain+j*inc
        this.outL[i]=x[half+i]*v;this.outR[i]=y[half+i]*v
      }
      this.gain=end
    }
    this.write(this.outL,this.outR,available)
    this.pending=total-available
    if(finish){
      x.fill(0,0,half);y.fill(0,0,half);this.first=true;this.gain=1
    }else{
      x.copyWithin(0,available,half+total);y.copyWithin(0,available,half+total)
    }
  }
}
