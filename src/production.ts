import {site} from './site'
import {measureQuartet,balance} from './balance'
import {arrange,drySum,mixedStage,looks,type StageAudio,type Look,type StageMix} from './stage'
import {clamp,seconds,type Analysis,type AudioData,type Settings,type Stereo} from './model'
import type {Song} from './library'
import {renderFile,runModel,type Report} from './jobs'

export const stemNames=['人声','鼓组','贝斯','其他乐器']
export const maxSplitSeconds=420
const scope=(s:Settings,duration:number)=>s.scoped?[s.a,s.b]:[0,duration]
const meter=(report:Report,a:number,b:number):Report=>(progress,text)=>report(a+(b-a)*progress*.01,text)
const at=(song:Stereo,first:number,last:number):Stereo=>[song[0].subarray(first,last),song[1].subarray(first,last)]
const level=(pcm:Stereo,start=0,end=pcm[0].length)=>{
  let sum=0
  for(let i=start;i<end;i+=8)sum+=pcm[0][i]**2+pcm[1][i]**2
  return Math.sqrt(sum/Math.max(1,2*Math.ceil((end-start)/8)))
}
export function repairCandidate(song:Pick<Song,'quality'|'format'|'sourceRate'>,a:Analysis){
  const q=Number.parseFloat(song.quality)
  const st=a.stats
  // Silence, sub-band sources and an intentional dark spectrum are weak
  // evidence. Require both a lossy, low bitrate file and a measured cutoff.
  return /^(MP3|AAC|M4A|WMA|OGG|OPUS)$/.test(song.format)&&song.quality.includes('kbps')&&q>0&&q<=128
    &&(!song.sourceRate||song.sourceRate>=32000)&&st.bandwidth>=6000&&st.bandwidth<15400&&st.rms>.003
}
// Accept only a correlated estimate. Add a restrained high-frequency delta
// with cosine edges, protecting low-frequency timing and the dry surroundings.
export function blendRepair(src:Stereo,repair:Stereo,first:number,rate:number):Stereo|undefined{
  const n=repair[0].length
  let ref=0,sum=0,dot=0
  for(let i=0;i<n;i+=2)for(let c=0;c<2;c++){
    const a=src[c][i+first],b=repair[c][i]
    ref+=a*a;sum+=b*b;dot+=a*b
  }
  if(!Number.isFinite(sum)||sum<1e-7||ref<1e-7||dot/Math.sqrt(ref*sum)<.84)return
  const ratio=clamp(Math.sqrt(ref/sum),.8,1.25)
  const out:Stereo=[src[0].slice(),src[1].slice()]
  const k=1-Math.exp(-2*Math.PI*3800/rate),fade=Math.max(1,Math.min(.055*rate,n*.4))
  for(let c=0;c<2;c++){
    let lp=0
    for(let i=0;i<n;i++){
      const diff=repair[c][i]*ratio-src[c][first+i]
      lp+=k*(diff-lp)
      const edge=Math.min(i,n-1-i)/fade
      const weight=edge<1?.5-.5*Math.cos(Math.PI*edge):1
      out[c][i+first]+=.48*weight*(diff-lp)
    }
  }
  return out
}
export function plan(a:Analysis,current:Settings,duration:number,stage?:StageAudio,vocal=false,style?:Look){
  const {stats,pulse}=a
  const look:Look=style??(stage?.source==='files'?'wide':vocal?(stats.presence<.15?'intimate':'studio'):
     stats.stereo>.51?'wide':'cinema')
  const strong=look==='cinema',near=look==='intimate'
  const [first,last]=scope(current,duration)
  const velocity=strong?7:near?12:9
  const beats=pulse&&pulse.strength>.25?[4,8,16,32].reduce((best,n)=>
    Math.abs(n*pulse.beat-velocity)<Math.abs(best*pulse.beat-velocity)?n:best,8):0
  const bpm=beats?pulse!.bpm:0
  const span=last-first
  const period=beats?60*beats/bpm:current.scoped&&span>=3?span/Math.max(1,Math.round(span/velocity)):velocity
  const multi=stage?arrange(look,stage.names.length,stage.source==='quartet',vocal):undefined
  if(multi&&current.stage&&current.stage.tracks.length===multi.tracks.length){
    // Reposition a hand-built scene without discarding the balance.
    multi.tracks.forEach((t,i)=>{
      const old=current.stage!.tracks[i]
      Object.assign(t,{gain:old.gain,mute:old.mute,solo:old.solo,start:old.start,low:old.low,mid:old.mid,high:old.high})
    })
  }
  const crowded=stats.peak>.975||stats.rms>.22
  const lowHeadroom=stats.rms>.28
  const patch:Partial<Settings>={
    stage:multi,mode:stage?'stage':'orbit',period,beats,bpm,reverse:false,spatial:true,enhance:true,
    strength:stats.stereo>.73?49:strong?80:near?59:68,
    distance:near?1.15:strong?1.6:1.4,room:near?8:stats.stereo>.53?10:strong?19:13,
    elevation:stage?0:6,tilt:stage?0:strong?52:18,
    tone:near?'vocal':'auto',toneAmount:lowHeadroom?30:crowded?44:stats.bandwidth<10000?48:62,
    bass:stats.bass>.52?-.6:0,presence:vocal&&stats.presence<.13?.5:0,air:stats.air>.17?-.7:0,
    width:stats.stereo>.48?98:stats.stereo<.12?110:102,
    gainA:100,gainB:100,muteA:false,muteB:false
  }
  return {patch,look}
}
export function extraction(from:number,to:number,duration:number,rate:number,selectedOnly=false){
  if(!selectedOnly&&duration<=maxSplitSeconds)return [0,duration]
  const limit=Math.round(maxSplitSeconds*rate),last=Math.round(to*rate)
  const first=Math.round(from*rate)
  const extra=Math.min(rate,Math.max(0,Math.floor((limit-last+first)/2)))
  return [Math.max(0,first-extra)/rate,Math.min(Math.round(duration*rate),last+extra)/rate]
}
export function needsQuartet(data:StageAudio|undefined,first:number,last:number){
  return !data||data.source==='quartet'&&(first<data.from||last>data.to)
}
export async function quartet(input:AudioData,from:number,to:number,signal:AbortSignal,progress:Report){
  const {rate,main}=input
  const first=Math.max(0,Math.round(from*rate)),last=Math.min(main[0].length,Math.round(to*rate))
  if(last-first<rate*.25)throw Error('片段太短，建议使用整曲分轨。')
  if(last-first>rate*maxSplitSeconds)throw Error('四轨分离一次可处理 7 分钟，请先选一段。')
  const parts=await runModel('quartet',at(main,first,last),rate,signal,progress,true)
  if(parts.length!==3||parts.some(t=>t.some(c=>c.length!==last-first)))throw Error('分轨长度不一致，已保留原音。')
  const data:StageAudio={source:'quartet',names:stemNames.slice(),from:first,to:last,parts}
  return data
}
interface Input {
  music:AudioData;song:Song;analysis:Analysis;settings:Settings;style?:Look;pairTitle?:string
}
export interface RecordMix {
  music:AudioData
  patch:Partial<Settings>
  notes:string[]
  restored:string
  listen:number
  look:Look
}
const cancel=(e:unknown,signal:AbortSignal)=>{
  signal.throwIfAborted()
  if(e instanceof DOMException&&e.name==='AbortError')throw e
}
export async function produce({music,song,analysis,settings,style,pairTitle}:Input,signal:AbortSignal,report:Report):Promise<RecordMix>{
  const rate=music.rate,duration=music.main[0].length/rate
  const [from,to]=scope(settings,duration)
  const notes:string[]=[]
  const first=Math.round(from*rate),last=Math.min(music.main[0].length,Math.round(to*rate))
  const rms=level(music.main,first,last)
  if(rms<1e-6&&!music.stage&&!music.aux)throw Error('这段声音接近静音，请试听后调整范围。')
  report(1,'检查音源、节奏与电平')
  let restored=''
  const requested=repairCandidate(song,analysis)&&!music.reference
  const roomForRepair=to-from<=('gpu' in navigator?32:5)
  const repair=requested&&roomForRepair&&to-from>.45&&!music.aux&&!music.stage
  if(repair){
    try{
      const result=await runModel('apollo',at(music.main,first,last),rate,signal,meter(report,2,26))
      const corrected=blendRepair(music.main,result,first,rate)
      if(corrected){
        restored='高频修复　'+seconds(from,1)+' – '+seconds(to,1)
        music={...music,main:corrected,reference:music.main}
        notes.push('检测到低码率和高频衰减，已轻度补偿高频。')
      }else notes.push('修复试听与原音差异较大，已保留原录音。')
    }catch(e){cancel(e,signal);notes.push('本地修复不可用，保留原录音继续混音。')}
  }else notes.push(music.reference?'保留已应用的修复。':requested?
    '保留当前音源。可在分轨前选一段尝试深度修复。':'保留原音色，根据频谱和电平调节均衡。')
  signal.throwIfAborted()
  const start=repair?26:3
  let stage=music.stage
  if(!stage&&music.kind==='pair'&&music.aux){
    stage={source:'files',parts:[music.aux],names:[song.title,pairTitle||'B 轨'],from:0,to:music.main[0].length}
  }
  const partial=needsQuartet(stage,first,last)
  if(partial&&duration>=.25&&last-first<=Math.round(rate*maxSplitSeconds)){
    // Keep the phone's peak memory tied to the requested excerpt. The
    // regular four-stem command and full-track selection still split all.
    const mobile=!!site&&settings.scoped&&matchMedia('(pointer: coarse)').matches
    const [head,tail]=extraction(from,to,duration,rate,mobile)
    try{
      const fresh=await quartet(music,head,tail,signal,meter(report,start,69))
      stage=stage?{...fresh,names:stage.names,parts:[...fresh.parts,...stage.parts.slice(3)]}:fresh
      if(music.stage)notes.push('已为新选段重新分轨，保留添加的音轨。')
      if(head>0||tail<duration)notes.push(mobile?'选段外的声音留在其他乐器轨。':'长音频仅对选段附近分轨，其余声音归入其他乐器。')
    }catch(e){
      cancel(e,signal)
      if(stage)throw Error('无法为新选段分轨，已保留之前的分轨和手动调整。')
      notes.push(site?'这次使用立体声空间处理。四轨模型未能运行，请检查网络或选取较短的片段重试。':'四轨模型未能运行，已改用立体声空间处理。可检查本地模型后重试。')
    }
  }else if(!stage)notes.push(duration<.25?'短音效采用立体声空间处理。':'长音频采用立体声空间处理。选取 7 分钟内片段可分轨。')
  else if(partial)notes.push('沿用之前的局部分轨。分轨范围外的声音归入其他乐器。')
  signal.throwIfAborted()
  report(69,'核对各轨电平和频段重叠')
  const measured=stage&&measureQuartet(music.main,stage,rate,first,last)
  const vocal=!!measured?.vocal
  const {patch,look}=plan(analysis,settings,duration,stage,vocal,style)
  if(stage&&settings.stage)notes.push('保留已有的 '+stage.names.length+' 轨音量、独听、起点和均衡。')
  else if(measured&&patch.stage)balance(patch.stage,measured,notes,patch)
  else if(stage)notes.push('沿用已有的 '+stage.names.length+' 条音轨。')
  if(music.aux&&patch.stage){
    patch.stage.tracks.forEach((t,i)=>{
      t.gain=Math.round((music.kind==='pair'?.68:1)*(i?settings.gainB:settings.gainA))
      t.mute=i?settings.muteB:settings.muteA
    })
  }
  if(stage)music={main:music.main,rate,kind:'original',reference:music.reference,stage:{...stage,notes}}
  else if(music.aux)Object.assign(patch,{gainA:settings.gainA,gainB:settings.gainB,muteA:settings.muteA,muteB:settings.muteB})
  const listen=settings.scoped?settings.a:analysis.regions[0]?.start??0
  notes.push(looks[look]+'，'+(patch.beats?patch.beats+' 拍一轮。':patch.period!.toFixed(1)+' 秒一轮。'))
  return {music,patch,notes,restored,listen,look}
}

export function stageZeroBalance(s:StageMix){
  return !mixedStage(s)
}
export async function masterFile(m:AudioData,s:Settings,stats:Analysis['stats'],signal:AbortSignal,report:Report,trim=1){
  const [from,to]=scope(s,m.main[0].length/m.rate)
  const mixedSource=m.stage?!drySum(m.stage)||!s.stage||!stageZeroBalance(s.stage):
    m.kind==='pair'||s.muteA||s.muteB||s.gainA!==100||s.gainB!==100
  const mix={...s,bypass:false,mixedSource}
  return renderFile(m,mix,stats,'flac',from,to,'mix',signal,meter(report,70,96),1,s.scoped,true,trim,Math.round(to*m.rate)-Math.round(from*m.rate)>m.rate*maxSplitSeconds)
}
