// ZIP without recompressing encoded audio. Read bounded slices, never create a full
// concatenated byte array on the main thread. Terminating this worker cancels the read.
import {Zip,ZipPassThrough} from 'fflate'
type Entry={name:string;blob:Blob}
self.onmessage=async({data}:MessageEvent<{entries:Entry[]}>)=>{
  try{
    const parts:Blob[]=[]
    const total=data.entries.reduce((n,item)=>n+item.blob.size,0)
    let written=0
    const zip=new Zip((error,chunk,final)=>{
      if(error)throw error
      if(chunk.length)parts.push(new Blob([chunk as Uint8Array<ArrayBuffer>]))
      if(final)self.postMessage({blob:new Blob(parts,{type:'application/zip'})})
    })
    const step=1024*1024
    for(const {name,blob} of data.entries){
      const file=new ZipPassThrough(name)
      zip.add(file)
      for(let offset=0;offset<blob.size;offset+=step){
        const chunk=await blob.slice(offset,offset+step).arrayBuffer()
        file.push(new Uint8Array(chunk),offset+step>=blob.size)
        written+=chunk.byteLength
      }
      self.postMessage({stage:'打包文件',value:98+written/total*1.95})
    }
    zip.end()
  }catch(error){self.postMessage({error:String(error)})}
}
