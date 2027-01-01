import FFT from 'fft.js'
import {pulse,type Pulse} from './beat'
import {clamp, type Analysis, type Region, type Stereo} from './model'

const SIZE=2048
const DIM=24
const win=Float32Array.from({length:SIZE},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/SIZE))
const pow2=(n:number)=>n*n

// Candidate repetitions are scored by timbre, chroma, relative loudness and
// onset. Single loud hits and nearly silent regions shouldn't win by themselves.
function repeatedSections(features:Float32Array, level:Float32Array, duration:number, tempo?:Pulse):Region[]{
  const frames=level.length,step=duration/frames
  if(duration<5)return []
  const avg=level.reduce((a,b)=>a+b,0)/frames
  if(avg<1e-5)return []
  const rhythm = new Float32Array(frames)
  for(let i=0;i<frames;i++){
    let n=0
    if(i>0)for(let j=0;j<DIM;j++)n+=pow2(features[i*DIM+j]-features[(i-1)*DIM+j])
    rhythm[i]=Math.sqrt(n)
  }
  const sums=new Float64Array(frames+1)
  for(let i=0;i<frames;i++)sums[i+1]=sums[i]+level[i]
  const slice=(i:number,n:number)=>(sums[Math.min(frames,i+n)]-sums[Math.max(0,i)])/Math.max(1,n)
  const preferred=Math.min(24,Math.max(4,duration*.215))
  const block=tempo&&duration>=30?tempo.beat*8:0
  const desired=block>0?Math.max(block,Math.round(preferred/block)*block):preferred
  const len=Math.max(3,Math.round(desired/step))
  const lo=Math.min(Math.round(3/step),Math.round(.04*frames))
  const hi=frames-Math.round(.7/step)
  const mean=new Float32Array(DIM)
  for(let i=0;i<frames;i++)for(let j=0;j<DIM;j++)mean[j]+=features[i*DIM+j]/frames
  for(let i=0;i<frames;i++){
    let size=.012
    for(let j=0;j<DIM;j++){ const k=i*DIM+j;features[k]-=mean[j]; size+=pow2(features[k])}
    for(let j=0;j<DIM;j++)features[i*DIM+j]/=Math.sqrt(size)
  }
  const scores=new Float32Array(frames+1)
  let best=-Infinity,a=lo,b=lo,confidence=0
  const short=Math.max(2,Math.round(1.7/step))
  const tolerance=step<.5?1:0
  // Build a novelty curve over short contexts at each potential boundary.
  // A repeated hook normally has a transition both into and out of it.
  const novelty=new Float32Array(frames)
  const context=Math.max(2,Math.round(2.25/step))
  for(let i=context;i<frames-context;i++){
    let delta=0
    for(let k=0;k<DIM;k++){
      let diff=0
      for(let t=0;t<context;t++)diff+=features[(i+t)*DIM+k]-features[(i-t-1)*DIM+k]
      delta+=pow2(diff/context)
    }
    novelty[i]=Math.min(1.4,Math.sqrt(delta))
  }
  // Use a rolling sum along each diagonal of the self-similarity matrix.
  // O(frames) additional storage, bounded work for long tracks.
  for(let delta=len+Math.round(.8/step);delta<hi-lo-len;delta++){
    scores[0]=0
    for(let i=0;i<hi-delta;i++){
      const j=i+delta
      let sim=0
      for(let k=0;k<DIM;k++)sim+=features[i*DIM+k]*features[j*DIM+k]
      const balance=Math.abs(level[i]-level[j])/avg
      scores[i+1]=scores[i]+sim-.095*Math.min(2,balance)-.03*Math.abs(rhythm[i]-rhythm[j])
    }
    for(let i=lo;i+delta+len<=hi;i++){
      const j=i+delta
      const energy=Math.min(1.6,Math.min(slice(i,len),slice(j,len))/avg)
      if(energy<.5)continue
      const sim=(scores[i+len]-scores[i])/len
      const attack=((slice(i,short)-slice(i-short,short))+(slice(j,short)-slice(j-short,short)))/(2*avg)
      const onset=Math.min(1,Math.min(rhythm[i],rhythm[j]))
      const change=(novelty[i]+novelty[j]+novelty[i+len]+novelty[j+len])*.25
      const exit=(slice(i+len-short,short)-slice(i+len,short)+slice(j+len-short,short)-slice(j+len,short))/(2*avg)
      const score=sim+.28*energy+.08*clamp(attack,-1,1)+.034*onset+.035*(1-i/frames)+.22*change+.06*clamp(exit,-1,1)
      if(score>best){best=score;a=i;b=j;confidence=clamp((sim+.05)*1.08,0,.995)}
    }
  }
  if(confidence<.19 || duration<18){
    let best=-1
    for(let i=lo;i+len<=hi;i++){
      const e=slice(i,len)+.04*(slice(i,short)-slice(i-short,short))
      if(e>best){a=i;best=e}
    }
    b=a;confidence=0
  }
  function region(i:number):Region{
    if(block&&tempo&&confidence>=.3){
      const beat=tempo.beat
      const grid=tempo.offset+Math.round((i*step-tempo.offset)/beat)*beat
      const start=Math.max(0,Math.round(grid*1000)/1000)
      return {start,end:Math.min(duration,Math.round((start+desired)*1000)/1000),confidence}
    }
    let k=i, strength=-Infinity
    for(let j=Math.max(0,i-tolerance-2);j<=Math.min(i+tolerance,frames-1);j++){
      const e=rhythm[j]*.15+(level[j]-(level[j-1]||0))/avg-.07*Math.abs(j-i)
      if(e>strength){strength=e;k=j}
    }
    const start=Math.max(0,Math.round((k*step-.12)*100)/100)
    return {start,end:Math.min(duration,Math.round((k+len)*step*100)/100),confidence}
  }
  return a===b?[region(a)]:[region(a),region(b)]
}

export function analyze(pair:Stereo,sr:number,findSections=true):Analysis{
  const [l,r]=pair,length=l.length, duration=length/sr
  const waveLength=Math.min(length,8192)
  const peaks = new Float32Array(waveLength)
  let peak=0,energy=0,side=0
  for(let i=0;i<length;i++){
    if(!Number.isFinite(l[i]))l[i]=0
    if(!Number.isFinite(r[i]))r[i]=0
    const v=Math.max(Math.abs(l[i]),Math.abs(r[i])), slot=Math.floor(i*waveLength/length)
    if(v>peaks[slot])peaks[slot]=v
    peak=Math.max(peak,v);energy+=l[i]*l[i]+r[i]*r[i];side+=pow2(l[i]-r[i])
  }
  const n=clamp(Math.ceil(duration*4),1,1800)
  const fft=new FFT(SIZE), buf=new Float32Array(SIZE)
  const out=fft.createComplexArray(), bands=new Int16Array(SIZE/2), notes=new Int16Array(SIZE/2)
  const spectrum=new Float64Array(SIZE/2)
  for(let j=1;j<SIZE/2;j++){
    const f=(j*sr)/SIZE
    bands[j]=clamp(Math.floor(Math.log2(f/45)*1.35),0,11)
    notes[j]=(Math.round(12*Math.log2(f/440))+120)%12+12
  }
  const frames=new Float32Array(n*DIM), rms=new Float32Array(n)
  for(let i=0;i<n;i++){
    const offset=clamp(Math.floor((i+.5)*length/n)-SIZE/2,0,Math.max(0,length-SIZE))
    let sq=0
    for(let j=0;j<SIZE;j++){
      const a=l[j+offset]||0,b=r[j+offset]||0
      buf[j]=(a*.56+b*.44)*win[j]
      sq+=(a*a+b*b)*.5
    }
    rms[i]=Math.sqrt(sq/SIZE)
    fft.realTransform(out,buf)
    const k=i*DIM
    for(let j=1;j<SIZE/2;j++){
      const power=pow2(out[2*j])+pow2(out[2*j+1])
      spectrum[j]+=power
      frames[k+bands[j]]+=power
      if(j*sr/SIZE>65 && j*sr/SIZE<1750)frames[k+notes[j]]+=power
    }
    let magnitude=1e-8
    for(let j=0;j<DIM;j++){
      const t=k+j; frames[t]=Math.log1p(Math.sqrt(frames[t])*(j<12?.6:.9))
      magnitude+=pow2(frames[t])
    }
    for(let j=0;j<DIM;j++)frames[k+j]/=Math.sqrt(magnitude)
  }
  let sum=0,bass=0,air=0,presence=0,bandwidth=0
  for(let j=1;j<SIZE/2;j++){
    const f=j*sr/SIZE,e=spectrum[j]
    sum+=e
    if(f<180)bass+=e
    if(f>=1200 && f<5000)presence+=e
    if(f>=7000)air+=e
  }
  sum=Math.max(1e-15,sum)
  for(let j=8;j<SIZE/2;j+=8){
    let band=0
    for(let k=j;k<j+8;k++)band+=spectrum[k]
    if(band/sum>1e-6)bandwidth=Math.round((j+4)*sr/SIZE)
  }
  const tempo=findSections?pulse(pair,sr):undefined
  return {
    pulse:tempo,peaks,
    stats:{peak,rms:Math.sqrt(energy/(2*length)),bass:bass/sum,air:air/sum,presence:presence/sum,
      bandwidth,stereo:Math.sqrt(side/(2*energy+1e-12))},
    regions:findSections?repeatedSections(frames,rms,duration,tempo):[]
  }
}
