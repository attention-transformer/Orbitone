import {site} from './site'
import {btn,icon,slider,toggle,trajectory} from './icons'

export const $=<T extends HTMLElement=HTMLElement>(id:string) => document.getElementById(id) as T
export const field=(id:string)=>$<HTMLInputElement>(id)
export const all=<T extends HTMLElement=HTMLElement>(selector:string,root:ParentNode=document)=>Array.from(root.querySelectorAll<T>(selector))
export function screen(available:boolean){
 const brand='<div class="brand"><img src="'+ORBIT_ART.mark+'" width="40" height="38" alt=""><span>Orbitone</span></div>'
 if(!available){
   const next=location.protocol==='file:'?'请完整解压离线包，用电脑上的 Chrome 或 Edge 打开 Orbitone 文件夹中的 index.html。':'请用手机的系统浏览器或新版 Chrome、Safari、Edge 打开此链接。'
   $('app').innerHTML='<main class="needs-audio">'+brand+
     '<h1>这个窗口无法处理音频</h1><p>当前浏览器没有提供 Web Audio。'+next+'</p>'+
     '<button id="retryAudio" class="action primary">'+icon('RotateCw',16)+'重新检测</button></main>'
   $('retryAudio').onclick=()=>location.reload()
   return
 }
 if(site)document.body.dataset.online=''
 $('app').innerHTML=[
 '<a class="skip-link" href="#play">跳到播放控制</a>',
 '<header class="app-bar"><div class="container header-inner">',
 brand,
 '<nav aria-label="主导航">',
 '<button id="navStudio" aria-current="page">'+icon('AudioLines',18)+'工作台</button>',
 '<button id="navLibrary">'+icon('LibraryBig',18)+'音乐库</button></nav>',
 '<div class="actions">',
 btn('theme','Sun','切换外观','icon-btn',19),
 btn('help','CircleHelp','使用帮助与快捷键','icon-btn',20),
 '<i class="line"></i>',
 '<button id="import" class="action neutral" aria-label="导入音频">'+icon('Plus',19)+'<span>导入<span class="import-verb">音频</span></span><span role="status" id="importCount"></span></button>',
 '<button id="produce" class="action primary ts-button">'+icon('WandSparkles',17)+'<span id="produceTitle">一键制作</span></button>',
 '<button id="export" class="action neutral ts-button" aria-label="导出音频">'+icon('Download',17)+'<span>导出</span></button></div></div></header>',
 '<main class="container workspace"><section class="deck" aria-label="播放器">',
 '<div class="now">',
 '<button class="cover" id="info" aria-label="查看歌曲信息" title="歌曲信息"><img id="cover" src="'+ORBIT_ART.solar+'" alt="" width="66" height="66"></button>',
 '<div class="record"><div class="title-line"><h1 class="ts-title" id="title" dir="auto">Solar Drift</h1>',
 btn('favorite','Heart','加入收藏','icon-btn heart',18),
 '</div><div class="meta"><span id="artist" dir="auto">Orbitone</span><span id="format">MP3</span><span id="quality">320 kbps</span></div></div>',
 '<div class="monitor-controls">',
 '<div class="segmented compare" role="group" aria-label="试听对比"><button id="original" title="对比原始音频（B）">原声</button><button id="effect" aria-pressed="true" title="监听当前设置（B）">'+icon('AudioLines',15)+'效果</button></div>',
 btn('expand','Maximize','展开沉浸模式（F）','icon-btn',18),'</div></div>',
 '<div class="visual" id="visual">',
 '<canvas id="orbit" aria-hidden="true"></canvas>',
 '<div class="edge-label left" aria-hidden="true"><span>L</span><div id="lm"></div></div>',
 '<div class="edge-label right" aria-hidden="true"><span>R</span><div id="rm"></div></div>',
 '<div class="signal-note" id="signalNote" role="status" hidden></div>',
 '<button id="lyricLine" class="lyric-line" hidden></button>',
 '<button id="headphoneTest" title="测试左右声道">'+icon('Headphones',15)+'<span>建议佩戴耳机</span></button>',
 '<button id="duo" aria-haspopup="dialog" title="为两首歌分别选段、循环和调节音量" disabled>'+icon('Orbit',16)+'双曲环绕</button>',
 '<button id="viewSwitch" title="切换频谱视图" aria-label="切换频谱视图">'+icon('ChartNoAxesColumn',17)+'<span>频谱</span></button>',
 '</div>',
 '<div class="timeline" id="timeline">',
 '<div class="timeline-tools">',
 '<div class="segmented scope" role="group" aria-label="音效生效范围"><button id="full" aria-pressed="true">全曲</button><button id="part">选段</button></div>',
 '<div id="bounds" class="bounds" hidden>',
 '<label><span>A</span><input type="text" id="boundA" aria-label="起点时间" spellcheck="false" autocomplete="off"></label>',
 '<i></i>',
 '<label><span>B</span><input type="text" id="boundB" aria-label="终点时间" spellcheck="false" autocomplete="off"></label>',
 btn('zoomWave','ZoomIn','放大选段（Z）','icon-btn',16),
 btn('editBounds','Settings2','调整选段和淡入淡出','icon-btn',16),'</div>',
 '<div class="region-actions">',
 '<button id="chorus" class="text-btn" title="试听推荐片段（C）">'+icon('ScanLine',16)+'试听推荐</button>',
 '<div id="suggestionActions" hidden>'+btn('nextSuggestion','SkipForward','试听下一段（C）','icon-btn',16)+
 '<button class="text-btn" id="acceptSuggestion" title="采用这段并保留循环">采用</button>'+
 btn('undoSuggestion','Undo2','还原选段与播放位置（Esc）','icon-btn',16)+'</div>',
 '<i class="line" id="repeatDivider"></i>',
 '<button id="repeatPart" class="text-btn" aria-pressed="false" title="只循环选段（L）">'+icon('Repeat',16)+'片段循环</button>',
 '</div></div>',
 '<div id="wave-wrap" class="wave-wrap">',
 '<canvas id="wave" aria-label="播放位置，可用左右方向键调整，拖动选择片段" tabindex="0" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></canvas>',
 '<div id="hoverTime" hidden></div>',
 '<button class="grip start" id="aGrip" role="slider" aria-label="选段起点" hidden><span>A</span></button>',
 '<button class="grip end" id="bGrip" role="slider" aria-label="选段终点" hidden><span>B</span></button></div>',
 '</div>',
 '<div class="transport">',
 '<div class="clock num"><strong id="elapsed">00:00</strong><span class="slash">/</span><span id="total">01:24</span></div>',
 '<div class="transport-center">',
 btn('repeat','Repeat','播放模式','icon-btn player-option',19),
 btn('previous','SkipBack','上一首（Shift + ←）','icon-btn skip',22,true),
 btn('play','Play','播放（空格）','play',26,true),
 btn('next','SkipForward','下一首（Shift + →）','icon-btn skip',22,true),
 btn('queue','ListMusic','播放队列','icon-btn player-option',21),'</div>',
 '<div class="side-controls">',
 btn('lyrics','Captions','同步歌词','icon-btn',20),
 '<div class="volume">'+btn('mute','Volume2','静音（M）','icon-btn',20),
 '<input aria-label="播放音量" id="volume" type="range" min="0" max="100" step="1" value="66"></div>',
 '</div></div>',
 '<section id="library" hidden aria-label="音乐库"></section>',
 '<div class="track-busy" id="loading" role="status" hidden>'+icon('LoaderCircle',28)+'<span id="loadingText">正在读取音频</span></div>',
 site?'<div class="track-busy demo-retry" id="demoRetry" hidden><p role="status">试听曲没有加载完成</p><div><button class="action neutral" id="retryDemo">重试</button><button class="action primary" id="firstImport">'+icon('Plus',17)+'导入自己的音频</button></div></div>':'',
 '</section>',
 '<aside class="inspector" id="inspector" aria-label="效果调节">',
 '<div class="inspector-head"><h2>'+icon('SlidersHorizontal',19)+'音效控制</h2><button id="reset" class="text-btn" title="恢复音效默认值">'+icon('RotateCcw',15)+'重置</button></div>',
 '<section class="spatial">',
 '<div class="switch-line"><h3>空间音效</h3><button id="heightMode" class="text-btn" title="调整声源高度和起伏"><span>高度</span><span id="heightText">水平</span>'+icon('ChevronRight',13)+'</button>'+toggle('spatial','空间音效')+'</div>',
 '<div class="space-content" id="spaceOptions">',
 '<div id="modes" class="modes" role="group" aria-label="空间模式">',
 '<button id="stageMode" data-mode="stage" hidden>'+icon('Layers',25)+'<span>多轨空间</span></button>',
 '<button id="orbitMode" data-mode="orbit" aria-pressed="true">'+trajectory('orbit')+'<span>3D 环绕</span></button>',
 '<button id="swingMode" data-mode="swing">'+trajectory('swing')+'<span>左右往返</span></button>',
 '<button id="crossMode" data-mode="cross">'+trajectory('cross')+'<span>双轨交叉</span></button>',
 '</div>',
 '<div class="switch-line dir-row" id="direction"><span id="directionLabel">旋转方向</span>',
 '<div class="segmented direction" role="group" aria-label="方向">',
 '<button id="cw" aria-pressed="true">'+icon('RotateCw',14)+'<span>顺时针</span></button>',
 '<button id="ccw">'+icon('RotateCcw',14)+'<span>逆时针</span></button>',
 '</div></div>',
 '<div class="switch-line fixed-row" id="fixedRow" hidden><button class="text-btn" id="quickMix">左声道 / 右声道'+icon('ChevronRight',14)+'</button><button id="lockSides" class="text-btn" aria-pressed="false">'+icon('ArrowLeftRight',14)+'固定左右</button></div>',
 slider('period','旋转速度',1,32,.1,'秒/圈','<div class="speed-scale"><button data-period="3" aria-label="快速，每轮 3 秒">3 秒</button><button data-period="6">6 秒</button><button data-period="8" aria-label="标准，每轮 8 秒">8 秒</button><button data-period="12">12 秒</button><button data-period="20" aria-label="舒缓，每轮 20 秒">20 秒</button></div>'),
 slider('strength','环绕强度',0,100,1,'%'),
 slider('distance','声源距离',.5,4,.1,'m'),
 slider('room','空间混响',0,100,1,'%'),
 '</div></section>',
 '<div class="lower-panel"><section class="lower-row">',
 '<button class="panel-open" id="mastering">'+icon('Sparkles',19)+'<strong>音质增强</strong><span id="profile" class="muted">智能均衡</span></button>',
 toggle('enhance','启用音质增强'),btn('masterChevron','ChevronRight','调节音质增强','icon-btn',17),
 '</section>',
 '<section class="lower-row"><button class="panel-open" id="mixer">'+icon('Layers',19)+'<strong id="mixTitle">双轨混音</strong><span class="muted" id="stemName">原始声道</span>'+icon('ChevronRight',17)+'</button></section></div>',
 '</aside></main>',
 '<div id="drop" hidden><div>'+icon('Upload',38)+'<strong>松开以导入音频</strong><span>歌曲只在本机处理</span></div></div>',
 '<input id="files" type="file" accept="audio/*,video/*,.wav,.flac,.m4a,.mp3,.ogg,.opus,.aac,.aif,.aiff,.ape,.wma,.mka,.alac,.ac3,.wv,.m4b,.caf,.lrc,.ncm" multiple hidden>',
 '<input id="layersFile" type="file" multiple accept="audio/*,.wav,.mp3,.flac,.m4a,.ogg,.opus,.aac" hidden>',
 '<input id="pairFile" type="file" accept="audio/*,.wav,.mp3,.flac,.m4a,.ogg,.opus,.aac" hidden>',
 '<input id="lrcFile" type="file" accept=".lrc,.txt,text/plain" hidden>',
 '<dialog id="dialog" aria-labelledby="dialogTitle"><div id="modal"></div><div id="notice" role="status" hidden></div></dialog>',
 '<div id="toast" role="status" hidden></div>',
 '<div class="progress-dock" id="dock" hidden><button id="showJob"><span id="dockText"></span><progress id="dockProgress" max="100" value="0"></progress></button>'+btn('cancelJob','X','取消任务')+'</div>',
 ].join('')
 $('cover').setAttribute('src',ORBIT_ART.solar)
}
export function attr(el:HTMLElement|null,key:string,value:string){
 if(el&&el.getAttribute(key)!==value)el.setAttribute(key,value)
}
export function pressed(id:string,on:boolean){attr($(id),'aria-pressed',String(on))}
export function checked(id:string,on:boolean){attr($(id),'aria-checked',String(on))}
export function visible(id:string,show:boolean){const el=$(id);if(el&&el.hidden===show)el.hidden=!show}
export function disabled(id:string,value:boolean){const item=$<HTMLButtonElement>(id);if(item&&item.disabled!==value)item.disabled=value}
export function label(id:string,text:string){
 const el=$(id)
 if(el){if(el.title!==text)el.title=text;attr(el,'aria-label',text)}
}
export function setText(id:string,text:string){
 const el=$(id)
 if(!el||el.textContent===text)return
 const first=el.firstChild
 if(first&&first===el.lastChild&&first.nodeType===Node.TEXT_NODE)first.nodeValue=text
 else el.textContent=text
}
export function bind(id:string,handler:(e:MouseEvent)=>void){if($(id))$(id).onclick=handler}
export function rangeFill(el:HTMLInputElement){
  el.style.setProperty('--fill',((Number(el.value)-Number(el.min))/(Number(el.max)-Number(el.min))*100).toFixed(2)+'%')
}
