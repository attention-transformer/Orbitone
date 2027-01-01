import test from 'node:test'
import assert from 'node:assert/strict'
import {load} from './modules.mjs'
const {Mixer,angleAt,defaults,baseStats,seconds,parseTime,automation,analyze,cleanSettings}=await load(['model','dsp','analysis'])
const sr=48000
const data=(t=1)=>Float32Array.from({length:t*sr},(_,i)=>.32*Math.sin(2*Math.PI*997*i/sr)+.13*Math.sin(2*Math.PI*3481*i/sr))
function render(samples,opts,segments=128,kind='original',aux){
 const length=samples[0].length
 const s={...defaults(length/sr),bypass:false,...opts}
 const m=new Mixer({main:samples,kind,aux,rate:sr},s,baseStats)
 const l=new Float32Array(length),r=l.slice()
 m.start(false)
 for(let i=0;i<length;i+=segments)m.process(l,r,i,Math.min(segments,length-i))
 return [l,r]
}
const rms=x=>Math.sqrt(x.reduce((n,v)=>n+v*v,0)/x.length)
test('editable time and range',()=>{
 assert.equal(seconds(59.997,2),'01:00.00');assert.equal(seconds(207.3,2),'03:27.30')
 assert.equal(parseTime('1：02.31'),62.31);assert.ok(isNaN(parseTime('01:67')))
 assert.equal(cleanSettings({a:13,b:2},12).b,12)
 const s={...defaults(11),scoped:true,a:3,b:8,fade:1}
 assert.equal(automation(s,3.5),.5);assert.equal(automation(s,8),0)
})
test('untouched outside the interval and when bypassed',()=>{
 const a=data(),b=Float32Array.from(a,x=>x*.76)
 for(const mode of ['orbit','cross','swing','fixed']){
  const out=render([a,b],{mode,scoped:true,a:.22,b:.71,fade:.035})
  assert.deepEqual(out[0].subarray(0,.22*sr),a.subarray(0,.22*sr))
  assert.deepEqual(out[1].subarray(.71*sr),b.subarray(.71*sr))
  assert.notEqual(out[0][16842],a[16842])
  assert.deepEqual(render([a,b],{bypass:true,mode}),[a,b])
 }
})
test('rotating KEMAR source moves from left to right and reverses',()=>{
 const a=data(2),phase={period:2,room:0,strength:100,enhance:false}
 const [l,r]=render([a,a],phase)
 const [l2,r2]=render([a,a],{...phase,reverse:true})
 const window=(a,n)=>rms(a.slice(n*sr,n*sr+3200))
 assert.ok(window(l,0)>window(r,0)*1.35)
 assert.ok(window(r,.88)>window(l,.88)*1.35)
 assert.ok(window(r2,0)>window(l2,0)*1.35)
 assert.ok(Math.abs(angleAt(phase,2)-angleAt(phase,0)-Math.PI*2)<1e-7)
})
test('cross exchanges independent files, fixed routes 100% to selected ear',()=>{
 const a=data(2),b=new Float32Array(a.length)
 const opts={mode:'cross',period:2,room:0,strength:100,enhance:false}
 const [l,r]=render([a,a],opts,128,'pair',[b,b])
 assert.ok(rms(l.subarray(0,2000))>30*rms(r.subarray(0,2000)))
 assert.ok(rms(r.subarray(sr,sr+2000))>30*rms(l.subarray(sr,sr+2000)))
 const fixed=render([a,a],{...opts,mode:'fixed',reverse:true},128,'pair',[b,b])
 assert.ok(rms(fixed[0])<1e-10 && rms(fixed[1])>.1)
})
test('realtime and offline block sizes give identical render',()=>{
 const a=data(),b=data(),opts={period:3.5}
 assert.deepEqual(render([a,b],opts,128),render([a,b],opts,16384))
})
test('loud mix is finite and limited at output',()=>{
 const a=Float32Array.from(data(),v=>v*5), opts={gainA:150,gainB:150,bass:8,air:8,width:150,room:100}
 const result=render([a,a],opts)
 assert.ok(result.every(t=>t.every(v=>Number.isFinite(v)&&Math.abs(v)<=.976)))
})
test('regions loop on the sample boundary without leaking after region',()=>{
 const m=new Mixer({main:[data(),data()],rate:sr,kind:'original'},{...defaults(1),a:.1,b:.3,repeat:'region',scoped:true},baseStats)
 m.start();m.process(new Float32Array(10011),new Float32Array(10011))
 assert.equal(m.frame,4800+411);assert.ok(m.playing)
})
test('empty sound never produces a fake chorus',()=>{
 const a=new Float32Array(sr*12);const result=analyze([a,a],sr)
 assert.equal(result.regions.length,0)
 assert.ok(Object.values(result.stats).every(v=>Number.isFinite(v)))
})
test('24-bit quantization equivalent residual stems reconstruct their mix',()=>{
 const a=data(.5),b=Float32Array.from(a,x=>x*.7)
 const vocals=Float32Array.from(a,(x,i)=>x*.5+.02*Math.sin(i*.08))
 const result=render([a,b],{enhance:false,spatial:false},128,'vocals',[vocals,vocals])
 assert.deepEqual(result,[a,b])
})
test('stereo widener does not bleed into the empty ear at hard pan',()=>{
 const a=data(.5),silence=new Float32Array(a.length)
 const result=render([a,a],{mode:'fixed',strength:100,enhance:true,width:150,room:0},128,'pair',[silence,silence])
 assert.ok(rms(result[0])>.1)
 assert.ok(rms(result[1])<1e-7)
})
test('newly set region loop restarts at exact sample on 44.1 kHz',()=>{
 const rate=44100,main=[data(),data()]
 const m=new Mixer({main,rate,kind:'original'},{...defaults(1),bypass:false},baseStats)
 m.start(false)
 m.set({...defaults(1),bypass:false,repeat:'region',scoped:true,a:.27,b:.53})
 assert.equal(m.frame,Math.round(.27*rate))
 const n=Math.round(.26*rate)+17,x=new Float32Array(n),y=new Float32Array(n)
 m.process(x,y)
 assert.equal(m.frame,Math.round(.27*rate)+17)
 assert.ok(x.every(Number.isFinite)&&y.every(Number.isFinite))
})
test('Apollo non-power-of-two transform round trip',async()=>{
 const {RealDFT}=await load(['fourier'])
 const fft=new RealDFT(882),inC=Float64Array.from({length:1764},(_,i)=>Math.sin(.37*i)+Math.cos(.11*i))
 const freq=new Float64Array(1764),out=freq.slice()
 fft.transform(inC,freq);fft.transform(freq,out,true)
 assert.ok(out.every((x,i)=>Math.abs(x-inC[i])<1e-10))
})
test('stable percussion is detected and quiet input has no beat',async()=>{
 const {pulse}=await load(['beat'])
 const track=new Float32Array(sr*24)
 for(let i=0;i<track.length;i+=sr/2){
   for(let j=0;j<2100;j++)track[i+j]=Math.sin(.028*j)*Math.exp(-j/400)
 }
 const answer=pulse([track,track],sr)
 assert.ok(answer&&Math.abs(answer.bpm-120)<.2)
 const empty=new Float32Array(sr*24)
 assert.equal(pulse([empty,empty],sr),undefined)
})
test('beat mode is preserved only with matching timings',()=>{
 const s=cleanSettings({period:10,beats:16,bpm:96},45)
 assert.equal(s.beats,16)
 assert.equal(cleanSettings({...s,period:11},45).beats,0)
})
test('constant level and tiny clips do not produce a confident chorus',()=>{
 const a=new Float32Array(sr*28).fill(.02)
 const result=analyze([a,a],sr)
 assert.ok(result.regions.every(r=>r.confidence===0))
 const b=data(.02)
 assert.equal(analyze([b,b],sr).regions.length,0)
})
test('original monitor soloes the original upload even with an added B track',()=>{
 const a=data(.4),b=Float32Array.from(a,x=>-.2*x)
 const out=render([a,a],{bypass:true,mode:'cross',gainA:0,gainB:150},128,'pair',[b,b])
 assert.deepEqual(out,[a,a])
})


test('optional monitor reduces a loudness difference, never changes the default or boosts gain',()=>{
 const x=data(3)
 const opts={spatial:false,enhance:false,gainA:55,gainB:55}
 const measure=(options)=>rms(render([x,x],options)[0].subarray(2*sr))
 const wet=measure({...opts,matchLevel:true}),dry=measure({...opts,bypass:true,matchLevel:true})
 assert.ok(Math.abs(20*Math.log10(wet/dry))<.15)
 assert.ok(dry<rms(x)&&wet<=measure(opts)+1e-7)
 assert.ok(measure({...opts,bypass:true})>1.7*wet)
})
