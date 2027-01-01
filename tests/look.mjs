import {browser} from './chrome.mjs'
import {mkdir} from 'node:fs/promises'
import {out} from '../tools/bundle.mjs'
import {pathToFileURL} from 'node:url'
await mkdir('qa',{recursive:true})
const b=await browser()
try{
const args=process.argv.slice(2)
for(const entry of args.length?args:['1440x900','390x844']){
 const [size,...steps]=entry.split('-')
 const [width,height]=size.split('x').map(Number)
 const p=await b.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:width<640,hasTouch:width<640})
 p.on('pageerror',e=>console.error(e.stack?.slice(0,350)))
 p.on('console',e=>{if(e.type()!=='log')console.log(e.type(),e.text().slice(0,230))})
 await p.goto(pathToFileURL(out+'/index.html').href)
 await p.waitForFunction(()=>document.querySelector('#loading')?.hidden,{},{timeout:7000}).catch(()=>console.log('not ready'))
 await p.evaluate(()=>document.fonts.ready)
 await p.waitForTimeout(360)
 for(const step of steps){
   if(step==='bottom'){await p.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));continue}
   await p.locator('#'+step).click({timeout:2500});await p.waitForTimeout(200)
 }
 console.log(entry,await p.evaluate(()=>JSON.stringify({h:document.documentElement.scrollHeight,w:document.documentElement.scrollWidth,rects:['orbit','inspector','timeline','play'].map(k=>{let r=document.getElementById(k)?.getBoundingClientRect();return r?[k,r.x,r.y,r.width,r.height].map(x=>Number.isFinite(x)?Math.round(x):x):'none'})})))
 await p.screenshot({path:'qa/'+entry+'.png',fullPage:width<961&&!steps.length})
 await p.close()
}
}finally{await b.close()}
