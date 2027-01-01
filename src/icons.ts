import {
  Activity, AudioLines, ArrowLeftRight, Check, ChevronRight, CircleHelp, CloudOff, Captions,
  Disc3, Download, Ellipsis, FileAudio, Headphones, Heart, Info, Layers,
  LibraryBig, ListMusic, LoaderCircle, Maximize, Mic2, Minimize, Music, Orbit,
  Pause, Play, Plus, Repeat, Repeat1, RotateCcw, RotateCw, ScanLine,
  Search, Settings2, SkipBack, SkipForward, SlidersHorizontal, Sparkles, Trash2, Upload,
  Volume1, Volume2, VolumeX, WandSparkles, X, Undo2, Scissors, ArrowLeft,
  ListStart, FileUp, CircleCheck, MoveRight, Save, TriangleAlert, ChartNoAxesColumn, ZoomIn,
  ZoomOut, Sun, Moon, Monitor
} from 'lucide'
const icons={
  Activity, AudioLines, ArrowLeftRight, Check, ChevronRight, CircleHelp, CloudOff, Captions,
  Disc3, Download, Ellipsis, FileAudio, Headphones, Heart, Info, Layers,
  LibraryBig, ListMusic, LoaderCircle, Maximize, Mic2, Minimize, Music, Orbit,
  Pause, Play, Plus, Repeat, Repeat1, RotateCcw, RotateCw, ScanLine,
  Search, Settings2, SkipBack, SkipForward, SlidersHorizontal, Sparkles, Trash2, Upload,
  Volume1, Volume2, VolumeX, WandSparkles, X, Undo2, Scissors, ArrowLeft,
  ListStart, FileUp, CircleCheck, MoveRight, Save, TriangleAlert, ChartNoAxesColumn, ZoomIn,
  ZoomOut, Sun, Moon, Monitor
}
export type Glyph=keyof typeof icons
export function icon(name:Glyph,size=18,solid=false){
 const paths=icons[name].map(([tag,attrs])=>{
   const attr=Object.entries(attrs).filter(([key])=>key!=='key').map(([key,value])=>key+'="'+value+'"').join(' ')
   return '<'+tag+' '+attr+'/>'
 }).join('')
 return '<svg class="icon icon-'+name+'" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="'+(solid?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(solid?1.45:1.8)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths+'</svg>'
}
export const paths={
  orbit:'<ellipse cx="20" cy="16" rx="18.2" ry="8.4" transform="rotate(-24 20 16)"/><circle cx="20" cy="16" r="8.2"/><circle cx="33.8" cy="6.8" r="2.6" fill="currentColor" stroke="none"/>',
  swing:'<path d="M4 11h31m-6-6 6 6-6 6M36 21H5m6-6-6 6 6 6"/>',
  cross:'<path d="M3 8h4c8 0 16 16 24 16h6m-5-5 5 5-5 5M3 24h4c3.7 0 7.4-3.6 10.8-6.8M22.4 12.8C26 9.6 28.5 8 32 8h5m-5-5 5 5-5 5"/>',
  fixed:'<path d="M17 16H3m6-6-6 6 6 6m14-6h14m-6-6 6 6-6 6M20 5v22"/>'
}
export const trajectory=(type:keyof typeof paths)=>'<svg width="38" height="31" aria-hidden="true" viewBox="0 0 40 32" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+paths[type]+'</svg>'
export const esc=(s:unknown)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
export function btn(id:string,name:Glyph,label:string,cls='icon-btn',size=18,solid=false){
  return '<button type="button" id="'+id+'" class="'+cls+'" aria-label="'+label+'" title="'+label+'">'+icon(name,size,solid)+'</button>'
}
export function toggle(id:string,label:string){
  return '<button type="button" class="toggle" id="'+id+'" role="switch" aria-checked="false" aria-label="'+label+'"><span></span></button>'
}
export function slider(key:string,label:string,min:number,max:number,step:number,unit:string,sub=''){
  return '<div class="setting" id="field-'+key+'"><div class="setting-name"><label for="r-'+key+'">'+label+'</label>'+
    (key==='period'?'<button type="button" id="beatSync" title="按拍数设置速度">'+icon('Activity',14)+'<span id="tempoDisplay">跟拍</span></button><div class="cycle-val num"><input id="cycleValue" aria-label="每轮秒数，1 至 32" type="text" inputmode="decimal" title="直接输入每轮秒数，1 至 32" autocomplete="off" maxlength="6"><label for="cycleValue" id="cycleUnit">秒/圈</label></div>':
     '<output for="r-'+key+'" id="v-'+key+'" class="num"></output>')+'</div>'+
    '<input type="range" min="'+min+'" max="'+max+'" step="'+step+'" id="r-'+key+'" data-setting="'+key+'" data-unit="'+unit+'">'+sub+'</div>'
}
