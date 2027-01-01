import type {AudioData,Mix} from './model'
import {Sphere} from './spatial'
import {locate,point,trackAudible,offsets,drySum,mixedStage,type ObjectMix,type StageAudio,type StageMix} from './stage'

// In normal playback f indexes the master PCM. During export the feeder has
// already padded each independent channel to exactly one window, from zero.
export function stemSample(st:StageAudio,i:number,c:number,f:number,main:number){
  const parts=st.parts
  if(st.source==='quartet'){
    const t=f-st.from
    if(i<3)return parts[i][c][t]||0
    if(i===3)return main-((parts[0][c][t]||0)+(parts[1][c][t]||0)+(parts[2][c][t]||0))
  }
  if(st.source==='duet'&&i<2){
    const v=parts[0][c][f]||0
    return i===0?v:main-v
  }
  return i===0?main:parts[i-1][c][f]||0
}

export class Emitter {
  private ear:Sphere
  private position=point()
  private low=0
  private air=0
  private echo=0
  private lag=new Float32Array(2048)
  private index=0
  private wallL:number
  private wallR:number
  private gain=1
  private gainTarget=1
  private width=1
  private widthTarget=1
  room=0
  private send=0
  private range=1
  private hf=1
  private rInc=0
  private hInc=0
  private wL=0
  private wR=0
  private anchor=1
  private anchorGain=1
  private enabled=false
  private lowpass:number
  private bassPole:number;private airPole:number
  private bassL=0;private bassR=0;private trebleL=0;private trebleR=0
  private lowGain=0;private lowTarget=0;private highGain=0;private highTarget=0
  private midGain=0;private midTarget=0
  private colored=false
  dryL=0;dryR=0
  l=0;r=0
  constructor(sr:number,id:number){
    this.ear=new Sphere(sr)
    this.bassPole=1-Math.exp(-2*Math.PI*190/sr)
    this.airPole=1-Math.exp(-2*Math.PI*4000/sr)
    this.lowpass=1-Math.exp(-2*Math.PI*105/sr)
    // Sparse, asymmetric first reflections. Each isolated track keeps
    // its own delay history; the diffuse late field belongs to the master.
    this.wallL=Math.round(sr*(.009+id*.00117))
    this.wallR=Math.round(sr*(.0158-id*.00091))
  }
  reset(){
    this.ear.reset();this.low=this.air=this.echo=this.l=this.r=0
    this.bassL=this.bassR=this.trebleL=this.trebleR=0
    this.lag.fill(0);this.index=0;this.enabled=false
  }
  set(p:ObjectMix,active:boolean,anchor:boolean){
    this.midTarget=10**(p.mid/20)-1
    this.lowTarget=10**(p.low/20)-1-this.midTarget
    this.highTarget=10**(p.high/20)-1-this.midTarget
    this.colored=!!(this.midTarget||this.lowTarget||this.highTarget)
    this.gainTarget=active?p.gain/100:0
    this.widthTarget=p.width/100;this.send=p.send/100
    this.anchorGain=anchor?1:0
  }
  aim(p:ObjectMix,s:Mix,time:number,steps:number){
    const pos=locate(p,s,time,this.position)
    // A mild distance law keeps distant performers audible and the near
    // field under control. High-frequency rolloff grows with distance.
    pos.dist=Math.max(.5,Math.min(4,pos.dist*s.distance/1.4))
    this.aimAt(pos,steps)
  }
  aimAt(pos:typeof this.position,steps:number){
    this.ear.aim(pos,steps)
    const gain=1.04*Math.sqrt(2.8/(1.4+pos.dist))
    const hf=1-.112*Math.max(0,pos.dist-.9)
    const right=Math.sin(pos.az*Math.PI/180)*Math.cos(pos.el*Math.PI/180)
    this.wL=.68+.25*right;this.wR=.68-.25*right
    if(!this.enabled){this.range=gain;this.hf=hf}
    this.rInc=(gain-this.range)/steps;this.hInc=(hf-this.hf)/steps
  }
  sample(a:number,b:number,c:number,room:number,spatial:boolean,amount:number){
    if(!this.enabled)c=1
    this.gain+=(this.gainTarget-this.gain)*c
    this.width+=(this.widthTarget-this.width)*c
    this.anchor+=(this.anchorGain-this.anchor)*c
    this.room+=(this.send-this.room)*c
    this.enabled=true
    // Complementary shelves have an exact identity path at zero. Smooth
    // amplitudes instead of interpolating recursive filter coefficients.
    if(this.colored||Math.abs(this.lowGain)+Math.abs(this.midGain)+Math.abs(this.highGain)>1e-8){
      this.lowGain+=(this.lowTarget-this.lowGain)*c
      this.highGain+=(this.highTarget-this.highGain)*c
      this.midGain+=(this.midTarget-this.midGain)*c
      this.bassL+=this.bassPole*(a-this.bassL);this.bassR+=this.bassPole*(b-this.bassR)
      this.trebleL+=this.airPole*(a-this.trebleL);this.trebleR+=this.airPole*(b-this.trebleR)
      a+=amount*(this.midGain*a+this.lowGain*this.bassL+this.highGain*(a-this.trebleL))
      b+=amount*(this.midGain*b+this.lowGain*this.bassR+this.highGain*(b-this.trebleR))
    }
    this.dryL=a*this.gain;this.dryR=b*this.gain
    if(!spatial)return
    const mid=(a+b)*.5,side=(a-b)*.5
    this.low+=this.lowpass*(mid-this.low)
    const fixed=this.low*this.anchor
    const high=mid-fixed
    this.range+=this.rInc;this.hf+=this.hInc
    this.air+=this.hf*(high-this.air)
    this.ear.sample(this.air)
    const ptr=this.index=(this.index+1)&2047
    this.echo+=.55*(this.air-this.echo)
    this.lag[ptr]=this.echo
    const early=room*this.room*1.1
    // Keep diffuse stereo components. Opposite-polarity stereo must not
    // disappear when the mid channel cancels.
    const width=this.width*side
    this.l=(fixed+this.ear.l*this.range+width+early*this.wL*this.lag[(ptr-this.wallL)&2047])*this.gain
    this.r=(fixed+this.ear.r*this.range-width+early*this.wR*this.lag[(ptr-this.wallR)&2047])*this.gain
  }
}

export class StageBus {
  private voices:Emitter[]
  private clean=true
  colored=false
  private shift:number[]=[]
  private ramp=new Int32Array(6)
  private old=new Int32Array(6)
  private fade=1
  private timing?:StageAudio
  private rate:number
  dryL=0;dryR=0;wetL=0;wetR=0
  firstL=0;firstR=0
  sendL=0;sendR=0
  constructor(data:AudioData,mix:StageMix){
    this.rate=data.rate
    // Offline windows have already been shifted and padded by the feeder.
    this.timing=data.offset===undefined?data.stage:undefined
    this.fade=Math.max(1,Math.round(data.rate*.009))
    this.voices=mix.tracks.map((_,i)=>new Emitter(data.rate,i))
    this.set(mix)
  }
  set(mix:StageMix){
    if(this.timing){
      const next=offsets(this.timing,mix,this.rate)
      for(let i=0;i<this.shift.length;i++)if(this.shift[i]!==next[i]){
        this.ramp[i]=this.fade;this.old[i]=this.shift[i]
      }
      this.shift=next
    }else this.shift.fill(0)
    this.clean=!mixedStage(mix)
    this.colored=mix.tracks.some(t=>!!(t.low||t.mid||t.high))
    this.voices.forEach((v,i)=>v.set(mix.tracks[i],trackAudible(mix,i),mix.anchor))
  }
  reset(){this.ramp.fill(0);for(const v of this.voices)v.reset()}
  aim(s:Mix,time:number,frames:number){
    const t=s.stage!.tracks
    for(let i=0;i<this.voices.length;i++)this.voices[i].aim(t[i],s,time,frames)
  }
  process(data:StageAudio,f:number,a:number,b:number,c:number,room:number,render:boolean,amount=1,depth=1){
    let dl=0,dr=0,wl=0,wr=0,fl=0,fr=0
    for(let i=0;i<this.voices.length;i++){
      const v=this.voices[i]
      const at=f-(this.shift[i]||0)
      let l=stemSample(data,i,0,at,a),r=stemSample(data,i,1,at,b)
      if(this.ramp[i]>0){
        const wt=this.ramp[i]--/this.fade,prev=f-this.old[i]
        l+=(stemSample(data,i,0,prev,a)-l)*wt
        r+=(stemSample(data,i,1,prev,b)-r)*wt
      }
      v.sample(l,r,c,room,render,amount)
      dl+=v.dryL;dr+=v.dryR
      wl+=v.l;wr+=v.r
      // One late room, independent post-fader sends. A dry solo should not
      // feed the room when its mix control is at zero.
      if(render){
        fl+=(v.dryL+(v.l-v.dryL)*depth)*v.room
        fr+=(v.dryR+(v.r-v.dryR)*depth)*v.room
      }
    }
    const exact=this.clean&&(!amount||!this.colored)&&drySum(data)
      &&Math.max(Math.abs(dl-a),Math.abs(dr-b))<1e-6
    this.firstL=this.voices[0].dryL;this.firstR=this.voices[0].dryR
    this.dryL=exact?a:dl;this.dryR=exact?b:dr
    this.wetL=wl;this.wetR=wr;this.sendL=fl;this.sendR=fr
  }
}
