import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {gzipSync} from 'node:zlib';
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript',
  '.css':'text/css','.wasm':'application/wasm','.json':'application/json','.png':'image/png','.txt':'text/plain'};
export async function serve(root='dist',base='/fgn-planet-lab/'){
  const directory=resolve(root);
  const responses=[];
  const server=createServer(async(req,res)=>{
    try{
      const path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
      if(!path.startsWith(base)){res.writeHead(404).end();return;}
      const pathFile=resolve(directory,path.slice(base.length)||'index.html');
      if(!pathFile.startsWith(directory+sep)){res.writeHead(403).end();return;}
      let data=await readFile(pathFile);
      const ext=extname(pathFile), compress=(req.headers['accept-encoding']||'').includes('gzip')&&ext!=='.png';
      if(compress)data=gzipSync(data);
      res.setHeader('content-type',types[ext]||'application/octet-stream');
      res.setHeader('content-length',data.length);
      res.setHeader('cache-control','no-store');
      if(compress)res.setHeader('content-encoding','gzip');
      responses.push({path,bytes:data.length,mime:types[ext],encoding:compress?'gzip':'identity'});
      res.end(data);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {url:'http://127.0.0.1:'+server.address().port+base, responses,close:()=>server.close()};
}
