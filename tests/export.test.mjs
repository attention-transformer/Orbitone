import test from 'node:test'
import assert from 'node:assert/strict'
import {load} from './modules.mjs'
const {PeakGuard,exportWindow,Mixer,baseStats,defaults,buffers}=await load(['peaks','model','dsp'])

function protect(x,block){
 const result=[new Float32Array(x.length),new Float32Array(x.length)]
 let cursor=0
 const sink=new PeakGuard(block,(l,r,n)=>{
   result[0].set(l.subarray(0,n),cursor);result[1].set(r.subarray(0,n),cursor)
   cursor+=n
 })
 const y=x.map(n=>-n*.5)
 for(let i=0;i<x.length;i+=block){
   const len=Math.min(block,x.length-i)
   sink.push(x.subarray(i),y.subarray(i),len,i+len===x.length)
 }
 assert.equal(cursor,x.length)
 assert.ok(result[1].every((v,i)=>v===-result[0][i]*.5))
 return result[0]
}
test('peak guard is transparent on quiet input, including tiny clips',()=>{
 for(const length of [1,4,255,256,257,512,18477]){
   const x=Float32Array.from({length},(_,i)=>.17*Math.sin(.31*i))
   assert.deepEqual(protect(x,257),x)
 }
})
test('inter-sample overload is caught even when every stored sample is below ceiling',()=>{
 // Quarter-rate sine, phase offset pi/4. Sample peak .76, reconstructed peak ~1.075.
 const x=Float32Array.from({length:44533},(_,i)=>i<2000?0:(i%4<2?.76:-.76))
 const y=protect(x,13824)
 assert.deepEqual(y,protect(x,113))
 assert.ok(Math.abs(y[28000])*Math.SQRT2<10**(-1/20))
 assert.ok(Math.abs(y[28000])>.45)
})
test('window transfer bytes depend on selection duration and preserve ownership',()=>{
 const rate=48000,x=new Float32Array(212*rate)
 const data={main:[x,x],rate,kind:'original'}
 const short=exportWindow(data,60,60.1,true)
 assert.equal(short.offset,58*rate)
 assert.equal(short.main[0],short.main[1])
 assert.equal(buffers(short).length,1)
 assert.equal(buffers(short)[0].byteLength,2.1*rate*4)
 assert.ok(x.byteLength/buffers(short)[0].byteLength>100)
 structuredClone(short,{transfer:buffers(short)})
 assert.equal(x.byteLength,212*rate*4)
})
for(const rate of [44100,48000])for(const repeat of ['off','region'])test('absolute windows match full buffers at '+rate+' Hz, '+repeat,()=>{
 const x=Float32Array.from({length:4*rate},(_,i)=>.26*Math.sin(.165*i)+.17*Math.sin(.052*i))
 const main=[x,x.map(v=>-.22*v)],y=x.slice(0,Math.round(2.64*rate))
 const data={main,aux:[y,y],kind:'pair',rate}
 const from=2.56392,to=2.92173,first=Math.round(rate*from),last=Math.round(rate*to)
 const mix={...defaults(4),scoped:true,a:from,b:to,repeat,room:100,fade:0,distance:4,bypass:false}
 function render(src){
   const m=new Mixer(src,mix,baseStats)
   const pre=repeat==='region'?first:first-2*rate
   m.seek(pre/rate,repeat==='region');m.start(false)
   const n=(last-first)*(repeat==='region'?3:1),out=new Float32Array(n),other=out.slice()
   const l=new Float32Array(1024),r=l.slice()
   for(let i=pre;i<first;i+=l.length)m.process(l,r,0,Math.min(first-i,l.length))
   m.process(out,other)
   return [out,other]
 }
 const expected=render(data),got=render(exportWindow(data,from,to,repeat==='off'))
 assert.ok(got[0].some(v=>Math.abs(v)>.01))
 for(let i=0;i<2;i++)assert.ok(got[i].every((v,j)=>v===expected[i][j]))
})

test('peak screening agrees with all 4 phases at threshold, on impulses, noise and smooth audio',()=>{
 const filters=[.25,.5,.75].map(offset=>{
   const row=Array.from({length:32},(_,k)=>{
     const u=(k-15-offset)*Math.PI,v=u/16
     return (.42+.5*Math.cos(v)+.08*Math.cos(2*v))*Math.sin(u)/u
   })
   const sum=row.reduce((n,x)=>n+x,0)
   return row.map(x=>x/sum)
 })
 let seed=546
 const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/2147483648)-1
 const ceiling=10**(-1.3/20)
 for(let trial=0;trial<250;trial++){
   const angle=trial*.123,length=1+(trial*177)%256,amp=trial%3?ceiling+random()*.02:Math.abs(random()*1.4)
   const x=Float32Array.from({length},(_,i)=>amp*[
     Math.sin(.02*i+angle),random(),Math.sin(i*1.7+angle),i===trial%length?1:0,
     Math.sin(i*.03+angle)*.96+.04*random()
   ][trial%5])
   let max=0
   for(let i=0;i<length;i++){
     max=Math.max(max,Math.abs(x[i]))
     for(const h of filters){
       let v=0
       for(let k=0;k<32;k++)v+=h[k]*(x[i+k-15]||0)
       max=Math.max(max,Math.abs(v))
     }
   }
   const guard=new PeakGuard(256,()=>{})
   guard.push(x,x,length,true)
   assert.ok(Math.abs(guard.minimum-Math.min(1,ceiling/max))<1e-11,'trial '+trial)
 }
})
