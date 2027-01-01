// Windows + PowerShell 7. Only sample the browser processes of this isolated test.
// node tests/memory.mjs [path to Orbitone index.html]
import {browser} from './chrome.mjs'
import {ready,importLong,perfinit,click,press,range,saveClip} from './workflow.mjs'
import {pathToFileURL} from 'node:url'
import {existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
if(!existsSync('qa/long.mp3'))throw Error('Run node tests/long.mjs --fixture first')
execFileSync('pwsh.exe',['-NoProfile','-NonInteractive','-Command','exit'],{windowsHide:true})
const url=pathToFileURL(process.argv[2]||'dist/Orbitone/index.html').href
const b=await browser({args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--mute-audio','--enable-precise-memory-info']})
import {spawn} from 'node:child_process'
const child=spawn('pwsh.exe',['-NoProfile','-NonInteractive','-Command',`
while(($s=[Console]::ReadLine()) -ne $null){
 if($s -eq 'end'){break}
 $privateBytes=0L
 $working=0L
 $time=0.0
 $n=0
 foreach($token in $s.Split(',')){
  try{
   $p=[System.Diagnostics.Process]::GetProcessById([int]$token)
   $privateBytes+=$p.PrivateMemorySize64
   $working+=$p.WorkingSet64
   $time+=$p.TotalProcessorTime.TotalSeconds
   $n++
   $p.Dispose()
  }catch{}
 }
 [Console]::WriteLine(([long]($privateBytes/1KB)).ToString()+','+([long]($working/1KB)).ToString()+','+([long]($time*1000)).ToString()+','+$n)
}`],{windowsHide:true,stdio:['pipe','pipe','pipe']})
import {createInterface} from 'node:readline'
const reader=createInterface({input:child.stdout});const br=await b.newBrowserCDPSession()
const measure=async()=>{const ids=(await br.send('SystemInfo.getProcessInfo')).processInfo.map(v=>v.id)
  return await new Promise(ok=>{reader.once('line',s=>ok(s.split(',').map(Number)));child.stdin.write(ids.join(',')+'\n')})}
let records=[]
let timer=null, active=true, phase='empty',reading=false
const sample=async()=>{if(reading||!active)return;reading=true;try{records.push([phase,Math.round(performance.now()),...await measure()])}catch{}finally{reading=false}}
const wait=t=>new Promise(ok=>setTimeout(ok,t))
try{
await sample()
timer=setInterval(sample,75)
const p=await b.newPage({viewport:{width:1440,height:900},offline:true,acceptDownloads:true});p.setDefaultTimeout(22000)
await wait(460)
phase='boot';await p.goto(url);await p.waitForFunction(()=>document.querySelector('#loading')?.hidden)
await perfinit(p);phase='demo';await wait(1300)
phase='import';await importLong(p)
phase='imported';await wait(900)
await click(p,'play');phase='play';await wait(1800);await click(p,'play');await range(p,'01:00','01:20')
phase='clip20';const clip20=await saveClip(p,'part','wav')
phase='after20';await wait(550);await press(p,'boundB','60.1')
phase='clip01';const clip01=await saveClip(p,'part','wav')
phase='after01';await wait(550);await press(p,'boundB','80')
phase='full';const full=await saveClip(p,'full','wav')
phase='afterFull';await wait(1300)
phase='reload';await p.reload();await ready(p)
phase='afterReload';await wait(1200)
active=false;clearInterval(timer)
const result={}
for(const key of new Set(records.map(x=>x[0]))){const section=records.filter(x=>x[0]===key)
 const get=k=>{const v=section.map(x=>x[k]/1024).sort((a,b)=>a-b);return [v[0],v[Math.floor(v.length/2)],v.at(-1)].map(x=>+x.toFixed(1))}
 result[key]={n:section.length,privateMiB:get(2),workingMiB:get(3),cpuMs:section.at(-1)[4]-section[0][4],processes:[...new Set(section.map(x=>x.at(-1)))]}}
console.log(JSON.stringify({records:records.length,result,clip20,clip01,full,version:b.version()}))
}finally{active=false;if(timer)clearInterval(timer);child.stdin.end('end\n');reader.close();await b.close()}
