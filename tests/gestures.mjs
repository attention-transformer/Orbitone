// Real Chromium touch input, not scripted changes to the final values.
import {browser} from './chrome.mjs'
import {out} from '../tools/bundle.mjs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const b=await browser(),errors=[]
const page=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,offline:true,colorScheme:'dark'})
const c=await page.context().newCDPSession(page)
page.on('pageerror',e=>errors.push(e.message))
page.setDefaultTimeout(8000)
const $=id=>page.locator('#'+id),tap=id=>$(id).tap(),val=id=>$(id).inputValue()
const ready=()=>page.waitForFunction(()=>document.querySelector('#loading').hidden)
const fill=async(id,n)=>{await $(id).fill(n);await $(id).press('Enter')}
const touch=(type,x,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y,id:8}]})
const home=async()=>{await page.evaluate(()=>window.scrollTo(0,0));await page.waitForTimeout(110)}
const check=(test,v)=>{assert.ok(v,test);console.log('PASS',test)}
const light=()=>page.evaluate(()=>document.documentElement.dataset.theme)
const read=()=>page.evaluate(()=>{
  const a=document.querySelector('.beacon'),r=a.getBoundingClientRect()
  return [r.x,r.y,Number(document.getElementById('wave').getAttribute('aria-valuenow')),a.getAnimations()[0]?.playState]
})
try{
 await page.goto(process.env.ORBITONE_URL||pathToFileURL(out+'/index.html').href)
 await ready()
 await fill('boundB','20.10')
 for(const id of ['aGrip','bGrip']){
   await home()
   const r=await $(id).boundingBox(),x=r.x+r.width*.5,y=r.y+r.height*.5
   const hit=await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.closest('button')?.id,[x,y])
   check('independent 100 ms target '+id,hit===id)
   await touch('touchStart',x,y)
   await touch('touchMove',x+(id==='aGrip'?-16:16),y)
   await touch('touchEnd')
   await page.waitForTimeout(120)
   check('native drag changes '+id,(await val(id==='aGrip'?'boundA':'boundB'))!==(id==='aGrip'?'00:20.00':'00:20.10'))
   if(id==='aGrip')await fill('boundA','20')
 }
 await fill('boundB','40')
 await home()
 await tap('play')
 await page.waitForFunction(()=>document.querySelector('#play').getAttribute('aria-label').includes('暂停'))
 // A resumed audio context may acknowledge play before the first worklet block.
 // Wait for actual audio, then require BOTH clocks to advance in the same window.
 await page.waitForFunction(()=>Number(document.querySelector('#wave').getAttribute('aria-valuenow'))>20)
 const l=await read()
 await page.waitForTimeout(270)
 const r=await read()
 check('moving beacon and advancing audio',r[3]==='running'&&r[2]>l[2]&&Math.abs(l[0]-r[0])>1)
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.waitForTimeout(170)
 const still=await read()
 await page.waitForTimeout(310)
 const next=await read()
 check('reduced motion freezes the light without pausing audio',next[2]>still[2]&&next[3]==='paused'&&still[0]===next[0]&&still[1]===next[1])
 await page.emulateMedia({colorScheme:'light',reducedMotion:'no-preference'})
 await page.waitForFunction(()=>document.documentElement.dataset.theme==='light')
 await tap('theme')
 const position=await read()
 check('appearance changes preserve playback',await light()==='dark'&&position[2]>next[2])
 await tap('navLibrary')
 check('library suspends the hidden visualizer',(await read())[3]==='paused')
 await tap('libClose')
 await page.waitForFunction(()=>document.querySelector('.beacon').getAnimations()[0]?.playState==='running')
 await tap('play')
 const slider=await $('r-period').boundingBox(),y=slider.y+slider.height*.5
 await touch('touchStart',slider.x+slider.width*.25,y)
 for(let i=1;i<=15;i++)await touch('touchMove',slider.x+slider.width*(.25+i*.03),y)
 await touch('touchEnd')
 const speed=await val('cycleValue')
 check('speed drag applied',+speed>18)
 await page.waitForTimeout(550)
 await page.reload();await ready()
 check('manual appearance and speed survive reload',await light()==='dark'&&await val('cycleValue')===speed)
 await $('cycleValue').focus();await page.keyboard.press('ArrowUp')
 const draft=await val('cycleValue')
 await page.setViewportSize({width:820,height:500})
 await page.waitForTimeout(210)
 assert.equal(await page.evaluate(()=>document.activeElement.id),'cycleValue')
 assert.equal(await val('cycleValue'),draft)
 await page.keyboard.press('Escape')
 check('resize preserves focus and Escape cancels the draft',await val('cycleValue')===speed)
 await page.evaluate(()=>{
   for(let i=0;i<15;i++){
     document.getElementById('export').click()
     document.getElementById('dismiss').click()
   }
   document.getElementById('mastering').click()
 })
 await page.waitForTimeout(270)
 check('immediate modal re-entry keeps the last destination',await $('restoreAI').isVisible()&&await page.evaluate(()=>document.querySelectorAll('#dialogTitle').length===1))
 await tap('dismiss');await page.waitForTimeout(260)
 check('closed panels released',await page.evaluate(()=>!document.querySelector('dialog[open]')&&document.getElementById('modal').childElementCount===0))
 await page.setViewportSize({width:320,height:716})
 const lrc=Array.from({length:5000},(_,i)=>{
   const stamp=String(Math.floor(i/60)).padStart(2,'0')+':'+String(i%60).padStart(2,'0')
   return '['+stamp+'.00] QA '+i+' '+(i%6?'短行':'测试换行时相邻内容改变高度，键盘直接定位的目标仍应留在画面中。'.repeat(3))
 }).join('\n')
 await $('lrcFile').setInputFiles({name:'Solar Drift.lrc',mimeType:'text/plain',buffer:Buffer.from(lrc)})
 await page.waitForFunction(()=>document.getElementById('lyricLine').textContent.includes('QA '))
 await tap('lyrics');await page.waitForTimeout(245)
 await page.locator('#lyricList button').first().focus()
 for(const key of ['End','PageUp','PageDown','Home','End']){
   await page.keyboard.press(key)
   await page.waitForTimeout(100)
   const at=await page.evaluate(()=>{
     const node=document.activeElement,r=node.getBoundingClientRect()
     const box=document.getElementById('lyricList').getBoundingClientRect()
     return {id:node.id,visible:r.bottom>box.top+2&&r.top<box.bottom-2}
   })
   assert.ok(at.id.startsWith('lyr-')&&at.visible,key+' target must stay visible')
   if(key==='End')assert.equal(at.id,'lyr-4999')
   if(key==='Home')assert.equal(at.id,'lyr-0')
 }
 check('5000 mixed-height lyrics keep the keyboard target visible',true)
 assert.deepEqual(errors,[])
}finally{await b.close()}
