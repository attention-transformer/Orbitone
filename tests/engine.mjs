import {existsSync} from 'node:fs'
import {browser} from './chrome.mjs'
import {bundle,jobs,dataUri,out,packs} from '../tools/bundle.mjs'
import {writeFile,mkdir} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
const model=process.argv[2]??'',duration=Number(process.argv[3]||2)
const contrast=process.argv.includes('--masking')
const calibration=contrast||process.argv.includes('--calibration')
const url=pathToFileURL(out+'/')
await mkdir('qa',{recursive:true})
if(calibration&&!existsSync('qa/fixture.wav'))await import('./fixtures.mjs')
await packs()
const code=await bundle('tests/run-engine.ts',await jobs())
const path='qa/engine.html'
await writeFile(path,'<!doctype html><meta charset="utf-8"><base href="'+url.href+'"><script>window.song="'+await dataUri(contrast?'qa/v2/masking.wav':calibration?'qa/fixture.wav':'assets/solar.mp3')+ '";window.calibration='+JSON.stringify(calibration)+';'+code.replace(/<\/script/gi,'<\\/script')+'</script>')
const b=await browser()
const timer=setTimeout(()=>{console.error('QA timeout');b.close()},120000)
try{
 const p=await b.newPage()
 p.on('console',e=>console.log(e.type(),e.text().slice(0,450)))
 p.on('pageerror',e=>console.error('page',e.message.slice(0,480)))
 await p.exposeFunction('saveFile',async(name,bytes)=>writeFile((contrast?'qa/v2/masking-':'qa/check-')+name,Buffer.from(bytes,'base64')))
 await p.goto(pathToFileURL(path).href)
 await p.context().setOffline(true)
 await p.evaluate(async([m,n])=>{
   window.saveResult=async(name,b)=>{const r=new FileReader();r.readAsDataURL(b);await new Promise(x=>{r.onload=x});await window.saveFile(name,r.result.split(',')[1])}
   await window.run(m,n)
 },[model,duration])
}finally{clearTimeout(timer);await b.close()}
