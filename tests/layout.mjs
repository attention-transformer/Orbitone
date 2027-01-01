// Deploy gate. Evaluate actual control bounds, including clipped descendants of overflow:clip.
import {browser} from './chrome.mjs'
import {out} from '../tools/bundle.mjs'
import {pathToFileURL} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const sizes=[[320,568],[375,812],[390,844],[640,360],[768,1024],[960,540],[961,540],[1280,720],[1440,900],[1920,1080],[2560,1440]]
const b=await browser(),report=[],errors=[]
try{
 const p=await b.newPage({offline:true})
 p.on('pageerror',e=>errors.push(e.message))
 p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network request')})
 await p.goto(process.env.ORBITONE_URL||pathToFileURL(out+'/index.html').href)
 await p.waitForFunction(()=>document.querySelector('#loading').hidden)
 await p.evaluate(()=>document.fonts.ready)
 for(const [width,height] of sizes){
   await p.setViewportSize({width,height})
   for(const [colorScheme,reducedMotion,size] of [
     ['dark','no-preference',16],['light','no-preference',16],
     ['dark','reduce',16],['light','reduce',16],['light','reduce',32]
   ]){
     await p.emulateMedia({colorScheme,reducedMotion})
     await p.evaluate(size=>{
       document.documentElement.style.fontSize=size+'px'
       window.scrollTo(0,0)
       document.querySelector('#title').textContent='星海与风的声音·立体声音质测试曲'.repeat(8)
     },size)
     await p.waitForFunction(theme=>document.documentElement.dataset.theme===theme,colorScheme)
     await p.waitForTimeout(150)
     const result=await p.evaluate(({size,reducedMotion})=>{
       const q=id=>document.getElementById(id),bad=[]
       const r=id=>q(id).getBoundingClientRect()
       for(const id of ['theme','import','produce','export','original','effect','play','chorus','repeatPart','boundA','boundB','cycleValue','spatial','enhance','mastering','mixer','duo','zoomWave','editBounds','r-period','orbitMode','swingMode','crossMode','cw','ccw','lyrics']){
         const rect=r(id),el=q(id)
         // Switches extend their hit area by 4 px via ::after.
         if(el.matches('.toggle')&&rect.width+8<44)bad.push(['switch hit width',id])
         if(!rect.width||rect.left<-.8||rect.right>innerWidth+.8)bad.push([id,Math.round(rect.left),Math.round(rect.right)])
         if(el.scrollWidth>el.clientWidth+2&&id!=='r-period'&&!el.matches('.toggle'))bad.push(['clip:'+id,el.scrollWidth-el.clientWidth])
       }
       if(size===16&&r('play').bottom>innerHeight)bad.push(['play below fold',r('play').bottom])
       if(r('export').top<0||r('export').bottom>innerHeight)bad.push(['export'])
       if(document.documentElement.scrollWidth>innerWidth)bad.push(['page overflow'])
       const ms=getComputedStyle(q('play')).transitionDuration
       if(reducedMotion==='reduce'&&parseFloat(ms))bad.push(['motion',ms])
       const dialogs={}
       for(const id of ['mixer','duo','export','mastering','beatSync','headphoneTest','editBounds']){
         q(id).click()
         const el=q('dialog'),box=el.getBoundingClientRect()
         const overflow=Math.max(0,el.scrollWidth-el.clientWidth)
         if(!el.open||overflow>2||box.left<-.8||box.right>innerWidth+.8)bad.push(['sheet:'+id,overflow])
         dialogs[id]=[overflow,Math.max(0,el.scrollHeight-el.clientHeight)]
         q('dismiss').click()
       }
       return {playY:Math.round(r('play').top),speedY:Math.round(r('r-period').top),bad,dialogs}
     },{size,reducedMotion})
     report.push({width,height,colorScheme,reducedMotion,size,...result})
   }
 }
}finally{
 await mkdir('qa',{recursive:true})
 const name=b.version().split('.')[0]+'-'+(process.env.ORBITONE_BROWSER?.toLowerCase().includes('edge')?'edge':'chrome')
 await writeFile('qa/layout-'+name+'.json',JSON.stringify({browser:b.version(),report,errors},null,2))
 await b.close()
}
const failures=report.filter(x=>x.bad.length).map(x=>[x.width,x.size,x.bad])
console.log(report.length,'views',report.length*7,'sheets',failures.length,'failures')
console.log(JSON.stringify([...new Set(failures.map(x=>JSON.stringify(x)))].map(x=>JSON.parse(x))))
assert.deepEqual(errors,[])
assert.equal(failures.length,0)
