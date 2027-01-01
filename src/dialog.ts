import {$,bind,setText,visible} from './screen'
import {btn,esc,icon,type Glyph} from './icons'

const modal=()=>$<HTMLDialogElement>('dialog')
let clearPanel=0
let dispose:(()=>void)|undefined
export function onPanelExit(cleanup:()=>void){dispose=cleanup}
function release(closing=false){
 clearTimeout(clearPanel)
 dispose?.();dispose=undefined
 dismissUndo();visible('notice',false)
 if(closing)clearPanel=window.setTimeout(()=>{if(!modal().open)$('modal').replaceChildren()},160)
 else $('modal').replaceChildren()
}
let timeout=0
let clearAction:(()=>void)|undefined
export function undoable(message:string,id:string,undo:()=>void,delay=5600){
 const el=toast(message,false,delay)
 const button=document.createElement('button')
 button.id=id;button.textContent='撤销'
 el.append(button)
 button.onclick=()=>{el.hidden=true;clearAction?.();undo()}
 clearAction=()=>{button.onclick=null;button.remove();clearAction=undefined}
}
export function dismissUndo(){
 if(clearAction){clearAction();visible('notice',false);visible('toast',false)}
}
export function toast(message:string,error=false,delay=3200){
 clearAction?.()
 const id=modal().open?'notice':'toast'
 for(const key of ['notice','toast'])visible(key,false)
 const el=$(id)
 el.innerHTML=icon(error?'TriangleAlert':'Check',17)+'<span>'+esc(message)+'</span>'
 el.classList.toggle('error',error);el.hidden=false
 clearTimeout(timeout);timeout=window.setTimeout(()=>{visible(id,false);clearAction?.()},delay)
 return el
}
export function problem(e:unknown){
 if(e instanceof DOMException&&e.name==='AbortError')return
 const s=e instanceof Error?e.message:String(e||'未知错误')
 const message=/decod|format|codec/i.test(s)?'浏览器无法解码此文件，请改用可播放的 MP3、WAV 或 FLAC。':s
 toast(message.slice(0,145),true,6000)
}
export function close(){
 const host=modal()
 if(host.open)host.close()
 release(true);host.dataset.page=''
}
export function openPanel(name:string,title:string,glyph:Glyph,content:string,wide=false){
 release()
 const host=modal()
 host.oncancel=e=>{e.preventDefault();close()}
 host.classList.toggle('switching',host.open)
 host.dataset.page=name;host.classList.toggle('wide',wide)
 $('modal').innerHTML='<div class="dialog-head"><h2 id="dialogTitle">'+icon(glyph,20)+esc(title)+'</h2>'+btn('dismiss','X','关闭','icon-btn',20)+'</div><div class="dialog-content">'+content+'</div>'
 visible('notice',false)
 bind('dismiss',close)
 host.onclick=e=>{
  const r=host.getBoundingClientRect()
  if(e.target===host&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))close()
 }
 if(!host.open)host.showModal()
 host.scrollTop=0
 $('dismiss').focus({preventScroll:true})
}
export function dialogPage(){return modal().open?modal().dataset.page:''}
export function confirmPanel(title:string,description:string,button:string,glyph:Glyph='Info'){
 openPanel('confirm',title,glyph,'<p class="hint">'+esc(description)+'</p><div class="form-actions"><button class="action neutral" id="no">取消</button><button class="action primary" id="yes">'+esc(button)+'</button></div>')
 return new Promise<boolean>(resolve=>{
   let accepted=false
   onPanelExit(()=>resolve(accepted))
   bind('no',close);bind('yes',()=>{accepted=true;close()})
 })
}
export function statusJob(title:string,state:string,pct:number){
 setText('jobTitle',title);setText('jobState',state)
 setText('dockText',title+'　'+Math.round(pct)+'%')
 for(const id of ['jobProgress','dockProgress'])if($(id))$<HTMLProgressElement>(id).value=pct
 setText('jobPercent',Math.round(pct)+'%')
}
