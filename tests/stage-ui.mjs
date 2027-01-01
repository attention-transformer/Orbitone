import {browser} from './chrome.mjs'
import {out} from '../tools/bundle.mjs'
import {pathToFileURL} from 'node:url'
import {writeFile,mkdir} from 'node:fs/promises'
import {existsSync} from 'node:fs'
if(!existsSync('qa/fixture.wav'))await import('./fixtures.mjs')
const url=process.env.ORBITONE_URL||pathToFileURL(out+'/index.html').href
await mkdir('qa/v2',{recursive:true})
const b=await browser(),issues=[],checked=[]
try{
 for(const phone of [false,true]){
  const p=await b.newPage({viewport:phone?{width:390,height:844}:{width:1280,height:800},offline:true,isMobile:phone,hasTouch:phone})
  p.on('pageerror',e=>issues.push(e.message))
  p.setDefaultTimeout(9000)
  const click=id=>p.locator('#'+id).click()
  await p.goto(url)
  await p.locator('#play:enabled').waitFor()
  await p.evaluate(()=>document.fonts.ready)
  await p.addScriptTag({path:'node_modules/axe-core/axe.min.js'})
  const audit=async(sheet,large=true)=>{
   const sizes=phone?[[320,568,16],[390,844,16],[390,844,24],[640,360,16]]:[[760,630,16],[820,640,16],[1366,768,16],[1280,800,32]]
   for(const [width,height,font] of sizes){
     if(!large&&width!==(phone?390:1366))continue
     await p.setViewportSize({width,height})
     await p.evaluate(font=>{document.documentElement.style.fontSize=font+'px'},font)
     for(const colorScheme of ['dark','light']){
       await p.emulateMedia({colorScheme,reducedMotion:font>16?'reduce':'no-preference'})
       await p.waitForTimeout(240)
       const measure=await p.evaluate(async run=>{
         const host=document.querySelector('dialog'),sheet=host.querySelector('.dialog-content')
         const issues=[]
         const excess=el=>el.scrollWidth-el.clientWidth
         if(excess(host)>2)issues.push('sheet overflow '+excess(host))
         const h=host.getBoundingClientRect()
         for(const el of [...sheet.querySelectorAll('button,input,select,summary,label,output')]){
           const r=el.getBoundingClientRect()
           if(!r.width||!r.height)continue
           if(r.left<h.left-1||r.right>h.right+1)issues.push('edge '+(el.id||el.tagName))
           if(!el.classList.contains('strip-select')&&!el.matches('input,select')&&excess(el)>3)issues.push('clip '+el.id+' '+excess(el))
         }
         if(run){
           const a=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})
           for(const t of a.violations)for(const n of t.nodes)issues.push(t.id+' '+n.target+' '+n.failureSummary.slice(0,220))
         }
         return issues
       },(width===1366||width===390)&&font===16)
       const name=[sheet,width,height,font,colorScheme].join('-')
       checked.push(name)
       if(measure.length)issues.push([name,...measure])
     }
   }
   await p.setViewportSize(phone?{width:390,height:844}:{width:1280,height:800})
   await p.evaluate(()=>{document.documentElement.style.fontSize='16px';document.querySelector('dialog').scrollTop=0})
   console.log('checked',sheet,checked.length,issues.length)
  }
  await click('heightMode');await audit('orbit');await click('orbitOk')
  await click('mixer')
  await p.setInputFiles('#layersFile',['qa/fixture.wav','qa/mono.wav','qa/back.wav','qa/tiny.wav','qa/fixture.wav'])
  await p.locator('#stageDone').waitFor({timeout:20000})
  await p.locator('#route').selectOption('draw')
  await p.locator('#trackTone summary').click()
  await p.evaluate(()=>{const s='特别长的轨道名称 1111111'.repeat(6);document.querySelector('#selectedName').textContent=s;document.querySelector('#select1 bdi').textContent=s})
  await audit('stage')
  await click('stageDone')
  await click('produce');await p.locator('#savePrint').waitFor({timeout:100000})
  await click('printPlay')
  await audit('result')
  await p.close()
 }
}finally{
 await writeFile('qa/v2/stage-a11y.json',JSON.stringify({checked,issues},null,2))
 await b.close()
 console.log(JSON.stringify(issues.slice(0,2)))
 if(issues.length)process.exitCode=1
}
