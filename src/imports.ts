import {audioFile,basename,describe,lyricTarget,lyricsFile,parseLrc,protectedFile,readLrc,type Song} from './library'
import type {Studio} from './app'
import {toast,openPanel,close,dialogPage} from './dialog'
import {$,bind,field,disabled,setText} from './screen'
import {esc} from './icons'

// Only the first playable item becomes current. Decode ambiguous formats and lyric targets
// before storing them, but keep metadata-only import for the rest of a large playlist.
export async function importFiles(a:Studio,files:File[]){
  if(!files.length)return
  if(a.importing||a.busy||a.tasks.locked){toast('已有音频任务，请完成后再导入。',true);return}
  a.importing=true
  const control=$('import')
  control.setAttribute('aria-busy','true')
  disabled('import',true)
  const lyrics=files.filter(f=>lyricsFile(f.name)),audios=files.filter(f=>!lyricsFile(f.name))
  const tracks:Song[]=[],failures:string[]=[]
  const names=new Set(lyrics.map(f=>basename(f.name).toLowerCase()))
  const started=Date.now(),original=a.song
  let stored=true,added=0,processed=0,lastRefresh=0
  try{
    for(const f of audios){
      try{
        if(protectedFile(f.name)){failures.push(f.name+' 使用平台专用格式。');continue}
        if(!audioFile(f)||!f.size){failures.push(f.name+' 无法识别为音频。');continue}
        if(f.size>450*1024**2){failures.push(f.name+' 超过 450 MB。');continue}
        const existing=await a.library.match(f)
        if(existing&&tracks.includes(existing))continue
        if(existing===a.song&&a.ready){tracks.push(existing);if(a.isLibrary)a.panels.showLibrary(false);continue}
        const item=existing??await describe(f)
        if(item.duration>1800){failures.push(f.name+' 超过 30 分钟。');continue}
        const first=!tracks.length
        const main=first||!item.duration||names.has(basename(f.name).toLowerCase())?await a.engine.decode(f):undefined
        if(main)item.duration=main[0].length/a.engine.rate
        if(first){
          if(a.song!==original||a.tasks.locked)throw Error('已切换歌曲')
          if(!await a.load(item,false,false,main)){
            if(a.library.temporaryMix(a.song))return
            failures.push(f.name+' 解码失败。');continue
          }
          if(a.isLibrary)a.panels.showLibrary(false)
        }
        if(!existing){
          item.added=started-added
          if(!await a.library.add(item,f,added))stored=false
          added++
        }
        tracks.push(item)
      }catch{failures.push(f.name+' 读取失败，原有文件已保留。')}
      finally{
        processed++
        if(audios.length>1&&performance.now()-lastRefresh>160){
          lastRefresh=performance.now()
          setText('importCount',processed+' / '+audios.length)
          if(a.isLibrary)a.panels.list()
        }
      }
    }
    if(tracks.length&&(!stored||added!==1||audios.length>1))toast(stored?(added?'已添加到音乐库，共 '+added+' 首':'已打开音乐库中的歌曲'):'存储空间不足，仅本次可用',!stored)
    for(const f of lyrics){
      try{
        const text=await readLrc(f)
        const target=audios.length?lyricTarget(f,tracks):lyrics.length===1?original:lyricTarget(f,a.library.items)
        if(!target||!parseLrc(text).length){failures.push(f.name+' 没有唯一匹配的音频或有效时间标签。');continue}
        if(target===a.song){
          a.addLyrics(text)
          if(dialogPage()==='lyrics')a.panels.lyrics()
        }
        else{
          target.lyrics=text
          if(!await a.library.put(target))failures.push(f.name+' 仅本次可用，未能保存。')
        }
      }catch{failures.push(f.name+' 无法读取，请检查歌词文件。')}
    }
    if(failures.length){
      if(dialogPage()){toast('有 '+failures.length+' 个文件未能导入。'+failures[0],true,6000);return}
      const encrypted=audios.some(f=>protectedFile(f.name))
      openPanel('unsupported',encrypted?'需要可编辑的音频文件':'有些文件无法导入','FileAudio',
        '<p class="hint">'+(encrypted?'网易云 .ncm 等专用格式无法在此网页中直接处理。请使用你有权编辑的标准音频，改文件后缀无法改变格式。':'请检查文件是否完整。同批歌词只会匹配成功导入的同名音频。')+'</p>'+
        '<ul class="errors">'+failures.slice(0,5).map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul>'+
        '<div class="form-actions"><button id="retryImport" class="action primary">重新选择文件</button></div>')
      bind('retryImport',()=>{close();field('files').click()})
    }
  }finally{
    a.importing=false;control.removeAttribute('aria-busy')
    disabled('import',false);setText('importCount','')
    if(a.isLibrary)a.panels.list()
  }
}
