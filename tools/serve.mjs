import http from 'node:http'
import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import {join} from 'node:path'
import {out} from './bundle.mjs'
const port=Number(process.env.PORT||48327)
const mime={'/index.html':'text/html; charset=utf-8','/README.md':'text/plain; charset=utf-8','/THIRD-PARTY.md':'text/plain; charset=utf-8'}
const model=/^\/models\/(runtime|vocals|accompaniment|apollo|decoder|stem-(?:vocals|drums|bass|other))(-\d{1,3})?\.js$/
export const server=http.createServer(async(req,res)=>{
 try{
  if(!['GET','HEAD'].includes(req.method))throw Error()
  let p=new URL(req.url,'http://localhost').pathname
  if(p==='/')p='/index.html'
  if(!Object.hasOwn(mime,p)&&!model.test(p))throw Error()
  const file=join(out,p)
  const size=(await stat(file)).size
  res.writeHead(200,{'Content-Type':mime[p]??'text/javascript; charset=utf-8','Content-Length':size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'})
  if(req.method==='HEAD')return res.end()
  createReadStream(file).on('error',()=>res.destroy()).pipe(res)
 }catch{res.writeHead(404);res.end('Not found')}
}).listen(port,'127.0.0.1',()=>console.log('Orbitone http://127.0.0.1:'+server.address().port))
