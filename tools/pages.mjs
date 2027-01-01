/** Construct a project-site build. Only paths in the adjacent inventory are published. */
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile,readdir,stat} from 'node:fs/promises'
import {basename,dirname,join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {build} from 'esbuild'
import {bundle,jobs,sources} from './bundle.mjs'
import {licenses} from './licenses.mjs'

const root='dist/pages',files=new Set()
const read=p=>readFile(p,'utf8')
const sha=b=>createHash('sha256').update(b).digest('hex')
async function emit(path,data){
  await mkdir(dirname(join(root,path)),{recursive:true})
  await writeFile(join(root,path),data)
  files.add(path)
  return './'+path
}
const asset=(stem,ext,data)=>emit('assets/'+stem+'-'+sha(data).slice(0,16)+'.'+ext,data)
const version=JSON.parse(await read('package.json')).version
const art={},demos={},demoBytes={},models={}
for(const key of ['solar','harbor','headphones','mark']){
  const ext=key==='mark'?'svg':'webp'
  art[key]=await asset(key,ext,await readFile('assets/'+key+'.'+ext))
  if(key==='solar'||key==='harbor'){
    const music=await readFile('assets/'+key+'.mp3')
    demos[key]=await asset(key,'mp3',music)
    demoBytes[key]=music.length
  }
}

// Full-size first-party icon already present as a PNG entry in the desktop ICO.
const ico=await readFile('assets/Orbitone.ico')
let icon
for(let i=0;i<ico.readUInt16LE(4);i++){
  const entry=6+16*i,offset=ico.readUInt32LE(entry+12)
  if(!ico[entry]&&!ico[entry+1]&&ico.toString('ascii',offset+1,offset+4)==='PNG'){
    icon=await asset('orbitone','png',ico.subarray(offset,offset+ico.readUInt32LE(entry+8)))
    break
  }
}
if(!icon)throw Error('Missing 256px app icon')
const manifest=await emit('manifest.webmanifest',JSON.stringify({
  name:'Orbitone · 空间音乐工作台',short_name:'Orbitone',lang:'zh-CN',
  start_url:'./',id:'./',scope:'./',display:'standalone',theme_color:'#0d0e10',background_color:'#0d0e10',
  icons:[{src:icon,sizes:'256x256',type:'image/png'},{src:art.mark,sizes:'any',type:'image/svg+xml'}]
}))

// The disk build uses scripts to support file://. On HTTPS serve compressed
// binary chunks. A retry or a cache miss costs only the affected chunk.
const stride=4*1024*1024
for(const [name,[path,expected]] of Object.entries(sources)){
  const input=await readFile(path)
  if(expected && sha(input)!==expected)throw Error('Model checksum mismatch: '+path)
  const parts=[]
  for(let start=0;start<input.length;start+=stride){
    const raw=input.subarray(start,start+stride)
    const compressed=gzipSync(raw,{level:5})
    const data=compressed.length<raw.length*.99?compressed:raw
    const hash=sha(data)
    const url=await emit('models/'+name+'-'+hash.slice(0,20)+'.bin',data)
    parts.push({url,hash,start,size:raw.length,bytes:data.length,gzip:data===compressed})
  }
  models[name]={size:input.length,bytes:parts.reduce((n,p)=>n+p.bytes,0),parts}
}

const workers=await jobs()
// Keep the small analysis path and audio worklet in the first script. All
// model, compatibility and export workers remain separate until requested.
for(const name of ['ORBIT_AI','ORBIT_FALLBACK','ORBIT_RENDER']){
  workers[name]=JSON.stringify(await asset(name.slice(6).toLowerCase(),'js',JSON.parse(workers[name])))
}
const flac=JSON.parse(workers.ORBIT_FLAC)+'\n;importScripts('+JSON.stringify('./'+basename(JSON.parse(workers.ORBIT_RENDER)))+');'
workers.ORBIT_FLAC=JSON.stringify(await asset('flac','js',flac))
const code=await bundle('src/app.ts',{...workers,ORBIT_BUILD:JSON.stringify(version.replace(/\.0$/,'')),
  ORBIT_DEMOS:JSON.stringify(demos),ORBIT_ART:JSON.stringify(art),ORBIT_PAGE:JSON.stringify({models,demoBytes})})
const app=await asset('app','js',code)
const css=await build({
  stdin:{contents:'@import "./style.css";@import "./type.css";@import "./responsive.css";',resolveDir:process.cwd(),loader:'css'},
  bundle:true,minify:true,charset:'utf8',legalComments:'none',write:false,loader:{'.woff2':'file'},
  entryNames:'ui-[hash]',assetNames:'[name]-[hash]',outdir:join(root,'assets'),target:['chrome110','firefox115','safari16.4']
})
let sheet
for(const f of css.outputFiles){
  const url=await emit('assets/'+basename(f.path),f.contents)
  if(f.path.endsWith('.css'))sheet=url
}
if(!sheet)throw Error('Missing interface stylesheet')
const head=[
  '<meta name="referrer" content="no-referrer">',
  '<link rel="manifest" href="'+manifest+'">',
  '<link rel="apple-touch-icon" href="'+icon+'">',
  '<link rel="preload" as="script" href="'+app+'">',
  '<link rel="stylesheet" href="'+sheet+'">',
  '<style>html{background:#0d0e10;color:#fafafa}html[data-theme=light]{background:#f7f6f3;color:#17181a}.web-boot{font:500 16px/1.6 system-ui;min-height:85svh;display:grid;align-content:center;justify-items:center;gap:16px;text-align:center;padding:24px}.web-boot a{color:inherit;text-underline-offset:4px}</style>'
].join('\n  ')
const boot='<div id="app"><div class="web-boot" role="status"><img src="'+art.mark+'" width="48" height="44" alt="Orbitone"><span id="bootText">正在打开音乐工作台…</span><a href="./" hidden id="bootRetry">重新加载</a></div></div>'
const script='<script src="'+app+'" onerror="document.getElementById(\'bootText\').textContent=\'网页没有加载完成，请检查网络连接。\';document.getElementById(\'bootRetry\').hidden=false"></script>'
const html=(await read('tools/template.html')).replace('./assets/mark.svg',art.mark)
  .replace('<!-- CSS -->',head).replace('<div id="app"></div>',boot).replace('<!-- APP -->',script)
await emit('index.html',html)
await emit('.nojekyll','')
await emit('THIRD-PARTY.md',await readFile('THIRD-PARTY.md'))
await licenses(root)
for(const n of await readdir(join(root,'licenses')))files.add('licenses/'+n)
const inventory={}
for(const name of [...files].sort()){
  const file=join(root,name)
  const {size}=await stat(file)
  inventory[name]={bytes:size,sha256:sha(await readFile(file))}
}
// Kept outside the public directory. Old fingerprints and unrelated files
// must never end up in a deployment just because they exist on disk.
await writeFile('dist/.pages-files.json',JSON.stringify(inventory,null,2)+'\n')
const total=Object.values(inventory).reduce((n,v)=>n+v.bytes,0)
const q=['runtime','stem-vocals','stem-drums','stem-bass','stem-other'].reduce((n,k)=>n+models[k].bytes,0)
console.log(JSON.stringify({root,version,files:files.size,total,html:Buffer.byteLength(html),appGzip:gzipSync(code).length,quartet:q,app,models:Object.keys(models).length}))
