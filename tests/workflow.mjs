// Drive the same editor and read each download to completion for timed runs.
export const ready=async(p,t='长音频回归测试')=>p.waitForFunction(t=>document.querySelector('#loading')?.hidden&&document.querySelector('#title').textContent.toLowerCase().includes(t),t)
export const importLong=async(p)=>{await p.setInputFiles('#files','qa/long.mp3');await ready(p)}

export const perfinit=async p=>p.evaluate(()=>{
 const series=window.runProfile={longs:[],changes:[],frames:[],events:[]}
 let start=performance.now(),last=null
 new PerformanceObserver(list=>{for(const t of list.getEntries())series.longs.push([+(t.startTime-start).toFixed(0),t.duration])}).observe({type:'longtask',buffered:false})
 window.marker=()=>performance.now()-start
 window.swatch=(key)=>series.events.push([key,+(performance.now()-start).toFixed(1)])
 new MutationObserver(()=>{const x=document.getElementById('dockText')?.textContent;const y=document.getElementById('jobState')?.textContent
 if(y!==series.changes.at(-1)?.[1])series.changes.push([+window.marker().toFixed(0),y,x])}).observe(document.getElementById('modal'),{subtree:true,childList:true,characterData:true})
 requestAnimationFrame(function f(t){if(last&&t-last>25)series.frames.push([+(t-start).toFixed(0),+(t-last).toFixed(1)]);last=t;requestAnimationFrame(f)})
})
export const mark=async(p,k)=>p.evaluate(k=>window.swatch(k),k)
export const start=async p=>p.evaluate(()=>window.marker())
export const click=async(p,id)=>p.locator('#'+id).evaluate(x=>x.click())
export const press=async(p,k,v)=>{await p.locator('#'+k).fill(String(v));await p.locator('#'+k).press('Enter')}
export const range=async(p,a,b)=>{await click(p,'part');await press(p,'boundB',b);await press(p,'boundA',a)}
export const saveClip=async(p,what,fmt)=>{
 await click(p,'export');await click(p,'exp-'+what);await click(p,'fmt-'+fmt)
 const t=await start(p);const dlP=p.waitForEvent('download',{timeout:90000})
 await click(p,'startExport')
 const dl=await dlP;let bytes=0
 const stream=await dl.createReadStream()
 for await(const c of stream)bytes+=c.length
 const ms=+((await start(p))-t).toFixed(1)
 await click(p,'doneResult');return {what,fmt,ms,bytes}
}
