import {config} from '../core/config';
import {Sampler} from '../core/engine';
import {cubeSphere} from '../planet/geometry';
import {fieldsFor,geography,Layers,packed,terrainFields} from '../planet/fields';

type Case={model:string;seed:string;rank:number;point:string[];value:string;gradient:string[]};
type CacheCase={model:string;seed:string;rank:number;initial:string[];edits:[number,string][];checkpoints:[number,string][]};
type Planet={name:string;params:unknown;data:number[][];faces:number[][];continent:number[];base:number[];massif:number[];coverage:number};
type Coord={d:number;params:unknown;input:number[][];expected:number[][]};
type Inputs={golden:{cases:Case[];cache_sequences:CacheCase[]};reference:{grid:number;planets:Planet[];coordinates:Coord[]}};
const convert=new DataView(new ArrayBuffer(8));
function get(hex:string){
  convert.setBigUint64(0,BigInt(hex));
  return convert.getFloat64(0);
}
function reject(f:()=>unknown) {
  try{f();}catch{return;}
  throw new Error('Invalid input accepted.');
}
// Loaded only by the explicit validation request. The numeric fixtures are
// supplied by the test runner and never shipped with the public page.
export async function verify(input:unknown,check:(f:number)=>Promise<void>){
  const {golden,reference}=input as Inputs;
  let checks=0,gv=0,gg=0,gc=0,parity=0,coord=0;
  const byModel:Record<string,{cases:number;valueBits:number;gradientBits:number;maxValueError:number;maxGradientError:number}>={};
  function delta(x:number,y:number,context:string,tol=1e-12){
    checks++;
    const e=Math.abs(x-y);
    if(!(e<=tol))throw new Error(context+' differs by '+e);
    return e;
  }
  for(const [i,row] of golden.cases.entries()){
    if(i%70===0)await check(i/golden.cases.length*.75);
    const p=Float64Array.from(row.point,get),value=get(row.value);
    const m=byModel[row.model]??={cases:0,valueBits:0,gradientBits:0,maxValueError:0,maxGradientError:0};
    const sampler=new Sampler(row.model,row.seed,row.rank);
    try{
      const got=sampler.sample(p);
      const e=delta(got,value,'Historical value '+i);
      gv=Math.max(gv,e);m.cases++;m.maxValueError=Math.max(m.maxValueError,e);
      if(Object.is(got,value))m.valueBits++;
      const g=sampler.gradient(p);
      const repeated=new Float64Array(p.length*2);repeated.set(p);repeated.set(p,p.length);
      const gb=sampler.gradient_batch(repeated,p.length);
      const vb=sampler.batch(repeated,p.length);
      delta(vb[0],value,'Batch value '+i);delta(vb[1],value,'Repeated batch value '+i);
      g.forEach((v,j)=>{
        const ideal=get(row.gradient[j]), err=delta(v,ideal,'Historical gradient '+i);
        gg=Math.max(gg,err);m.maxGradientError=Math.max(m.maxGradientError,err);
        if(Object.is(v,ideal))m.gradientBits++;
        delta(gb[j],ideal,'Batch gradient '+i);delta(gb[j+p.length],ideal,'Repeated batch gradient '+i);
      });
    }finally{sampler.free();}
  }
  for(const row of golden.cache_sequences){
    const p=Float64Array.from(row.initial,get),sampler=new Sampler(row.model,row.seed,row.rank);
    const c=sampler.cache(p),other=c.clone_cache(),start=c.value();
    try{
      const checkpoints=new Map(row.checkpoints);
      for(let i=0;i<=row.edits.length;i++){
        if(checkpoints.has(i))gc=Math.max(gc,delta(c.value(),get(checkpoints.get(i)!), 'Historical cache '+i));
        if(i<row.edits.length){const [axis,h]=row.edits[i];p[axis]=get(h);c.update(axis,p[axis]);}
      }
      delta(other.value(),start,'Independent cache clone');
      c.rebuild();delta(c.value(),sampler.sample(p),'Rebuilt cache');
      c.reset(other.coordinates());delta(c.value(),start,'Cache reset');
    }finally{c.free();other.free();sampler.free();}
  }
  const bad=new Sampler('scalar','18446744073709551615',1);
  try{
    reject(()=>bad.sample(new Float64Array(0)));
    reject(()=>bad.sample(Float64Array.of(Infinity)));
    reject(()=>bad.sample(Float64Array.of(2**40+1)));
    reject(()=>bad.batch(Float64Array.of(1,2),3));
    reject(()=>new Sampler('octonion','1',2));
    reject(()=>new Sampler('scalar','18446744073709551616',1));
    reject(()=>new Sampler('scalar','0',65537));
    checks+=7;
    delta(bad.sample(Float64Array.of(2**40)),0,'Positive coordinate limit');
    delta(bad.sample(Float64Array.of(-(2**40))),0,'Negative coordinate limit');
    const largest=new Sampler('scalar','42',65536);
    try{delta(largest.sample(Float64Array.of(0)),0,'Maximum supported rank');}finally{largest.free();}
  }finally{bad.free();}

  const mesh=cubeSphere(reference.grid), byPreset:Record<string,number>={};
  for(const f of reference.planets){
    await check(.90);
    const p=config(f.params),layers=new Layers(p);
    let error=0;
    try{
      const g=geography(mesh.xyz,p,layers),t=terrainFields(mesh.xyz,p,layers,g.base);
      const a=fieldsFor(mesh.xyz,p,layers,t,3);
      for(const field of ['base','continent','massif'] as const){
        g[field].forEach((value,i)=>error=Math.max(error,delta(value,f[field][i],f.name+' '+field)));
      }
      a.forEach((v,i)=>error=Math.max(error,delta(v,f.data[Math.floor(i/15)][i%15],f.name+' channel '+(i%15))));
      mesh.faces.forEach((v,i)=>delta(v,f.faces[Math.floor(i/3)][i%3],'Mesh topology',0));
      let area=0,water=0;
      mesh.area.forEach((weight,i)=>{area+=weight;if(t.h[i]<p.sea)water+=weight;});
      error=Math.max(error,delta(100*water/area,f.coverage,'Ocean coverage'));
    }finally{layers.dispose();}
    byPreset[f.name]=error;
    parity=Math.max(parity,error);
  }
  for(const q of reference.coordinates){
    const a=packed(Float64Array.from(q.input.flat()),config(q.params),q.d,true);
    if(a.dimension!==q.expected[0].length)throw new Error('Coordinate dimension mismatch.');
    a.values.forEach((v,i)=>coord=Math.max(coord,delta(v,q.expected[Math.floor(i/a.dimension)][i%a.dimension],'Observation coordinates')));
  }
  return {checks,byModel,values:golden.cases.length,cacheSequences:golden.cache_sequences.length,
    maximumValueError:gv,maximumGradientError:gg,maximumCacheError:gc,maximumRParityError:parity,
    maximumCoordinateError:coord,byPreset};
}
