import {copyFile,cp,mkdir,readFile,writeFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'

export async function licenses(root){
 const target=join(root,'licenses')
 await mkdir(target,{recursive:true})
 await cp('licenses',target,{recursive:true})
 await copyFile('tools/resona/LICENSE',join(target,'Resona.txt'))
 const lock=JSON.parse(await readFile('package-lock.json','utf8'))
 const list=['Runtime components included or used by Orbitone','']
 const skip=/^(@types\/|@typescript\/|@esbuild\/|esbuild$|playwright|typescript$|axe-core|undici-types)/
 for(const [where,record] of Object.entries(lock.packages)){
  if(!where.startsWith('node_modules/'))continue
  const id=where.slice('node_modules/'.length)
  if(skip.test(id)||record.dev||record.os)continue
  const path=id.replace(/[\/@]/g,'_')+'.txt'
  let note=path
  const license=(await readdir(where)).find(f=>/^(?:LICENSE|COPYING)(\.txt|\.md)?$/i.test(f))
  if(license)await copyFile(join(where,license),join(target,path))
  else if(id==='fft.js'){
    const code=await readFile(join(where,'README.md'),'utf8')
    await writeFile(join(target,path),code.slice(code.indexOf('#### LICENSE')))
  }else if(id.startsWith('onnxruntime-'))note='ONNXRuntime.txt, ONNX-ThirdParty.txt'
  else if(id==='@ffmpeg/core')note='GPL-2.0-or-later.txt'
  else if(id==='guid-typescript')note='ISC • metadata in https://www.npmjs.com/package/guid-typescript/v/1.0.9 (nicolas, ONNX Runtime build dependency)'
  else if(id==='fsevents')continue
  else throw Error('Missing license: '+id)
  list.push(id+' '+record.version+'  '+record.license+'  '+note+'\n'+record.resolved)
 }
 await writeFile(join(target,'INDEX.txt'),list.join('\n')+'\n')
}
