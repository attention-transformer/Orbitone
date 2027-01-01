// No media required. Clock only the mixer and sample-boundary transitions.
import {load} from './modules.mjs'
const {Mixer,defaults,baseStats,arrange}=await load(['dsp','model','stage'])
const sr=48000,N=sr*8,L=Float32Array.from({length:N},(_,i)=>.12*Math.sin(i*.045)+.024*Math.sin(i*.709)),R=Float32Array.from(L,(x,i)=>x+.06*Math.sin(i*.061))
const files=[[L,R],...[1,2,3,4,5].map(k=>[L.map((x,i)=>x*.33/(k+.1)),R.map((x,i)=>x*.61/(k+.3))])]
for(const n of [1,4,6]){

const data={main:[L,R],kind:'original',rate:sr}
if(n>1)data.stage={source:'files',names:files.slice(0,n).map((_,i)=>'T'+i),parts:files.slice(1,n),from:0,to:N}
const settings={...defaults(8),mode:n===1?'orbit':'stage',stage:n===1?undefined:arrange('cinema',n,false),bypass:false,repeat:'track',period:3.71,mixedSource:n>1}
if(n>1)for(let t of settings.stage.tracks)Object.assign(t,{path:'fly',low:2.5,mid:-1,high:1.5})
const m=new Mixer(data,settings,baseStats)
const l=new Float32Array(128),r=new Float32Array(128)
let di=[],peak=0
m.start()
for(let i=0;i<2000;i++)m.process(l,r)
const before=performance.now()
for(let i=0;i<9000;i++){const st=performance.now();m.process(l,r);di.push(performance.now()-st);if(i%8===0)for(const t of l)peak=Math.max(peak,Math.abs(t))}
const sec=(performance.now()-before)/1000
di.sort((a,b)=>a-b)
console.log(JSON.stringify({n,throughput:24/sec,sec,p50:di[4500],p95:di[8550],p99:di[8910],max:di.at(-1),above:di.filter(t=>t>128/sr*1000).length,peak}))}
{
const sr=48000,N=sr*12
const src=Float32Array.from({length:N},(_,i)=>.275*Math.cos(i*.0062))
const y=src.map(x=>.8*x)
const music={kind:'original',rate:sr,main:[src,y],stage:{source:'files',names:['x','y'],parts:[[y.map(x=>x*.36),src.map(x=>.37*x)]],from:0,to:N}}
const s={...defaults(12),mode:'stage',stage:arrange('studio',2,false),strength:100,room:0,enhance:false,bypass:false}
const m=new Mixer(music,s,baseStats),l=new Float32Array(512),r=new Float32Array(512)
const modes=['orbit','swing','cross','fixed','stage']
let steps=[]
m.start(false)
for(let k=0;k<5;k++)for(let j=1;j<=4;j++)for(let q=0;q<4;q++){
  m.set({...s,mode:modes[k]});for(let n=0;n<6;n++)m.process(l,r)
  const a=l.at(-1),b=r.at(-1)
  m.set({...s,mode:modes[(k+j)%5]});m.process(l,r)
  steps.push({from:modes[k],to:modes[(k+j)%5],endpoint:Math.max(Math.abs(l[0]-a),Math.abs(r[0]-b)),derivative:Math.max(...l.subarray(1).map((x,i)=>Math.abs(x-l[i])),...r.subarray(1).map((x,i)=>Math.abs(x-r[i])))})
}
console.log(JSON.stringify({endpoint:Math.max(...steps.map(x=>x.endpoint)),derivative:Math.max(...steps.map(x=>x.derivative)),top:steps.sort((a,b)=>b.endpoint-a.endpoint).slice(0,3)}))
}
