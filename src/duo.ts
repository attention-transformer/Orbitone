import {clamp,TAU,type Stereo} from './model'
import {cleanStage,point,positionAt,track,type ObjectMix} from './stage'

export const modes={alternate:'左右交替',orbit:'双星环绕',counter:'反向交错',free:'自由轨迹'}
export type DuoMode=keyof typeof modes
export type Side=0|1
export const sides=[0,1] as const
export type Pair<T>=[T,T]
export interface Deck extends ObjectMix {
  // Half-open interval in the source file. It is independent of the other deck.
  end:number
  loop:boolean
}
export interface DuoPlan {
  mode:DuoMode
  period:number
  reverse:boolean
  separation:number
  tracks:Pair<Deck>
}
export const secondsIn=(x:Stereo,rate:number)=>x[0].length/rate
export const span=(t:Deck)=>t.end-t.start
export const deck=(i:Side,duration:number):Deck=>({
  ...track(i?90:-90,i?10:0,1.4,'circle',40,34),gain:85,end:duration,loop:true
})
export function duoPlan(durations:Pair<number>,raw?:Partial<DuoPlan>):DuoPlan{
  const tracks=sides.map(i=>{
    const duration=durations[i],fallback=deck(i,duration)
    const input=raw?.tracks?.[i]
    if(!input)return fallback
    const t=cleanStage({look:'studio',anchor:false,focus:0,tracks:[{...fallback,...input}]})!.tracks[0]
    const gap=Math.min(.1,duration)
    const start=clamp(t.start,0,duration-gap)
    const end=clamp(Number.isFinite(input.end)?input.end:duration,start+gap,duration)
    return {...fallback,az:t.az,el:t.el,dist:t.dist,period:t.period,path:t.path,points:t.points,reverse:t.reverse,
      gain:t.gain,mute:t.mute,start,end,loop:input.loop!==false}
  }) as Pair<Deck>
  return {mode:raw?.mode&&Object.hasOwn(modes,raw.mode)?raw.mode:'orbit',
    period:Number.isFinite(raw?.period)?clamp(raw!.period!,1,32):8,reverse:!!raw?.reverse,
    separation:Number.isFinite(raw?.separation)?clamp(raw!.separation!,0,100):65,tracks}
}
// A shared phase keeps the two sources exactly opposite during speed changes.
// Independent phase accumulators drive the free paths. Audio and the compass
// use this same function. Zero degrees is forward and right is positive.
export function duoPoint(s:DuoPlan,i:Side,turn:number,out=point()){
  const side=i?1:-1,t=s.tracks[i]
  if(s.mode==='free')return positionAt(t,turn,out)
  const phase=TAU*turn
  out.dist=1.4
  if(s.mode==='alternate'){
    out.az=side*90*Math.cos(phase)*(s.reverse?-1:1)
    out.el=side*15*Math.sin(phase)**2
  }else{
    const az=90*side+turn*360*(s.mode==='counter'?-side:1)
    out.az=az-360*Math.floor((az+180)/360)
    out.el=side*Math.sin(phase)*(s.mode==='counter'?21:9)
  }
  return out
}
export function velocity(s:DuoPlan,i:Side){
  const p=s.tracks[i]
  if(s.mode==='free')return (p.reverse?-1:1)/(p.period||s.period)
  return (s.reverse&&s.mode!=='alternate'?-1:1)/s.period
}
export function longest(s:DuoPlan){return Math.max(...s.tracks.map(t=>t.mute||!t.gain?0:span(t)))}
export function exportLimit(s:DuoPlan){
  return s.tracks.some(t=>t.loop&&!t.mute&&t.gain>0)?1800:longest(s)
}
export interface DuoState {
  playing:boolean
  elapsed:number
  positions:Pair<number>
  active:Pair<boolean>
  turns:Pair<number>
}
export type InputSource=Stereo|'main'|'aux'
export type DuoMessage=
 | {action:'load';sources:Pair<InputSource>;plan:DuoPlan}
 | {action:'replace';side:Side;source:InputSource;plan:DuoPlan}
 | {action:'set';plan:DuoPlan}
 | {action:'jump';side:Side;time:number}
 | {action:'play'|'pause'|'home'|'exit'}
 | {action:'toggle';side:Side}
