// No music or external assets. Time two independent stereo files with unequal
// loop boundaries in the same 128-frame blocks as the realtime mixer.
import {load} from './modules.mjs'
import os from 'node:os'
import assert from 'node:assert/strict'
const {duoPlan,DuoMixer,modes}=await load(['duo','duo-dsp'])
const rate=48000
const data=Array.from({length:4},(_,n)=>Float32Array.from({length:rate*3},(_,j)=>.13*Math.sin(j*(.07+.012*n))+.08*Math.cos(j*(.037+.008*n))))
const [a,b,c,d]=data,out=[new Float32Array(128),new Float32Array(128)]
const results={}
for(const mode of Object.keys(modes)){
 const plan=duoPlan([3,3],{mode,period:5})
 Object.assign(plan.tracks[0],{start:.39,end:2.07})
 Object.assign(plan.tracks[1],{start:1.21,end:2.91})
 if(mode==='free'){
  Object.assign(plan.tracks[0],{period:3.72,path:'draw',points:[{az:-90,el:0,dist:1.2},{az:48,el:35,dist:1.4},{az:91,el:-20,dist:3.5},{az:170,el:40,dist:3.1}]})
  Object.assign(plan.tracks[1],{period:6.89,path:'fly',reverse:true})
 }
 const mixer=new DuoMixer(rate,[[a,b],[c,d]],plan)
 mixer.command({action:'play'})
 const ns=[]
 for(let j=-1800;j<11250;j++){
  const st=performance.now()
  mixer.process(out[0],out[1])
  const dt=performance.now()-st
  if(j>=0)ns.push(dt)
  assert.ok(Number.isFinite(out[0][90]+out[1][110]))
 }
 ns.sort((a,b)=>a-b)
 const sum=ns.reduce((r,e)=>r+e,0)
 const ms=x=>+x.toFixed(4)
 results[mode]={blocks:ns.length,p50:ms(ns[5625]),p95:ms(ns[Math.floor(.95*ns.length)]),p99:ms(ns[Math.floor(.99*ns.length)]),max:ms(ns.at(-1)),over:ns.filter(t=>t>128000/rate).length,computeMs:ms(sum)}
}
console.log(JSON.stringify({version:process.version,cpu:os.cpus()[0].model,rate,results},null,2))
