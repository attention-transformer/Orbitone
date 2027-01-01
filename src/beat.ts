import {clamp,type Stereo} from './model'

export interface Pulse { bpm:number; beat:number; offset:number; strength:number }

// Extract broad- and high-band attacks at 10 ms resolution. Working on the
// central two minutes bounds the correlation cost even for long recordings.
export function pulse([l,r]:Stereo,sr:number):Pulse|undefined{
  const n=Math.min(12000,Math.floor(l.length/sr*100))
  if(n<750)return
  const start=Math.floor((l.length-n*sr/100)/2)
  const raw=new Float32Array(n)
  let prevE=0,prevH=0
  for(let i=0;i<n;i++){
    const a=start+Math.round(i*sr/100),b=start+Math.round((i+1)*sr/100)
    let e=0,h=0,last=.5*(l[a]+r[a])
    for(let j=a;j<b;j++){
      const x=.5*(l[j]+r[j])
      e+=x*x; h+=(x-last)**2;last=x
    }
    const E=Math.log(.003+Math.sqrt(e/(b-a)))
    const H=Math.log(.0008+Math.sqrt(h/(b-a)))
    raw[i]=i?Math.max(0,E-prevE)+Math.max(0,H-prevH):0
    prevE=E;prevH=H
  }
  const cap=raw.slice().sort()[Math.floor(n*.98)]||Math.max(...raw)
  if(cap<.055)return
  const pulse=new Float32Array(n)
  for(let i=0;i<n;i++)raw[i]=Math.min(cap,raw[i])
  let mean=0
  for(let i=2;i<n-2;i++){
    pulse[i]=.30*raw[i]+.23*(raw[i-1]+raw[i+1])+.12*(raw[i-2]+raw[i+2])
    mean+=pulse[i]/n
  }
  if(mean<1e-5)return
  for(let i=0;i<n;i++)pulse[i]-=mean
  const corr=new Float64Array(770)
  for(let lag=0;lag<Math.min(n*.7,corr.length);lag++){
    let c=0
    for(let i=lag;i<n;i++)c+=pulse[i]*pulse[i-lag]
    corr[lag]=c
  }
  const sample=(n:number)=>{const i=Math.floor(n);return (corr[i]+(corr[i+1]-corr[i])*(n-i))/(corr[0]||1)}
  let max=-1,period=0
  for(let i=330;i<=950;i++){
    const t=i/10
    const aligned=sample(t)+.65*sample(2*t)+.30*sample(3*t)+.65*sample(4*t)+.50*sample(8*t)
    const score=aligned*Math.exp(-.5*(Math.log(t/55)/.55)**2)
    if(score>max){max=score;period=t}
  }
  if(max<.45||sample(period)<.085)return
  const bpm=Math.round(60000/period)/10
  // Within the winning tempo, refine the phase on the attack envelope.
  const beat=60/bpm
  let best=-Infinity,shift=0
  for(let i=0;i<period;i++){
    let sum=0
    for(let j=i;j<n-.51;j+=period)sum+=pulse[Math.round(j)]
    if(sum>best){best=sum;shift=i}
  }
  return {bpm,beat,offset:(start/sr+(shift+.5)*.01)%beat,strength:clamp(max/2,0,1)}
}
