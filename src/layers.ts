
import type {Studio} from './app'
import {basename,protectedFile} from './library'
import type {AudioData,Settings,Stereo} from './model'
import {arrange,extraFrom,MAX_TRACKS,type StageAudio,type StageMix} from './stage'
import type {Report} from './jobs'

// Converting a legacy two-stem project must preserve both its independent
// signals (the accompaniment is implicit) and its listening balance.
export function expand(m:AudioData,title:string,other:string,s:Settings){
  if(m.stage&&s.stage)return {data:m.stage,mix:s.stage}
  let names=[title],parts:Stereo[]=[]
  const voices=m.kind==='vocals'&&m.aux
  if(voices){
    names=['人声','伴奏']
    parts=[voices]
  }else if(m.aux){
    names.push(other||'B 轨');parts.push(m.aux)
  }
  const data:StageAudio={source:voices?'duet':'files',names,parts,from:0,to:m.main[0].length}
  const mix=arrange('wide',names.length,false)
  if(m.aux)mix.tracks.forEach((t,i)=>{
    const g=i?s.gainB:s.gainA
    t.gain=voices?g:Math.round(g*.68)
    t.mute=i?s.muteB:s.muteA
  })
  return {data,mix}
}
export function buildStage(m:AudioData,data:StageAudio):AudioData{
  return {kind:'original',rate:m.rate,main:m.main,reference:m.reference,stage:data}
}
export function placeTracks(data:StageAudio,mix:StageMix,parts:Stereo[],names:string[]){
  const n=data.names.length+parts.length
  if(n>MAX_TRACKS||names.length!==parts.length)throw Error('最多同时混音 6 条音轨。')
  const added=arrange(mix.look,n,data.source==='quartet').tracks.slice(data.names.length)
  const gain=Math.round(100/Math.sqrt(n))
  added.forEach(t=>{t.gain=gain})
  return {
    stage:{...data,names:[...data.names,...names],parts:[...data.parts,...parts]},
    layout:{...mix,focus:data.names.length,tracks:[...mix.tracks,...added]}
  }
}
export function dropTrack(data:StageAudio,mix:StageMix,i:number){
  if(i<extraFrom(data)||i>=data.names.length||data.names.length<=2)return
  return {
    stage:{...data,names:data.names.filter((_,j)=>j!==i),parts:data.parts.filter((_,j)=>j!==i-1)},
    layout:{...mix,focus:Math.min(i,data.names.length-2),tracks:mix.tracks.filter((_,j)=>j!==i)}
  }
}
export async function addFiles(a:Studio,files:File[],signal:AbortSignal,report:Report){
  const m=a.music
  const count=m.stage?.names.length??(m.aux?2:1)
  if(files.length+count>MAX_TRACKS)throw Error('现有 '+count+' 轨，还能添加 '+(MAX_TRACKS-count)+' 条。')
  if(files.some(file=>protectedFile(file.name)))throw Error('有文件无法直接编辑，请选择可解码的音频。')
  const {data,mix}=expand(m,a.song.title,a.pairTitle,a.s)
  const frames=m.main[0].length
  const parts:Stereo[]=[],names:string[]=[]
  let size=[m.main,...data.parts].reduce((n,t)=>n+t[0].byteLength+t[1].byteLength,0)
  let trimmed=false
  for(const file of files){
    report(100*names.length/files.length,'添加 '+(names.length+1)+' / '+files.length+' · '+file.name)
    const pcm=await a.engine.decode(file)
    signal.throwIfAborted()
    const n=Math.min(frames,pcm[0].length)
    size+=n*8
    if(size>640*1024**2)throw Error('解码后的多轨总量超过 640 MB。请缩短音频或减少轨道，现有混音未改变。')
    trimmed||=n<pcm[0].length
    const clean=(ch:Float32Array)=>{
      const x=ch.length===n?ch:ch.slice(0,n)
      for(let i=0;i<n;i++)if(!Number.isFinite(x[i]))x[i]=0
      return x
    }
    const l=clean(pcm[0])
    parts.push([l,pcm[0]===pcm[1]?l:clean(pcm[1])])
    names.push(basename(file.name).slice(0,145)||'音轨 '+(count+names.length+1))
  }
  const result=placeTracks(data,mix,parts,names)
  // A short take outside a selected excerpt would otherwise be inaudible.
  let cued=false
  if(a.s.scoped)parts.forEach(([x],i)=>{
    const start=Math.round(m.rate*a.s.a)
    if(x.length<=start&&start+x.length<=frames){
      result.layout.tracks[data.names.length+i].start=start/m.rate
      cued=true
    }
  })
  return {...result,trimmed,cued}
}
