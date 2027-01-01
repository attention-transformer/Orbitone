import {icon,btn} from './icons'
import {modes,type Side} from './duo'
import {paths} from './stage'

const range=(id:string,label:string,min:number,max:number,step=1)=>
  `<input id="${id}" aria-label="${label}" type="range" min="${min}" max="${max}" step="${step}">`
const names=['A','B']
const clock=(id:string,label:string)=>`<input class="duo-time num" id="${id}" inputmode="decimal" type="text" aria-label="${label}" maxlength="11" autocomplete="off" spellcheck="false">`
function strip(i:Side){
 const k=names[i],s='duo'+k
 return `<section class="duo-strip" id="${s}" data-voice="${i}" aria-label="歌曲 ${k}">
   <div class="duo-track">
     <span class="duo-key">${k}</span>
     <img id="${s}Cover" alt="" width="38" height="38" hidden>
     <div class="duo-meta">
       <h3 dir="auto" id="${s}Name">选择音乐</h3>
       <div class="num"><span id="${s}Now">00:00</span> / <span id="${s}Total">00:00</span></div>
     </div>
     <label class="duo-library" title="从音乐库选择 ${k} 曲">${icon('LibraryBig',17)}<select id="${s}Pick" aria-label="从音乐库选择 ${k} 曲"></select></label>
     <button class="duo-replace" id="${s}Import" aria-label="换歌，从本机导入 ${k} 曲，可同时选择两首">${icon('FileUp',16)}换歌</button>
     <input type="file" multiple hidden id="${s}File" accept="audio/*,video/*,.aac,.wav,.aif,.aiff,.wma,.m4a,.flac,.mp3,.ogg,.opus,.alac,.caf">
   </div>
   <div class="duo-pending" id="${s}Status" role="status" hidden></div>
   <div class="duo-edit" id="${s}Edit" hidden>
     <div class="duo-wave" id="${s}Wave" role="slider" tabindex="0" aria-label="${k} 曲进度，拖动波形选择片段" aria-valuemin="0" aria-valuenow="0" aria-valuemax="100">
       <canvas aria-hidden="true"></canvas><div class="duo-selection"></div>
       <i class="duo-grip" data-end="start"></i><i class="duo-grip" data-end="end"></i>
       <div class="duo-guide"><i class="duo-needle"></i></div>
     </div>
     <div class="duo-bounds">
       ${clock(s+'Start',k+' 曲起点')}<span>–</span>${clock(s+'End',k+' 曲终点')}
       <button id="${s}All" aria-label="${k} 曲使用全曲">全曲</button>
       <button id="${s}Loop" aria-label="${k} 曲循环" aria-pressed="true">${icon('Repeat',16)}循环</button>
     </div>
     <div class="duo-level">
       ${btn(s+'Play','Play','单独播放 '+k+' 曲','duo-single',16,true)}
       ${btn(s+'Mute','Volume2',k+' 曲静音','icon-btn',17)}
       ${range(s+'Gain',k+' 曲音量',0,150)}
       <output class="num" for="${s}Gain" id="${s}Level">85%</output>
     </div>
   </div>
 </section>`
}

const optionList=(items:Record<string,string>)=>Object.entries(items).map(([value,label])=>`<option value="${value}">${label}</option>`).join('')
const routes={...paths,draw:'手绘路线'}
const free=`<div id="duoFree" hidden>
 <div class="duo-row duo-target">
   <div class="segmented" role="group" aria-label="编辑路线">
     <button id="duoPathA" data-voice="0">A 曲</button><button id="duoPathB" data-voice="1">B 曲</button>
   </div>
   <select aria-label="运动路线" id="duoPath">${optionList(routes)}</select>
   ${btn('duoReverse','RotateCw','切换运动方向')}
 </div>
 <div id="duoDraw" hidden>
   <p id="duoDrawHint" class="hint">在声场图上描一条线，或点按 2–8 个位置。</p>
   <div class="duo-row duo-point-tools"><span id="duoCount"></span><button id="duoPoint">记录一点</button>${btn('duoUndo','Undo2','撤销路径编辑')}${btn('duoClear','Trash2','清空路线')}</div>
 </div>
 <div class="duo-geometry">
   <label>方位 ${range('duoAz','方位角',-180,180)}<output class="num" id="duoAzOut" for="duoAz"></output></label>
   <label>高度 ${range('duoEl','仰角',-40,90)}<output class="num" id="duoElOut" for="duoEl"></output></label>
   <label>距离 ${range('duoDist','距离',.5,4,.1)}<output class="num" id="duoDistOut" for="duoDist"></output></label>
 </div>
</div>`

export function duoView(){
 return `<div class="duo-scroll">
   <div class="duo-modes" role="group" aria-label="双曲空间模式">
     ${Object.entries(modes).map(([key,value])=>`<button id="duo-${key}">${value}</button>`).join('')}
   </div>
   <div class="duo-grid">
     <section class="duo-space" aria-label="空间运动">
       <div class="duo-orbit">
         <div class="duo-radar" id="duoRadar">
           <svg viewBox="0 0 260 226" aria-hidden="true">
             <g class="duo-gridlines" fill="none">
               <ellipse cx="130" cy="113" rx="107" ry="90"/>
               <ellipse cx="130" cy="113" rx="79" ry="66"/>
               <ellipse cx="130" cy="113" rx="48" ry="40"/>
               <path d="M23 113H237 M130 23V203" stroke-dasharray="3 5"/>
             </g>
             <g class="duo-cardinals"><text x="130" y="14">前</text><text x="130" y="222">后</text><text x="7" y="118">左</text><text x="253" y="118">右</text></g>
             ${[0,1].map(i=>`<g data-voice="${i}"><path id="duoRing${i}" class="duo-ring"/><path id="duoTail${i}" class="duo-trail"/></g>`).join('')}
             <path id="duoSketch" fill="none"/>
             <g id="duoKnots"></g>
           </svg>
           <span class="duo-listener">${icon('Headphones',26)}</span>
           <span class="duo-dot" data-voice="0" id="duoDot0">A</span>
           <span class="duo-dot" data-voice="1" id="duoDot1">B</span>
         </div>
         <p class="duo-explain"><span id="duoExplain"></span><span id="duoInterval"></span></p>
       </div>
       <div class="duo-settings">
         ${free}
         <div class="duo-control" id="duoSpeed">
           <div class="duo-row"><label for="duoPeriod" id="duoSpeedLabel">旋转周期</label>
             <div class="duo-period num"><input id="duoSeconds" type="text" inputmode="decimal" aria-label="每轮秒数" maxlength="5" spellcheck="false"><span>秒 / 轮</span></div>
           </div>
           ${range('duoPeriod','每轮秒数',1,32,.1)}
           <div class="duo-speeds">${[2,4,8,12,20].map(n=>`<button id="duoPreset${n}">${n} 秒</button>`).join('')}</div>
         </div>
         <div class="duo-control">
           <div class="duo-row"><label for="duoSeparation">左右分离</label><output id="duoSeparationOut" class="num" for="duoSeparation"></output></div>
           ${range('duoSeparation','左右分离强度',0,100)}
         </div>
         <button class="duo-direction" id="duoDirection" aria-pressed="false">${icon('ArrowLeftRight',15)}<span id="duoDirectionText"></span></button>
       </div>
     </section>
     <div class="duo-stack">${strip(0)}${strip(1)}</div>
   </div>
 </div>
 <div id="duoOutput" hidden>
   <div class="duo-row" id="duoFormatRow">
     <label>导出时长 ${clock('duoLength','导出时长')}</label>
     <select id="duoFormat" aria-label="导出格式">${optionList({flac:'FLAC · 24 bit',wav:'WAV · 24 bit',mp3:'MP3 · 320 kbps',wav16:'WAV · 16 bit'})}</select>
     <button class="action primary" id="duoSave">${icon('Download',16)}保存</button>
   </div>
   <p id="duoExportHint" class="hint"></p>
   <div class="duo-row" id="duoProgress" hidden><progress id="duoPct" max="100" value="0"></progress><button class="text-btn" id="duoCancel">取消导出</button></div>
   <div class="duo-row" id="duoSaved" hidden><span role="status">文件已生成</span><button class="text-btn" id="duoAgain">再次保存</button><button class="text-btn" id="duoShare" hidden>分享文件</button></div>
 </div>
 <div class="duo-foot">
   <div class="duo-clock num"><span id="duoTime">00:00</span><small>播放时长</small></div>
   <div class="duo-transport">
     ${btn('duoHome','SkipBack','两曲从选段起点重新开始','icon-btn',20)}
     <button id="duoPlay" class="action primary" disabled>${icon('Play',17,true)}一起播放</button>
     ${btn('duoMute','Volume2','监听静音','icon-btn',19)}
   </div>
   <button class="action neutral" id="duoExport" aria-expanded="false" aria-controls="duoOutput" disabled>${icon('Download',17)}导出</button>
 </div>`
}
