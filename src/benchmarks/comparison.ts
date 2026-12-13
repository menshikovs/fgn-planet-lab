import {Sampler,copy_f64,GradientBaseline} from '../core/engine';
import type {CacheBatch} from '../core/wasm/fgn';
import type {PlanetConfig} from '../core/config';
import {algorithms} from '../core/comparison';
import type {Algorithm,Status} from '../core/comparison';
import {makeNoise,fieldStatus,stats,fixtures} from './measure';

const fullDims=[2,3,4,6,8,10,12,16];
const dims=[...fullDims,32,64,128,256,512];
const pointsPerBatch=64;
const targetMs=60;
const perlinCornerLimit=2**23;
const warmups=2, trials=5;
type Method=Algorithm|'cache';
type Timing={elapsedMs:number;repeats:number;samples:number;ns:number|null;
  timing:'Target reached'|'Bounded below target'|'Below timer resolution';checksum:number;maxError:number};
export type BenchRow={ mode:'evaluation'|'update';dimension:number;method:Method;trial:number;
  points:number;repeats:number;samples:number;elapsedMs:number|null;ns:number|null;bridgeNs:number|null;
  targetMs:number;timing:Timing['timing']|'Unsupported';status:Status;
  zero:number|null;contributing:number|null;variance:number|null;nonfinite:number|null;
  setupMs:number|null;bytes:number|null;maxError:number|null;checksum:number|null;
  ordinaryNs:number|null;ordinaryElapsedMs:number|null;ordinaryRepeats:number;ordinarySamples:number;
  ordinaryTiming:Timing['timing']|null;ordinaryChecksum:number|null;scalarRebases:number|null};
function row(mode:BenchRow['mode'],dimension:number,method:Method):BenchRow{
  return {mode,dimension,method,trial:0,points:pointsPerBatch,repeats:0,samples:0,elapsedMs:null,ns:null,
    bridgeNs:null,targetMs,timing:'Unsupported',status:'Unsupported',zero:null,contributing:null,
    variance:null,nonfinite:null,setupMs:null,bytes:null,maxError:null,checksum:null,
    ordinaryNs:null,ordinaryElapsedMs:null,ordinaryRepeats:0,ordinarySamples:0,ordinaryTiming:null,
    ordinaryChecksum:null,scalarRebases:null};
}

async function timed(
  execute:(i:number)=>Float64Array, expected:(i:number)=>Float64Array,
  goal:number, min:number, cap:number, check:()=>Promise<void>, options?:{prepare:()=>void;block:number},
):Promise<Timing>{
  let elapsed=0,repeats=0,checksum=0,maxError=0,chunk=options?.block??1;
  let nextYield=performance.now()+55;
  while(repeats<cap&&(elapsed<goal||repeats<min)){
    if(performance.now()>=nextYield){await check();nextYield=performance.now()+55;}
    const size=Math.min(chunk,cap-repeats);
    const results=new Array<Float64Array>(size);
    options?.prepare();
    const start=performance.now();
    for(let i=0;i<size;i++)results[i]=execute(repeats+i);
    elapsed+=performance.now()-start;
    for(let i=0;i<size;i++){
      const values=results[i], reference=expected(repeats+i);
      if(values.length!==reference.length)throw new Error('Benchmark output shape changed.');
      for(let j=0;j<values.length;j++){
        const error=Math.abs(values[j]-reference[j]);
        if(!Number.isFinite(error)||error>1e-12)throw new Error('Benchmark output agreement failed at sample '+j+': '+error);
        maxError=Math.max(maxError,error);
        checksum+=(j+1)*values[j];
      }
    }
    repeats+=size;
    if(!options)chunk=Math.min(128,elapsed===0?chunk*2:
      Math.max(1,Math.ceil(Math.min(12,Math.max(1,goal-elapsed))*repeats/elapsed)));
  }
  const samples=repeats*pointsPerBatch;
  return {elapsedMs:elapsed,repeats,samples,ns:elapsed>0?elapsed*1e6/samples:null,checksum,maxError,
    timing:elapsed===0?'Below timer resolution':elapsed>=goal?'Target reached':'Bounded below target'};
}

function copies(points:Float64Array){
  const outputs:Float64Array[]=[];
  let elapsed=0,count=0;
  while(elapsed<12&&count<1536){
    const start=performance.now();
    for(let i=0;i<24;i++)outputs[i]=copy_f64(points);
    elapsed+=performance.now()-start;
    if(outputs.some(x=>x.length!==points.length||x[0]!==points[0]))throw new Error('WASM copy probe failed.');
    count+=24;
  }
  return elapsed>0?elapsed*1e6/(count*pointsPerBatch):null;
}

export async function compareBench(p:PlanetConfig,checkpoint:(fraction:number)=>Promise<void>){
  const rows:BenchRow[]=[];
  const scalar=p.model==='scalar';
  for(const [di,d] of dims.entries()){
    const n=pointsPerBatch,points=fixtures(n,d),axis=d-1;
    const methods:Method[]=d<=16?[...algorithms,'cache']:['fgn','cache'];
    const samplers=Object.fromEntries(methods.filter(a=>a!=='cache').map(a=>[a,makeNoise(a,p)]));
    const s=samplers.fgn as Sampler;
    const updates=Array.from({length:d===16?2:8},(_,step)=>{
      const copy=points.slice(),values=new Float64Array(n);
      for(let i=0;i<n;i++){values[i]=points[i*d+axis]+(step+1)*.059;copy[i*d+axis]=values[i];}
      return {copy,values};
    });
    try{
      const data:Partial<Record<Algorithm,ReturnType<typeof stats>>>={};
      const originals:Partial<Record<Algorithm,Float64Array>>={};
      const references:Partial<Record<Algorithm,Float64Array[]>>={};
      for(const a of algorithms){
        const sampler=samplers[a];
        if(!sampler){rows.push(row('update',d,a));continue;}
        const sample=sampler.batch(points,d);
        originals[a]=sample;
        data[a]=stats(sample,a==='simplex'&&sampler instanceof GradientBaseline?sampler.active_counts():undefined);
        references[a]=updates.map(u=>sampler.batch(u.copy,d));
      }
      const bridgeNs=copies(points);
      for(let t=0;t<warmups+trials;t++){
        const check=()=>checkpoint((di+t/(warmups+trials))/dims.length);
        await check();
        const trial=t-warmups, goal=trial<0?15:targetMs;
        const order=methods.map((_,i)=>methods[(i+t+di)%methods.length]);
        for(const a of order){
          const a0=a==='cache'?'fgn':a;
          const summary=data[a0]!, sampler=samplers[a0];
          const cap=a==='perlin'?Math.floor(perlinCornerLimit/(n*2**d)):65_536;
          const shared={trial,bridgeNs,status:fieldStatus(summary),zero:summary.zero,
            contributing:summary.contributing,variance:summary.variance,nonfinite:summary.nonfinite};
          if(d<=16&&a!=='cache'){
            const evaluated=await timed(()=>sampler.batch(points,d),()=>originals[a]!,goal,1,cap,check);
            if(trial>=0)rows.push({...row('evaluation',d,a),...shared,...evaluated});
          }
          const get=(i:number)=>updates[i%updates.length];
          const want=(i:number)=>references[a0]![i%updates.length];
          const before=performance.now();
          const cache=a==='cache'?s.cache_batch(points,d):null;
          const setupMs=cache?performance.now()-before:null;
          const bytes=cache?.retained_bytes()??null;
          try{
            const updated=await timed(i=>cache?cache.update(axis,get(i).values):sampler.batch(get(i).copy,d),
              want,goal,cache&&scalar?d:1,cap,check);
            let extra:Partial<BenchRow>={};
            if(cache&&scalar){
              // Each pool entry accumulates fewer than d edits between explicit
              // rebases. The timer spans a block of entries, excluding preparation.
              const perCache=Math.min(d-1,64);
              const poolSize=Math.min(128,Math.ceil(256/perCache),Math.max(1,Math.floor(8_388_608/bytes!)));
              const pool:CacheBatch[]=[];
              try{
                for(let i=0;i<poolSize;i++)pool.push(s.cache_batch(points,d));
                const ordinary=await timed(i=>pool[i%poolSize].update(axis,get(Math.floor(i/poolSize)).values),
                  i=>want(Math.floor(i/poolSize)),goal,1,65_536,check,
                  {prepare:()=>pool.forEach(x=>x.rebuild_all()),block:poolSize*perCache});
                extra={ordinaryNs:ordinary.ns,ordinaryElapsedMs:ordinary.elapsedMs,ordinaryRepeats:ordinary.repeats,
                  ordinarySamples:ordinary.samples,ordinaryTiming:ordinary.timing,ordinaryChecksum:ordinary.checksum,
                  maxError:Math.max(updated.maxError,ordinary.maxError),
                  scalarRebases:Math.floor(updated.repeats/d)};
              }finally{pool.forEach(x=>x.free());}
            }
            if(trial>=0)rows.push({...row('update',d,a),...shared,...updated,setupMs,bytes,...extra});
          }finally{cache?.free();}
        }
      }
    }finally{
      for(const sampler of Object.values(samplers))sampler.free();
    }
  }
  await checkpoint(1);
  return rows.map(record=>({...record,seed:p.seed,fgnModel:p.model,fgnRank:p.rank}));
}
