// Deterministic, non-musical test signals. The audio thread and export worker
// use this exact mixer. No device, network or model is required.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {load} from './modules.mjs'
const {duoPlan,duoPoint,DuoMixer,routeDuo,velocity,exportLimit,longest,modes}=await load(['duo','duo-dsp'])
const {sanitizeAudio}=await load(['prepare'])
const near=(x,y,limit=1e-8)=>assert.ok(Math.abs(x-y)<limit,String(x)+' vs '+y)
const tone=(sr,seconds,offset)=>Float32Array.from({length:Math.round(sr*seconds)},(_,i)=>
 .15*Math.sin(i*(.133+offset))+.07*Math.cos(i*(.033+offset))+.06*Math.sin(i*(.427+offset)))
function source(sr=48000,durations=[1,1]){
 return durations.map((s,i)=>{const x=tone(sr,s,i*.022);return [x,x]})
}
const make=(s,rate=48000,pcm=source(rate))=>{const d=new DuoMixer(rate,pcm,s);d.command({action:'play'});return d}
function run(d,n,block=128){
 const a=new Float32Array(n),b=a.slice()
 for(let k=0;k<n;k+=block)d.process(a.subarray(k,k+block),b.subarray(k,k+block))
 return [a,b]
}
function rms(x,at=0,n=4096){
 let f=0
 for(let k=at;k<at+n;k++)f+=x[k]*x[k]
 return Math.sqrt(f/n)
}
test('opposite orbits, alternating front arcs and counter-rotation have distinct paths',()=>{
 const s=duoPlan([2,3])
 for(const mode of ['orbit','alternate','counter']){
   s.mode=mode
   for(let i=0;i<2;i++){
     const first=i?90:-90
     near(duoPoint(s,i,0).az,first)
     near(duoPoint(s,i,.5).az,-first)
     near(duoPoint(s,i,1).az,first)
   }
   const a=duoPoint(s,0,.25),b=duoPoint(s,1,.25)
   near(a.az,0);near(Math.abs(b.az),mode==='orbit'?180:0)
   if(mode==='counter')assert.ok(Math.abs(a.el-b.el)>40)
   if(mode==='alternate')near(duoPoint(s,0,.75).az,0)
 }
 s.mode='orbit'
 for(let k=0;k<1000;k++)near(Math.abs(duoPoint(s,1,k/1000).az-duoPoint(s,0,k/1000).az),180)
})
test('custom paths take the short arc and have independent directions, periods and heights',()=>{
 const s=duoPlan([2,3],{mode:'free'})
 Object.assign(s.tracks[0],{period:4,path:'draw',points:[{az:165,el:-5,dist:1},{az:-165,el:45,dist:3}]})
 Object.assign(s.tracks[1],{period:2,reverse:true,path:'circle'})
 near(velocity(s,0),.25);near(velocity(s,1),-.5)
 const p=duoPoint(s,0,.25)
 near(Math.abs(p.az),180);near(p.el,20);near(p.dist,2)
 const d=make(s)
 run(d,48000)
 near(d.state().turns[0],.25);near(d.state().turns[1],.5)
})
for(const rate of [44100,48000]){
 test('two independent sample clocks and seamless scene phase at '+rate,()=>{
   const s=duoPlan([1,1],{period:3})
   Object.assign(s.tracks[0],{start:.1,end:.4})
   Object.assign(s.tracks[1],{start:.2,end:.7})
   const d=make(s,rate)
   run(d,Math.round(1.1*rate),191)
   let m=d.state()
   near(m.positions[0],.3);near(m.positions[1],.3)
   near(m.turns[0],1.1/3);near(m.turns[0],m.turns[1])
   d.command({action:'jump',side:1,time:.65});m=d.state()
   near(m.positions[0],.3);near(m.positions[1],.65)
   d.command({action:'toggle',side:1});run(d,rate/10)
   near(d.state().positions[1],.65);near(d.state().positions[0],.1)
   d.command({action:'toggle',side:1});run(d,rate/10)
   near(d.state().positions[1],.25)
   d.command({action:'pause'});m=d.state()
   const muted=run(d,rate/10);near(rms(muted[1]),0)
   assert.deepEqual(m,d.state())
   d.command({action:'home'});near(d.state().positions[0],.1);near(d.state().positions[1],.2)
   near(d.state().elapsed,0)
 })
}
test('a longer second song continues after A ends, and neither file restarts in once mode',()=>{
 const s=duoPlan([.22,.79])
 s.tracks.forEach(t=>t.loop=false)
 const d=make(s,48000,source(48000,[.22,.79]))
 const [l,r]=run(d,48000)
 assert.ok(rms(l,20000)+rms(r,20000)>.02)
 near(rms(l,40000),0);near(rms(r,40000),0)
 assert.equal(d.playing,false);near(d.state().elapsed,.79)
 assert.deepEqual(d.state().positions,[.22,.79])
 d.command({action:'play'});near(d.state().positions[0],0);assert.ok(d.playing)
 near(longest(s),.79);near(exportLimit(s),.79);s.tracks[0].loop=true
 near(exportLimit(s),1800);s.tracks[0].mute=true;near(exportLimit(s),.79)
})
test('live speed changes preserve phase and file positions while later motion accelerates',()=>{
 const s=duoPlan([1,1],{period:8}),d=make(s)
 run(d,24000)
 const prev=d.state()
 d.command({action:'set',plan:{...s,period:2}})
 assert.deepEqual(prev,d.state())
 run(d,12000);near(d.state().turns[1],.1875);near(d.state().positions[1],.75)
})
test('opposite ear energy exchanges for both files with measurable separation',()=>{
 for(const mode of Object.keys(modes))for(const i of [0,1]){
   const s=duoPlan([1,1],{mode,period:2})
   s.tracks[1-i].mute=true
   const pair=run(make(s),57000)
   assert.ok(rms(pair[i],500)>rms(pair[1-i],500)*2.4,mode+' starts in assigned ear')
   assert.ok(rms(pair[1-i],48500)>rms(pair[i],48500)*2.4,mode+' reaches the other ear')
 }
})
test('all four modes match across playback and offline buffer sizes, including unequal loops',()=>{
 for(const mode of Object.keys(modes)){
   const s=duoPlan([1,1],{mode,period:1.85})
   Object.assign(s.tracks[0],{start:.173,end:.381})
   Object.assign(s.tracks[1],{start:.465,end:.804})
   assert.deepEqual(run(make(s),72000),run(make(s),72000,13824))
 }
})
test('replace and trim only one source, keep the original buffers, and exit cleanly',()=>{
 const [main,aux]=source(),owner={main,aux,rate:48000,kind:'pair'}
 const plan=duoPlan([1,1])
 const d=routeDuo(undefined,owner,{action:'load',sources:['main','aux'],plan})
 d.command({action:'play'});run(d,14400)
 plan.tracks[1].start=.5
 routeDuo(d,owner,{action:'replace',side:1,source:'main',plan})
 near(d.state().positions[0],.3);near(d.state().positions[1],.5)
 near(d.state().elapsed,.3)
 const edited=structuredClone(plan)
 edited.tracks[0].end=.2
 routeDuo(d,owner,{action:'set',plan:edited})
 near(d.state().positions[0],0);near(d.state().positions[1],.5)
 assert.equal(routeDuo(d,owner,{action:'exit'}),undefined)
 assert.equal(owner.aux[0].length,48000)
})
test('trimming a held voice cues the new interval without unpausing or seeking its partner',()=>{
 const s=duoPlan([1,1])
 const d=make(s)
 run(d,4800)
 d.command({action:'toggle',side:1})
 const edit=structuredClone(s)
 edit.tracks[1].start=.4
 d.command({action:'set',plan:edit})
 run(d,9600)
 assert.deepEqual(d.state().active,[true,false])
 near(d.state().positions[1],.4)
 near(d.state().positions[0],.3)
 d.command({action:'toggle',side:1})
 run(d,4800)
 near(d.state().positions[1],.5)
})

test('direct file decoding replaces invalid samples only and honors cancellation',async()=>{
 const x=new Float32Array([.5,Infinity,-Infinity,NaN,0,-.25])
 const c=new AbortController()
 await sanitizeAudio([x,x],c.signal)
 assert.deepEqual([...x],[.5,0,0,0,0,-.25])
 c.abort()
 await assert.rejects(sanitizeAudio([x,x],c.signal),{name:'AbortError'})
})

test('corrupted settings and short tracks are bounded at restore',()=>{
 const s=duoPlan([.05,2],{period:100,mode:'unknown',tracks:[{start:1,end:0,gain:999},{start:-50,end:12,path:'bad'}]})
 near(s.tracks[0].start,0);near(s.tracks[0].end,.05);near(s.tracks[1].end,2)
 assert.equal(s.mode,'orbit');near(s.period,32);near(s.tracks[0].gain,150)
 assert.equal(s.tracks[1].path,'still')
})
