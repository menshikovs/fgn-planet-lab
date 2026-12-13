import {config,qualities,seedValue,stateLabels} from '../core/config';
import {Sampler,wasm} from '../core/engine';
import {cloud,Layers,packed,PlanetGenerator,spatial} from '../planet/fields';
import {benchmark} from '../benchmarks/cache';
import {mapKinds,obj,texture} from '../export/production';
import {verify} from './verify';
import type {Request} from './protocol';

const engine=wasm();
const planet=new PlanetGenerator();
let pending:Request|undefined;
let active=false;
let latest=0;
const cancellation=Symbol('stale job');
const yieldTurn=()=>new Promise<void>(r=>setTimeout(r,0));

self.onmessage=(event:MessageEvent<Request>)=>{
  const request=event.data;
  if(!request||!Number.isSafeInteger(request.id)||request.id<=latest)return;
  latest=request.id;
  pending=request;
  if(!active)void pump();
};
function send(x:object,buffers:ArrayBuffer[]=[]){self.postMessage(x,{transfer:buffers});}
async function pump(){
  active=true;
  try{
    while(pending){
      const job=pending;pending=undefined;
      const started=performance.now();
      let last=0;
      const check=async(progress:number)=>{
        await yieldTurn();
        if(job.id!==latest)throw cancellation;
        const now=performance.now();
        if(progress===0||progress===1||now-last>=85){
          last=now;send({type:'progress',id:job.id,kind:job.kind,progress});
        }
      };
      try{
        const init=await engine;
        const p=config(job.params);
        await check(0);
        let value:object, buffers:ArrayBuffer[]=[];
        if(job.kind==='planet'){
          const q=job.preview?26:job.grid && [26,40,80,112,128].includes(job.grid)?job.grid:qualities[p.quality];
          const {packet,info}=await planet.frame(p,q,q<=40?1:3,check);
          info.wasmMiB=init.memory.buffer.byteLength/1048576;
          value={info,packet,quality:job.preview?'Preview':p.quality};buffers=[packet];
        }else if(job.kind==='lesson'){
          const d=job.dimension;
          if(![3,4,6].includes(d))throw new Error('Invalid learning dimension.');
          p.loop=false;
          // Hold the cloud opacity bias fixed until humidity is part of the observation.
          if(d<6)p.humidity=.52;
          const n=96, xyz=new Float64Array(n*n*3);
          if(job.alternate)p.seed=(seedValue(p.seed)^BigInt(43*1009)).toString();
          for(let j=0;j<n;j++)for(let i=0;i<n;i++)xyz.set([-.76+1.52*i/(n-1),.76-1.52*j/(n-1),.237],3*(i+j*n));
          const samples=new Float32Array(n*n), ranks=p.model==='octonion'?[1]:[1,2,4,8,16];
          const layers=new Layers(p);
          try{
            for(let j=0;j<n*n;j+=1152){await check(j/(n*n));samples.set(cloud(xyz.subarray(3*j,3*Math.min(j+1152,n*n)),p,layers,0,d),j);}
          }finally{layers.dispose();}
          const q=packed(spatial(xyz,p.scale*3.46,[2.37,1.715,-4.58]),p,d,true);
          const center=(Math.floor(n/2)*n+Math.floor(n/2))*q.dimension;
          const state=stateLabels.slice(0,d-3);
          const rankMs=ranks.map(rank=>{
            const sampler=new Sampler(p.model,p.seed,rank);
            try{
              sampler.batch(q.values,q.dimension);
              const t=performance.now();sampler.batch_repeated(q.values,q.dimension,4);return (performance.now()-t)/4;
            }finally{sampler.free();}
          });
          value={values:samples,axis:n,vector:Array.from(q.values.subarray(center,center+q.dimension)),
            names:['X','Y','Z',...state],ranks,rankMs,seed:p.seed};
          buffers=[samples.buffer];
        }else if(job.kind==='bench'){
          value={...await benchmark(p,check),wasmMiB:init.memory.buffer.byteLength/1048576};
        }else if(job.kind==='export'){
          const format=job.format;
          if(!mapKinds.includes(format))throw new Error('Unsupported export.');
          if(format==='mesh'){
            const frame=await planet.frame(p,qualities[p.quality],1,check), file=obj(frame.packet);
            value={file,name:'planet.obj'};buffers=[file];
          }else{
            const map=await texture(p,format,job.width,check);
            value={...map,name:'planet-'+format+'.png'};buffers=[map.pixels];
          }
        }else if(job.kind==='verify'){
          value=await verify(job.data,check);
        }else throw new Error('Unknown job.');
        await check(1);
        send({type:'result',id:job.id,revision:job.revision,kind:job.kind,
          workerMs:performance.now()-started,sentAt:performance.timeOrigin+performance.now(),value},buffers);
      }catch(error){
        if(error!==cancellation&&job.id===latest)send({type:'error',id:job.id,revision:job.revision,
          kind:job.kind,error:error instanceof Error?error.message:String(error)});
      }
    }
  }finally{active=false;}
}
engine.then(()=>send({type:'ready'}),e=>send({type:'fatal',error:String(e)}));

