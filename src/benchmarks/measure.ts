import {GradientBaseline,Sampler,copy_f64} from '../core/engine';
import type {PlanetConfig} from '../core/config';
import type {Algorithm,Status} from '../core/comparison';

export type NoiseBatch = Pick<Sampler,'batch'|'batch_repeated'|'free'>;
export function makeNoise(a:Algorithm,p:PlanetConfig,seed=p.seed):NoiseBatch {
  return a==='fgn'?new Sampler(p.model,seed,p.rank):new GradientBaseline(a,seed);
}

export function fixtures(samples:number,d:number){
  const points=new Float64Array(samples*d);
  let seed=0x613fb52c;
  for(let i=0;i<points.length;i++){
    seed=(seed+0x9e3779b9)>>>0;
    let h=Math.imul(seed^(seed>>>16),0x21f0aaad);
    h=Math.imul(h^(h>>>15),0x735a2d97);
    points[i]=-8+16*((h^(h>>>15))>>>0)/4294967296;
  }
  return points;
}

export function stats(values:Float64Array, active?:Uint8Array){
  let n=0, mean=0, m2=0, zero=0, nonfinite=0, vertices=0;
  for(let i=0;i<values.length;i++){
    const x=values[i];
    if(active?.[i])vertices++;
    if(!Number.isFinite(x)){nonfinite++;continue;}
    if(x===0)zero++;
    n++;
    const difference=x-mean;
    mean+=difference/n;
    m2+=difference*(x-mean);
  }
  return {mean,variance:n>1?m2/(n-1):0,zero:zero/values.length,nonfinite,
    contributing:active?vertices/values.length:null, count:values.length};
}
export function fieldStatus(s:ReturnType<typeof stats>):Status{
  return s.nonfinite||s.variance<1e-12||s.zero>.75||(s.contributing!==null&&s.contributing<.25)?
    'Degenerate field detected':'Supported';
}

export function diagnostics(a:Algorithm,p:PlanetConfig,d:number,n=512,appliedGain=1){
  const noise=makeNoise(a,p);
  try{
    const points=fixtures(n,d);
    const values=noise.batch(points,d);
    const summary=stats(values,noise instanceof GradientBaseline&&a==='simplex'?noise.active_counts():undefined);
    const normalizedVariance=appliedGain===1?summary.variance:stats(values.map(v=>v*appliedGain)).variance;
    return {...summary,normalizedVariance};
  }finally{noise.free();}
}
export function gain(a:Algorithm,p:PlanetConfig,d:number){
  // Calibrate up to 6D. Do not compensate for sparse high-dimensional support.
  const reference=diagnostics(a,p,Math.min(d,6),1536);
  return fieldStatus(reference)=== 'Supported'?.22/Math.sqrt(Math.max(.0000001,reference.variance)):1;
}

export function bridgeProbe(points:Float64Array){
  const start=performance.now();
  for(let i=0;i<20;i++)copy_f64(points);
  return (performance.now()-start)/20;
}
