import type {AudioData,Stereo} from './model'

// The mixer's PCM is immutable after decoding. Reuse Blobs across settings
// and track changes. Do not keep the samples alive after a song is released.
const stored=new WeakMap<Float32Array,Blob>()
export function channelBlob(x:Float32Array){
  let blob=stored.get(x)
  if(!blob)stored.set(x,blob=new Blob([x as Float32Array<ArrayBuffer>]))
  return blob
}
export async function unpack(blob:Blob){
  const samples=new Float32Array(await blob.arrayBuffer())
  stored.set(samples,blob)
  return samples
}

const pause=()=>new Promise<void>(resolve=>{
  // A task boundary also works in background tabs where rAF is suspended.
  const {port1,port2}=new MessageChannel()
  port1.onmessage=()=>{port1.close();port2.close();resolve()}
  port2.postMessage(1)
})

// Some sources go straight to the mixer without an analysis worker.
// Validate decoded channels in short batches so switching files stays responsive.
export async function sanitizeAudio(pcm:Stereo,signal:AbortSignal){
  signal.throwIfAborted()
  let at=performance.now()
  for(const c of new Set(pcm)){
    for(let i=0;i<c.length;i+=262144){
      const end=Math.min(c.length,i+262144)
      for(let j=i;j<end;j++)if(!Number.isFinite(c[j]))c[j]=0
      if(performance.now()-at>=4){
        await pause()
        signal.throwIfAborted()
        at=performance.now()
      }
    }
  }
}

// A full four-stem mix can otherwise copy 0.5+ GB synchronously between
// closing the progress window and painting the result. Reuse the copy made
// by the analysis worker when restoring a saved project.
export async function prepareAudio(m:AudioData,signal?:AbortSignal,ready?:Stereo):Promise<AudioData>{
  signal?.throwIfAborted()
  let at=performance.now()
  const channel=async(x:Float32Array,persist:boolean)=>{
    const out=new Float32Array(x.length)
    const chunks:Blob[]|undefined=persist&&!stored.has(x)?[]:undefined
    const block=512*1024
    for(let i=0;i<x.length;i+=block){
      const view=x.subarray(i,i+block)
      out.set(view,i)
      chunks?.push(new Blob([view as Float32Array<ArrayBuffer>]))
      if(performance.now()-at>=4){
        await pause()
        signal?.throwIfAborted()
        at=performance.now()
      }
    }
    if(chunks)stored.set(x,new Blob(chunks))
    return out
  }
  const pair=async(x:Stereo,persist=true):Promise<Stereo>=>{
    if(x===(m.reference??m.main)&&ready)return ready
    const l=await channel(x[0],persist)
    return [l,x[0]===x[1]?l:await channel(x[1],persist)]
  }
  const main=await pair(m.main,!!m.reference)
  const reference=m.reference&&await pair(m.reference,false)
  const aux=m.aux&&await pair(m.aux)
  const parts:Stereo[]=[]
  if(m.stage)for(const x of m.stage.parts)parts.push(await pair(x))
  return {...m,main,reference,aux,stage:m.stage&&{...m.stage,parts}}
}
