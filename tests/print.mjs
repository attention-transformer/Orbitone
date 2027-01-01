// Two timings end to end. Assumes tests/long.mjs --fixture was run.
// The >7 minute render deliberately uses the original stereo field.
import {browser} from './chrome.mjs'
import {out} from '../tools/bundle.mjs'
import {writeFile,mkdir} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
await mkdir('qa/v2',{recursive:true})
if(!existsSync('qa/long.mp3')){
 const result=spawnSync(process.execPath,['tests/long.mjs','--fixture'])
 assert.equal(result.status,0,result.stderr?.toString())
}
const generate=spawnSync('ffmpeg',['-v','error','-y','-stream_loop','1','-i','qa/long.mp3','-t','422','-metadata','title=长音频回归测试','-b:a','192k','qa/v2/seven.mp3'])
assert.equal(generate.status,0,generate.stderr.toString())
const b=await browser(),url=process.env.ORBITONE_URL||pathToFileURL(out+'/index.html').href
const runs=[],errors=[]
try{
 for(const [seconds,source,name] of [[212,'qa/long.mp3','long-checked'],[422,'qa/v2/seven.mp3','seven']]){
   const p=await b.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:900}})
   p.on('pageerror',e=>errors.push(e.message))
   p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
   await p.goto(url)
   await p.locator('#play:enabled').waitFor()
   await p.setInputFiles('#files',source)
   await p.waitForFunction(()=>document.querySelector('#title').textContent==='长音频回归测试'&&document.querySelector('#play:enabled'))
   await p.click('#full')
   await p.evaluate(()=>{
     window.slow=[]
     new PerformanceObserver(list=>{
       for(const e of list.getEntries())window.slow.push({ms:e.duration,phase:document.querySelector('#jobState')?.innerText||document.querySelector('dialog').dataset.page})
     }).observe({type:'longtask'})
   })
   const tick=Date.now()
   await p.click('#produce')
   await p.locator('#savePrint').waitFor({timeout:220000})
   const ms=Date.now()-tick,report=await p.locator('#modal').innerText()
   assert.ok(report.includes(seconds===212?'4 轨混音':'立体声')&&report.includes('LUFS'),report)
   assert.ok(report.includes(seconds===212?'已回读验证':'已核对渲染电平'))
   const download=p.waitForEvent('download')
   await p.click('#savePrint')
   const file='qa/v2/'+name+'.flac'
   await (await download).saveAs(file)
   const probe=spawnSync('ffmpeg',['-nostats','-i',file,'-filter_complex','ebur128=peak=true','-f','null','-'],{encoding:'utf8',maxBuffer:8000000})
   assert.equal(probe.status,0)
   const lufs=Number(probe.stderr.match(/Integrated loudness:\s*I:\s*([-.\d]+)/)?.[1])
   const peak=Number(probe.stderr.match(/True peak:\s*Peak:\s*([-.\d]+)/)?.[1])
   const measured=Number(report.match(/([-\d.]+) LUFS/)?.[1])
   assert.ok(Math.abs(measured-lufs)<=.15&&peak<=-.95,JSON.stringify({lufs,measured,peak}))
   const row={seconds,ms,measured,lufs,peak,slow:await p.evaluate(()=>window.slow),report}
   runs.push(row)
   console.log('PASS',JSON.stringify({...row,report:undefined}))
   await p.click('#undoPrint')
   await p.locator('#produce').waitFor()
   await p.close()
 }
 assert.deepEqual(errors,[])
}finally{
 await writeFile('qa/v2/prints.json',JSON.stringify({version:b.version(),runs,errors},null,2))
 await b.close()
}
