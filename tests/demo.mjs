// Produce an optional headphone preview exclusively from the included Sound original.
import {browser} from './chrome.mjs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const b=await browser()
try{
 const p=await b.newPage({offline:true,acceptDownloads:true,viewport:{width:1366,height:768}})
 const bad=[]
 p.on('pageerror',e=>bad.push(e.message))
 p.on('request',r=>{if(r.url().startsWith('http'))bad.push('outside traffic')})
 await p.goto(pathToFileURL(resolve('index.html')).href)
 await p.waitForFunction(()=>document.getElementById('loading')?.hidden)
 assert.equal(await p.locator('#title').textContent(),'Solar Drift')
 assert.equal(await p.locator('#boundA').inputValue(),'00:20.00')
 assert.equal(await p.locator('#boundB').inputValue(),'00:40.00')
 const press=id=>p.locator('#'+id).click()
 await press('beatSync');await press('beats8');await press('setTempo')
 assert.equal(await p.locator('#cycleValue').inputValue(),'5.0')
 for(const fmt of ['mp3','flac']){
  await press('export');await press('fmt-'+fmt);await press('exp-part')
  const request=p.waitForEvent('download',{timeout:25000})
  await press('startExport')
  const file=await request
  await file.saveAs(resolve('dist/Orbitone-耳机试听.'+fmt))
  await press('doneResult')
  console.log('Preview:',fmt, '4 orbits over 20 seconds')
 }
 assert.equal(bad.length,0)
}finally{await b.close()}
