// A full-length rehearsal. Only local Orbitone originals and the optional
// calibration narration from fixtures.mjs are used. No added music sources.
import {browser} from './chrome.mjs'
import {out} from '../tools/bundle.mjs'
import {pathToFileURL} from 'node:url'
import {writeFile,stat,mkdir} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
await mkdir('qa',{recursive:true})
if(!existsSync('qa/fixture.wav'))await import('./fixtures.mjs')
const useSpeech=existsSync('qa/voice.wav')
const source=['-stream_loop','3','-i','assets/solar.mp3']
if(useSpeech)source.push('-stream_loop','-1','-i','qa/voice.wav','-filter_complex','[0:a]volume=0.45[bg];[bg][1:a]amix=inputs=2:normalize=0,aresample=44100,asetpts=N/SR/TB,apad,atrim=end_sample=9349200')
else source.push('-af','aresample=44100,asetpts=N/SR/TB,apad,atrim=end_sample=9349200')
const cmd=spawnSync('ffmpeg',['-y','-v','error',...source,'-map_metadata','-1','-t','212','-ar','44100','-ac','2','-b:a','128k','-metadata','title=长音频回归测试','qa/long.mp3'])
if(cmd.status!==0)throw Error(cmd.stderr.toString())
if(process.argv.includes('--fixture'))process.exit(0)
const report={speech:useSpeech,tests:[],issues:[]}
const b=await browser()
const p=await b.newPage({offline:true,acceptDownloads:true,viewport:{width:1366,height:768}})
const click=id=>p.locator('#'+id).click()
const show=async(id,time=12000)=>p.locator('#'+id).waitFor({state:'visible',timeout:time})
const read=id=>p.locator('#'+id).innerText()
const enter=async(id,x)=>{await p.locator('#'+id).fill(String(x));await p.locator('#'+id).press('Enter')}
const check=(msg,val,time)=>{assert.ok(val,msg);console.log('PASS',msg,time?Math.round((Date.now()-time)/100)/10+'s':'');report.tests.push({title:msg,ms:time&&Date.now()-time})}
const ready=async()=>p.waitForFunction(()=>document.getElementById('title')?.textContent==='长音频回归测试'&&document.getElementById('loading').hidden,{}, {timeout:30000})
async function exportTest(mode,fmt){
 const t=Date.now()
 await click('export');await click('exp-'+mode);await click('fmt-'+fmt)
 const target='qa/long-'+mode+'.'+fmt
 const dl=p.waitForEvent('download',{timeout:180000})
 await click('startExport')
 await (await dl).saveAs(target)
 check('saved '+target,(await stat(target)).size>500000,t)
 await click('doneResult')
}
p.on('request',r=>{if(r.url().startsWith('http'))report.issues.push('Network access')})
p.on('console',e=>{if(e.type()==='error')report.issues.push(e.text().slice(0,165))})
p.on('pageerror',e=>report.issues.push(e.message.slice(0,165)))
try{
 await p.goto(process.env.ORBITONE_URL||pathToFileURL(out+'/index.html').href)
 await p.waitForFunction(()=>document.getElementById('loading')?.hidden)
 let t=Date.now()
 await p.setInputFiles('#files','qa/long.mp3')
 await ready()
 check('decoded 212 s',await read('total')==='03:32'&&Math.abs(Number(await p.locator('#wave').getAttribute('aria-valuemax'))-212)<.002,t)
 await click('chorus')
 report.candidate=await p.locator('#boundA').inputValue()
 await p.waitForFunction(()=>{
    const el=id=>document.getElementById(id)
    return el('play').getAttribute('aria-label').includes('暂停')&&Number(el('wave').getAttribute('aria-valuenow'))>Number(el('aGrip').getAttribute('aria-valuenow'))+.08
 },null,{timeout:3000})
 check('recommended preview is playing',(await p.locator('#play').getAttribute('aria-label')).includes('暂停'))
 await click('undoSuggestion');await click('part')
 await click('editBounds')
 await enter('edit-a','1:00');await enter('edit-b','1:20')
 await click('applyRange');await click('zoomWave')
 check('zoomed region',await p.locator('#zoomWave').getAttribute('aria-pressed')==='true')
 await click('mastering');await click('restoreAI')
 let hw=await p.locator('#gpu').isChecked()
 if(hw){
   t=Date.now();await click('applyRestore');await show('jobProgress')
   await p.waitForFunction(()=>document.getElementById('dock').hidden,{}, {timeout:700000})
   check('restored selected 20 s',await read('profile')==='已修复',t)
 }else{await click('dismiss');report.issues.push('WebGPU unavailable for extended test')}
 await click('mixer');await click('splitAI');t=Date.now()
 await click('doSplit');await show('dropAux',185000)
 await click('mixClose')
 check('complete 3:32 Spleeter split',await read('stemName')==='人声与伴奏',t)
 await click('repeatPart');await click('play');await p.waitForTimeout(1000)
 check('twenty second region repeats',await p.locator('#repeatPart').getAttribute('aria-pressed')==='true')
 const prefix=await p.locator('#play').getAttribute('aria-label')
 check('playing timed interval',prefix.includes('暂停'))
 await click('play');await click('beatSync');await enter('tempoBpm',96);await click('beats8');await click('setTempo')
 await exportTest('part','wav')
 await click('orbitMode');await click('ccw')
 await exportTest('full','flac')
 await p.reload();await ready()
 check('reopen restored song with separated stems',await read('stemName')==='人声与伴奏'&&await read('profile')==='已修复')
 check('reopen exact section and direction',await p.locator('#boundB').inputValue()==='01:20.00'&&await p.locator('#ccw').getAttribute('aria-pressed')==='true')
 check('no runtime errors or online traffic',report.issues.length===0)
}catch(e){
 console.log('FAIL',e.stack?.slice(0,700));report.issues.push(String(e).slice(0,300));process.exitCode=1
 await p.screenshot({path:'qa/failure-long.png'})
}finally{
 await writeFile('qa/long.json',JSON.stringify(report,null,2));await b.close()
}
