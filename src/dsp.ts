// Shared by the real-time AudioWorklet and the offline encoder. No DOM access.
import {StageBus} from './stage-bus'
import {Sphere} from './spatial'
import {point,rad} from './stage'
import {ListenerMatch} from './monitor'
import bank from '../assets/hrtf.json'
import {angleAt, automation, clamp, type AudioData, type Mix, type Stats, type Moment} from './model'

const kernels = (rate:number) => rate===44100 ? bank[44100] : bank[48000]
const TAPS = 64
const TURN = 2*Math.PI
const db = (n:number)=>Math.pow(10,n/20)
const crossfade = (a:number,b:number,x:number) => a+(b-a)*x

// Magnitude cues from Bill Gardner & Keith Martin, MIT Media Lab KEMAR (1994).
// Minimum phase kernels + continuously variable interaural delay avoid comb
// filtering as the source moves between measured azimuths.
class Binaural {
  private table:number[][]
  private left=new Float32Array(TAPS)
  private right=new Float32Array(TAPS)
  private dl=new Float32Array(TAPS)
  private dr=new Float32Array(TAPS)
  private line=new Float32Array(256)
  private offset=0
  private delay=0
  private inc=0
  private newSource=true
  l=0
  r=0
  constructor(private sr:number){ this.table=kernels(sr) }
  reset(){this.line.fill(0);this.newSource=true;this.offset=0}
  aim(angle:number,frames:number,depth:number) {
    const p = ((angle/TURN%1+1)%1)*72, i=Math.floor(p)%72, frac=p-Math.floor(p)
    const a=this.table[i],b=this.table[(i+1)%72]
    const c=this.table[(72-i)%72],d=this.table[(71-i+72)%72]
    const span = Math.sin(angle)
    // Woodworth spherical-head approximation, mirrored in the rear hemisphere.
    const delay=(Math.asin(span)+span)*this.sr*.000255 * (1+(.9-depth)*.045)
    if (this.newSource)this.delay=delay
    this.inc=(delay-this.delay)/frames
    for (let k=0;k<TAPS;k++){
      const l=crossfade(a[k],b[k],frac), r=crossfade(c[k],d[k],frac)
      if(this.newSource){this.left[k]=l;this.right[k]=r}
      this.dl[k]=(l-this.left[k])/frames; this.dr[k]=(r-this.right[k])/frames
    }
    this.newSource=false
  }
  sample(x:number){
    const ptr=this.offset=(this.offset+1)&255
    const line=this.line
    line[ptr]=x
    this.delay+=this.inc
    const delay=Math.abs(this.delay),integer=delay|0,frac=delay-integer
    let left=0,right=0
    if(this.delay>0){
      for(let i=0;i<TAPS;i++){
        const j=ptr-i-integer
        left+=crossfade(line[j&255],line[(j-1)&255],frac)*(this.left[i]+=this.dl[i])
        right+=line[(ptr-i)&255]*(this.right[i]+=this.dr[i])
      }
    }else{
      for(let i=0;i<TAPS;i++){
        const j=ptr-i-integer
        right+=crossfade(line[j&255],line[(j-1)&255],frac)*(this.right[i]+=this.dr[i])
        left+=line[(ptr-i)&255]*(this.left[i]+=this.dl[i])
      }
    }
    this.l=left;this.r=right
  }
}

// Four damped, mutually coupled delays. The orthogonal feedback matrix
// keeps the decay bounded, including under sustained bass and fast edits.
class Room {
  private lines: Float32Array[]
  private indices=new Uint32Array(4)
  private feedback=new Float32Array(4)
  l=0; r=0
  constructor(sr:number){
    this.lines=[.0297,.0371,.0411,.0539].map(time=>new Float32Array(Math.floor(sr*time)|1))
  }
  reset(){this.indices.fill(0);this.feedback.fill(0);for(const x of this.lines)x.fill(0)}
  sample(l:number,r:number,decay:number){
    const d=this.lines, i=this.indices, f=this.feedback
    for(let k=0;k<4;k++){
      const p=i[k]
      f[k]+=.53*(d[k][p]-f[k])
      d[k][p]=(k===0?l:k===1?r:k===2?-r:l)*.42
      i[k]=(p+1===d[k].length)?0:p+1
    }
    const a=f[0]+f[1], b=f[0]-f[1], c=f[2]+f[3], e=f[2]-f[3]
    const gain=decay*.5
    d[0][i[0]?i[0]-1:d[0].length-1]+=(a+c)*gain
    d[1][i[1]?i[1]-1:d[1].length-1]+=(b+e)*gain
    d[2][i[2]?i[2]-1:d[2].length-1]+=(a-c)*gain
    d[3][i[3]?i[3]-1:d[3].length-1]+=(b-e)*gain
    this.l=(f[0]+f[2]+.42*f[1])*.83
    this.r=(f[1]+f[3]-.42*f[2])*.83
  }
}

// Link the stereo dynamics detector and use modest level-dependent gain.
// Source spectrum sets the automatic profile. A saturated master receives
// less extra gain, and a narrow-band source gets no aggressive treble boost.
export function autoProfile(st:Stats,s:Mix){
  const low = clamp(1.8-(st.bass-.20)*7,-1.8,2.4)
  const top = st.bandwidth<8500 ? .35 : clamp(1.9-st.air*14,-.9,2)
  const mid = clamp(1.55-st.presence*4.6,.15,1.65)
  const profile = s.tone==='vocal'?[-.65,2.5,1.1]:s.tone==='warm'?[2.3,.3,-.8]:
    s.tone==='clear'?[.2,1.6,2.2]:[low,mid,top]
  const intensity=s.toneAmount/100
  const [a,b,c]=profile
  return [
    db((a*intensity+s.bass))-1,db((b*intensity+s.presence))-1,db((c*intensity+s.air))-1,
    db(clamp(-16-20*Math.log10(Math.max(.001,st.rms)),-.55,2.4)*intensity),
    s.width/100
  ]
}
class Master {
  private bass=0; private low=0; private high=0; private treble=0
  private bassC:number; private lowC:number;private highC:number;private airC:number
  constructor(sr:number){
    const c=(f:number)=>1-Math.exp(-TURN*f/sr)
    this.bassC=c(145);this.lowC=c(940);this.highC=c(4800);this.airC=c(8500)
  }
  reset(){ this.bass=this.low=this.high=this.treble=0 }
  filter(x:number,p:Float32Array){
    this.bass+=this.bassC*(x-this.bass);this.low+=this.lowC*(x-this.low)
    this.high+=this.highC*(x-this.high);this.treble+=this.airC*(x-this.treble)
    return (x+this.bass*p[0]+(this.high-this.low)*p[1]+(x-this.treble)*p[2])*p[3]
  }
}

export function ceiling(x:number){
  if(x<=.85 && x>=-.85)return x
  const sign=x<0?-1:1
  return sign*(.85+.125*Math.tanh((Math.abs(x)-.85)*8))
}
const flat=0,sphere=1,stage=2,swing=3,cross=4,fixed=5
function route(s:Mix,available:boolean){
  if(s.mode==='stage'&&available)return stage
  if(s.mode==='swing')return swing
  if(s.mode==='fixed')return fixed
  if(s.mode==='cross')return cross
  return s.elevation||s.tilt?sphere:flat
}

export class Mixer {
  // Ramp from the current blend, including when the previous transition is
  // still in flight. No extra worklets, frame buffers or extra decoder.
  private mixWeights=new Float64Array(6)
  private origin=new Float64Array(6)
  private route=0
  private ramp=0
  private fadeLength:number
  private snap(){
    this.mixWeights.fill(0);this.mixWeights[this.route]=1;this.ramp=0
  }
  private scene?:StageBus
  private space?:Sphere
  private location=point()
  private ear:Binaural
  private room:Room
  private toneL:Master;private toneR:Master
  private coeffs = new Float32Array(5)
  private profile:number[]
  private envelope=0
  private wet=0;private eq=0;private depth=1.4;private roomMix=0
  private ga=1;private gb=1;private dry=0
  private initialized=false
  private smooth:number; private attack:number;private release:number
  private rate:number
  private counter=0;private panA=0;private panB=0
  private panIncA=0;private panIncB=0
  private angle=0;private angleStep=0
  private sumL=0;private sumR=0
  private monitor?:ListenerMatch
  private fromLoop=false
  private _frame=0
  private _ended=false
  private fadeIn=0
  playing=false
  get frame(){return this._frame}
  get ended(){return this._ended}
  constructor(public data:AudioData,private settings:Mix,private stats:Stats){
    const sr=this.rate=data.rate
    if(settings.matchLevel)this.monitor=new ListenerMatch(sr)
    if(data.stage&&settings.stage?.tracks.length===data.stage.names.length)this.scene=new StageBus(data,settings.stage)
    if(settings.elevation||settings.tilt)this.space=new Sphere(sr)
    this.ear=new Binaural(sr);this.room=new Room(sr)
    this.fadeLength=Math.round(.009*sr);this.route=route(settings,!!this.scene);this.snap()
    this.toneL=new Master(sr);this.toneR=new Master(sr)
    this.smooth=1-Math.exp(-1/(sr*.009))
    this.attack=1-Math.exp(-1/(sr*.004))
    this.release=1-Math.exp(-1/(sr*.12))
    this.profile=autoProfile(stats,settings)
  }
  set(settings:Mix,stats=this.stats){
    this.stats=stats
    if(settings.matchLevel)this.monitor??=new ListenerMatch(this.rate)
    this.profile=autoProfile(stats,settings)
    if(settings.stage)this.scene?.set(settings.stage)
    if(settings.elevation||settings.tilt)this.space??=new Sphere(this.rate)
    const next=route(settings,!!this.scene&&!!settings.stage)
    if(next!==this.route){
      this.route=next
      if(!this.mixWeights[next]){
        if(next===flat)this.ear.reset()
        if(next===sphere)this.space?.reset()
      }
      if(!this.playing||!this.initialized)this.snap()
      else {this.origin.set(this.mixWeights);this.ramp=this.fadeLength}
    }
    this.settings=settings
    this.counter=0
    if(settings.repeat==='region' && (this._frame<Math.round(settings.a*this.rate) || this._frame>=Math.round(settings.b*this.rate)))
      this.seek(settings.a)
  }
  seek(t:number,fade=false){
    const first=this.data.offset??0
    this._frame=clamp(Math.round(t*this.rate),first,first+this.data.main[0].length)
    this.snap();this.monitor?.reset()
    this.scene?.reset();this.space?.reset();this.ear.reset();this.room.reset();this.toneL.reset();this.toneR.reset()
    this.envelope=0;this.initialized=false;this._ended=false
    this.counter=0;this.fromLoop=false
    this.fadeIn=fade ? Math.round(.004*this.rate) : 0
    this.sumL=this.sumR=0
  }
  start(live=true){
    const region=this.settings.repeat==='region'
    if(this.ended || this.frame>=(this.data.offset??0)+this.data.main[0].length || (region && (this.frame<Math.round(this.settings.a*this.rate)|| this.frame>=Math.round(this.settings.b*this.rate))))
      this.seek(region?this.settings.a:0)
    this.playing=true;this._ended=false
    if (live)this.fadeIn=Math.round(.004*this.rate)
  }
  pause(){this.playing=false}
  state():Moment{
    const status={position:this._frame/this.rate,playing:this.playing,peakL:this.sumL,peakR:this.sumR,ended:this._ended}
    this.sumL=this.sumR=0
    return status
  }
  // Recalculate the trajectory every 32 samples, with sample-by-sample interpolation.
  private target() {
    const n=32
    const s=this.settings
    const target=angleAt(s,(this._frame+n)/this.rate)
    if(!this.initialized) this.angle=angleAt(s,this._frame/this.rate)
    let delta=target-this.angle
    delta-=Math.round(delta/TURN)*TURN
    delta=clamp(delta,-.024,.024)
    this.angleStep=delta/n
    const angle=this.angle+delta
    const g=(Math.sin(angle)+1)*Math.PI/4
    if(!this.initialized){
      this.panA=Math.cos(g);this.panB=Math.sin(g)
    }
    this.panIncA=(Math.cos(g)-this.panA)/n
    this.panIncB=(Math.sin(g)-this.panB)/n
    const w=this.mixWeights
    if(w[flat]||this.route===flat)this.ear.aim(angle,n,this.depth)
    if(w[sphere]||this.route===sphere){
      const p=this.location
      p.az=angle/rad;p.el=clamp(s.elevation+Math.sin(angle)*s.tilt,-40,90);p.dist=this.depth
      this.space!.aim(p,n)
    }
    if((w[stage]||this.route===stage)&&s.stage)this.scene?.aim(s,(this._frame+n)/this.rate,n)
    this.counter=n
  }
  process(l:Float32Array,r:Float32Array,at=0,length=l.length-at){
    const settings=this.settings, rate=this.rate, x=this.data.main, y=this.data.aux
    const offset=this.data.offset??0,total=this.data.endFrame??(x[0].length+offset),kind=this.data.kind
    const looping=settings.repeat==='region'||settings.repeat==='track'
    const loopB=settings.repeat==='region'?Math.min(total,Math.round(settings.b*rate)):total
    const loopA=settings.repeat==='region'?Math.round(settings.a*rate):0
    const loopFade=Math.min(Math.round(.004*rate), Math.floor((loopB-loopA)/5))
    const scene=this.scene,w=this.mixWeights
    const tgA=settings.muteA?0:settings.gainA/100, tgB=settings.muteB?0:settings.gainB/100
    const wet=settings.spatial?settings.strength/100:0
    const eq=settings.enhance?1:0,room=settings.spatial?settings.room/100:0
    const dry=settings.bypass?1:0
    const liveSource=!!scene&&!!settings.mixedSource
    const p=this.coeffs
    for(let i=at;i<at+length;i++){
      if(!this.playing){l.fill(0,i,at+length);r.fill(0,i,at+length);break}
      if(this._frame>=(looping?loopB:total)){
        if(looping && loopB>loopA){this.seek(loopA/rate);this.fromLoop=true}
        else {
          this.playing=false;this._ended=true
          l.fill(0,i,at+length);r.fill(0,i,at+length);break
        }
      }
      const f=this._frame-offset
      if(this.counter===0)this.target()
      this.counter--;this.angle+=this.angleStep
      this.panA+=this.panIncA;this.panB+=this.panIncB
      const c=this.initialized?this.smooth:1
      this.initialized=true
      this.ga+=(tgA-this.ga)*c;this.gb+=(tgB-this.gb)*c
      this.depth+=(settings.distance-this.depth)*c;this.roomMix+=(room-this.roomMix)*c
      this.wet+=(wet-this.wet)*c;this.eq+=(eq-this.eq)*c;this.dry+=(dry-this.dry)*c
      for(let j=0;j<5;j++)p[j]+=(this.profile[j]-p[j])*c
      const a=x[0][f],b=x[1][f]
      if(this.ramp){
        const x=--this.ramp/this.fadeLength,u=x*x*(3-2*x)
        for(let j=0;j<6;j++)w[j]=this.origin[j]*u
        w[this.route]+=1-u
      }
      const envelope=automation(settings,this._frame/rate)
      let al=a, ar=a, bl=b,br=b, oriL=a,oriR=b
      if(scene){
        scene.process(this.data.stage!,f,a,b,c,this.roomMix,w[stage]>0,envelope,this.wet*envelope)
        al=scene.firstL;ar=scene.firstR;bl=scene.dryL-al;br=scene.dryR-ar
      }else if(y){
        const yl=y[0][f]||0, yr=y[1][f]||0
        if(kind==='vocals'){al=yl;ar=yr;bl=a-yl;br=b-yr}
        else {al=a*.68;ar=b*.68;bl=yl*.68;br=yr*.68}
      }
      const inL=scene?scene.dryL:y?al*this.ga+bl*this.gb:a*this.ga
      const inR=scene?scene.dryR:y?ar*this.ga+br*this.gb:b*this.gb
      const mid=.5*(inL+inR),side=.5*(inL-inR)
      const wetMix=this.wet*envelope
      let sl=0,sr=0
      if(w[stage]){
        sl=scene!.wetL*w[stage];sr=scene!.wetR*w[stage]
      }
      const dual=w[cross]+w[fixed]
      if(dual){
        const aa=(al+ar)*.5*this.ga,bb=(bl+br)*.5*this.gb
        const balance=dual-w[cross]*.16*(this.panA*this.panB*2)
        sl+=(aa*this.panA+bb*this.panB)*balance
        sr+=(aa*this.panB+bb*this.panA)*balance
      }
      if(w[swing]){
        sl+=(mid*this.panA*1.28+side*.34)*w[swing]
        sr+=(mid*this.panB*1.28-side*.34)*w[swing]
      }
      if(w[flat]||w[sphere]){
        const focus=1.14-.062*this.depth
        if(w[flat]){
          this.ear.sample(mid)
          sl+=(this.ear.l*focus+side*.43)*w[flat]
          sr+=(this.ear.r*focus-side*.43)*w[flat]
        }
        if(w[sphere]){
          const ear=this.space!
          ear.sample(mid)
          sl+=(ear.l*focus+side*.43)*w[sphere]
          sr+=(ear.r*focus-side*.43)*w[sphere]
        }
      }
      const mixL=crossfade(inL,sl,wetMix), mixR=crossfade(inR,sr,wetMix)
      const feedL=w[stage]?crossfade(mixL,scene!.sendL,w[stage]):mixL
      const feedR=w[stage]?crossfade(mixR,scene!.sendR,w[stage]):mixR
      this.room.sample(feedL,feedR,.47+.065*this.depth)
      const send=this.roomMix*envelope*(.46+this.depth*.18)
      const dl=mixL+send*(this.room.l-.14*feedL), dr=mixR+send*(this.room.r-.14*feedR)
      // Never leak a hard-routed track into the opposite ear through the stereo widener.
      const change=.5*(dl-dr)*(p[4]-1)*(1-dual*wetMix)
      const el=this.toneL.filter(dl+change,p), er=this.toneR.filter(dr-change,p)
      const peak=Math.max(Math.abs(el),Math.abs(er))
      this.envelope+=(peak-this.envelope)*(peak>this.envelope?this.attack:this.release)
      const comp=1/(1+Math.max(0,this.envelope-.46)*.37)
      const enhance=this.eq*envelope
      let left=crossfade(dl,el*comp,enhance),right=crossfade(dr,er*comp,enhance)
      if(envelope>0 && (this.eq>1e-5||this.wet>1e-5||this.roomMix>1e-5||scene?.colored) || this.ga>1 ||this.gb>1 ||kind==='pair'||liveSource){
        const limit=Math.min(1,envelope*32+(kind==='pair'||liveSource||this.ga>1||this.gb>1?1:0))
        left=crossfade(left,ceiling(left),limit);right=crossfade(right,ceiling(right),limit)
      }
      if(this.data.reference){oriL=this.data.reference[0][f];oriR=this.data.reference[1][f]}
      if(this.monitor){
        const enabled=!!settings.matchLevel
        this.monitor.update(oriL,oriR,left,right,enabled)
        left*=this.monitor.wet;right*=this.monitor.wet
        oriL*=this.monitor.dry;oriR*=this.monitor.dry
        if(!enabled&&Math.min(this.monitor.dry,this.monitor.wet)>.999999)this.monitor=undefined
      }
      if(this.dry>=.999999){left=oriL;right=oriR}
      else {left=crossfade(left,oriL,this.dry);right=crossfade(right,oriR,this.dry)}
      let edge=1
      if(this.fadeIn>0){edge=1-this.fadeIn/Math.round(.004*rate);this.fadeIn--}
      if(looping && loopFade){
        if(this._frame>=loopB-loopFade)edge*=Math.sin(Math.PI*.5*(loopB-this._frame)/loopFade)
        if(this.fromLoop && this._frame<loopA+loopFade)edge*=Math.sin(Math.PI*.5*(this._frame-loopA)/loopFade)
      }
      l[i]=left*edge;r[i]=right*edge
      this.sumL=Math.max(this.sumL,Math.abs(l[i]));this.sumR=Math.max(this.sumR,Math.abs(r[i]))
      this._frame++
    }
    if(!looping && this._frame>=total){this.playing=false;this._ended=true}
  }
}
