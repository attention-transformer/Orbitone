import {browser} from './chrome.mjs'
import {out} from '../tools/bundle.mjs'
import {pathToFileURL} from 'node:url'
import {writeFile,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
if(!existsSync('qa/fixture.wma'))await import('./fixtures.mjs')
const b=await browser(),rows=[],issues=[]
try{
 let ctx=await b.newContext({offline:true})
 const p=await ctx.newPage()
 p.on('pageerror',e=>issues.push(e.message))
 p.on('console',m=>{if(m.type()==='error')issues.push(m.text().slice(0,130))})
 p.on('request',r=>{if(r.url().startsWith('http'))issues.push('unexpected network request')})
 await p.goto(pathToFileURL(out+'/index.html').href)
 await p.waitForFunction(()=>document.querySelector('#loading')?.hidden)
 for(const [name,format] of [['lossy.mp3','MP3'],['fixture.aiff','AIFF'],['fixture.wma','WMA'],['fixture.m4a','M4A'],['fixture.opus','OPUS'],['fixture.wav','WAV'],['fixture.flac','FLAC'],['mono.wav','WAV'],['tiny.wav','WAV']]){
   const start=Date.now()
   await p.setInputFiles('#files','qa/'+name)
   await p.waitForFunction(([format,name])=>{
    const text=id=>document.getElementById(id)?.textContent
    return (!!document.getElementById('retryImport')&&!!document.querySelector('dialog[open]'))||(document.getElementById('loading').hidden&&text('format')===format&&text('title')===name)
   },[format, name==='lossy.mp3'?'巡回列车':name.split('.')[0]],{timeout:15000})
   const row=await p.evaluate(()=>({title:document.getElementById('title').textContent,format:document.getElementById('format').textContent,seconds:document.getElementById('wave').getAttribute('aria-valuemax'),error:document.querySelector('dialog[open]')?.innerText}))
   rows.push({name,ms:Date.now()-start,...row});console.log(name,JSON.stringify(row))
   if(row.error){issues.push(name+' decode failed');await p.locator('#dismiss').click()}
 }
 const long='星'.repeat(70)+' & 星河<svg onload=alert(2)>.wav'
 await p.setInputFiles('#files',{name:long,mimeType:'audio/wav',buffer:await readFile('qa/tiny.wav')})
 await p.waitForFunction(()=>document.getElementById('title').textContent.length>70)
 await p.setViewportSize({width:325,height:670})
 await p.locator('#navLibrary').click()
 const safe=await p.evaluate(()=>!document.querySelector('#list [onload]') && document.documentElement.scrollWidth<=innerWidth)
 if(!safe)issues.push('long name')
 await p.screenshot({path:'qa/long.png'})
 await writeFile('qa/format-support.json',JSON.stringify({rows,issues},null,2))
 assert.deepEqual(issues,[])
}finally{await b.close()}
