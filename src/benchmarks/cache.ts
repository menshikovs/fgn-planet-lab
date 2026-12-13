import {Sampler,copy_f64} from '../core/engine';
import type {Cache} from '../core/wasm/fgn';
import type {PlanetConfig} from '../core/config';
export async function benchmark(p:PlanetConfig, progress:(fraction:number)=>Promise<void>){
  const ds=[3,6,8,12,16,32,64,128,512],count=144,repeats=14;
  const sampler=new Sampler(p.model,p.seed,p.rank);
  const data=[],initialization=[];
  try{
    for(const [index,dimension] of ds.entries()){
      await progress(index/ds.length);
      const points=new Float64Array(count*dimension);
      for(let i=0;i<count;i++)for(let j=0;j<dimension;j++)points[i*dimension+j]=.17+(((i+1)*13+(j+1)*23)%307)/101;
      for(let i=0;i<5;i++)sampler.batch(points,dimension);
      for(let i=0;i<5;i++)copy_f64(points);
      const pool:Cache[]=[];
      const t=performance.now();
      try{
        for(let i=0;i<count;i++)pool.push(sampler.cache(points.subarray(i*dimension,(i+1)*dimension)));
        const init_ms=performance.now()-t;
        initialization.push({dimension,points:count,init_ms,retained_bytes:pool.reduce((a,c)=>a+c.retained_bytes(),0)});
        for(const edits of [1,2]){
          const axes=Uint32Array.from({length:edits},(_,i)=>dimension-edits+i);
          for(let i=0;i<repeats+3;i++){
            const updated=Float64Array.from(axes,(_,k)=>.21+1.31*i/(repeats+2)+.09*(k+1));
            for(let j=0;j<count;j++)points.set(updated,j*dimension+dimension-edits);
            let start=performance.now();
            const wanted=sampler.batch(points,dimension);
            const fresh_ms=performance.now()-start;
            start=performance.now();
            let error=0;
            const cached=new Float64Array(count);
            for(const [j,c] of pool.entries()){
              if(edits===1)c.update(axes[0],updated[0]);else c.update_many(axes,updated);
              cached[j]=c.value();
            }
            const incremental_ms=performance.now()-start;
            for(let j=0;j<count;j++)error=Math.max(error,Math.abs(cached[j]-wanted[j]));
            start=performance.now();sampler.batch_repeated(points,dimension,4);
            const repeated_wasm_ms=(performance.now()-start)/4;
            start=performance.now();
            for(let k=0;k<8;k++)copy_f64(points);
            const bridge_copy_ms=(performance.now()-start)/8;
            if(i>=3)data.push({model:p.model,rank:p.rank,points:count,dimension,edits,trial:i-2,
              fresh_ms,incremental_ms,repeated_wasm_ms,bridge_copy_ms,max_abs_error:error});
          }
        }
      }finally{for(const c of pool)c.free();}
    }
  }finally{sampler.free();}
  return {data,initialization};
}
export function csv(rows:object[]){
  if(!rows.length)return '';
  const keys=Object.keys(rows[0]);
  return keys.join(',')+'\n'+rows.map(row=>keys.map(k=>{
    const v=(row as Record<string,unknown>)[k];
    return typeof v==='number'?v.toString():JSON.stringify(v);
  }).join(',')).join('\n')+'\n';
}
