import * as ort from 'onnxruntime-web/webgpu'
import FFT from 'fft.js'
import {RealDFT} from './fourier'
import type {Stereo} from './model'

declare const ORT_GLUE:string
let accelerated=false
const progress=(value:number,stage:string)=>self.postMessage({value,stage:(accelerated?'GPU　':'CPU　')+stage})
const session=async(bytes:Uint8Array)=>ort.InferenceSession.create(bytes,{executionProviders:accelerated?['webgpu','wasm']:['wasm'],graphOptimizationLevel:'all',enableMemPattern:false,logSeverityLevel:3})
const hann=(n:number)=>Float32Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/n))
function stereo(n:number):Stereo{return [new Float32Array(n),new Float32Array(n)]}
type Inputs=Record<string,Uint8Array>

// Both Spleeter families use a periodic Hann and complex mixture phase.
// Four-stem graphs handle up to 1536 bins (about 16.5 kHz). Return the first
// three planes. Compute the fourth as a residual at the original sample rate.
async function separate(pcm:Stereo,weights:Inputs,four:boolean){
  const names=four?['stem-vocals','stem-drums','stem-bass','stem-other']:['vocals','accompaniment']
  const labels=four?['人声','鼓组','贝斯','其他乐器']:['人声','伴奏']
  const models:ort.InferenceSession[]=[]
  for(const [i,name] of names.entries()){
    progress(2+6*i/names.length,'加载'+labels[i]+'模型')
    models.push(await session(weights[name]))
  }
  const n=4096,hop=1024,bins=four?1536:1024,block=512,left=n-hop,len=pcm[0].length
  const count=Math.ceil(len/hop)+3
  const fft=new FFT(n),w=hann(n)
  const frame=new Float32Array(n),freq=new Float32Array(n*2),time=new Float32Array(n*2)
  const spectrum=new Float32Array(n+2)
  const out=names.slice(1).map(()=>stereo(len))
  const mag=new Float32Array(2*block*bins),reciprocal=new Float64Array(bins)
  // Keep only a single block of magnitudes. The inverse transform always
  // uses the original mix phase and a shared, normalized Wiener denominator.
  function forward(channel:Float32Array,t:number){
    const off=hop*t-left
    for(let j=0;j<n;j++)frame[j]=(channel[off+j]||0)*w[j]
    fft.realTransform(freq,frame)
  }
  let prev=0
  while(prev<count){
    const start=Math.max(0,prev-(prev===0?0:16))
    const stop=start+block>=count?count:start+block-16
    mag.fill(0)
    for(let c=0;c<2;c++){
      for(let k=0;k<block && k+start<count;k++){
        forward(pcm[c],k+start)
        const off=(c*block+k)*bins
        for(let j=0;j<bins;j++){
          const re=freq[2*j],im=freq[2*j+1]
          mag[off+j]=Math.sqrt(re*re+im*im)
        }
      }
    }
    const x=new ort.Tensor('float32',mag,[2,1,block,bins])
    const estimates:Float32Array[]=[],tensors:ort.Tensor[]=[]
    for(let id=0;id<models.length;id++){
      progress(8+87*(prev+(stop-prev)*id/names.length)/count,'分离'+labels[id])
      const tensor=(await models[id].run({x})).y
      if(tensor.size!==mag.length)throw Error('分轨模型的频带与程序不匹配。')
      tensors.push(tensor);estimates.push(tensor.data as Float32Array)
    }
    const v=estimates[0],b=estimates[1],d=estimates[2],e=estimates[3]
    for(let c=0;c<2;c++){
      for(let t=prev;t<stop;t++){
        const off=(c*block+t-start)*bins
        for(let j=0;j<bins;j++){
          const k=off+j
          const sum=v[k]*v[k]+b[k]*b[k]+(four?d[k]*d[k]+e[k]*e[k]:0)
          reciprocal[j]=1/(sum+1e-10)
        }
        forward(pcm[c],t)
        if(four)spectrum.set(freq.subarray(0,n+2))
        for(let id=0;id<out.length;id++){
          const values=estimates[id],channel=out[id][c]
          if(id)freq.set(spectrum)
          let avg=0
          for(let j=0;j<bins;j++){
            const val=values[off+j],mask=(val*val+1e-10/models.length)*reciprocal[j]
            avg+=mask;freq[2*j]*=mask;freq[2*j+1]*=mask
          }
          avg/=bins
          for(let j=2*bins;j<n+2;j++)freq[j]*=avg
          fft.completeSpectrum(freq)
          fft.inverseTransform(time,freq)
          const p=t*hop-left
          for(let j=Math.max(0,-p);j<Math.min(n,len-p);j++)channel[j+p]+=time[2*j]*w[j]*(2/3)
        }
      }
    }
    for(const tensor of tensors)tensor.dispose()
    x.dispose()
    if(stop<=prev)throw Error('分轨窗口处理失败。')
    prev=stop
  }
  for(const model of models)await model.release()
  return out
}

// Li and Luo, Apollo. Causal context is not assumed. Keep additional frames
// around each block and discard their outside edges when stitching it back.
async function restore(pcm:Stereo,weights:Inputs){
  progress(3,'加载 Apollo 修复模型')
  const model=await session(weights.apollo)
  const size=882,hop=441,bins=442,window=hann(size),length=pcm[0].length
  const dft=new RealDFT(size)
  const a=new Float64Array(size*2),b=new Float64Array(size*2)
  const out=stereo(length)
  const frames=Math.ceil(length/hop)+1
  const segment=180,overlap=32
  for(let block=0;block<frames;block+=segment){
    const first=Math.max(0,block-overlap),stop=Math.min(frames,block+segment)
    const last=Math.min(stop+overlap,frames),n=last-first
    for(let c=0;c<2;c++){
      progress(7+89*(2*block+c*(stop-block))/(2*frames),'修复'+(c?'右':'左')+'声道')
      const plane=bins*n, spec=new Float32Array(2*plane)
      for(let t=first;t<last;t++){
        const p=t*hop-hop
        a.fill(0)
        for(let j=0;j<size;j++){
          let i=Math.abs(p+j)
          if(i>=length)i=Math.max(0,2*length-i-2)
          a[j*2]=(pcm[c][i]||0)*window[j]
        }
        dft.transform(a,b)
        for(let f=0;f<bins;f++){
          const k=f*n+t-first
          spec[k]=b[f*2];spec[plane+k]=b[f*2+1]
        }
      }
      const input=new ort.Tensor('float32',spec,[1,2,bins,n])
      const result=(await model.run({spec:input})).restored
      const data=result.data as Float32Array
      for(let t=block;t<stop;t++){
        for(let f=0;f<bins;f++){
          const k=f*n+t-first
          b[f*2]=data[k];b[f*2+1]=data[plane+k]
          if(f>0&&f<bins-1){b[(size-f)*2]=b[f*2];b[(size-f)*2+1]=-b[f*2+1]}
        }
        dft.transform(b,a,true)
        const p=t*hop-hop
        for(let j=Math.max(0,-p);j<Math.min(size,length-p);j++){
          const h=window[j],k=window[(j+hop)%size]
          out[c][p+j]+=a[j*2]*h/(h*h+k*k)
        }
      }
      input.dispose();result.dispose()
    }
  }
  await model.release()
  return out
}
self.onmessage=async ({data})=>{
  try{
    ort.env.wasm.numThreads=1
    ort.env.wasm.proxy=false
    ort.env.wasm.wasmBinary=data.weights.runtime
    ort.env.wasm.wasmPaths={mjs:URL.createObjectURL(new Blob([ORT_GLUE],{type:'text/javascript'}))}
    ort.env.logLevel='error'
    if(data.gpu){
      try{
        const adapter=await (navigator as any).gpu?.requestAdapter({powerPreference:'high-performance'})
        accelerated=!!adapter && !adapter.info?.isFallbackAdapter && !adapter.isFallbackAdapter
        if(accelerated)ort.env.webgpu.powerPreference='high-performance'
      }catch{accelerated=false}
    }
    const channels=data.kind==='apollo'?[await restore(data.pcm,data.weights)]:await separate(data.pcm,data.weights,data.kind==='quartet')
    const arrays=channels.flat()
    if(!arrays.every(channel=>channel.every(Number.isFinite)))throw Error('模型输出异常，请尝试其他片段。')
    self.postMessage({audio:data.kind==='quartet'?channels:channels[0]},{transfer:arrays.map(x=>x.buffer)})
  }catch(err){
    const error=String(err).slice(0,450)
    if(accelerated){
      // A fresh worker can reuse the surviving buffers after device loss.
      // Some backends consume the model buffer. Only return intact views.
      const weights:Inputs={}
      for(const [key,bytes] of Object.entries(data.weights as Inputs))if(bytes.byteLength)weights[key]=bytes
      const pcm:Stereo|undefined=data.pcm.every((c:Float32Array)=>c.byteLength)?data.pcm:undefined
      const transfer=[...new Set([...Object.values(weights),...(pcm??[])].map(x=>x.buffer as ArrayBuffer))]
      try{self.postMessage({error,retry:{weights,pcm}},{transfer});return}catch{}
    }
    self.postMessage({error})
  }
}
