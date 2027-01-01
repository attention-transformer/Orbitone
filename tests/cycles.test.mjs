import test from 'node:test'
import assert from 'node:assert/strict'
import {load} from './modules.mjs'

let done
globalThis.self={postMessage:result=>{
  if(result.error)throw Error(result.error)
  if(result.blob)done=result
}}
const {Mixer,PeakGuard,baseStats,defaults,exportWindow,refillWindow,buffers,renderBlock}=await load(['model','dsp','peaks','export-worker'])

// Slow reference renders every cycle and preserves the first (linear) fade.
function reference({music,settings,cycles,from,to,protect}){
  const rate=music.rate, frames=Math.round(to*rate)-Math.round(from*rate)
  const mixer=new Mixer(music,{...settings,bypass:false,repeat:'region'},baseStats)
  const left=new Float32Array(frames),right=left.slice()
  const buffer=Buffer.alloc(frames*cycles*6)
  let offset=0
  const write=(l,r,n)=>{
    for(let i=0;i<n;i++)for(const sample of [l[i],r[i]]){
      const value=Math.max(-8388608,Math.min(8388607,Math.round(sample*8388608)))
      buffer.writeIntLE(value,offset,3)
      offset+=3
    }
  }
  const guard=protect?new PeakGuard(frames,write):undefined
  mixer.seek(from,true);mixer.start(false)
  for(let i=0;i<cycles;i++){
    mixer.process(left,right)
    if(guard)guard.push(left,right,frames,true)
    else write(left,right,frames)
  }
  assert.equal(offset,buffer.length)
  return buffer
}
for(const rate of [44100,48000])for(const [mode,kind,cycles,protect] of [
  ['orbit','original',99,true],['fixed','pair',5,false],
  ['swing','original',4,false],['cross','vocals',7,true]
])test(`${mode} at ${rate} Hz, ${cycles} WAV cycles identical to full processing`,async()=>{
  const from=.26543,to=cycles===99?.36543:.74441
  const x=Float32Array.from({length:rate},(_,i)=>Math.sin(i*.073)*.74+.31*Math.cos(i*.15))
  const y=x.slice(0,Math.floor(rate*.5)),main=[x,mode==='swing'?x:x.map(a=>a*-.38)]
  const input={rate,kind,main,aux:kind==='original'?undefined:[y,y]}
  const music=exportWindow(input,from,to,false)
  const settings={...defaults(1),a:from,b:to,mode,scoped:true,distance:3.8,
    fade:0,room:mode==='fixed'?0:88,strength:100,gainA:145,gainB:125,muteB:mode==='fixed'}
  const data={settings,music,from,to,cycles,protect,output:'mix',format:'wav',stats:baseStats}
  done=null
  await self.onmessage({data})
  const wav=Buffer.from(await done.blob.arrayBuffer())
  assert.equal(wav.readUInt32LE(40),wav.length-44)
  assert.equal(wav.readUInt32LE(4),wav.length-8)
  assert.equal(done.blob.type,'audio/wav')
  assert.ok(reference(data).equals(wav.subarray(44)))
})

for (const [rate,kind,output,format] of [
  [44100,'original','mix','wav'],[48000,'pair','mix','wav16'],[48000,'vocals','b','wav']
])test('window refills preserve bytes, '+rate+' Hz '+kind+' '+output,async()=>{
  const from=2.30145,to=23.4651,x=Float32Array.from({length:rate*24},(_,i)=>.74*Math.sin(i*.077))
  const y=x.slice(0,rate*14)
  const input={main:[x,x],rate,kind,aux:kind==='original'?undefined:[y,y.map(a=>a*.33)]}
  const settings={...defaults(24),scoped:true,a:9,b:17,fade:.4,gainA:kind==='pair'?145:100}
  const job={settings,from,to,output,format,cycles:1,protect:true,softEdges:true,stats:baseStats}
  const render=async(music,source)=>{
    done=null
    await self.onmessage({data:{...job,music,source}})
    return Buffer.from(await done.blob.arrayBuffer())
  }
  const expected=await render(exportWindow(input,from,to,output==='mix'))
  const first=exportWindow(input,from,to,output==='mix',true)
  assert.ok(first.main[0].length<=renderBlock*32+2*rate)
  const {port1,port2}=new MessageChannel()
  let count=0
  port1.onmessage=({data})=>{
    const slot=refillWindow(input,data)
    assert.equal(slot.main[0],slot.main[1])
    assert.equal(slot.main[0].buffer.byteLength,first.main[0].buffer.byteLength)
    port1.postMessage(slot,buffers(slot));count++
  }
  try{
    const actual=await render(structuredClone(first),port2)
    assert.equal(count,2)
    assert.ok(expected.equals(actual))
    assert.equal(x.length,rate*24)
  }finally{port1.close();port2.close()}
})
