import {readDemo,site} from './site'
import {channelBlob,unpack} from './prepare'
import {parseBlob,selectCover} from 'music-metadata'
import {validAudio,type StageAudio} from './stage'
import type {Settings,AudioData,Stereo} from './model'
export interface Song {
  id:string;title:string;artist:string;format:string;quality:string;duration:number;size:number
  fileName:string;added:number;favorite:boolean;demo?:string;cover?:string;settings?:Settings
  lyrics?:string; sourceRate?:number;channels?:number;album?:string;position?:number;hasMix?:boolean;modified?:number
}
export interface Line {time:number;text:string}
export function parseLrc(raw:string):Line[]{
  const offset=Number(raw.match(/\[offset\s*:\s*([+-]?\d+)]/i)?.[1]||0)*.001
  const lines:Line[]=[]
  for(const line of raw.split(/\r?\n/)){
    const text=line.replace(/\[[^\]]*\]|<\d+:\d{1,2}(?:\.\d+)?>/g,'').trim()
    const matches=line.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,4}))?]/g)
    for(const m of matches)lines.push({time:Math.max(0,Number(m[1])*60+Number(m[2])+Number('0.'+(m[3]||'0'))-offset),text})
  }
  return lines.sort((a,b)=>a.time-b.time)
}
export function lineAt(lines:Line[],t:number){
  let lo=0,hi=lines.length
  while(lo<hi){
    const mid=(lo+hi)>>1
    if(lines[mid].time<=t)lo=mid+1
    else hi=mid
  }
  return lo-1
}
export function demoList():Song[]{
  return ['solar','harbor'].map((key,i)=>({
    id:key,title:i?'Still Harbor':'Solar Drift',artist:'Orbitone',format:'MP3',quality:'320 kbps',sourceRate:48000,
    channels:2,duration:i?72:84,size:site?.demoBytes[key]??Math.round(ORBIT_DEMOS[key].split(',')[1].length*.75),
    fileName:(i?'Still Harbor':'Solar Drift')+'.mp3',added:2-i,favorite:false,demo:key
  }))
}
export function local<T>(key:string,fallback:T):T{
  try{return JSON.parse(localStorage.getItem('orbitone.v1.'+key)??'null')??fallback}catch{return fallback}
}
export function keep(key:string,x:unknown){try{localStorage.setItem('orbitone.v1.'+key,JSON.stringify(x))}catch{}}
export const extension=(s:string)=>(s.includes('.')?s.split('.').pop()||'':'').toLowerCase()
export const basename=(s:string)=>s.replace(/\.[^.]*$/,'').trim()
export const protectedFile=(s:string)=>['ncm','qmc','qmc0','qmcflac','qmcogg','mflac','kgg','kgm','kwm','vpr'].includes(extension(s))
export const lyricsFile=(s:string)=>['lrc','txt'].includes(extension(s))
export const audioFile=(file:File)=>/^(audio|video)\//.test(file.type)||['flac','mp3','wav','wave','m4a','aif','aiff','opus','ogg','oga','aac','amr','webm','mp4','mpga','mov','mka','mkv','wma','caf','alac','ac3','m4b','ape','wv','avi','m4v','flv','au','dts','m2ts','ts','mp2','aifc','ogg','mpc','mpg','mpeg','dsf','dff'].includes(extension(file.name))
// Names, timestamps and byte counts are only a shortlist. Bound memory even on large collisions.
export async function identical(a:Blob,b:Blob){
  if(a.size!==b.size)return false
  const block=1024*1024
  for(let offset=0;offset<a.size;offset+=block){
    const [x,y]=await Promise.all([a,b].map(async f=>new Uint8Array(await f.slice(offset,offset+block).arrayBuffer())))
    if(x.length!==y.length)return false
    for(let i=0;i<x.length;i++)if(x[i]!==y[i])return false
  }
  return true
}
export function lyricTarget(file:File,tracks:Song[],explicit?:Song){
  const name=basename(file.name).toLowerCase()
  const matches=tracks.filter(s=>basename(s.fileName).toLowerCase()===name)
  return matches.length===1?matches[0]:matches.length?undefined:explicit
}
export async function readLrc(file:File){
  if(file.size>2*1024**2)throw Error('歌词文件太大，请选择小于 2 MB 的 LRC。')
  const data=await file.arrayBuffer()
  let text=new TextDecoder().decode(data)
  if(text.includes('\ufffd'))try{text=new TextDecoder('gb18030').decode(data)}catch{}
  return text
}
function artwork(pic:Uint8Array,format:string){
  if(pic.length>6*1024*1024 || !/^image\/(jpe?g|png|webp)$/i.test(format))return
  let data=''
  for(let i=0;i<pic.length;i+=16384)data+=String.fromCharCode(...pic.subarray(i,i+16384))
  return 'data:'+format+';base64,'+btoa(data)
}
export async function describe(file:File):Promise<Song>{
  const parts=basename(file.name).split(/\s+-\s+/)
  const id=crypto.randomUUID?.()||Date.now()+'-'+Math.random()
  const item:Song={
    id,fileName:file.name,modified:file.lastModified,title:parts.length>1?parts.slice(1).join(' - '):parts[0],
    artist:parts.length>1?parts[0]:'本地音频',format:extension(file.name).toUpperCase().slice(0,8)||'音频',
    quality:'',size:file.size,duration:0,added:Date.now(),favorite:false
  }
  try{
    const {common,format}=await parseBlob(file,{duration:true,skipPostHeaders:true})
    if(common.title)item.title=common.title
    if(common.artist)item.artist=common.artist
    if(common.album)item.album=common.album
    const image=selectCover(common.picture)
    if(image)item.cover=artwork(image.data,image.format)
    item.duration=Number.isFinite(format.duration)?format.duration||0:0
    item.sourceRate=format.sampleRate;item.channels=format.numberOfChannels
    item.quality=format.lossless?(format.bitsPerSample?format.bitsPerSample+' bit':'无损'):(format.bitrate?Math.round(format.bitrate/1000)+' kbps':'')
    const lyric=common.lyrics?.find(entry=>entry.text?.includes('['))?.text
    if(lyric && lyric.length<500000 && parseLrc(lyric).length)item.lyrics=lyric
  }catch{/* Decoding is authoritative when a container has unusual metadata. */}
  return item
}
export function cover(song:Song){
  if(song.demo)return ORBIT_ART[song.demo]
  if(song.cover)return song.cover
  const hues=['#ca8352','#c090bd','#669fad','#7a8ed5','#ac8661','#b06b6b','#8ea273']
  const h=Array.from(song.title).reduce((k,c)=>(Math.imul(k,31)+c.charCodeAt(0))>>>0,7)
  const value=hues[h%hues.length]
  let rings=''
  for(let i=0;i<23;i++){
    rings+='<ellipse cx="'+(52+Math.sin(i*.157+h%7)*8).toFixed(2)+'" cy="50" rx="'+(19+.99*i)+'" ry="'+(28-.24*i)+'" transform="rotate('+((h%160)+i*3)+' 50 50)" fill="none" stroke="'+value+'" stroke-width=".85"/>'
  }
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#222226"/>'+rings+'<circle cx="50" cy="50" r="4" fill="'+value+'"/></svg>')
}

interface SavedMix {
  kind:AudioData['kind'];rate:number;frames:number;pairTitle:string;restoration:string
  restored?:[Blob,Blob];aux?:[Blob,Blob]
  stage?:Omit<StageAudio,'parts'>&{parts:[Blob,Blob][]}
}
function serialize(ch:Stereo):[Blob,Blob]{
  const a=channelBlob(ch[0])
  return [a,ch[0]===ch[1]?a:channelBlob(ch[1])]
}
async function deserialize(ch:[Blob,Blob]):Promise<Stereo>{
  if(ch[0]===ch[1]){const a=await unpack(ch[0]);return [a,a]}
  return Promise.all([unpack(ch[0]),unpack(ch[1])])
}
// Keep metadata separate: changing the current interval never rewrites a track's media.
export class Library {
  items:Song[]=demoList()
  private db?:IDBDatabase
  private volatile=new Map<string,Blob>()
  // A failed mix must never be advertised by an unrelated position or favorite save.
  private pending=new WeakMap<Song,Promise<boolean>>()
  private unsaved=new WeakSet<Song>()
  async match(file:File){
    for(const song of this.items){
      if(song.demo||song.fileName!==file.name||song.size!==file.size||song.modified!==file.lastModified)continue
      const source=await this.read(song).catch(()=>undefined)
      if(source&&await identical(source,file))return song
    }
  }
  get saved(){return !!this.db}
  async open(){
    try{
      const db=await new Promise<IDBDatabase>((resolve,reject)=>{
        const request=indexedDB.open('orbitone-workstation',2)
        request.onupgradeneeded=()=>{
          const store=request.result
          if(!store.objectStoreNames.contains('tracks'))store.createObjectStore('tracks',{keyPath:'id'})
          if(!store.objectStoreNames.contains('originals'))store.createObjectStore('originals')
          if(!store.objectStoreNames.contains('mixes'))store.createObjectStore('mixes')
        }
        request.onsuccess=()=>resolve(request.result)
        request.onerror=()=>reject(request.error)
        request.onblocked=()=>reject(Error('音乐库正被另一页面占用。'))
      })
      this.db=db;db.onversionchange=()=>{db.close();this.db=undefined}
      const saved=await new Promise<Song[]>((resolve,reject)=>{
        const q=db.transaction('tracks').objectStore('tracks').getAll()
        q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)
      })
      const demo=this.items.map(s=>({...s,...saved.find(t=>t.id===s.id)}))
      this.items=[...saved.filter(s=>!s.demo).sort((a,b)=>b.added-a.added),...demo]
    }catch{this.db=undefined}
  }
  private write(song:Song,file?:Blob,remove=false){
    const db=this.db
    return new Promise<void>((resolve,reject)=>{
      if(!db){reject(Error('本机存储不可用'));return}
      const tx=db.transaction(remove?['tracks','originals','mixes']:file?['tracks','originals']:['tracks'],'readwrite')
      tx.oncomplete=()=>resolve()
      tx.onerror=tx.onabort=()=>reject(tx.error)
      try{
        if(remove){tx.objectStore('tracks').delete(song.id);tx.objectStore('originals').delete(song.id);tx.objectStore('mixes').delete(song.id)}
        else {tx.objectStore('tracks').put(song);if(file)tx.objectStore('originals').put(file,song.id)}
      }catch(error){try{tx.abort()}catch{}reject(error)}
    })
  }
  saveMix(song:Song,pcm:AudioData,pairTitle:string,restoration:string){
    const hasMix=!!(pcm.reference||pcm.aux||pcm.stage)
    const db=this.db
    const write=new Promise<boolean>((resolve,reject)=>{
      if(!db||this.volatile.has(song.id)){resolve(false);return}
      const saved:SavedMix={
        kind:pcm.kind,rate:pcm.rate,frames:pcm.main[0].length,pairTitle,restoration,
        stage:pcm.stage?{...pcm.stage,parts:pcm.stage.parts.map(serialize)}:undefined,
        restored:pcm.reference?serialize(pcm.main):undefined,aux:pcm.aux?serialize(pcm.aux):undefined
      }
      const tx=db.transaction(['tracks','mixes'],'readwrite')
      tx.oncomplete=()=>resolve(true)
      tx.onabort=()=>resolve(false)
      try{
        tx.objectStore('tracks').put({...song,hasMix})
        if(hasMix)tx.objectStore('mixes').put(saved,song.id)
        else tx.objectStore('mixes').delete(song.id)
      }catch(error){try{tx.abort()}catch{}reject(error)}
    }).catch(()=>false).then(ok=>{
      if(ok)song.hasMix=hasMix
      if(this.pending.get(song)===write){
        this.pending.delete(song)
        if(ok)this.unsaved.delete(song)
        else this.unsaved.add(song)
      }
      return ok
    })
    this.pending.set(song,write)
    return write
  }
  async settled(song:Song){
    while(this.pending.has(song))await this.pending.get(song)
    return !this.unsaved.has(song)
  }
  temporaryMix(song:Song){return this.unsaved.has(song)}
  async previousSettings(song:Song){
    if(!this.db||this.volatile.has(song.id))return
    const db=this.db
    return new Promise<Settings|undefined>((resolve,reject)=>{
      const request=db.transaction('tracks').objectStore('tracks').get(song.id)
      request.onsuccess=()=>resolve(request.result?.settings)
      request.onerror=()=>reject(request.error)
    })
  }
  discardChanges(song:Song,previous?:Settings){
    this.unsaved.delete(song)
    song.settings=previous
  }
  async readMix(song:Song,frames:number,rate:number){
    await this.settled(song)
    const db=this.db
    if(!song.hasMix||!db||this.volatile.has(song.id))return
    const saved=await new Promise<SavedMix|undefined>((resolve,reject)=>{
      const q=db.transaction('mixes').objectStore('mixes').get(song.id)
      q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)
    })
    if(!saved || saved.rate!==rate || frames!==saved.frames)return
    const [restored,aux]=await Promise.all([saved.restored&&deserialize(saved.restored),saved.aux&&deserialize(saved.aux)])
    if(restored?.some(c=>c.length!==frames)||(saved.kind!=='original'&&!aux)||
       (saved.kind==='vocals'&&aux?.some(c=>c.length!==frames)))return
    let stage:StageAudio|undefined
    if(saved.stage){
      const {parts,...description}=saved.stage
      if(!Array.isArray(parts)||!parts.length||parts.length>5||saved.kind!=='original')return
      stage={...description,parts:await Promise.all(parts.map(deserialize))}
      if(!validAudio(stage,frames))return
    }
    return (original:Stereo)=>{
      const music:AudioData={kind:saved.kind,rate,stage,main:restored??original,aux,reference:restored?original:undefined}
      return {music,pairTitle:saved.pairTitle,restoration:saved.restoration}
    }
  }
  async put(song:Song){
    if(!await this.settled(song)||this.volatile.has(song.id)||!this.items.includes(song))return false
    try{await this.write(song);return true}catch{return false}
  }
  async add(song:Song,file:Blob,at=0){
    this.items.splice(at,0,song)
    try{await this.write(song,file);return true}catch{this.volatile.set(song.id,file);return false}
  }
  async delete(song:Song){
    if(song.demo)return
    await this.pending.get(song)
    if(this.db&&!this.volatile.has(song.id))await this.write(song,undefined,true)
    this.volatile.delete(song.id)
    this.items=this.items.filter(t=>t.id!==song.id)
  }
  async read(song:Song,signal?:AbortSignal):Promise<Blob>{
    if(song.demo)return readDemo(song.demo,signal)
    if(this.volatile.has(song.id))return this.volatile.get(song.id)!
    const db=this.db
    if(!db)throw Error('音频不可用，请重新导入。')
    return new Promise((resolve,reject)=>{
      const req=db.transaction('originals').objectStore('originals').get(song.id)
      req.onsuccess=()=>req.result?resolve(req.result):reject(Error('找不到歌曲文件，请重新导入。'))
      req.onerror=()=>reject(req.error)
    })
  }
}
