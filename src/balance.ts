import type {StageMix,StageAudio} from './stage'
import {clamp,type Stereo,type Settings} from './model'

// Stratified, bounded-cost measurements. A briefly isolated hit should not
// control the level of an entire song. Analyze overlapping instruments in
// the same windows, not four unrelated per-track peak values.
export function measureQuartet(main:Stereo,data:StageAudio,rate:number,first:number,last:number){
  first=Math.max(first,data.from);last=Math.min(last,data.to)
  if(data.source!=='quartet'||last-first<32)return
  const span=last-first,size=Math.min(1536,span),n=Math.min(64,Math.ceil(span/size))
  const lo=1-Math.exp(-2*Math.PI*185/rate),hi=1-Math.exp(-2*Math.PI*4200/rate)
  const energy=new Float64Array(4),low=new Float64Array(4),high=new Float64Array(4)
  const sides=new Float64Array(4),levels=new Float64Array(4)
  const [v,d,b]=data.parts
  let full=0,occupied=0,lead=0,collision=0,shared=0,remaining=0
  for(let k=0;k<n;k++){
    const offset=first+Math.round((span-size)*(n===1?0:k/(n-1)))
    levels.fill(0)
    let total=0
    for(let i=0;i<4;i++){
      let l0=0,r0=0,l1=0,r1=0,side=0,e=0,bass=0,air=0
      for(let f=offset;f<offset+size;f++){
        const x=main[0][f],y=main[1][f],j=f-data.from
        const a=i===3?x-(v[0][j]+d[0][j]+b[0][j]):data.parts[i][0][j]
        const z=i===3?y-(v[1][j]+d[1][j]+b[1][j]):data.parts[i][1][j]
        if(!i){
          total+=x*x+y*y
          const l=x-a,r=y-z
          shared+=a*l+z*r
          remaining+=l*l+r*r
        }
        e+=a*a+z*z
        side+=(a-z)*(a-z)*.5
        l0+=lo*(a-l0);r0+=lo*(z-r0)
        l1+=hi*(a-l1);r1+=hi*(z-r1)
        bass+=l0*l0+r0*r0
        air+=(a-l1)*(a-l1)+(z-r1)*(z-r1)
      }
      levels[i]=e;energy[i]+=e;sides[i]+=side;low[i]+=bass;high[i]+=air
    }
    full+=total
    if(total/size<.00001)continue
    occupied++
    if(levels[0]>total*.046){
      lead++
      if(levels[3]>levels[0]*1.35)collision++
    }
  }
  const tracks=Array.from(energy,(power,i)=>({
    share:Math.sqrt(power/Math.max(1e-20,full)),
    bass:low[i]/Math.max(1e-20,power),
    bright:high[i]/Math.max(1e-20,power),
    stereo:Math.sqrt(sides[i]/Math.max(1e-20,power))
  }))
  const vocal=tracks[0].share>.14&&lead>=Math.max(1,occupied*.09)
  // Correlated residue in a voice-dominant recording is especially
  // audible if spatial motion separates it from the direct sound.
  const coherence=shared/Math.sqrt(Math.max(1e-30,remaining*energy[0]))
  const preserve=vocal?clamp((tracks[0].share-.55)/.2,0,1)*clamp((coherence-.16)/.22,0,1):0
  return {tracks,vocal,masking:collision/Math.max(1,lead),preserve}
}

export function balance(m:StageMix,read:NonNullable<ReturnType<typeof measureQuartet>>,notes:string[],patch?:Partial<Settings>){
  const {tracks:s,vocal,masking}=read
  const [voice,kit,bass,music]=m.tracks
  const near=m.look==='intimate'
  if(patch&&read.preserve>0){
    const p=read.preserve
    for(const key of ['strength','room','toneAmount'] as const){
      const v=patch[key]
      if(v!==undefined)patch[key]=Math.round(v*(1-p*(key==='strength'?.38:.6)))
    }
    if(p>.5){
      patch.tone='auto';patch.presence=0
      notes.push('人声已经很突出，减轻环绕和混响，让人声保持稳定。')
    }
  }
  if(vocal){
    // Make space for a masked voice before adding gain. Overly bright
    // vocals get less high-frequency energy, not another presence boost.
    if(read.preserve>.5){
      voice.width=90;voice.send=5
    }else if(masking>=.2){
      music.mid=-Math.min(1.5,Math.round((.4+masking)*4)/4)
      voice.mid=near?.5:.25
      notes.push('把人声放在正前方，略收其他乐器的中频，给人声留出空间。')
    }else notes.push('人声放在正前方，保留人声和伴奏的相对音量。')
    if(read.preserve<=.5){
      if(s[0].bass>.35)voice.low=-.75
      if(s[0].bright>.08)voice.high=-.75
      if(s[0].stereo>.36)voice.width=Math.min(voice.width,68)
      voice.send=near?10:Math.round(clamp(28-s[0].stereo*22,12,26))
    }
  }else notes.push('人声能量较低，优先保留器乐层次。')
  if(s[2].share>.48&&s[1].bass>.4)kit.low=-.75
  if(s[2].share>.62&&s[2].bass>.72)bass.low=-.5
  if(s[1].bright>.12)kit.high=-.75
  if(s[3].stereo>.48){
    music.send=Math.min(music.send,56)
    music.width=96
  }
  // Avoid reheating a wide or reverberant original with more side energy.
  for(let i=0;i<4;i++)if(s[i].share<.045)m.tracks[i].send=0
}
