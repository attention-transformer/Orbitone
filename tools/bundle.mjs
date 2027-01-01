import {build} from 'esbuild'
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
export const out=process.env.ORBITONE_BUILD_DIR||'dist/Orbitone'
export async function bundle(entry,define={},additional={}){
  const b=await build({entryPoints:[entry],bundle:true,minify:true,platform:'browser',target:['chrome110','firefox115','safari16.4'],write:false,legalComments:'none',charset:'utf8',format:'iife',define:{'import.meta.url':'"file:///"',ORBIT_PAGE:'undefined',...define},logLevel:'warning',...additional})
  return b.outputFiles[0].text
}
export async function jobs(){
  // The glue's default relative URL is resolved even if wasmBinary is provided.
  // A blob: module cannot serve as a hierarchical base.
  const glue=(await readFile('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.mjs','utf8'))
    .replace('new URL("ort-wasm-simd-threaded.jsep.wasm",import.meta.url)','new URL("file:///ort-wasm-simd-threaded.jsep.wasm")')
  const decoder=(await readFile('node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.js','utf8'))+'\n;\n'+await bundle('src/decoder-worker.ts')
  const [a,b,c,d,e,z]=await Promise.all([
    // Workers spawned by local HTML have an opaque "null" origin, an invalid
    // base for ORT's module URL. All bytes arrive from the local model packs.
    bundle('src/worklet.ts'),bundle('src/analysis-worker.ts'),bundle('src/ai-worker.ts',{'location.origin':'"file:///"',ORT_GLUE:JSON.stringify(glue)}),bundle('src/export-worker.ts'),
    readFile('node_modules/libflacjs/dist/libflac.js','utf8'),bundle('src/zip-worker.ts')
  ])
  return {ORBIT_ZIP:JSON.stringify(z),ORBIT_FALLBACK:JSON.stringify(decoder),ORBIT_WORKLET:JSON.stringify(a),ORBIT_ANALYZER:JSON.stringify(b),ORBIT_AI:JSON.stringify(c),ORBIT_RENDER:JSON.stringify(d),ORBIT_FLAC:JSON.stringify(e)}
}
const more=JSON.parse(await readFile(new URL('./quartet.json',import.meta.url),'utf8'))
export const sources={
 ...Object.fromEntries(more.map(x=>[x.key,[x.filename,x.sha]])),
 decoder:['node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.wasm'],
 runtime:['node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm'],
 vocals:['work/models/vocals.onnx','24cef84aedcd1fe87c0b743ef3370ad34dc1fabf6c9014d6128a75a538c7b668'],
 accompaniment:['work/models/accompaniment.onnx','d14cea55793cc531a5875f5f4da08207d1c5ab9292e8e0099a104eecb014fcc0'],
 apollo:['work/models/apollo.onnx','f99c40f9d2ab3143b8edfe9c1e4e2c53fecb59d0e0bae5cab98e77612968449a']
}
// Bound each script's parse/decode cost under file://. Only the first part carries metadata.
// Gzip the two highly compressible WASM binaries; neural weights stay raw for fast decoding.
export async function packs(){
 const dir=join(out,'models'),partSize=1536*1024
 const stamp=join(out,'..','.orbit-packs.json')
 await mkdir(dir,{recursive:true})
 const index=JSON.parse(await readFile(stamp,'utf8').catch(()=>'{}'))
 for(const [name,[file,hash]] of Object.entries(sources)){
   const rawName=i=>name+(i?'-'+i:'')+'.js'
   if(!existsSync(file)){if(!existsSync(join(dir,rawName(0))))console.warn('No optional model '+name);continue}
   const {size,mtimeMs}=await stat(file)
   const key=[2,partSize,size,mtimeMs,hash].join('/')
   if(index[name]?.key===key){
     const ready=await Promise.all(index[name].files.map(async ({name,size})=>(await stat(join(dir,name)).catch(()=>null))?.size===size))
     if(ready.every(Boolean))continue
   }
   const raw=await readFile(file)
   if(hash&&createHash('sha256').update(raw).digest('hex')!==hash)throw new Error('Invalid weights '+file)
   const comment=name.startsWith('stem-')?'Deezer Spleeter four stems via Best-Practice, Apache-2.0. See notices.':name==='decoder'?'FFmpeg via ffmpeg.wasm, GPL-2.0-or-later. See third-party notices.':name==='apollo'?'Kai Li and Yi Luo, Apollo. Converted to ONNX by Orbitone via Resona. CC BY-SA 4.0.':name==='runtime'?'ONNX Runtime Web, Microsoft (MIT).':'Deezer Spleeter via sherpa-onnx. See third-party notices.'
   const gzip=name==='decoder'||name==='runtime',parts=Math.ceil(size/partSize)
   const files=[]
   for(let i=0;i<parts;i++){
     const piece=raw.subarray(i*partSize,(i+1)*partSize)
     const encoded=(gzip?gzipSync(piece,{level:6}):piece).toString('base64')
     const id=rawName(i).slice(0,-3)
     const payload=i?JSON.stringify(encoded):JSON.stringify({size,parts,gzip,data:encoded})
     const part='/* '+comment+' */\n(window.__orbitAssets ||= {})['+JSON.stringify(id)+']='+payload+';'
     await writeFile(join(dir,rawName(i)),part)
     files.push({name:rawName(i),size:Buffer.byteLength(part),sha256:createHash('sha256').update(part).digest('hex')})
   }
   index[name]={key,files}
 }
 await writeFile(stamp,JSON.stringify(index))
}
export async function dataUri(file){
 const raw=await readFile(file)
 return 'data:'+ (file.endsWith('.mp3')?'audio/mpeg':file.endsWith('.wav')?'audio/wav':file.endsWith('.svg')?'image/svg+xml':'image/webp')+';base64,'+raw.toString('base64')
}
