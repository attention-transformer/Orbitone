import {routeDuo,type DuoMixer} from './duo-dsp'
import {Mixer} from './dsp'
declare class AudioWorkletProcessor { readonly port:MessagePort }
declare function registerProcessor(name:string,processor:typeof AudioWorkletProcessor):void
class OrbitProcessor extends AudioWorkletProcessor {
  mixer: Mixer | undefined
  pair?:DuoMixer
  revision=0
  frames=0
  session=0
  sequence=0
  constructor(){
    super()
    this.port.onmessage=({data:m})=>{
      if(m.type==='load'){
        this.pair=undefined
        this.mixer=new Mixer(m.music,m.settings,m.stats)
        this.session=m.session
        this.mixer.seek(m.position)
        if(m.play)this.mixer.start()
      }
      if(!this.mixer || this.session!==m.session)return
      if(m.type==='duo'){
        this.pair=routeDuo(this.pair,this.mixer.data,m.message)
        this.revision=m.revision
        if(this.pair)this.notify()
        return
      }
      if(m.sequence!==undefined)this.sequence=m.sequence
      if(m.type==='seek')this.mixer.seek(m.position,true)
      if(m.type==='set')this.mixer.set(m.settings,m.stats)
      if(m.type==='play')this.mixer.start()
      if(m.type==='pause')this.mixer.pause()
      if(m.type==='unload'){this.mixer=this.pair=undefined;return}
      this.notify()
    }
    this.port.postMessage({type:'ready'})
  }
  notify(){
    this.frames=0
    if(this.pair)this.port.postMessage({duo:this.pair.state(),session:this.session,revision:this.revision})
    else if(this.mixer)this.port.postMessage({...this.mixer.state(),session:this.session,sequence:this.sequence})
  }
  process(_:Float32Array[][],outputs:Float32Array[][]){
    const out=outputs[0]
    const active=this.pair??this.mixer
    if(active?.playing && out?.length===2){
      active.process(out[0],out[1])
      this.frames+=out[0].length
      if(this.frames>=1400 || !active.playing)this.notify()
    }
    return true
  }
}
registerProcessor('orbitone',OrbitProcessor)
