import {browser} from './chrome.mjs'
import {out} from '../tools/bundle.mjs'
import {pathToFileURL} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
const b=await browser(),results=[]
try{
for(const colorScheme of ['dark','light'])for(const [width,height] of [[1440,900],[390,844],[320,706]]){
 const page=await b.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:width<640,hasTouch:width<640,offline:true,colorScheme})
 await page.goto(pathToFileURL(out+'/index.html').href)
 await page.waitForFunction(()=>document.querySelector('#loading')?.hidden)
 await page.evaluate(()=>document.fonts.ready)
 await page.addScriptTag({path:'node_modules/axe-core/axe.min.js'})
 for(const id of width===390?['home','chorus','mixer','duo','export','batch','navLibrary']:width===1440?['home','chorus','mastering','mixer','duo','beatSync','editBounds','export','batch','help','navLibrary']:['home','chorus','duo','export']){
   if(id==='batch'){await page.locator('#export').click();await page.locator('#exp-batch').click()}
   else if(id!=='home')await page.locator('#'+id).click()
   if(id==='duo')await page.locator('#duoPlay:enabled').waitFor()
   await page.waitForTimeout(300)
   const issues=await page.evaluate(async()=>{
     const a=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})
     return a.violations.map(t=>({id:t.id,description:t.help,impact:t.impact,nodes:t.nodes.map(n=>({where:n.target,problem:n.failureSummary}))}))
   })
   results.push({width,height,colorScheme,id,issues})
   console.log(colorScheme,width,id,issues.map(x=>x.id+':'+x.nodes.length).join(' ')||'OK')
   if(id==='chorus')await page.locator('#undoSuggestion').click()
   else if(id!=='home'&&id!=='navLibrary')await page.locator('#dismiss').click()
 }
 await page.close()
}
}finally{
 await mkdir('qa',{recursive:true})
 await writeFile('qa/a11y.json',JSON.stringify(results,null,2));await b.close()
 if(results.some(r=>r.issues.length))process.exitCode=1
}
