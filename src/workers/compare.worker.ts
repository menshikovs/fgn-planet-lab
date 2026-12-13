import {Sampler,wasm} from '../core/engine';
import {config,fields} from '../core/config';
import {algorithms,planetPlan,sliceCount,budgets} from '../core/comparison';
import type {Algorithm} from '../core/comparison';
import {PlanetGenerator,packed,spatial} from '../planet/fields';
import {cubeSphere} from '../planet/geometry';
import {makeNoise,stats,fieldStatus,fixtures,bridgeProbe,gain} from '../benchmarks/measure';
import {compareBench} from '../benchmarks/comparison';
import {GradientBaseline} from '../core/engine';
import {verify} from './verify';

const engine=wasm();
type Job = {id:number; kind:'scene'|'benchmark'|'verify'|'cancel'; params:unknown;
  raw?:boolean; preview?:boolean; budget?:number; slicePosition?:number;
  normalize?:boolean; data?:Parameters<typeof verify>[0]};
const generators=Object.fromEntries(algorithms.map(a=>[a,new PlanetGenerator()])) as Record<Algorithm,PlanetGenerator>;
const calibration=new Map<string,number>();
const stopped=Symbol('superseded');
let current=0,pending:Job|undefined,working=false;

function send(message:object,buffers:ArrayBuffer[]=[]){self.postMessage(message,{transfer:buffers});}
function remembered<T>(cache:Map<string,T>,key:string,generate:()=>T){
  const found=cache.get(key);if(found!==undefined)return found;
  const result=generate();if(cache.size>=30)cache.delete(cache.keys().next().value!);cache.set(key,result);return result;
}
async function planetCloudDiagnostics(a:Algorithm,p:ReturnType<typeof config>,n:number,appliedGain:number,check:()=>Promise<void>){
  const xyz=cubeSphere(n).xyz;
  const input=packed(spatial(xyz,p.scale*3.46,[2.37,1.715,-4.58]),p,p.dimension,true);
  const seed=BigInt.asUintN(64,BigInt(p.seed)^BigInt(fields.cloud*1009)).toString();
  const noise=makeNoise(a,p,seed),count=xyz.length/3,values=new Float64Array(count);
  const active=a==='simplex'&&noise instanceof GradientBaseline?new Uint8Array(count):undefined;
  try{
    const batchSize=1536;
    for(let i=0;i<count;i+=batchSize){
      await check();const end=Math.min(count,i+batchSize);
      values.set(noise.batch(input.values.subarray(i*p.dimension,end*p.dimension),p.dimension),i);
      if(active&&noise instanceof GradientBaseline)active.set(noise.active_counts(),i);
    }
  }finally{noise.free();}
  const measured=stats(values,active);
  return {...measured,normalizedVariance:appliedGain===1?measured.variance:stats(values.map(v=>v*appliedGain)).variance,
    field:'cloud noise at current planet mesh vertices'};
}

self.onmessage=({data}:MessageEvent<Job>)=>{
  if(!data||!Number.isSafeInteger(data.id)||data.id<=current)return;
  current=data.id;pending=data;if(!working)void run();
};

async function run(){
  working=true;
  try{
    while(pending){
      const job=pending;pending=undefined;if(job.kind==='cancel')continue;
      const started=performance.now();let last=0,cooperativeYieldMs=0,progressDispatchMs=0;
      const check=async(progress:number)=>{
        const yieldStart=performance.now();
        await new Promise<void>(r=>setTimeout(r,0));
        if(job.kind==='scene')cooperativeYieldMs+=performance.now()-yieldStart;
        if(job.id!==current)throw stopped;
        const now=performance.now();if(now-started>(job.kind==='benchmark'?150_000:25_000))throw new Error('Computational limit reached: time budget exceeded.');
        if(progress===0||progress===1||now-last>100){
          last=now;const dispatchStart=performance.now();send({type:'progress',id:job.id,progress});
          if(job.kind==='scene')progressDispatchMs+=performance.now()-dispatchStart;
        }
      };
      try{
        const init=await engine,p=config(job.params),sent=()=>performance.timeOrigin+performance.now();
        if(job.kind==='verify'){
          if(!job.data)throw new Error('Verification fixtures missing.');
          const value=await verify(job.data,check);send({type:'done',id:job.id,value,sentAt:sent()});continue;
        }
        if(job.kind==='benchmark'){
          const value=await compareBench(p,check);send({type:'done',id:job.id,value,sentAt:sent(),elapsed:performance.now()-started});continue;
        }
        p.loop=false;
        const budget=budgets.find(b=>b===job.budget)??budgets[1];
        const plan=planetPlan(p,budget,true,Boolean(job.preview)),raw=sliceCount(p.dimension,budget,true);
        for(const [index,a] of algorithms.entries()){
          const progress=(f:number)=>check((index+f)/algorithms.length);
          await progress(0);
          const allowed=job.raw?raw.allowPerlin:plan.allowPerlin;
          if(a==='perlin'&&!allowed){
            const estimate=job.raw?24*24*2**p.dimension:plan.minimum;
            send({type:'card',id:job.id,algorithm:a,status:'Computational limit reached',
              reason:'At the minimum shared resolution, Perlin needs about '+(estimate/1e6).toFixed(1)+'M corner visits. Budget: '+(budget/1e6)+'M.',
              estimate,budget,sentAt:sent()});continue;
          }
          const seedKey=[a,p.seed,a==='fgn'?p.model:'',a==='fgn'?p.rank:''].join('/');
          let normalizationMs=0;
          const scale=(d:number)=>job.normalize?remembered(calibration,seedKey+'/'+Math.min(d,6),()=>{
            const start=performance.now();try{return gain(a,p,d);}finally{normalizationMs+=performance.now()-start;}
          }):1;
          const normalizations=Object.fromEntries([...new Set([3,p.dimension])].map(d=>[d,scale(d)]));
          const d=p.dimension,update=coordinateUpdate(a,p),bridgeMs=bridgeProbe(fixtures(64,d));
          let noiseMs=0,evaluations=0;
          const signals={normalizations,update,bridgeMs,budget,model:p.model,rank:p.rank,seed:p.seed};
          const generationStart=performance.now(),yieldBefore=cooperativeYieldMs,dispatchBefore=progressDispatchMs;
          if(job.raw){
            const n=job.preview?Math.min(raw.n,32):raw.n,slice=Number.isFinite(job.slicePosition)?Math.max(0,Math.min(1,job.slicePosition!)):.735;
            const xyz=new Float64Array(n*n*3);
            for(let j=0;j<n;j++)for(let i=0;i<n;i++)xyz.set([p.scale*(4*i/(n-1)-2)+.133,
              p.scale*(2-4*j/(n-1))+.271,p.scale*(2*slice-1)],3*(i+j*n));
            const input=packed(xyz,p),noise=makeNoise(a,p),values=new Float64Array(n*n),counts=a==='simplex'?new Uint8Array(n*n):undefined;
            try{
              const size=a==='perlin'?Math.min(512,Math.max(4,Math.floor(131_072/2**d))):512;
              for(let i=0;i<values.length;i+=size){
                await progress(i/values.length);const start=performance.now();
                const y=noise.batch(input.values.subarray(i*d,(i+size)*d),d);noiseMs+=performance.now()-start;
                values.set(y,i);evaluations+=y.length;
                if(counts&&noise instanceof GradientBaseline)counts.set(noise.active_counts(),i);
              }
            }finally{noise.free();}
            const sliceStats=stats(values,counts),normalized=values.map(v=>v*normalizations[d]);
            const normalizedVariance=stats(normalized).variance,display=Float32Array.from(normalized);
            const cooperativeFieldYields=Math.max(0,cooperativeYieldMs-yieldBefore);
            const progressMessages=Math.max(0,progressDispatchMs-dispatchBefore);
            const elapsed=normalizationMs+Math.max(0,performance.now()-generationStart-cooperativeFieldYields-progressMessages);
            send({type:'card',id:job.id,algorithm:a,status:fieldStatus(sliceStats),dimension:d,raw:true,
              pixels:display.buffer,n,points:n*n,evaluations,noiseMs,meshWorkMs:0,sliceStats,diagnostic:sliceStats,normalizedVariance,
              ...signals,elapsed,normalizationMs,cooperativeYieldMs:cooperativeFieldYields,progressDispatchMs:progressMessages,diagnosticMs:0,slicePosition:slice,
              wasmBytes:init.memory.buffer.byteLength,sentAt:sent()},[display.buffer]);
          }else{
            let meshWorkMs=0;
            const layerTimings:Record<string,{dimension:number;ms:number;samples:number}>={};
            const generator=generators[a];
            const frame=await generator.frame(p,plan.n,plan.depth,progress,{
              key:seedKey+'/'+JSON.stringify(normalizations),fixed3D:true,
              batchSize:a==='perlin'?Math.min(1536,Math.max(4,Math.floor(131_072/2**d))):1536,
              make:seed=>makeNoise(a,p,seed),gain:d=>normalizations[d]??1,
              measure:(layer,dimension,duration,n)=>{
                noiseMs+=duration;evaluations+=n;
                const timing=layerTimings[layer]??(layerTimings[layer]={dimension,ms:0,samples:0});
                timing.ms+=duration;timing.samples+=n;
              }
            });
            meshWorkMs=frame.info.meshWorkMs??0;
            const cooperativeFieldYields=Math.max(0,cooperativeYieldMs-yieldBefore);
            const progressMessages=Math.max(0,progressDispatchMs-dispatchBefore);
            const fieldElapsed=normalizationMs+Math.max(0,performance.now()-generationStart-cooperativeFieldYields-progressMessages);
            const diagnosticStart=performance.now();let diagnosticYieldMs=0;
            const diagnostic=await planetCloudDiagnostics(a,p,plan.n,normalizations[d],async()=>{
              const yieldStart=performance.now();await new Promise<void>(resolve=>setTimeout(resolve,0));
              diagnosticYieldMs+=performance.now()-yieldStart;if(job.id!==current)throw stopped;
            });
            const diagnosticMs=Math.max(0,performance.now()-diagnosticStart-diagnosticYieldMs);
            send({type:'card',id:job.id,algorithm:a,status:fieldStatus(diagnostic),dimension:d,raw:false,
              points:frame.info.vertices,evaluations,noiseMs,meshWorkMs,frame,diagnostic,layerTimings,
              ...signals,estimated:(a==='perlin'?plan.estimated:null),reduced:plan.reduced,
              elapsed:fieldElapsed,normalizationMs,cooperativeYieldMs:cooperativeFieldYields,progressDispatchMs:progressMessages,
              diagnosticMs,diagnosticYieldMs,
              wasmBytes:init.memory.buffer.byteLength,sentAt:sent()},[frame.packet]);
          }
        }
        await check(1);send({type:'done',id:job.id,sentAt:sent()});
      }catch(e){if(e!==stopped&&job.id===current)send({type:'error',id:job.id,error:e instanceof Error?e.message:String(e)});}
    }
  }finally{working=false;}
}

function coordinateUpdate(a:Algorithm,p:ReturnType<typeof config>){
  const d=p.dimension,n=64,points=fixtures(n,d),changes=new Float64Array(n);if(a==='perlin'&&d>12)return null;
  const noise=makeNoise(a,p);
  try{
    noise.batch(points,d);const cache=noise instanceof Sampler?noise.cache_batch(points,d):null;
    let elapsed=0,cached=0;
    try{
      const trials=d>=10?3:12;
      for(let trial=0;trial<trials;trial++){
        for(let i=0;i<n;i++){changes[i]=points[i*d+d-1]+.017;points[i*d+d-1]=changes[i];}
        const start=performance.now();noise.batch(points,d);elapsed+=performance.now()-start;
        if(cache){const warm=performance.now();cache.update(d-1,changes);cached+=performance.now()-warm;}
      }
      return {fresh:elapsed/trials,cached:cache?cached/trials:null,bytes:cache?.retained_bytes()??null};
    }finally{cache?.free();}
  }finally{noise.free();}
}
engine.then(()=>send({type:'ready'}),e=>send({type:'error',id:0,error:String(e)}));
