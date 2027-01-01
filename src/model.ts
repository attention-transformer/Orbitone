import {cleanStage,type StageAudio,type StageMix} from './stage'
export const tones={auto:'智能均衡',vocal:'突出人声',warm:'温暖低频',clear:'清透高频'}
export const repeats={off:'顺序播放',track:'单曲循环',region:'片段循环',queue:'列表循环'}
// All times are seconds in the source timeline. No wall-clock animation changes a mix.
export type Mode = 'orbit' | 'swing' | 'cross' | 'fixed' | 'stage'
export type Tone = 'auto' | 'vocal' | 'warm' | 'clear'
export type Repeat = 'off' | 'track' | 'region' | 'queue'
export type Stereo = [Float32Array, Float32Array]
export interface AudioData {
  main: Stereo
  /** First absolute frame present in this buffer, zero for playback. */
  offset?:number
  /** Absolute end of an export whose PCM is provided in successive windows. */
  endFrame?:number
  // "vocals" is a residual pair (lead, original – lead). "pair" adds a separate file.
  kind: 'original' | 'pair' | 'vocals'
  stage?:StageAudio
  aux?: Stereo
  reference?: Stereo
  rate: number
}
export interface Settings {
  mode: Mode
  stage?:StageMix
  elevation:number
  tilt:number
  period: number
  beats: number
  bpm: number
  reverse: boolean
  strength: number
  alternateStrength: number
  alternateRoom: number
  room: number
  distance: number
  spatial: boolean
  enhance: boolean
  tone: Tone
  toneAmount: number
  bass: number
  presence: number
  air: number
  width: number
  gainA: number
  gainB: number
  muteA: boolean
  muteB: boolean
  scoped: boolean
  a: number
  b: number
  fade: number
  repeat: Repeat
}
export type Mix = Settings & { bypass: boolean; matchLevel?:boolean; mixedSource?:boolean; restoredSource?:boolean }
export interface Stats {
  peak: number
  rms: number
  bass: number
  air: number
  presence: number
  bandwidth: number
  stereo: number
}
export interface Region {start:number;end:number;confidence:number}
export interface Analysis {
  pulse?: import('./beat').Pulse
  peaks: Float32Array
  stats: Stats
  regions: Region[]
}
export interface Moment {
  position: number
  playing: boolean
  peakL: number
  peakR: number
  ended: boolean
}
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))
export const TAU = Math.PI * 2
export function defaults(duration: number): Settings {
  return {
    mode:'orbit',elevation:0,tilt:0, period:8, beats:0, bpm:0, reverse:false, strength:78, room:16, alternateStrength:100,alternateRoom:0, distance:1.4, spatial:true,
    enhance:true, tone:'auto', toneAmount:65, bass:0, presence:0, air:0, width:108,
    gainA:100, gainB:100, muteA:false, muteB:false,
    scoped:false, a:0, b:duration, fade:.55, repeat:'off'
  }
}
export const baseStats: Stats = {peak:1,rms:.14,bass:0.38,air:.05,presence:.13,bandwidth:18500,stereo:.18}
export function seconds(t:number, fraction=0) {
  const safe = Number.isFinite(t) ? Math.max(0,t) : 0
  const x = Math.round(safe * 10**fraction+1e-8)/10**fraction
  return Math.floor(x/60).toString().padStart(2,'0') + ':' +
    (x%60).toFixed(fraction).padStart(fraction ? 3+fraction : 2, '0')
}
export function parseTime(s:string):number {
  const pieces = s.trim().replaceAll('：',':').replace(',','.').split(':')
  if (pieces.length>3 || !pieces.every((p,i)=>i===pieces.length-1 ? /^\d+(\.\d{1,4})?$/.test(p): /^\d+$/.test(p))) return NaN
  if (pieces.slice(1).some(p=>Number(p)>=60))return NaN
  return pieces.reduce((n,v)=>n*60+Number(v),0)
}
export function cleanSettings(settings:Partial<Settings>,duration:number): Settings {
  const p = defaults(duration), s = {...p,...settings}
  for(const k of Object.keys(p) as (keyof Settings)[]){
    if(typeof p[k]!==typeof s[k] || (typeof p[k]==='number' && !Number.isFinite(s[k]))) Object.assign(s,{[k]:p[k]})
  }
  if (!['orbit','swing','cross','fixed','stage'].includes(s.mode))s.mode='orbit'
  if(s.stage)s.stage=cleanStage(s.stage)
  if(s.mode==='stage'&&!s.stage)s.mode='orbit'
  s.elevation=clamp(s.elevation,-40,90)
  s.tilt=clamp(s.tilt,0,90)
  if (!['auto','vocal','warm','clear'].includes(s.tone))s.tone='auto'
  if (!['off','queue','track','region'].includes(s.repeat))s.repeat='off'
  if(s.mode==='fixed'&&settings.alternateStrength===undefined){s.alternateStrength=p.strength;s.alternateRoom=p.room}
  const gap = Math.min(duration,.1)
  s.a=clamp(s.a,0,duration-gap)
  s.b=clamp(s.b,s.a+gap,duration)
  if(s.b>duration-.001)s.b=duration
  if(!s.scoped && s.repeat==='region')s.repeat='off'
  s.period=clamp(s.period,1,32)
  if(![4,8,16,32].includes(s.beats)||s.bpm<40||s.bpm>240||Math.abs(s.period-s.beats*60/s.bpm)>.001){
    s.bpm=0;s.beats=0
  }
  s.distance=clamp(s.distance,.5,4)
  s.fade=clamp(s.fade,0,5)
  for (const k of ['room','strength','alternateRoom','alternateStrength','toneAmount'] as const)s[k]=clamp(s[k],0,100)
  for (const k of ['gainA','gainB','width'] as const)s[k]=clamp(s[k],0,150)
  for (const k of ['bass','presence','air'] as const)s[k]=clamp(s[k],-8,8)
  return s
}
// Fixed stereo has a different purpose from motion. Swap its own controls in both directions.
export function changed(current:Settings,patch:Partial<Settings>,duration:number){
  if(patch.mode&&(patch.mode==='fixed')!==(current.mode==='fixed')){
    patch={strength:current.alternateStrength,room:current.alternateRoom,
      alternateStrength:current.strength,alternateRoom:current.room,...patch}
  }
  if(patch.period!==undefined&&patch.beats===undefined)patch={...patch,beats:0,bpm:0}
  return cleanSettings({...current,...patch},duration)
}
// A job may supply defaults only for fields the listener hasn't touched since it started.
export class Edits {
  version=0
  private writes=new Map<keyof Settings,number>()
  record(patch:Partial<Settings>){
    ++this.version
    for(const key of Object.keys(patch) as (keyof Settings)[])this.writes.set(key,this.version)
  }
  untouched(since:number,patch:Partial<Settings>){
    return Object.fromEntries(Object.entries(patch).filter(([key])=>(this.writes.get(key as keyof Settings)??0)<=since)) as Partial<Settings>
  }
}
export const durationOf = (music:AudioData) => music.main[0].length/music.rate
export const isDual = (mode:Mode)=>mode==='cross' || mode==='fixed'
export function angleAt(s:Settings,t:number) {
  const origin = s.scoped ? s.a : 0
  const phase = TAU * (t-origin)/s.period
  const d = s.reverse?-1:1
  if (s.mode==='fixed') return -d*Math.PI*.5
  if (s.mode==='cross')return -d*Math.PI*.5*Math.cos(phase)
  if (s.mode==='swing')return d*Math.PI*.5*Math.sin(phase-1.09)
  return d*(phase-1.14)
}
export function automation(s:Settings,t:number) {
  if (!s.scoped) return 1
  if (t<s.a || t>=s.b) return 0
  if (!s.fade) return 1
  const x = Math.min(1,Math.min(t-s.a,s.b-t) / Math.min(s.fade,(s.b-s.a)*.5))
  return x*x*(3-2*x)
}
export function buffers(pcm:AudioData): ArrayBuffer[] {
  return Array.from(new Set([...pcm.main,...(pcm.aux??[]),...(pcm.reference??[]),...(pcm.stage?.parts.flat()??[])].map(c=>c.buffer as ArrayBuffer)))
}
export function copyStereo(y:Stereo,start?:number,end?:number):Stereo{
  const a=y[0].slice(start,end)
  return [a,y[0]===y[1]?a:y[1].slice(start,end)]
}
export function copyAudio(x:AudioData,prepared?:Stereo):AudioData {
  const source=x.reference??x.main
  const clone=(pair:Stereo)=>pair===source&&prepared?prepared:copyStereo(pair)
  return {main:clone(x.main),stage:x.stage&&{...x.stage,parts:x.stage.parts.map(clone)},aux:x.aux&&clone(x.aux),reference:x.reference&&clone(x.reference),kind:x.kind,rate:x.rate}
}
// Export window zero is local to the supplied block. Stem storage itself
// is compact, with file tracks padded only for the current worker window.
function fillParts(stage:StageAudio,offset:number,end:number,targets?:Stereo[],shifts?:number[]){
  return stage.parts.map((x,i):Stereo=>{
    const base=stage.source==='quartet'&&i<3?stage.from:(shifts?.[i+1]||0)
    const take=(index:number)=>{
      const len=end-offset,ch=x[index],first=Math.max(0,base-offset)
      const out=targets?targets[i][index].subarray(0,len):new Float32Array(len)
      if(targets)out.fill(0)
      if(first<len&&offset<base+ch.length)out.set(ch.subarray(offset+first-base,end-base),first)
      return out
    }
    const a=take(0)
    return [a,x[0]===x[1]?a:take(1)]
  })
}
// Only mixed single passes need the two seconds of effect history.
// Reference audio is for monitoring and does not leave the playback engine.
export const renderBlock=1152*12
const windowFrames=renderBlock*32
export function exportWindow(source:AudioData,from:number,to:number,warm:boolean,stream=false,shifts?:number[]):AudioData{
  const {rate,kind}=source,start=Math.round(from*rate)
  const offset=Math.max(0,start-(warm?Math.round(rate*2):0))
  const total=Math.min(source.main[0].length,Math.round(to*rate))
  const end=stream?Math.min(total,start+windowFrames):total
  return {main:copyStereo(source.main,offset,end),aux:source.aux&&copyStereo(source.aux,offset,end),
    stage:source.stage&&{...source.stage,parts:fillParts(source.stage,offset,end,undefined,shifts),from:0},
    kind,rate,offset,endFrame:end<total?total:undefined}
}
// Reuse the transferred storage. Both stereo channels can be views of one mono signal.
export function refillWindow(source:AudioData,slot:AudioData,shifts?:number[]){
  const start=(slot.offset??0)+slot.main[0].length
  const end=Math.min(start+windowFrames,slot.endFrame!)
  const fill=(input:Stereo,target:Stereo)=>{
    for(let c=0;c<(input[0]===input[1]?1:2);c++){
      const next=input[c].subarray(start,end)
      target[c]=target[c].subarray(0,next.length)
      target[c].set(next)
    }
    if(input[0]===input[1])target[1]=target[0]
  }
  fill(source.main,slot.main)
  if(source.aux&&slot.aux)fill(source.aux,slot.aux)
  if(source.stage&&slot.stage)slot.stage.parts=fillParts(source.stage,start,end,slot.stage.parts,shifts)
  slot.offset=start
  return slot
}
export function safeName(name:string){
  return name.replace(/[\x00-\x1f<>:"/\\|?*]/g,'-').trim().slice(0,102)||'Orbitone'
}
