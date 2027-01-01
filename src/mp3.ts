// Write a gapless CBR Info frame for the stereo MPEG-1 Layer III stream.
// LAMEJS disables writeVbrTag internally. A decoder would otherwise expose
// 576 encoder samples, 529 synthesis samples, and the final padded granule.
const crcTable=Uint16Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=n&1?0xa001^(n>>>1):n>>>1
  return n
})
function frameCRC(bytes:Uint8Array,seed=0){
  let c=seed
  for(let i=0;i<bytes.length;i++)c=(c>>>8)^crcTable[(c^bytes[i])&255]
  return c
}
export function gaplessHeader(parts:Uint8Array[],samples:number,rate:number){
  const head=parts.find(x=>x.length>=4)
  if(!head)return
  // Some lamejs builds expose Int8Array despite the public Uint8Array declaration.
  const first=new Uint8Array(head.buffer,head.byteOffset,4)
  if(first[0]!==0xff||(first[1]&0xfe)!==0xfa||(first[2]>>4)!==14)return
  const encodedRate=[44100,48000,32000][(first[2]>>2)&3]
  if(!encodedRate||encodedRate!==rate)return
  const dataSize=parts.reduce((n,x)=>n+x.length,0)
  const stride=144*320000/rate
  const count=Math.round(dataSize/stride)
  const delay=576, padding=count*1152-delay-samples
  if(padding<529||padding>4095)return
  const header=new Uint8Array(Math.floor(stride)),view=new DataView(header.buffer)
  header.set(first.subarray(0,4))
  header[2]&=0xfd
  const tag=36
  const write=(p:number,s:string)=>{for(let i=0;i<s.length;i++)header[tag+p+i]=s.charCodeAt(i)}
  write(0,'Info')
  view.setUint32(tag+4,15)
  view.setUint32(tag+8,count)
  view.setUint32(tag+12,dataSize+header.length)
  for(let i=0;i<100;i++)header[tag+16+i]=Math.min(255,Math.floor(i*2.56))
  view.setUint32(tag+116,0)
  write(120,'LAMEjs1.2')
  header[tag+129]=1 // tag 0, constant bitrate
  header[tag+140]=255
  header[tag+141]=delay>>>4
  header[tag+142]=((delay&15)<<4)|(padding>>>8)
  header[tag+143]=padding&255
  view.setUint32(tag+148,dataSize+header.length)
  view.setUint16(tag+152,parts.reduce((c,x)=>frameCRC(x,c),0))
  view.setUint16(tag+154,frameCRC(header.subarray(0,tag+154)))
  return header
}
