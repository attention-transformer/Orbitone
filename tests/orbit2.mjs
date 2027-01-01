// Exercise the shipped file without network, including artifacts the user
// downloads, background edits, cancellation, and real AudioWorklet playback.
import {browser} from './chrome.mjs'
import {out} from '../tools/bundle.mjs'
import {pathToFileURL} from 'node:url'
import {unzipSync} from 'fflate'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
if(!existsSync('qa/fixture.wav'))await import('./fixtures.mjs')
await mkdir('qa/v2',{recursive:true})
const b=await browser()
const report={browser:b.version(),checks:[],errors:[],times:{}}
const url=process.env.ORBITONE_URL||pathToFileURL(out+'/index.html').href
let p
const el=id=>p.locator('#'+id),click=id=>el(id).click(),read=id=>el(id).innerText(),value=id=>el(id).inputValue()
const pressed=id=>el(id).getAttribute('aria-pressed').then(y=>y==='true')
const check=(name,answer)=>{assert.ok(answer,name);report.checks.push(name);console.log('PASS',name)}
const wait=(id,timeout=10000)=>el(id).waitFor({state:'visible',timeout})
const idle=()=>p.waitForFunction(()=>document.querySelector('#dock').hidden,null,{timeout:210000})
const ready=()=>p.waitForSelector('#play:enabled',{timeout:25000})
const adjust=async(id,x)=>el(id).fill(String(x))
const setNum=async(id,x)=>{await adjust(id,x);await el(id).press('Enter')}
const fixture=async()=>{
 await p.setInputFiles('#files','qa/fixture.wav')
 await p.waitForFunction(()=>document.querySelector('#title').textContent==='fixture'&&document.querySelector('#play:enabled'))
}
async function download(id,path){
 const pending=p.waitForEvent('download',{timeout:100000})
 await click(id)
 const dl=await pending
 await dl.saveAs('qa/v2/'+path)
 return readFile('qa/v2/'+path)
}
async function fresh(mobile=false,hook){
 if(p)await p.close()
 p=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1366,height:820},
   hasTouch:mobile,isMobile:mobile,deviceScaleFactor:mobile?2:1,offline:url.startsWith('file:'),colorScheme:mobile?'light':'dark',acceptDownloads:true})
 p.on('pageerror',e=>report.errors.push(e.message))
 if(url.startsWith('file:'))p.on('request',r=>{if(r.url().startsWith('http'))report.errors.push(r.url().slice(0,160))})
 p.setDefaultTimeout(9000)
 if(hook)await p.addInitScript(hook)
 await p.goto(url);await ready()
}
async function make(){
 const start=Date.now()
 await click('produce')
 await idle()
 await wait('savePrint')
 return Date.now()-start
}
async function main(){
 await fresh()
 await click('heightMode');await adjust('r-elevation',20);await adjust('r-tilt',32)
 await click('orbitOk')
 check('elevation and orbit variation',await read('heightText')==='立体轨迹')
 await click('produce');await click('stopWork');await idle()
 check('cancel keeps selection, elevation and original data',!(await el('stageMode').isVisible())&&await pressed('part')&&await read('heightText')==='立体轨迹')
 report.times.demo=await make()
 const message=await read('modal')
 check('single action creates, verifies, and starts a four-track mix',message.includes('4 轨混音')&&message.includes('已回读验证')&&message.includes('LUFS')&&await pressed('stageMode')&&await read('printPlayText')==='暂停')
 await click('abOriginal');check('audition original',await pressed('original'))
 await click('abMade');check('audition render',await pressed('effect'))
 const file=await download('savePrint','demo.flac')
 const fmt=file.readUInt32BE(18)
 check('downloaded 24-bit stereo FLAC has exactly 20 seconds',file.toString('ascii',0,4)==='fLaC'&&((fmt>>4)&31)===23&&((fmt>>9)&7)===1&&file.readUInt32BE(22)===20*(fmt>>>12))
 await click('adjustPrint')
 await click('stagePlay')
 await click('isolate1')
 check('solo selects an independent stem',await pressed('isolate1')&&await pressed('select1')&&await el('strip2').evaluate(x=>x.classList.contains('is-quiet')))
 await click('isolate2');await click('silence2')
 check('muting a soloed stem releases only its solo',await pressed('silence2')&&!await pressed('isolate2')&&await pressed('isolate1'))
 await click('stageUndo')
 check('one step undo restores the multi-solo state',!await pressed('silence2')&&await pressed('isolate2'))
 await click('isolate1');await click('isolate2')
 await el('placement').selectOption('wide')
 await click('select1')
 await el('route').selectOption('draw')
 await adjust('layer-az',112);await adjust('layer-el',63);await adjust('layer-dist',2.65)
 await click('pointAdd')
 await adjust('layer-period',3.6);await click('trackReverse')
 check('custom path closes and playback no longer follows global rate',!await pressed('trackSync')&&await pressed('trackReverse')&&(await read('pointAdd')).includes('2 / 8'))
 await el('trackTone').locator('summary').click()
 await adjust('layer-low',-2.5);await adjust('layer-mid',2);await adjust('layer-high',.75)
 await adjust('layer-send',26);await adjust('layer-width',110)
 await click('select3')
 check('only the selected channel receives EQ and automation',Number(await value('layer-mid'))===0&&await value('route')==='still')
 await click('select1')
 check('per-track EQ and route survive focus changes',Number(await value('layer-low'))===-2.5&&Number(await value('layer-mid'))===2&&Number(await value('layer-period'))===3.6)
 await click('stageDone');await click('produce')
 check('changed mix cannot masquerade as the already rendered master',await el('newPrint').isVisible()&&!(await el('printPlay').isVisible()))
 await click('undoPrint');await click('no');await wait('undoPrint')
 check('cancel undo preserves edits',await pressed('stageMode'))
 await click('undoPrint');await click('yes')
 check('production undo restores source, settings, cue and stopped transport',await read('produceTitle')==='一键制作'&&await read('heightText')==='立体轨迹'&&await read('elapsed')==='00:20'&&!(await el('stageMode').isVisible())&&(await el('play').getAttribute('aria-label')).startsWith('播放'))
 await fixture()
 await click('produce');await click('hideWork')
 await adjust('r-period',11.3);await click('mastering');await idle()
 check('background completion respects later edits and open panels',await el('toneClose').isVisible()&&await value('r-period')==='11.3'&&!(await el('stageMode').isVisible()))
 await click('toneClose');await click('produce')
 await click('applyPrint');await wait('adjustPrint');await click('adjustPrint')
 await click('stageOutputs')
 check('stem shortcut defaults to raw 24-bit WAV',await pressed('out-stems')&&await pressed('fmt-wav'))
 const zip=unzipSync(new Uint8Array(await download('startExport','stems.zip')))
 const stems=Object.values(zip).map(a=>Buffer.from(a))
 check('four plain stereo WAVs with matching frame counts',stems.length===4&&stems.every(x=>x.length===44+360000*6&&x.readUInt16LE(34)===24))
 const ref=await readFile('qa/fixture.wav')
 const data=ref.indexOf('data')+8
 let residual=0
 for(let i=0;i<720000;i++){
   let sum=0
   for(const track of stems)sum+=track.readIntLE(44+i*3,3)
   residual=Math.max(residual,Math.abs(sum-ref.readIntLE(data+i*3,3)))
 }
 report.residual=residual
 check('downloaded stems sum to the 24-bit source',residual<=1)
 await click('doneResult');await click('produce');await click('undoPrint')
 check('background undo restores the newer, pre-apply settings',await value('r-period')==='11.3')
}
async function phone(){
 await fresh(true)
 const tap=id=>el(id).tap()
 const c=await p.context().newCDPSession(p)
 const touch=(type,x,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y,id:15}]})
 await tap('mixer')
 await p.setInputFiles('#layersFile',['qa/fixture.wav','qa/mono.wav','qa/back.wav','qa/tiny.wav','qa/fixture.wav'])
 await wait('stageMap',30000)
 check('touch layout accepts six independent files',await read('stemName')==='6 条音轨'&&!(await el('stageAdd').isVisible()))
 check('a short take is audible at A by default',Number(await value('clipStart'))===20)
 await tap('clipZero')
 await setNum('clipStart',20.13)
 await tap('select2');await tap('select1')
 check('independent timing survives track selection',Number(await value('clipStart'))===20.13)
 await el('stageMap').evaluate(x=>x.scrollIntoView({block:'center'}))
 await p.waitForTimeout(300)
 const az=Number(await value('layer-az'))
 const box=await el('stageMap').boundingBox(),pin=await el('pin1').boundingBox()
 const x=pin.x+pin.width/2,y=pin.y+pin.height/2
 await touch('touchStart',x,y)
 await touch('touchMove',box.x+box.width*.81,box.y+box.height*.55)
 await touch('touchCancel')
 check('touch cancellation restores the original point',Number(await value('layer-az'))===az)
 await touch('touchStart',x,y)
 for(let i=1;i<=8;i++)await touch('touchMove',x+(box.x+box.width*.82-x)*i/8,y+i*2)
 await touch('touchEnd')
 const newAz=Number(await value('layer-az'))
 check('touch movement places the intended voice to the right',newAz>0&&await pressed('select1'))
 await tap('stageUndo')
 check('one undo rolls back one full drag',Number(await value('layer-az'))===az)
 await adjust('gain2',41)
 await el('route').selectOption('fly')
 await adjust('layer-el',50)
 await tap('stageDone')
 await p.waitForTimeout(680)
 await p.reload();await ready()
 check('all six layers restore after a reload',await read('stemName')==='6 条音轨')
 await tap('mixer')
 check('reload preserves levels, route, height and timing',await value('gain2')==='41'&&await value('route')==='fly'&&await value('layer-el')==='50')
 await tap('select1')
 check('the imported file keeps its precise start',Number(await value('clipStart'))===20.13)
 await tap('stageOutputs')
 const zip=unzipSync(new Uint8Array(await download('startExport','six.zip')))
 const layers=Object.values(zip)
 check('six channels including duplicate names export without overwrite',layers.length===6)
 const stem=layers[1]
 const first=stem.findIndex((x,i)=>i>=44&&x!==0)
 check('the selected WAV begins with exactly the aligned silence',first>=44+6240*6&&first<44+6240*6+48)
 await tap('doneResult')
 await tap('mixer');await tap('select2');await tap('removeVoice');await tap('no')
 check('cancel removal leaves all files',await read('stemName')==='6 条音轨')
 await tap('removeVoice');await tap('yes');await wait('restoreStage')
 check('removing one manual track leaves the others',await read('stemName')==='5 条音轨')
 await tap('restoreStage')
 check('undo restores removed file and gain',await read('stemName')==='6 条音轨'&&await value('gain2')==='41')
 await tap('stageReset');await tap('yes')
 check('restore single keeps the main track and range',await read('title')==='Solar Drift'&&await pressed('part')&&!(await el('stageMode').isVisible()))
 await tap('mixer')
 await p.setInputFiles('#layersFile',['qa/fixture.wav','qa/locked.ncm'])
 await p.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('音频')&&document.querySelector('#dock').hidden)
 check('a rejected file rolls back the whole add operation',!(await el('stageMode').isVisible())&&(await read('toast')).includes('音频'))
}
// An injected error never supplies audio. Successful recovery still uses the
// local model, renderer and guarded download path.
async function faults(){
 await fresh(false,()=>{
   const post=Worker.prototype.postMessage
   window.trace=[]
   window.failure='missing'
   Worker.prototype.postMessage=function(data,transfer){
     if(data.kind==='quartet'&&data.weights){
       window.trace.push(data.gpu?'gpu':'cpu')
       if(window.failure==='missing'||window.failure==='loss'&&data.gpu){
         const retry=structuredClone({weights:data.weights,pcm:data.pcm},{transfer})
         const error=window.failure==='loss'?'GPU device lost':'model component missing'
         queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:{error,retry}})))
         return
       }
     }
     if(data.checkPrint&&window.failure==='corrupt'){
        queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:{frames:1,level:.1,max:.4,over:0}})))
        return
     }
     if(data.checkPrint&&window.failure==='overshoot'){
        window.failure=''
        window.trace.push('correction')
        const frames=data.pcm[0].length
        queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:{frames,level:.1,max:.94,over:.995}})))
        return
     }
     if(data.format==='flac')window.trace.push(data.trim||1)
     return post.call(this,data,transfer)
   }
 })
 await fixture()
 await make()
 check('missing quartet falls back to a visibly labelled stereo master',!await el('stageMode').isVisible()&&(await read('modal')).includes('立体声空间处理'))
 await click('undoPrint')
 await p.evaluate(()=>{window.failure='loss';window.trace=[]})
 await make()
 const trace=await p.evaluate(()=>window.trace)
 check('simulated GPU loss falls back to a real four-track CPU inference once',trace.join(',')==='gpu,cpu,1'&&await el('stageMode').isVisible())
 await click('printPlay');await click('adjustPrint');await adjust('gain0',72);await click('stageDone')
 await click('produce')
 await p.evaluate(()=>{window.failure='corrupt';window.trace=[]})
 await click('redoPrint');await idle()
 check('failed read-back keeps the current mix and previous render',(await read('toast')).includes('长度异常')&&await read('produceTitle')==='制作结果')
 await click('mixer');check('user gain survives a bad render',await value('gain0')==='72')
 await click('stageDone');await click('produce')
 await p.evaluate(()=>{window.failure='overshoot';window.trace=[]})
 await click('redoPrint');await idle();await wait('savePrint')
 const retry=await p.evaluate(()=>window.trace)
 check('a high inter-sample peak triggers exactly one quieter render and real verification',
    retry.length===3&&retry[0]===1&&retry[1]==='correction'&&retry[2]<1&&retry[2]>.75)
 await click('adjustPrint')
 await click('isolate1');await adjust('gain1',0)
 await click('stageDone');await click('produce');await click('redoPrint')
 await idle()
 check('a silent solo cannot replace a working master',(await read('toast')).includes('可听信号')&&await read('produceTitle')==='制作结果')
}
try{
 const all=process.argv.length===2
 if(all||process.argv.includes('--desktop'))await main()
 if(all||process.argv.includes('--phone'))await phone()
 if(all||process.argv.includes('--failures'))await faults()
 check('no page errors or network dependencies',!report.errors.length)
}catch(e){
 if(p&&!p.isClosed()){
   console.log('CURRENT',await p.evaluate(()=>[document.querySelector('#title')?.textContent,document.querySelector('dialog')?.dataset.page,document.querySelector('#modal')?.innerText.slice(-420),document.querySelector('#toast')?.innerText,document.querySelector('#notice')?.innerText]))
   await p.screenshot({path:'qa/v2/failure.png'})
 }
 throw e
}finally{
 await writeFile('qa/v2/studio.json',JSON.stringify(report,null,2))
 await b.close()
}
