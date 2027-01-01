/** Mirror the project subpath and publish only the build inventory. */
import {createServer} from 'node:http'
import {readFileSync,createReadStream} from 'node:fs'
import {extname} from 'node:path'

const inventory=()=>JSON.parse(readFileSync('dist/.pages-files.json','utf8'))
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript',
  '.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp',
  '.mp3':'audio/mpeg','.woff2':'font/woff2','.svg':'image/svg+xml','.md':'text/plain; charset=utf-8','.txt':'text/plain; charset=utf-8'}
export const server=createServer((req,res)=>{
  let files,url
  try{files=inventory();url=new URL(req.url,'http://127.0.0.1')}
  catch{res.writeHead(503);res.end('Run npm run build:pages');return}
  const name=url.pathname.slice('/Orbitone/'.length)||'index.html'
  if(!['HEAD','GET'].includes(req.method)||!url.pathname.startsWith('/Orbitone/')||!Object.hasOwn(files,name)){
    res.writeHead(404);res.end();return
  }
  res.writeHead(200,{'Content-Type':types[extname(name)]||'application/octet-stream',
    'Content-Length':files[name].bytes,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
  if(req.method==='HEAD')res.end()
  else createReadStream('dist/pages/'+name).on('error',()=>res.destroy()).pipe(res)
})
server.listen(Number(process.env.PORT||48328),'127.0.0.1',()=>{
  console.log('Orbitone Pages http://127.0.0.1:'+server.address().port+'/Orbitone/')
})
