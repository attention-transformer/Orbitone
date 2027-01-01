import {gunzipSync} from 'fflate'
import {site,webModel} from './site'
import type {Report} from './jobs'
type Pack=NonNullable<Window['__orbitAssets']>[string]
function component(id:string,signal:AbortSignal):Promise<Pack>{
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted()
    const script=document.createElement('script')
    script.src='./models/'+id+'.js'
    const clear=()=>{
      signal.removeEventListener('abort',cancel)
      script.remove()
      if(window.__orbitAssets)delete window.__orbitAssets[id]
    }
    const cancel=()=>{clear();reject(signal.reason)}
    signal.addEventListener('abort',cancel,{once:true})
    script.onload=()=>{
      const content=window.__orbitAssets?.[id]
      clear()
      if(!content)reject(Error('模型数据不完整，请重新解压完整文件夹。'))
      else resolve(content)
    }
    script.onerror=()=>{clear();reject(Error('找不到本地组件 '+id+'，请保留完整的 models 文件夹。'))}
    document.head.append(script)
  })
}
type Decoder=typeof Uint8Array&{fromBase64?:(s:string)=>Uint8Array}
function decode(data:string){
  const native=(Uint8Array as Decoder).fromBase64
  if(native)return native.call(Uint8Array,data)
  const text=atob(data),bytes=new Uint8Array(text.length)
  for(let i=0;i<text.length;i++)bytes[i]=text.charCodeAt(i)
  return bytes
}
export async function readLocal(name:string,signal:AbortSignal,report?:Report):Promise<Uint8Array>{
  if(site)return webModel(site.models[name],signal,report)
  const first=await component(name,signal)
  signal.throwIfAborted()
  if(typeof first==='string')return decode(first) // 1.0 standalone model packs
  const {parts,size,gzip}=first
  const dest=new Uint8Array(size)
  let offset=0
  for(let i=0;i<parts;i++){
    const data=i?await component(name+'-'+i,signal):first.data
    signal.throwIfAborted()
    if(typeof data!=='string')throw Error('本地组件版本不匹配，请使用同一版文件。')
    const binary=decode(data)
    first.data=''
    if(gzip&&typeof DecompressionStream!=='undefined'){
      const stream=new Blob([binary as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'))
      const reader=stream.getReader()
      try{
        while(true){
          signal.throwIfAborted()
          const {done,value}=await reader.read()
          if(done)break
          dest.set(value,offset);offset+=value.byteLength
        }
      }finally{reader.releaseLock()}
    }else{
      const bytes=gzip?gunzipSync(binary):binary
      dest.set(bytes,offset);offset+=bytes.byteLength
    }
    report?.(offset/size,'加载本地组件')
  }
  if(offset!==size)throw Error('本地模型缺少数据，请重新解压。')
  return dest
}
