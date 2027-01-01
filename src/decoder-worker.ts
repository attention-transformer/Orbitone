// Runs only when the browser cannot decode an unprotected local file.
// Emscripten's in-memory filesystem is destroyed with this worker.
declare function createFFmpegCore(options:{wasmBinary:Uint8Array}):Promise<{
  FS:{writeFile:(path:string,buf:Uint8Array)=>void,readFile:(path:string)=>Uint8Array,unlink:(path:string)=>void}
  exec:(...args:string[])=>number
  setTimeout:(millis:number)=>void
  setLogger:(cb:(e:{type:string,message:string})=>void)=>void
}>
self.onmessage=async({data:{bytes,wasm,rate,name}})=>{
 try{
  const core=await createFFmpegCore({wasmBinary:wasm})
  const ext=String(name).split('.').at(-1)?.replace(/[^a-zA-Z0-9]/g,'').slice(0,8)||'bin'
  const src='source.'+ext
  core.FS.writeFile(src,new Uint8Array(bytes))
  core.setTimeout(120000)
  core.setLogger(()=>{})
  const status=core.exec('-v','error','-protocol_whitelist','file,pipe','-i',src,
    '-map','0:a:0','-vn','-sn','-dn','-t','1800.1','-ar',String(rate),'-ac','2','-c:a','pcm_f32le','-f','f32le','decoded.pcm')
  if(status!==0)throw Error('音频无法解码，请确认文件完整且包含可编辑音轨。')
  const raw=core.FS.readFile('decoded.pcm')
  if(!raw.length||raw.length%8!==0)throw Error('文件内没有可用的音轨。')
  if(raw.byteLength>1800*rate*8)throw Error('音频超过 30 分钟，请先截取需要的片段。')
  const interleaved=new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4)
  const l=new Float32Array(interleaved.length/2),r=l.slice()
  for(let i=0;i<l.length;i++){
    const a=interleaved[i*2],b=interleaved[i*2+1]
    l[i]=Number.isFinite(a)?a:0;r[i]=Number.isFinite(b)?b:0
  }
  self.postMessage({channels:[l,r]},{transfer:[l.buffer,r.buffer]})
 }catch(err){self.postMessage({error:(err as Error).message})}
}
export {}
