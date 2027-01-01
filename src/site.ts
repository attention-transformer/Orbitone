import {gunzipSync} from 'fflate'

/** Only the Pages build defines ORBIT_PAGE. Offline builds never open a
 * network connection and keep their existing file:// component reader. */
interface Part {
  url:string;hash:string;start:number;size:number;bytes:number;gzip:boolean
}
interface WebPack {size:number;bytes:number;parts:Part[]}
declare const ORBIT_PAGE:{models:Record<string,WebPack>;demoBytes:Record<string,number>}|undefined
export const site=typeof ORBIT_PAGE==='undefined'?undefined:ORBIT_PAGE

export async function readDemo(key:string,signal?:AbortSignal){
  const src=ORBIT_DEMOS[key]
  if(!site)return (await fetch(src)).blob()
  signal?.throwIfAborted()
  const controller=new AbortController()
  const stop=()=>controller.abort()
  const timer=setTimeout(stop,60000)
  signal?.addEventListener('abort',stop,{once:true})
  try{
    const res=await fetch(src,{signal:controller.signal,credentials:'omit',mode:'same-origin'})
    if(!res.ok)throw Error()
    const blob=await res.blob()
    if(blob.size!==site.demoBytes[key])throw Error()
    return blob
  }catch{
    signal?.throwIfAborted()
    throw Error('试听曲未能加载。请检查网络，或直接导入自己的音频。')
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',stop)}
}

// Only public, content-addressed binaries are cached. A cache may be
// unavailable on phones or in private windows. Processing must still work.
async function valid(part:Part,bytes:ArrayBuffer){
  if(bytes.byteLength!==part.bytes)return false
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return digest.every((b,i)=>b===parseInt(part.hash.slice(i*2,i*2+2),16))
}
async function chunk(part:Part,cache:Cache|undefined,signal:AbortSignal){
  const url=new URL(part.url,document.baseURI).href
  const local=await cache?.match(url).then(r=>r?.arrayBuffer()).catch(()=>undefined)
  signal.throwIfAborted()
  if(local&&await valid(part,local))return local
  for(let i=0;i<3;i++){
    signal.throwIfAborted()
    const ctrl=new AbortController()
    const cancel=()=>ctrl.abort()
    signal.addEventListener('abort',cancel,{once:true})
    const timeout=setTimeout(cancel,75000)
    try{
      const response=await fetch(url,{signal:ctrl.signal,mode:'same-origin',credentials:'omit',cache:i?'reload':'default'})
      if(response.status===404)break
      if(!response.ok)continue
      const data=await response.arrayBuffer()
      if(!await valid(part,data))continue
      signal.throwIfAborted()
      if(cache)await cache.put(url,new Response(data)).catch(()=>{})
      return data
    }catch{signal.throwIfAborted()}
    finally{clearTimeout(timeout);signal.removeEventListener('abort',cancel)}
  }
  throw Error('组件加载未完成，请检查网络后重试。已完成的分片可继续使用。')
}

export async function webModel(pack:WebPack,signal:AbortSignal,onProgress?:(fraction:number,stage:string)=>void){
  const aborter=new AbortController()
  const cancel=()=>aborter.abort(signal.reason)
  signal.throwIfAborted()
  signal.addEventListener('abort',cancel,{once:true})
  try{
    const cache=await (async()=>{try{return await caches.open('orbitone-models-v1')}catch{return undefined}})()
    const out=new Uint8Array(pack.size)
    let pending=0,ready=0
    const consume=async()=>{
      while(pending<pack.parts.length){
        const part=pack.parts[pending++]
        const data=await chunk(part,cache,aborter.signal)
        aborter.signal.throwIfAborted()
        const bytes=part.gzip?await inflate(data):new Uint8Array(data)
        aborter.signal.throwIfAborted()
        if(bytes.length!==part.size)throw Error('组件数据异常，请刷新页面重试。')
        out.set(bytes,part.start)
        ready+=part.bytes
        onProgress?.(ready/pack.bytes,'加载处理组件')
      }
    }
    await Promise.all([consume(),consume(),consume()])
    return out
  }finally{
    signal.removeEventListener('abort',cancel)
    aborter.abort()
  }
}

async function inflate(data:ArrayBuffer){
  if(typeof DecompressionStream==='undefined')return gunzipSync(new Uint8Array(data))
  const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** The system sheet opens only in response to an explicit tap. */
export function fileShare(blob:Blob,name:string){
  if(!site||!navigator.share||!navigator.canShare||!matchMedia('(pointer: coarse)').matches)return
  try{
    const data={files:[new File([blob],name,{type:blob.type})]}
    if(navigator.canShare(data))return ()=>navigator.share(data)
  }catch{/* Some browsers reject files in canShare. Keep the download. */}
}
