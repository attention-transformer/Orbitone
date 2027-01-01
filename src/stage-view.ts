import {esc,icon,btn,toggle} from './icons'
import {looks,paths,type StageAudio} from './stage'
const options=(values:Record<string,string>)=>Object.entries(values)
  .map(([id,title])=>'<option value="'+id+'">'+title+'</option>').join('')
export const scales={
  az:['方位',-180,180,1,'°'],el:['高度',-40,90,1,'°'],dist:['距离',.5,4,.05,' m'],
  period:['速度',1,32,.1,' 秒/轮'],width:['宽度',0,130,1,'%'],send:['混响量',0,100,1,'%'],
  low:['低频',-8,8,.25,' dB'],mid:['中频',-8,8,.25,' dB'],high:['高频',-8,8,.25,' dB']
} as const
export type Scale=keyof typeof scales
function control(id:Scale){
  const [title,min,max,step]=scales[id]
  return `<div class="strip-control" id="strip-${id}"><label for="layer-${id}">${title}
    <output class="num" id="value-${id}" for="layer-${id}"></output></label>
    <input type="range" id="layer-${id}" min="${min}" max="${max}" step="${step}"></div>`
}
function strip(name:string,i:number){
  const number=i+1,id='strip'+i,label=esc(name)
  return `<div id="${id}" class="strip" data-voice="${i}">
    <button id="select${i}" class="strip-select" title="调节第 ${number} 轨 ${label}">
      <span class="track-index num">${number}</span><bdi>${label}</bdi></button>
    <button id="isolate${i}" class="solo" aria-label="独听第 ${number} 轨 ${label}">独听</button>
    ${btn('silence'+i,'Volume2','静音第 '+number+' 轨 '+label,'icon-btn',17)}
    <input id="gain${i}" type="range" min="0" max="150" step="1" aria-label="第 ${number} 轨 ${label} 音量">
    <output class="num" id="level${i}" for="gain${i}"></output>
  </div>`
}
function map(names:string[]){
  return `<div id="stageMap" role="group" aria-label="空间俯视图，拖动编号设置方位和距离，也可使用下方滑杆">
    <svg class="polar" viewBox="0 0 360 224" preserveAspectRatio="none" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="1" transform="translate(180 112)">
       <ellipse rx="147" ry="88"/><ellipse rx="105" ry="63"/><ellipse rx="63" ry="38"/>
       <path d="M-164 0 H164 M0 -100 V100 M-107 -64 L107 64 M-107 64 L107 -64" stroke-dasharray="3 5"/>
       <polyline id="routeLine" points="0,0" stroke-width="1.6" stroke-dasharray="4 4"/>
       ${names.map((_,i)=>'<line id="leader'+i+'" class="leader" data-voice="'+i+'" />').join('')}
      </g>
    </svg>
    <span class="pole north">前</span><span class="pole south">后</span>
    <span class="pole west">左</span><span class="pole east">右</span>
    <span class="listener">${icon('Headphones',22)}</span>
    ${names.map((name,i)=>`<button class="map-pin num" id="pin${i}" data-voice="${i}" aria-label="定位第 ${i+1} 轨 ${esc(name)}" title="${esc(name)}">${i+1}</button>`).join('')}
  </div>`
}
export function stageView(data:StageAudio){
  return `<div class="studio-line">
    <button class="action neutral" id="stagePlay"></button>
    <div class="ab-select" role="group" aria-label="多轨对比"><button id="stageRaw">原声</button><button id="stageWet">混音</button></div>
    <output id="stageTime" class="num" aria-live="off"></output>
    <input type="range" min="0" max="1" step=".01" aria-label="多轨播放进度" id="stageSeek">
  </div>
  <div class="console-grid">
    <section class="strip-bank" aria-label="音轨列表">
      <div class="stage-line"><h3>${data.names.length} 条音轨</h3>
        <div class="track-actions">${btn('stageUndo','Undo2','撤销上一步') }
        <button id="stageAdd" class="text-btn">${icon('Plus',16)}加轨</button></div>
      </div>
      ${data.names.map(strip).join('')}
      <div class="stage-line anchor-line"><label for="stageBass" title="将低频能量稳在中间，减轻耳间摆动">低频居中</label>
        ${toggle('stageBass','低频居中')}</div>
      <div class="stage-line"><label for="placement">空间布局</label><select id="placement">${options(looks)}</select></div>
      <p class="stage-hint" id="stageHint"></p>
    </section>
    <section class="strip-detail" aria-label="选中音轨的空间和音色">
      <div class="stage-line strip-subject"><h3><span id="selectedIndex" class="track-index num"></span><bdi id="selectedName"></bdi></h3>
        <select id="route" aria-label="运动路线">${options(paths)}</select></div>
      ${map(data.names)}
      <div class="stage-line waypoint-tools" id="waypoints" hidden>
        <button id="pointAdd" class="text-btn"></button>
        <button id="pointUndo" class="text-btn">撤回一点</button>
        <button id="pointClear" class="text-btn">重画</button></div>
      <div class="strip-controls">${control('az')}${control('el')}${control('dist')}</div>
      <div class="route-tools" id="routeTools">
        ${control('period')}<button id="trackSync" class="solo">跟随全局</button>
        <button id="trackReverse" class="solo">${icon('RotateCcw',14)}反向</button>
      </div>
      <div id="placeClip" hidden>
       <div class="stage-line"><label for="clipStart">起点（秒）</label>
        <input id="clipStart" class="num" type="number" step=".01" aria-label="音轨相对主轨的起点，秒">
        <button class="text-btn" id="clipZero">曲首</button>
        <button class="text-btn" id="clipA">对齐 A</button>
        <button class="text-btn" id="clipNow">播放头</button></div>
       <small id="clipSpan"></small>
      </div>
      <details id="trackTone"><summary>均衡、宽度与混响${icon('ChevronRight',16)}</summary>
       <div class="strip-controls">${control('low')}${control('mid')}${control('high')}${control('width')}${control('send')}
        <button id="trackFlat" class="text-btn">重置音色</button></div>
      </details>
      <div class="stage-line track-links"><button class="text-btn" id="resetVoice">${icon('RotateCcw',14)}重置此轨</button>
      <button class="text-btn" id="removeVoice" hidden>${icon('Trash2',14)}移除这轨</button></div>
    </section>
  </div>
  <div class="stage-actions">
    <button id="stageReset" class="text-btn">还原单曲</button>
    <button id="stageOutputs" class="action neutral">${icon('Download',16)}导出分轨</button>
    <button id="stageDone" class="action primary">完成</button>
  </div>`
}
