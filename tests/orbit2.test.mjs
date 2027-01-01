// Signal probes only. No copyrighted recordings or network access.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {load} from './modules.mjs'
const {Mixer,baseStats,defaults,cleanSettings,arrange,trackAudible,point,locate,offsets,
 validAudio,dropTrack,expand,placeTracks,exportWindow,refillWindow,renderBlock,Sphere,
 Loudness,integrated,needsQuartet,extraction,repairCandidate,blendRepair,plan,measureQuartet,balance,stemSample,
 prepareAudio,unpack,channelBlob,checkHeader,overLimit}=await load(['model','stage','layers','stage-bus','spatial','dsp',
 'meter','production','balance','session','peaks','prepare'])
const rates=[44100,48000]
const source=(n,f=.007)=>Float32Array.from({length:n},(_,i)=>.16*Math.sin(i*f)+.028*Math.cos(i*.16))
const peak=x=>x.reduce((v,n)=>Math.max(v,Math.abs(n)),0)
const error=(a,b)=>peak(a.map((n,i)=>n-b[i]))
function fixture(sr=48000,seconds=1,names=4){
 const n=Math.floor(sr*seconds),main=[source(n),source(n,.025)]
 const parts=[.3,.13,.19].map(w=>main.map(ch=>ch.map(x=>x*w)))
 while(parts.length+1<names)parts.push([source(n,.02),source(n,.04)])
 const stage={source:'quartet',names:['lead','kit','bass','band','a','b'].slice(0,names),from:0,to:n,parts}
 const m={main,rate:sr,stage,kind:'original'}
 const s={...defaults(seconds),bypass:false,mode:'stage',stage:arrange('studio',names,true)}
 return {s,m,n}
}
function run(m,s,length=m.main[0].length,offset=0){
 const mixer=new Mixer(m,s,baseStats)
 mixer.seek(offset/m.rate);mixer.start(false)
 const l=new Float32Array(length),r=new Float32Array(length)
 for(let i=0;i<length;i+=128)mixer.process(l,r,i,Math.min(128,length-i))
 return [l,r]
}
test('interruptible playback copies preserve immutable project, mono and stored blobs',async()=>{
 const {m}=fixture(48000,1,6)
 const extra=m.stage.parts.at(-1)
 extra[1]=extra[0]
 const a=m.stage.parts[0][0]
 const ready=m.main.map(ch=>ch.slice())
 const image=await prepareAudio(m,undefined,ready)
 assert.equal(image.main,ready)
 assert.notEqual(image.stage.parts[0][0].buffer,a.buffer)
 assert.equal(image.stage.parts.at(-1)[0],image.stage.parts.at(-1)[1])
 const file=channelBlob(a),restored=await unpack(file)
 assert.equal(channelBlob(restored),file)
 assert.equal(error(restored,a),0)
 new Uint8Array(image.stage.parts[0][0].buffer).fill(0)
 assert.ok(peak(a)>.01)
 await assert.rejects(()=>prepareAudio(m,AbortSignal.abort()),{name:'AbortError'})
})
for(const sr of rates){
 test('identity, residual, independent solo and bypass at '+sr,()=>{
   const {m,s,n}=fixture(sr,.28)
   s.spatial=s.enhance=false
   const sum=run(m,s)
   for(let c=0;c<2;c++)assert.deepEqual(sum[c],m.main[c])
   for(let i=0;i<4;i++){
     s.stage.tracks.forEach((t,j)=>t.solo=i===j)
     const stems=run(m,s)
     for(let c=0;c<2;c++){
       const ref=Float32Array.from({length:n},(_,j)=>stemSample(m.stage,i,c,j,m.main[c][j]))
       assert.ok(error(stems[c],ref)<1e-7)
     }
   }
   const dry=run(m,{...s,bypass:true,enhance:true,spatial:true})
   for(let c=0;c<2;c++)assert.deepEqual(dry[c],m.main[c])
 })
 test('height, channel mirror, pole and interaural timing at '+sr,()=>{
   function impulse(az,el=0){
     const ear=new Sphere(sr),l=[],r=[]
     ear.aim(point(az,el),32)
     for(let i=0;i<144;i++){
       ear.sample(i===0?1:0);l.push(ear.l);r.push(ear.r)
     }
     return [l,r].map(a=>Float32Array.from(a))
   }
   const arrival=x=>x.findIndex(y=>Math.abs(y)===peak(x))
   const lag=([l,r])=>arrival(l)-arrival(r)
   assert.ok(lag(impulse(90))>20)
   assert.ok(lag(impulse(90,60))>0&&lag(impulse(90,60))<lag(impulse(90)))
   assert.equal(lag(impulse(90,90)),0)
   for(const [az,el] of [[5,-40],[35,-14],[90,0],[133,29],[176,70],[16,90]]){
     const [a,b]=impulse(az,el),[c,d]=impulse(-az,el)
     assert.ok(error(a,d)<1e-6&&error(b,c)<1e-6)
   }
   assert.ok(error(impulse(0,0)[0],impulse(0,70)[0])>.01)
 })
 test('selected-only EQ and motion stay inside the interval at '+sr,()=>{
   const {m,s,n}=fixture(sr)
   Object.assign(s,{scoped:true,a:.14,b:.86,fade:.05})
   Object.assign(s.stage.tracks[0],{mid:3,low:-1,high:-2,path:'fly'})
   const [l,r]=run(m,s)
   for(let i=0;i<n;i++)if(i/sr<s.a||i/sr>=s.b){
     assert.equal(l[i],m.main[0][i]);assert.equal(r[i],m.main[1][i])
   }
   assert.ok(error(l,m.main[0])>.01)
 })
 test('timed additional layers across a streamed export at '+sr,()=>{
   const {m,s,n}=fixture(sr,12,6)
   const cut=sr*2
   m.stage.from=cut;m.stage.to=n-cut
   for(let i=0;i<3;i++)m.stage.parts[i]=m.stage.parts[i].map(x=>x.slice(cut,n-cut))
   s.stage.tracks[4].start=4.031
   s.stage.tracks[5].start=-.321
   assert.ok(validAudio(m.stage,n))
   const starts=offsets(m.stage,s.stage,sr)
   const from=1,to=11.9
   const all=exportWindow(m,from,to,true,false,starts)
   let slice=exportWindow(m,from,to,true,true,starts)
   assert.ok(slice.endFrame)
   const off=sr,end=Math.round(to*sr)
   const a=run(m,s,end),b=run(all,s,end)
   const chunk=new Mixer(slice,s,baseStats)
   chunk.start(false)
   const c=[new Float32Array(end),new Float32Array(end)]
   for(let i=0;i<end;){
     const length=Math.min(end-i,i?renderBlock:off)
     if(i===(slice.offset??0)+slice.main[0].length)slice=refillWindow(m,slice,starts)
     chunk.process(c[0],c[1],i,length)
     i+=length
   }
   for(let k=0;k<2;k++){
     assert.ok(error(a[k],b[k])<1e-6)
     assert.ok(error(b[k],c[k])<1e-6)
   }
 })
 test('K-weighted integrated loudness and silence gate at '+sr,()=>{
   const tone=Float32Array.from({length:sr},(_,i)=>.1*Math.sin(i*2*Math.PI*1000/sr))
   const dual=integrated([tone,tone],sr)
   assert.ok(Math.abs(dual+20)<.1, String(dual))
   const zero=new Float32Array(sr)
   assert.equal(integrated([zero,zero],sr),undefined)
   assert.equal(integrated([tone.slice(0,2000),tone.slice(0,2000)],sr),undefined)
   assert.ok(Math.abs((dual-integrated([tone,zero],sr))-3.0103)<.001)
   assert.equal(overLimit([tone]),0)
 })
}

test('all five spatial modes have continuous sample boundaries under switching',()=>{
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
 
 assert.equal(steps.length,80)
 assert.ok(steps.every(x=>x.endpoint<.005&&x.derivative<.006))
})
test('short manual offsets pad, trim and preserve stereo without an early read',()=>{
 const {m,s,n}=fixture(48000,1,6)
 s.stage.tracks[4].start=.615
 s.stage.tracks[5].start=-.125
 s.stage.tracks[4].solo=true
 s.enhance=s.spatial=false
 assert.equal(trackAudible(s.stage,0),false)
 const l=run(m,s)[0],at=offsets(m.stage,s.stage,m.rate)[4]
 assert.equal(peak(l.subarray(0,at)),0)
 assert.deepEqual(l.slice(at),m.stage.parts[3][0].slice(0,n-at))
 assert.equal(dropTrack(m.stage,s.stage,2),undefined)
 const x=dropTrack(m.stage,s.stage,4)
 assert.equal(x.layout.tracks[4].start,-.125)
 assert.equal(x.stage.parts[3],m.stage.parts[4])
 assert.throws(()=>placeTracks(m.stage,s.stage,[m.main],['x']))
})
test('legacy vocal plus accompaniment pair survives extension and resets exactly',()=>{
 const {s,m}=fixture()
 const old={main:m.main,rate:m.rate,kind:'vocals',aux:m.stage.parts[0]}
 const {data,mix}=expand(old,'song','',s)
 const out=placeTracks(data,mix,[m.stage.parts[2]],['third'])
 assert.equal(data.source,'duet')
 assert.ok(validAudio(out.stage,m.main[0].length))
 out.layout.tracks[2].mute=true
 const y=run({...m,stage:out.stage},{...s,stage:out.layout,spatial:false,enhance:false})
 assert.ok(error(y[0],m.main[0])<1e-7)
})
test('automatic planning distinguishes a missing band from a quiet source',()=>{
 const {s,m}=fixture()
 const song={quality:'96 kbps',format:'MP3',sourceRate:44100}
 const a={regions:[],stats:{...baseStats,bandwidth:12500},pulse:{bpm:120,beat:.5,strength:.91}}
 assert.ok(repairCandidate(song,a))
 for(const wrong of [{format:'FLAC'},{sourceRate:16000},{quality:'320 kbps'}])assert.equal(repairCandidate({...song,...wrong},a),false)
 assert.equal(repairCandidate(song,{...a,stats:{...a.stats,bandwidth:18000}}),false)
 assert.equal(repairCandidate(song,{...a,stats:{...a.stats,rms:0}}),false)
 const other=m.main.map(x=>x.map(y=>-y))
 assert.equal(blendRepair(m.main,other,0,m.rate),undefined)
 const y=blendRepair(m.main,m.main,0,m.rate)
 assert.deepEqual(y,m.main)
 const p=plan(a,s,1,m.stage,true)
 assert.equal(p.patch.beats,16);assert.equal(p.patch.period,8)
 assert.equal(p.patch.stage.tracks[0].path,'still')
 const measured=measureQuartet(m.main,m.stage,m.rate,0,m.main[0].length)
 assert.equal(measured.vocal,true)
 const notes=[]
 balance(p.patch.stage,measured,notes)
 assert.ok(notes.length)
 m.stage.parts[0].forEach(x=>x.fill(0))
 assert.equal(measureQuartet(m.main,m.stage,m.rate,0,m.main[0].length).vocal,false)
})
test('circular interpolation takes the short arc, preserves reverse phase and retains bounds',()=>{
 const {s}=fixture()
 const t=s.stage.tracks[3]
 Object.assign(t,{path:'draw',points:[point(175,10,.5),point(-175,80,4)],period:8})
 const middle=locate(t,s,2)
 assert.equal(Math.abs(middle.az),180);assert.equal(middle.el,45)
 assert.equal(locate({...t,reverse:true},s,1).az,locate(t,s,7).az)
 const clean=cleanSettings({...s,stage:{...s.stage,tracks:[{...t,el:999,points:Array(40).fill(point()),period:NaN,low:555}]}},1)
 assert.equal(clean.stage.tracks[0].points.length,8)
 assert.equal(clean.stage.tracks[0].low,8)
 assert.equal(clean.stage.tracks[0].el,90)
 assert.equal(clean.stage.tracks[0].period,0)
})
test('streaming loudness preserves filter state, hop boundaries and the silent gate',()=>{
 for(const rate of rates){
   const x=[source(rate*2+1017),source(rate*2+1017,.082)]
   x[0].fill(0,0,rate/2)
   const meter=new Loudness(rate)
   assert.equal(meter.value(),undefined)
   for(let i=0;i<x[0].length;i+=3501){
     meter.write(x[0].subarray(i),x[1].subarray(i),Math.min(x[0].length-i,3501))
   }
   assert.equal(meter.frames,x[0].length)
   assert.ok(Math.abs(meter.value()-integrated(x,rate))<1e-9)
 }
})
test('FLAC safety check rejects broken length, sample rate, channels and bit depth',()=>{
 const h=new DataView(new ArrayBuffer(42))
 h.setUint32(0,0x664c6143);h.setUint32(18,(48000<<12)|(1<<9)|(23<<4));h.setUint32(22,48000)
 checkHeader(h,48000,48000)
 assert.throws(()=>checkHeader(h,44100,48000))
 assert.throws(()=>checkHeader(h,48000,48001))
 h.setUint32(18,(48000<<12)|(23<<4))
 assert.throws(()=>checkHeader(h,48000,48000))
 h.setUint32(18,(48000<<12)|(1<<9)|(15<<4))
 assert.throws(()=>checkHeader(h,48000,48000))
})

test('a coherent loud lead is kept centered with reduced ambience, and instruments retain movement',()=>{
 const {m,s}=fixture(48000,.6)
 const voice=m.stage.parts[0]
 voice.forEach((ch,i)=>ch.set(m.main[i].map(x=>x*.82)))
 const read=measureQuartet(m.main,m.stage,m.rate,0,m.main[0].length)
 assert.ok(read.preserve>.99)
 const settings={strength:65,room:20,toneAmount:62}
 const notes=[]
 balance(s.stage,read,notes,settings)
 assert.equal(s.stage.tracks[0].path,'still')
 assert.equal(s.stage.tracks[0].send,5)
 assert.equal(s.stage.tracks[3].path,'circle')
 assert.ok(settings.strength<65&&settings.strength>=40&&settings.room<=10)
 assert.ok(notes.some(x=>x.includes('稳定')))
 voice.forEach(ch=>ch.fill(0))
 assert.equal(measureQuartet(m.main,m.stage,m.rate,0,m.main[0].length).preserve,0)
})
test('track send at zero removes its early reflections and late room',()=>{
 const {m,s}=fixture(48000,.3)
 s.stage.tracks[1].solo=true
 s.stage.tracks[1].send=0
 const dry=run(m,{...s,room:0})
 const noSend=run(m,{...s,room:100})
 assert.deepEqual(dry,noSend)
 s.stage.tracks[1].send=100
 const wet=run(m,{...s,room:100})
 assert.ok(error(dry[0],wet[0])>.0001)
})

test('touch selection trims inference input but whole-track processing stays intact',()=>{
 for(const rate of rates){
   assert.deepEqual(extraction(20,40,84,rate,true),[19,41])
   assert.deepEqual(extraction(20,40,84,rate),[0,84])
   assert.deepEqual(extraction(0,.4,84,rate,true),[0,1.4])
   assert.deepEqual(extraction(83,84,84,rate,true),[82,84])
   assert.deepEqual(extraction(0,84,84,rate,true),[0,84])
   assert.deepEqual(extraction(1,421,480,rate,true),[1,421])
 }
})

test('a long recording keeps the last sample even at the full seven minute limit',()=>{
 const data={source:'quartet',from:100,to:900}
 assert.equal(needsQuartet(data,100,900),false)
 assert.equal(needsQuartet(data,101,901),true)
 assert.equal(needsQuartet({...data,source:'files'},0,2000),false)
 for(const rate of rates)for(const first of [0,3.145093,44.5,116.52031]){
   for(const length of [419.99998,420,375,1.75]){
     const last=first+length
     const [h,t]=extraction(first,last,600,rate).map(x=>Math.round(x*rate))
     assert.ok(h<=Math.round(first*rate)&&t>=Math.round(last*rate)&&t-h<=rate*420)
   }
 }
})
