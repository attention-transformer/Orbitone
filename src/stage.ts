import type {Settings,Stereo} from './model'

// A quartet stores three estimates. The fourth is the exact residual so unity
// playback can always recover the input, even across resampling boundaries.
// File projects use main as channel zero. Both support up to six positions.
export interface StageAudio {
  source:'quartet'|'files'|'duet'
  names:string[]
  parts:Stereo[]
  // A separated region can start after the beginning of a long recording.
  // Expressed in absolute input frames. File parts always start at zero.
  from:number
  to:number
  notes?:string[]
}
export const paths={still:'定点',circle:'环绕',arc:'左右摆动',fly:'越过头顶',depth:'远近移动',draw:'自定路线'}
export const looks={studio:'自然舞台',intimate:'人声靠前',cinema:'沉浸环绕',wide:'宽阔现场'}
export type Look=keyof typeof looks
export type Motion=keyof typeof paths
export interface Point {az:number;el:number;dist:number}
export interface ObjectMix extends Point {
  path:Motion
  gain:number
  mute:boolean
  solo:boolean
  width:number
  send:number
  start:number
  low:number
  mid:number
  high:number
  period:number
  reverse:boolean
  points?:Point[]
}
export interface StageMix {
  look:Look
  anchor:boolean
  focus:number
  tracks:ObjectMix[]
}
export const MAX_TRACKS=6
export const rad=Math.PI/180
const cap=(v:number,min:number,max:number,fallback=0)=>Number.isFinite(v)?Math.min(max,Math.max(min,v)):fallback
const wrap=(x:number)=>x-360*Math.floor((x+180)/360)
export function point(az=0,el=0,dist=1.4):Point{return {az,el,dist}}
function cleanPoint(p:Partial<Point>):Point{
  return point(cap(p?.az!,-180,180),cap(p?.el!,-40,90),cap(p?.dist!,.5,4,1.4))
}
export function track(az=0,el=0,dist=1.4,path:Motion='still',send=65,width=80):ObjectMix{
  return {az,el,dist,path,width,send,start:0,low:0,mid:0,high:0,period:0,gain:100,mute:false,solo:false,reverse:false}
}
export function cleanStage(input?:StageMix):StageMix|undefined{
  if(!Array.isArray(input?.tracks)||!input.tracks.length)return
  const tracks=input.tracks.slice(0,MAX_TRACKS).map(t=>({
    ...cleanPoint(t),path:Object.hasOwn(paths,t?.path)?t.path:'still' as Motion,
    width:cap(t?.width,0,130,80),send:cap(t?.send,0,100,65),
    start:cap(t?.start,-1800,1800),low:cap(t?.low,-8,8),mid:cap(t?.mid,-8,8),high:cap(t?.high,-8,8),
    period:t?.period?cap(t.period,1,32,0):0,reverse:!!t?.reverse,
    gain:cap(t?.gain,0,150,100),mute:!!t?.mute,solo:!!t?.solo,
    points:Array.isArray(t?.points)?t.points.slice(0,8).map(cleanPoint):undefined
  }))
  return {tracks,look:Object.hasOwn(looks,input.look)?input.look:'studio',anchor:input.anchor!==false,
    focus:Math.floor(cap(input.focus,0,tracks.length-1))}
}
// Derive independent initial placements while preserving the original balance.
export function arrange(look:Look,count:number,quartet:boolean,vocal=true):StageMix{
  let tracks:ObjectMix[]
  if(quartet){
    const front=look==='intimate',live=look==='wide',moving=look==='cinema'
    tracks=[
      track(0,front?0:5,front?.78:1.05,'still',front?12:25,front?58:85),
      track(live?-38:moving?136:-18,moving?22:6,live?2:1.6,moving?'arc':'still',52,93),
      track(0,-12,1.22,'still',4,52),
      track(live?45:front?0:48,live?15:moving?28:12,1.8,live?'still':front?'arc':moving?'fly':'circle',88,100)
    ]
    if(!vocal){
      tracks[0]=track(-25,10,1.4,live?'still':'arc',68,90)
      if(!moving&&!live)tracks[1]=track(26,3,1.65,'arc',46,85)
    }
  }else{
    tracks=[track(0,4,1,'still',30,85),track(-50,14,1.6,look==='wide'?'still':'circle',80,84),
      track(48,-8,1.4,'still',24),track(140,28,2.3,'arc',90)]
    if(look==='intimate')tracks[1].path='arc'
    if(look==='cinema')tracks[1].path='fly'
  }
  tracks.push(track(-74,20,1.7,'arc'),{...track(92,30,2,'circle'),reverse:true})
  return {look,anchor:true,focus:quartet?3:Math.min(1,count-1),tracks:tracks.slice(0,count)}
}
export function trackAudible(stage:StageMix,index:number){
  const t=stage.tracks[index]
  return !!t&&!t.mute&&(!stage.tracks.some(x=>x.solo)||t.solo)
}
// Index of the first manually supplied track. The primary signal and
// estimated stems are always sample-locked to their original timeline.
export function extraFrom(data:StageAudio){
  return data.source==='quartet'?4:data.source==='duet'?2:1
}
export function offsets(st:StageAudio,m?:StageMix,rate=48000){
  const base=extraFrom(st)
  return st.names.map((_,i)=>i<base?0:Math.round((m?.tracks[i]?.start||0)*rate))
}
export function drySum(st:StageAudio){
  return st.source==='quartet'?st.names.length===4:st.source==='duet'&&st.names.length===2
}
export function mixedStage(stage?:StageMix){
  return !!stage?.tracks.some(t=>t.gain!==100||t.solo||t.mute)
}
// The renderer and the map share this sample-clock path. Reuse the output
// object in the worklet. Azimuth zero points forward, positive to the right.
export function locate(t:ObjectMix,s:Settings,time:number,out=point()){
  const seconds=time-(s.scoped?s.a:0)
  const turn=seconds/(t.period||s.period)*(t.reverse!==s.reverse?-1:1)
  return positionAt(t,turn,out)
}
// A free path can also be driven by a continuous phase clock (two-song mode).
export function positionAt(t:ObjectMix,turn:number,out=point()){
  const f=turn-Math.floor(turn),a=2*Math.PI*f
  let az=t.az,el=t.el,dist=t.dist
  switch(t.path){
    case 'circle':
      az+=360*f
      el+=Math.sin(a)*Math.min(12,(90-t.el)*.4,40+t.el)
      break
    case 'arc':
      az+=Math.sin(a)*64
      break
    case 'depth':
      dist+=Math.sin(a)*Math.min(1.2,dist-.5,4-dist)
      break
    case 'fly':{
      // Follow a tilted great circle through the zenith. Azimuth reverses
      // at the pole where both ears converge; return via the lower arc.
      const x=Math.sin(a),y=Math.cos(a)
      const phase=Math.atan2(Math.sin(a)*.22,y)/rad
      az+=phase
      el+=Math.max(0,x)*(90-el)+Math.min(0,x)*Math.min(25,40+el)
      dist*=1-.22*x
      break
    }
    case 'draw':{
      const points=t.points,n=points?.length??0
      if(!points||n<2)break
      const i=Math.min(n-1,Math.floor(f*n)),first=points[i],last=points[(i+1)%n]
      const k=f*n-i,u=k*k*(3-2*k)
      az=first.az+wrap(last.az-first.az)*u
      el=first.el+(last.el-first.el)*u
      dist=first.dist+(last.dist-first.dist)*u
    }
  }
  out.az=wrap(az);out.el=cap(el,-40,90);out.dist=cap(dist,.5,4,1.4)
  return out
}
export function validAudio(st:StageAudio,frames:number){
  const n=st?.names?.length
  return !!st&&['files','quartet','duet'].includes(st.source)&&Array.isArray(st.names)&&Array.isArray(st.parts)
    &&n>=(st.source==='quartet'?4:2)&&n<=MAX_TRACKS&&st.names.every(s=>typeof s==='string')
    &&st.parts.length===n-1&&Number.isInteger(st.from)&&Number.isInteger(st.to)&&st.from>=0&&st.to<=frames&&st.to>st.from
    &&st.parts.every((x,i)=>x.length===2&&x[0].length===x[1].length&&x[0].length<=frames&&
      (st.source!=='quartet'||i>=3||x[0].length===st.to-st.from))
}
