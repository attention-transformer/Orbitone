import {ceiling} from './dsp'
import {clamp,type AudioData,type Stereo} from './model'
import {point,rad,type Point} from './stage'
import {Emitter} from './stage-bus'
import {duoPoint,velocity,sides,type Deck,type DuoMessage,type DuoPlan,type DuoState,type InputSource,type Pair,type Side} from './duo'

// A deck counts source frames, the scene counts output frames. Never seek the
// scene or the other file when one interval wraps or a boundary is edited.
class Voice {
  emitter:Emitter
  private first=0
  private last=0
  private fade=1
  private ramp=0
  private loop=true
  private left=1
  private right=1
  private incL=0
  private incR=0
  private initial=true
  aim(p:Point,depth:number){
    this.emitter.aimAt(p,quantum)
    // Preserve measured delay and spectral cues. Pull back just the far ear
    // near the sides, where two competing songs otherwise mask each other.
    const x=Math.sin(p.az*rad)*Math.cos(p.el*rad)*depth/100
    const l=1-Math.max(0,x)+.12*Math.max(0,-x)
    const r=1-Math.max(0,-x)+.12*Math.max(0,x)
    if(this.initial){this.left=l;this.right=r;this.initial=false}
    this.incL=(l-this.left)/quantum;this.incR=(r-this.right)/quantum
  }
  frame=0
  active=true
  l=0
  r=0
  constructor(public audio:Stereo,private rate:number,i:Side){
    this.emitter=new Emitter(rate,i)
  }
  configure(t:Deck,restart:boolean){
    const n=this.audio[0].length
    const first=clamp(Math.round(t.start*this.rate),0,n-1)
    const last=clamp(Math.round(t.end*this.rate),first+1,n)
    const changed=first!==this.first||last!==this.last,finished=this.ended
    this.emitter.set(t,!t.mute,false)
    this.loop=t.loop
    this.fade=Math.min(Math.floor((last-first)/4),Math.round(this.rate*.004))
    this.first=first;this.last=last
    if(restart||finished&&(changed||this.loop))this.reset()
    else if(changed&&(this.frame<first||this.frame>=last))this.jump(first/this.rate)
  }
  reset(){
    this.jump(this.first/this.rate)
    this.active=true
  }
  jump(t:number){
    this.frame=clamp(Math.round(t*this.rate),this.first,this.last-1)
    this.emitter.reset();this.initial=true
    this.ramp=this.fade
  }
  resume(){
    if(this.frame>=this.last)this.reset()
    else if(!this.active)this.jump(this.frame/this.rate)
    this.active=true
  }
  get ended(){return this.frame>=this.last}
  sample(smooth:number){
    if(!this.active){this.l=this.r=0;return}
    const i=this.frame++,a=this.audio,e=this.emitter
    const n=Math.min(this.last-1-i,i-this.first,this.fade-this.ramp)
    if(this.ramp)this.ramp--
    const edge=n<this.fade?Math.sin(Math.PI*.5*n/this.fade):1
    e.sample(a[0][i]*edge,a[1][i]*edge,smooth,.07,true,1)
    this.l=e.l*(this.left+=this.incL);this.r=e.r*(this.right+=this.incR)
    if(this.frame>=this.last){
      if(this.loop)this.frame=this.first
      else this.active=false
    }
  }
}

const quantum=64
const wrap=(x:number)=>x-Math.floor(x)
export class DuoMixer {
  private voices:Pair<Voice>
  private smooth:number
  private count=0
  private frames=0
  private phase:Pair<number>=[0,0]
  private delta:Pair<number>=[0,0]
  private target=point()
  playing=false
  constructor(private rate:number,sources:Pair<Stereo>,private settings:DuoPlan){
    this.voices=[new Voice(sources[0],rate,0),new Voice(sources[1],rate,1)]
    this.smooth=1-Math.exp(-1/(rate*.008))
    this.configure(settings,true)
  }
  private configure(s:DuoPlan,init=false,replace?:Side){
    if(this.settings.mode!==s.mode)this.phase=[0,0]
    this.settings=s
    for(const i of sides){
      this.delta[i]=velocity(s,i)/this.rate
      this.voices[i].configure(s.tracks[i],init||i===replace)
    }
    this.count=0
  }
  command(msg:DuoMessage,source?:Stereo){
    switch(msg.action){
      case 'replace':
        this.voices[msg.side].audio=source!
        this.configure(msg.plan,false,msg.side)
        break
      case 'set':this.configure(msg.plan);break
      case 'home':
        this.frames=0;this.count=0;this.phase=[0,0]
        for(const v of this.voices)v.reset()
        break
      case 'jump':{
        const v=this.voices[msg.side],ended=v.ended
        v.jump(msg.time)
        if(ended)v.active=true
        this.count=0
        break
      }
      case 'play':
        if(!this.voices.some(v=>v.active)){
          if(this.voices.every(v=>v.ended))this.command({action:'home'})
          else for(const v of this.voices)if(!v.ended)v.resume()
        }
        this.playing=true;this.count=0
        break
      case 'pause':this.playing=false;break
      case 'toggle':{
        const v=this.voices[msg.side]
        if(!this.playing){
          if(this.voices.every(item=>item.ended))this.command({action:'home'})
          this.voices[msg.side?0:1].active=false
          this.playing=true;v.resume()
        }else if(v.active){
          v.active=false
          this.playing=this.voices.some(item=>item.active)
        }else v.resume()
        this.count=0
        break
      }
    }
  }
  state():DuoState{
    const [a,b]=this.voices
    return {playing:this.playing,elapsed:this.frames/this.rate,
      positions:[a.frame/this.rate,b.frame/this.rate],active:[a.active,b.active],turns:[...this.phase]}
  }
  process(l:Float32Array,r:Float32Array,n=l.length){
    const a=this.voices[0],b=this.voices[1]
    for(let i=0;i<n;i++){
      if(!this.playing){l.fill(0,i,n);r.fill(0,i,n);return}
      if(!this.count){
        this.count=quantum
        // Interpolate the HRTF over the next quantum, including at a mode switch.
        a.aim(duoPoint(this.settings,0,this.phase[0],this.target),this.settings.separation)
        b.aim(duoPoint(this.settings,1,this.phase[1],this.target),this.settings.separation)
      }
      this.count--
      a.sample(this.smooth);b.sample(this.smooth)
      l[i]=ceiling(.67*(a.l+b.l));r[i]=ceiling(.67*(a.r+b.r))
      this.frames++
      this.phase[0]=wrap(this.phase[0]+this.delta[0])
      this.phase[1]=wrap(this.phase[1]+this.delta[1])
      if(!a.active&&!b.active)this.playing=false
    }
  }
}

// The existing worklet already owns the primary and optional secondary PCM.
// Importing a new file transfers only that file. The same protocol also works
// in browsers which need the ScriptProcessor fallback.
export function routeDuo(current:DuoMixer|undefined,owner:AudioData,msg:DuoMessage){
  const source=(x:InputSource)=>x==='main'?owner.main:x==='aux'?owner.aux!:x
  if(msg.action==='exit')return
  if(msg.action==='load')return new DuoMixer(owner.rate,[source(msg.sources[0]),source(msg.sources[1])],msg.plan)
  current?.command(msg,msg.action==='replace'?source(msg.source):undefined)
  return current
}
