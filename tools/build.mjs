import {licenses} from './licenses.mjs'
import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {bundle, dataUri, jobs, out, packs} from './bundle.mjs'
await mkdir(out,{recursive:true})
const text=async p=>readFile(p,'utf8')
const version=JSON.parse(await text('package.json')).version.replace(/\.0$/,'')
const workers=await jobs()
await packs()
const art={},demos={}
for(const k of ['solar','harbor']){
 art[k]=await dataUri('assets/'+k+'.webp')
 demos[k]=await dataUri('assets/'+k+'.mp3')
}
art.headphones=await dataUri('assets/headphones.webp')
art.mark=await dataUri('assets/mark.svg')
const options={loader:{'.woff2':'dataurl'}}
const [code,css,typography,adaptive]=await Promise.all([
 bundle('src/app.ts',{...workers,ORBIT_BUILD:JSON.stringify(version)}),
 bundle('style.css',{},{...options}),bundle('type.css',{},{...options}),bundle('responsive.css')
])
const html=(await text('tools/template.html')).replace('./assets/mark.svg',art.mark)
 .replace('<!-- CSS -->',()=>'<style>'+css+typography+adaptive+'</style>')
 .replace('<!-- APP -->',()=>'<script>const ORBIT_ART='+JSON.stringify(art)+',ORBIT_DEMOS='+JSON.stringify(demos)+';</script><script>'+code.replace(/<\/script/gi,'<\\/script')+'</script>')
await writeFile(join(out,'index.html'),html)
await licenses(out)
await copyFile('assets/Orbitone.ico',join(out,'Orbitone.ico'))
// The offline guide travels with the app and has no links to repository screenshots.
await copyFile('OFFLINE.md',join(out,'README.md'))
for(const f of ['THIRD-PARTY.md','使用说明.txt'])await copyFile(f,join(out,f))
console.log('Orbitone built in '+out+' ('+Math.round(html.length/1024)+' KiB)')
if(process.argv.includes('--dev'))await import('./serve.mjs')
