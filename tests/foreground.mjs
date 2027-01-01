// Read the raw 24-bit four-stem output of tests/masking.py. Measure
// added side energy, never interpret speaker SNR as singing quality.
import {load} from './modules.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const {Mixer,defaults,changed,analyze,measureQuartet,balance,plan}=await load(['model','dsp','analysis','balance','production'])
const base='qa/v2/',sr=48000,n=360000
const levels=JSON.parse(await readFile(base+'masking.json','utf8')).levels
async function read(s){
 const data=await readFile(base+'masking-quartet-'+s)
 assert.equal(data.byteLength,n*levels.length*6+44)
 return [0,1].map(c=>Float32Array.from({length:levels.length*n},(_,i)=>data.readIntLE(44+6*i+c*3,3)/8388608))
}
const all=await Promise.all(['dry','0','1','2'].map(read))
for(const [k,val] of levels.entries()){
 const [main,...parts]=all.map(pair=>pair.map(x=>x.subarray(n*k,n*(k+1))))
 const stage={source:'quartet',parts,names:['lead','kit','bass','rest'],from:0,to:n}
 const audio={main,kind:'original',stage,rate:sr}
 const stats=analyze(main,sr,false),sample=measureQuartet(main,stage,sr,0,n)
 val.risk=Number(sample.preserve.toFixed(3))
 function test(protect){
   const s=defaults(n/sr)
   const {patch}=plan(stats,s,n/sr,stage,sample.vocal)
   balance(patch.stage,protect?sample:{...sample,preserve:0},[],patch)
   const mixer=new Mixer(audio,{...changed(s,patch,n/sr),bypass:false},stats.stats)
   mixer.seek(0);mixer.start(false)
   const l=new Float32Array(n),r=new Float32Array(n)
   for(let i=0;i<n;i+=128)mixer.process(l,r,i,Math.min(n-i,128))
   let delta=0,power=0
   for(let i=0;i<n;i++){
     delta+=((l[i]-r[i])-(main[0][i]-main[1][i]))**2
     power+=(main[0][i]+main[1][i])**2
   }
   return Number((10*Math.log10(delta/power)).toFixed(3))
 }
 val.before=test(false)
 val.after=test(true)
 assert.ok(Number.isFinite(val.after))
 if(!val.risk)assert.equal(val.before,val.after)
 if(val.risk>.85)assert.ok(val.after<val.before,'check foreground stability')
}
await writeFile(base+'lead.json',JSON.stringify(levels,null,2))
console.log(JSON.stringify(levels))
