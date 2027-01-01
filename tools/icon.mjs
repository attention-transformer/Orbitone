// Rasterize our vector app mark for the Windows shortcut, with transparency.
import {browser} from '../tests/chrome.mjs'
import {readFile,writeFile} from 'node:fs/promises'
const svg=await readFile('assets/mark.svg','utf8')
const browserInstance=await browser()
const sizes=[16,24,32,48,64,128,256]
try{
 const page=await browserInstance.newPage({offline:true})
 const payloads=await page.evaluate(async({svg,sizes})=>{
  const icon=new Image()
  icon.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
  await icon.decode()
  return sizes.map(size=>{
   const c=document.createElement('canvas')
   c.width=size;c.height=size
   const g=c.getContext('2d')
   g.scale(size/256,size/256)
   g.beginPath();g.roundRect(5,5,246,246,58);g.fillStyle='#111214';g.fill()
   g.lineWidth=4;g.strokeStyle='#303135';g.stroke()
   g.drawImage(icon,21,30,214,196)
   return c.toDataURL('image/png').split(',')[1]
  })
 },{svg,sizes})
 const entries=payloads.map(x=>Buffer.from(x,'base64'))
 const h=Buffer.alloc(6+entries.length*16)
 h.writeUInt16LE(1,2);h.writeUInt16LE(sizes.length,4)
 let off=h.length
 entries.forEach((data,i)=>{
   const k=6+16*i
   h[k]=h[k+1]=sizes[i]&255
   h.writeUInt16LE(1,k+4);h.writeUInt16LE(32,k+6)
   h.writeUInt32LE(data.length,k+8);h.writeUInt32LE(off,k+12)
   off+=data.length
 })
 await writeFile('assets/Orbitone.ico',Buffer.concat([h,...entries]))
}finally{await browserInstance.close()}
