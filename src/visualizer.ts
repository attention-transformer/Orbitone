import {angleAt,clamp,isDual,TAU,automation,type Mix,type Moment} from './model'
import {$,label,visible,setText} from './screen'
import {locate,rad,trackAudible} from './stage'
import {icon} from './icons'

function colors(){
 const css=getComputedStyle(document.documentElement)
 const val=(s:string)=>css.getPropertyValue('--color-'+s).trim()
 return {light:document.documentElement.dataset.theme==='light',accent:val('accent'),dim:val('wave-quiet'),wave:val('wave'),bright:val('bright'),amber:val('amber'),fire:val('fire'),
         flare:val('flare'),white:val('white'),black:val('black'),glow:val('halo'),trail:val('trail'),paper:val('paper'),muted:val('muted')}
}
function seed(s=74){return ()=>{s=Math.imul(1664525,s)+1013904223>>>0;return s/4294967296}}
function setSize(c:HTMLCanvasElement,w:number,h:number,scale:number){
 c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale))
 const g=c.getContext('2d')!;g.setTransform(scale,0,0,scale,0,0)
 return g
}
function disc(g:CanvasRenderingContext2D,x:number,y:number,r:number){
 g.beginPath();g.arc(x,y,r,0,TAU);g.fill()
}
function cloud(g:CanvasRenderingContext2D,x:number,y:number,rx:number,ry:number,color:string,intensity:number){
 g.save();g.translate(x,y);g.scale(rx,ry);g.globalAlpha=intensity
 const rad=g.createRadialGradient(0,0,0,0,0,1)
 rad.addColorStop(0,color);rad.addColorStop(1,color+'00')
 g.fillStyle=rad;g.fillRect(-1,-1,2,2);g.restore()
}
type Point = [number,number]
const trace=(g:CanvasRenderingContext2D,p:Point[])=>{
 g.beginPath()
 g.moveTo(p[0][0],p[0][1])
 for(let k=1;k<p.length;k++)g.lineTo(p[k][0],p[k][1])
 g.stroke()
}

export class Field {
 private canvas=$<HTMLCanvasElement>('orbit')
 private front=this.canvas.getContext('2d')!
 private base=document.createElement('canvas')
 private markers:Animation[]=[]
 private still=''
 cue=''
 private hp=new Image()
 private theme=colors()
 private ratio=1
 private rx=0;private ry=0;private tilt=0;private cx=0;private cy=0
 private w=0;private h=0
 private alternate=false
 private signature=''
 private reduced=matchMedia('(prefers-reduced-motion: reduce)')
 private spectrum=new Uint8Array(512)
 private spokes:{x:number,y:number,dx:number,dy:number,frequency:number,phase:number}[]=[]
 private lastFrame=0
 private state?:Mix
 private moment?:Moment
 private previousNote=''
 private meter:number[][]=[[0,0,0,0],[0,0,0,0]]
 private projected(time:number,width=1,layer=0):Point{
   const x=Math.sin(time)*this.rx*width,y=-Math.cos(time)*this.ry*width+layer
   return [this.cx+x*Math.cos(this.tilt)-y*Math.sin(this.tilt),this.cy+x*Math.sin(this.tilt)+y*Math.cos(this.tilt)]
 }
 constructor(){
   this.hp.onload=this.hp.onerror=()=>this.refresh()
   this.hp.src=ORBIT_ART.headphones
   for(const k of ['lm','rm'])$(k).innerHTML='<i></i>'.repeat(4)
   new ResizeObserver(()=>{
     if(this.hp.complete&&(this.w!==this.canvas.clientWidth||this.h!==this.canvas.clientHeight))this.refresh()
   }).observe(this.canvas)
   this.reduced.addEventListener('change',()=>this.refresh())
 }
 toggle(){
   this.alternate=!this.alternate
   $('viewSwitch').innerHTML=icon(this.alternate?'Orbit':'ChartNoAxesColumn',17)+'<span>'+(this.alternate?'声场':'频谱')+'</span>'
   label('viewSwitch',this.alternate?'切换声场视图':'切换频谱视图')
   this.refresh()
 }
 recolor(){this.theme=colors();this.refresh()}
 refresh(){
   const c=this.canvas
   const w=this.w=c.clientWidth,h=this.h=c.clientHeight
   if(!w||!h)return
   const d=this.ratio=Math.min(2,devicePixelRatio||1)
   this.front=setSize(c,w,h,d)
   this.rx=Math.min(w*.391,h*1.04)
   this.ry=Math.min(h*.211,this.rx*.418)
   this.tilt=-.17
   this.cx=w*.5;this.cy=h*.478
   this.signature=''
   this.prepare()
   if(this.state&&this.moment)this.draw(this.state,this.moment,undefined,true)
 }
 private prepare(){
   const w=this.w,h=this.h, t=this.theme
   const rear=setSize(this.base,w,h,this.ratio)
   const hpH=Math.min(h*.765,w*.504), hpW=hpH*(this.hp.naturalWidth||1)/(this.hp.naturalHeight||1)
   const cx=this.cx,cy=this.cy
   const extra=this.alternate ? .5 : 1,random=seed()
   // Space vertices by projected radius. Keep the chord error under a fraction of a pixel.
   const steps=clamp(Math.ceil(5.5*Math.sqrt(this.rx*this.ratio)),72,209)
   // The ellipse only changes on resize. Per frame, only the energy and phase vary.
   this.spokes=[]
   for(let i=0;i<180;i++){
     const a=TAU*i/180
     if(Math.abs(Math.sin(a))<.52&&Math.cos(a)>0)continue
     const [x,y]=this.projected(a,1.012+(i%5)*.002),[u,v]=this.projected(a)
     this.spokes.push({x,y,dx:u-cx,dy:v-cy,frequency:1+Math.round(370*Math.abs(Math.sin(a+1.2))**3),phase:14*a})
   }
   // Quiet depth behind the instrument. A central shadow anchors the earcups.
   cloud(rear,cx,cy,this.rx*1.19,h*.51,t.glow,.048)
   cloud(rear,cx,cy-hpH*.09,hpW*.72,hpH*.62,t.white,.035)
   cloud(rear,cx,cy+hpH*.53,hpW*.53,hpH*.067,t.black,t.light?.16:.73)
   const path=(g:CanvasRenderingContext2D,frontSide:boolean,inner:boolean)=>{
     const start=frontSide?Math.PI*.5:-Math.PI*.5
     const accent=t.trail
     g.save()
     g.lineJoin='round';g.lineCap='round'
     const curve=(scale:number,height:number,n:number,index:number)=>{
       const points:Point[]=[]
       for(let k=0;k<=n;k++){
        const angle=start+k/n*Math.PI
        const lobe=Math.pow(Math.abs(Math.sin(angle)),1.5)
        const move=height*(.21+.94*lobe)*Math.sin(2*angle+index*.085+.65)
        const weave=.006*Math.sin(angle*6+index*.37)
        points.push(this.projected(angle,scale+weave,move))
       }
       return points
     }
     if(!inner){
       for(const scale of [.77,.89,1.097,1.155]){
        g.setLineDash(scale===1.155?[1,5]:[])
        const points=[]
        for(let k=0;k<=steps;k++)points.push(this.projected(start+k/steps*Math.PI,scale))
        g.lineWidth=.7;g.strokeStyle=t.glow;g.globalAlpha=scale===1.155?.24:.125;trace(g,points)
       }
       g.setLineDash([])
       // Indexed scale marks along the outer orbit.
       for(let k=0;k<165;k++){
         const a=start+k/165*Math.PI,p=this.projected(a,1.09)
         g.strokeStyle=t.glow;g.lineWidth=.7;g.globalAlpha=k%5===0?.44:.21
         trace(g,[p,this.projected(a,k%5===0?1.12:1.103)])
       }
     }
     if(inner){
       g.globalCompositeOperation=t.light?'source-over':'lighter'
       const long=curve(1,0,steps,0)
       for(const [width,alpha] of [[32,.017],[15,.035],[6,.10],[2.7,.14]]){
         g.lineWidth=width;g.globalAlpha=alpha*extra;g.strokeStyle=accent
         g.shadowBlur=width;g.shadowColor=accent;trace(g,long)
       }
       g.shadowBlur=0
       for(let n=0;n<32;n++){
        const f=n/31-.5
        const points=curve(1+.09*f,f*this.ry*.53,steps,n)
        g.lineWidth=n%5===0?1:.57
        g.globalAlpha=(.04+.16*(1-Math.abs(f)*2))*extra
        g.strokeStyle=n%7===0?t.bright:accent
        trace(g,points)
       }
       g.lineWidth=1.05;g.strokeStyle=accent;g.globalAlpha=.72;trace(g,long)
       const dust=Math.round(this.rx*(t.light?3.2:4.6))
       for(let n=0;n<dust;n++){
         const a=start+Math.PI*random()
         const mix=(random()+random()+random()-1.5)
         const edge=Math.pow(Math.abs(Math.sin(a)),2.3)
         const width=1+mix*.12
         const amp=(random()-.5)*this.ry*(.12+edge*.78)
         const [x,y]=this.projected(a,width,amp*(random()**1.45))
         g.fillStyle=random()<.35?t.amber:t.bright
         g.globalAlpha=(.11+random()*.72)*(.7+edge*.34)*extra
         disc(g,x,y,(.25+random()**3*.84)*(w<550?.79:1))
       }
     }
     g.restore()
   }
   // The rear part passes behind the real cutout. Front strands cross the cups.
   path(rear,false,false);path(rear,true,false);path(rear,false,true)
   for(let i=0;i<Math.max(80,this.rx*1.8);i++){
    const x=random()*w,y=random()*h
    const u=(x-cx)/(.50*w),v=(y-cy)/(.50*h)
    const a=1-u*u-v*v
    if(a<=0)continue
    rear.fillStyle=t.glow;rear.globalAlpha=a*random()*(t.light?.23:.52)
    disc(rear,x,y,random()*.82+.2)
   }
   rear.globalAlpha=1
   if(this.hp.naturalWidth && !this.alternate){
     rear.imageSmoothingQuality='high'
     rear.drawImage(this.hp,cx-hpW*.5,cy-hpH*.511,hpW,hpH)
   }
   path(rear,true,true)
 }
 // Move only the light(s) between worklet messages. Audio time is authoritative.
 private snapshot?:Mix['stage']
 private pathKey=''
 private motionKey(s:Mix){
   if(this.snapshot!==s.stage){
     this.snapshot=s.stage
     this.pathKey=JSON.stringify(s.stage?.tracks.map(t=>[t.path,t.az,t.el,t.dist,t.reverse,t.points]))
   }
   return this.pathKey
 }
 private orbit(a:number,s:Mix){
   const h=clamp(s.elevation+Math.sin(a)*s.tilt,-40,90)*rad
   return this.projected(a,1-.36*(1-Math.cos(h)),-Math.sin(h)*this.h*.22)
 }
 private trajectory(s:Mix){
   for(const m of this.markers){m.cancel();(m.effect as KeyframeEffect).target?.remove()}
   const cycle={...s,period:1,scoped:false},dual=isDual(s.mode)
   const tracks=s.mode==='stage'?s.stage?.tracks:undefined
   this.markers=Array.from({length:tracks?.length??(dual?2:1)},(_,i)=>{
     const track=tracks?.[i]
     const dot=document.createElement('span')
     dot.className=track?'beacon channel':'beacon'+(dual?' pair':'')+(i?' second':'')
     dot.setAttribute('aria-hidden','true')
     if(dual)dot.textContent=i?'B':'A'
     if(track){dot.textContent=String(i+1);dot.dataset.voice=String(i)}
     this.canvas.after(dot)
     const points=Array.from({length:s.mode==='fixed'||track?.path==='still'?2:97},(_,k)=>{
       if(track){
         const p=locate(track,cycle,k/96*(track.period||1)),a=p.az*rad
         const xz=.72+.18*Math.min(2,p.dist)-.48*Math.sin(p.el*rad)**2
         const [x,y]=this.projected(a,xz,-this.h*.23*Math.sin(p.el*rad))
         return {transform:'translate('+x.toFixed(2)+'px,'+y.toFixed(2)+'px) scale('+(this.w<480?.84:1)+')'}
       }
       const a=angleAt(cycle,k/96)*(i?-1:1),sin=Math.sin(a)
       const [x,y]=s.mode==='orbit'?this.orbit(a,s):this.projected(a)
       const line=this.cy+this.ry*Math.sqrt(Math.max(0,1-sin*sin))+sin*this.rx*Math.sin(this.tilt)
       const py=s.mode==='orbit'?y:line+(dual?(i?-9:9):0)
       const behind=s.mode==='orbit'&&Math.cos(a)>0&&Math.abs(sin)<.3
       const scale=(behind?.61:1)*(this.w<500?.82:1)
       return {transform:'translate('+x.toFixed(2)+'px,'+py.toFixed(2)+'px) scale('+scale+')'}
     })
     const motion=dot.animate(points,{duration:1000,iterations:Infinity,easing:'linear'})
     motion.pause()
     return motion
   })
 }
 suspend(){for(const m of this.markers)if(m.playState==='running')m.pause()}
 private position(s:Mix,time:number,move:boolean,show:boolean){
   for(let i=0;i<this.markers.length;i++){
     const m=this.markers[i]
     const track=s.mode==='stage'?s.stage?.tracks[i]:undefined
     const period=track?.period||s.period
     const offset=move||!this.reduced.matches?(time-(s.scoped?s.a:0))/period:0
     const phase=1000*(offset-Math.floor(offset))
     const dot=(m.effect as KeyframeEffect).target as HTMLElement
     const shown=show&&(!track||track.gain>0&&trackAudible(s.stage!,i))
     if(dot.hidden===shown)dot.hidden=!shown
     const running=shown&&move&&s.mode!=='fixed'&&track?.path!=='still'
     const drift=Math.abs(phase-Number(m.currentTime)%1000)
     if(!running){
       if(m.playState!=='paused')m.pause()
       if(shown&&drift>.01)m.currentTime=phase
     }else{
       const rate=1/period
       if(m.playbackRate!==rate){m.playbackRate=rate;m.currentTime=phase}
       if(m.playState!=='running'||Math.min(drift,1000-drift)*period>34)m.currentTime=phase
       if(m.playState!=='running')m.play()
     }
   }
 }
 private tail(g:CanvasRenderingContext2D,angle:number,s:Mix){
   g.save()
   g.lineCap='round'
   const step=(s.reverse?-1:1)*.021
   g.strokeStyle=this.theme.flare
   for(let i=1;i<39;i++){
     const z=1-i/39
     g.globalAlpha=z*.9;g.lineWidth=.5+z*2
     trace(g,[this.orbit(angle-step*(i-1),s),this.orbit(angle-step*i,s)])
   }
   g.restore()
 }
 private bars(g:CanvasRenderingContext2D,playing:boolean){
    const n=Math.floor(this.rx/3), width=this.rx*1.46/n
    const t=this.theme,grad=g.createLinearGradient(0,this.cy-this.h*.29,0,this.cy+this.h*.29)
    grad.addColorStop(0,t.flare);grad.addColorStop(.52,t.accent);grad.addColorStop(1,t.fire)
    g.fillStyle=grad
    for(let i=0;i<n;i++){
      const f=Math.round(1+Math.pow(i/n,1.74)*365)
      const level=this.spectrum[f]/255
      const base=playing?level**1.25:.048
      const h=4+base*this.h*.62
      g.beginPath();g.roundRect(this.cx-this.rx*.73+i*width,this.cy-h/2,width*.59,h,2);g.fill()
    }
 }
 draw(s:Mix,m:Moment,tap?:AnalyserNode,force=false){
   this.state=s;this.moment=m
   const w=this.w,h=this.h
   if(!w||!h)return
   const g=this.front,t=this.theme,now=performance.now()
   const active=!s.bypass && s.spatial
   const key=s.mode+Number(s.reverse)+(s.mode==='stage'?this.motionKey(s):
     s.mode==='orbit'?'/'+s.elevation+'/'+s.tilt:'')
   const reduced=this.reduced.matches,move=m.playing&&!reduced
   const inside=!s.scoped||(m.position>=s.a-.005&&m.position<s.b)
   const note=s.bypass?(s.matchLevel?'原声对比 · 匹配响度':'原声对比'):!inside?(s.mixedSource?(s.stage?'选段外 · 多轨混合':'选段外 · 双轨混合'):s.restoredSource?'选段外 · 保留修复':'选段外 · 原声'):!s.spatial?'空间音效已关闭':this.cue
   const still=key+Number(active)+Number(inside)+Number(m.playing)+note
   if(!force&&this.signature===key&&this.still===still&&(reduced||now-this.lastFrame<24))return
   this.still=still
   this.lastFrame=now
   if(this.signature!==key){this.trajectory(s);this.signature=key}
   this.position(s,m.position,move,active&&inside)
   if(tap&&move)tap.getByteFrequencyData(this.spectrum)
   if(note!==this.previousNote){
     this.previousNote=note;setText('signalNote',note);visible('signalNote',!!note&&!!$('lyricLine').hidden)
   }
   g.clearRect(0,0,w,h)
   const alpha=active?(inside?1:.69):.37
   g.globalAlpha=alpha
   const angle=angleAt(s,m.position)
   g.drawImage(this.base,0,0,w,h)
   if(isDual(s.mode)){
     g.save();g.setLineDash([2,5]);g.strokeStyle=t.bright;g.globalAlpha*=.28;g.lineWidth=.8
     trace(g,[this.projected(-Math.PI*.5),this.projected(Math.PI*.5)])
     g.restore()
   }
   if(this.alternate)this.bars(g,move)
   else if(active && inside && move){
     g.save();g.lineWidth=1.3;g.strokeStyle=t.bright;g.lineCap='round'
     const amount=automation(s,m.position)
     for(const ray of this.spokes){
       const power=this.spectrum[ray.frequency]/255
       if(!power)continue
       const len=1.017+power*(.058+Math.sin(ray.phase+angle*4)*.025)
       g.globalAlpha=power*.58*amount
       g.beginPath();g.moveTo(ray.x,ray.y);g.lineTo(this.cx+len*ray.dx,this.cy+len*ray.dy);g.stroke()
     }
     g.restore()
   }
   if(active&&inside&&!reduced&&s.mode==='orbit')this.tail(g,angle,s)
   g.globalAlpha=1
   $('visual').classList.toggle('listening',m.playing)
   for(let k=0;k<2;k++){
    const v=k?m.peakR:m.peakL
    const meters=$(k?'rm':'lm').children
    for(let j=0;j<4;j++){
     const base=[.26,.61,.94,.48][j]
     const a=this.meter[k][j]
     const val=move?Math.max(a*.76,Math.sqrt(v)*(.51+base+this.spectrum[20+j*37]/550)):base
     this.meter[k][j]=val
     ;(meters[j] as HTMLElement).style.transform='scaleY('+clamp(val,.13,1).toFixed(2)+')'
    }
   }
 }
}
