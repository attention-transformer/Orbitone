// Virtualize the expensive part of the list (covers, marked-up lyrics and buttons).
// The array is always complete. Heights settle independently as fonts and wrapping change.
export class Rows {
  private nodes=new Map<number,HTMLElement>()
  private heights=new Map<number,number>()
  private top=document.createElement('div')
  private bottom=document.createElement('div')
  private offsets:Float64Array
  private frame=0
  private observer:ResizeObserver
  private start=-1
  private end=-1
  private estimate:number
  private requested?:{index:number;center:boolean;top:number}
  private readonly inputs='button:not(:disabled),input:not(:disabled)'
  constructor(private box:HTMLElement,private count:number,estimate:number,private render:(i:number)=>HTMLElement){
    this.estimate=estimate
    this.offsets=new Float64Array(count+1)
    this.observer=new ResizeObserver(entries=>{
      let dirty=false
      for(const entry of entries){
        const el=entry.target as HTMLElement
        if(el===box)continue
        const i=Number(el.dataset.index),height=entry.borderBoxSize[0]?.blockSize||el.offsetHeight
        if(!height||this.nodes.get(i)!==el||this.heights.get(i)===height)continue
        this.heights.set(i,height);dirty=true
      }
      if(dirty){
        const top=box.scrollTop,anchor=this.indexAt(top),offset=top-this.offsets[anchor],pin=this.requested
        if(this.start===0&&this.nodes.size){
          // A wrapped first lyric is often much taller than a typical row.
          const sample=Array.from(this.nodes.keys(),i=>this.heights.get(i)??this.estimate)
          this.estimate=sample.reduce((a,b)=>a+b,0)/sample.length
        }
        this.measure()
        this.pad()
        // Follow the requested line after its neighbours have been measured.
        // A manual scroll since reveal takes precedence over that old target.
        if(pin&&this.nodes.has(pin.index)&&Math.abs(top-pin.top)<1){
          this.align(pin.index,pin.center)
          pin.top=box.scrollTop
        }else{
          this.requested=undefined
          box.scrollTop=this.offsets[anchor]+offset
        }
      }
      this.draw()
    })
    box.setAttribute('role','list')
    this.top.setAttribute('aria-hidden','true');this.bottom.setAttribute('aria-hidden','true')
    box.replaceChildren(this.top,this.bottom)
    box.onscroll=()=>{if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.draw()})}
    box.onkeydown=e=>this.key(e)
    this.measure();this.draw();this.observer.observe(box)
  }
  destroy(){
    cancelAnimationFrame(this.frame);this.observer.disconnect()
    this.box.onscroll=this.box.onkeydown=null
    this.nodes.clear()
  }
  private measure(){
    for(let i=0;i<this.count;i++)this.offsets[i+1]=this.offsets[i]+(this.heights.get(i)??this.estimate)
  }
  private indexAt(y:number){
    let lo=0,hi=this.count
    while(lo+1<hi){const mid=(lo+hi)>>1;if(this.offsets[mid]<=y)lo=mid;else hi=mid}
    return lo
  }
  private pad(){
    this.top.style.height=this.offsets[this.start]+'px'
    this.bottom.style.height=this.offsets[this.count]-this.offsets[this.end]+'px'
  }
  private draw(){
    if(!this.count)return
    const y=this.box.scrollTop
    const from=Math.max(0,this.indexAt(y)-5),to=Math.min(this.count,this.indexAt(y+this.box.clientHeight)+7)
    if(this.start===from&&this.end===to)return
    this.start=from;this.end=to
    // Mount the arriving rows before dropping a focused row. Removing first
    // can shrink scrollHeight, clamp scrollTop and unmount an End-key target.
    let next=this.bottom as HTMLElement
    for(let i=to-1;i>=from;i--){
      let row=this.nodes.get(i)
      if(!row){
        row=this.render(i);row.dataset.index=String(i)
        row.setAttribute('role','listitem')
        row.setAttribute('aria-posinset',String(i+1));row.setAttribute('aria-setsize',String(this.count))
        this.nodes.set(i,row);next.before(row);this.observer.observe(row)
      }
      next=row
    }
    this.pad()
    for(const [i,row] of this.nodes){
      if(i>=from&&i<to)continue
      this.observer.unobserve(row);this.nodes.delete(i);row.remove()
    }
  }
  private align(index:number,center:boolean){
    const y=this.offsets[index],h=this.offsets[index+1]-y,space=this.box.clientHeight
    if(h>=space)this.box.scrollTop=y
    else if(center)this.box.scrollTop=Math.max(0,y-(space-h)*.45)
    else if(y<this.box.scrollTop)this.box.scrollTop=y
    else if(y+h>this.box.scrollTop+space)this.box.scrollTop=y+h-space
  }
  reveal(index:number,center=true){
    if(index<0||index>=this.count)return
    this.align(index,center)
    this.draw()
    this.requested={index,center,top:this.box.scrollTop}
    return this.nodes.get(index)
  }
  private key(e:KeyboardEvent){
    const field=e.target as HTMLElement
    const row=field.closest<HTMLElement>('[data-index]')
    if(!row||e.altKey||e.ctrlKey||e.metaKey)return
    const i=Number(row.dataset.index),col=Array.from(row.querySelectorAll(this.inputs)).indexOf(field)
    const page=this.box.clientHeight
    const next:Record<string,number>={Home:0,End:this.count-1,ArrowUp:i-1,ArrowDown:i+1,
      PageUp:Math.min(i-1,this.indexAt(this.offsets[i+1]-page)),PageDown:Math.max(i+1,this.indexAt(this.offsets[i]+page-1))}
    const j=next[e.key]
    if(j===undefined)return
    e.preventDefault();e.stopPropagation()
    const target=this.reveal(Math.max(0,Math.min(this.count-1,j)),false)
    target?.querySelectorAll<HTMLElement>(this.inputs)[Math.max(0,col)]?.focus({preventScroll:true})
  }
}
