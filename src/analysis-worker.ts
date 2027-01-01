import {integrated} from './meter'
import {overLimit} from './peaks'
import {analyze} from './analysis'
import {copyStereo,type Stereo} from './model'

// The decoded channels make one round trip. The worker prepares the single
// additional copy needed by the worklet, away from the interaction thread.
self.onmessage=e=>{
  const {pcm,rate,forPlayback,worklet}=e.data as {pcm:Stereo;rate:number;forPlayback:boolean;worklet:boolean}
  if(e.data.checkPrint){
    let max=0,total=0
    for(const ch of pcm)for(const value of ch){max=Math.max(max,Math.abs(value));total+=value*value}
    self.postMessage({frames:pcm[0].length,max,level:Math.sqrt(total/(2*pcm[0].length)),over:overLimit(pcm),lufs:integrated(pcm,rate)})
    return
  }
  const analysis=analyze(pcm,rate,forPlayback)
  const ready=worklet?copyStereo(pcm):undefined
  const transfer=[...new Set([...pcm,...(ready??[]),analysis.peaks].map(c=>c.buffer as ArrayBuffer))]
  self.postMessage({analysis,main:pcm,ready},{transfer})
}
