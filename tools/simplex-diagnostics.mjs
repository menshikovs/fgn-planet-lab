import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import init,{GradientBaseline} from '../src/core/wasm/fgn.js';

const samples=16_384,chunk=1024;
const fieldSeeds=['0','7041361','9223372036854775808','18446744073709551615'];
const ranges=[[0,1],[-8,8],[-256,256]];
await init({module_or_path:await readFile('src/core/wasm/fgn_bg.wasm')});
await mkdir('benchmarks',{recursive:true});
const rows=[];
for(let d=2;d<=16;d++){
  for(const [range,[min,max]] of ranges.entries()){
    for(const [replicate,seed] of fieldSeeds.entries()){
      // Distinct deterministic xorshift streams for each stratum.
      const coordinateSeed=(0x67d9821b^Math.imul(d*31+range*7+replicate,0x9e3779b9))>>>0;
      let state=coordinateSeed;
      const next=()=>{
        state^=state<<13;state^=state>>>17;state^=state<<5;
        return min+(max-min)*((state>>>0)/4294967296);
      };
      const sampler=new GradientBaseline('simplex',seed);
      let contributing=0,zeros=0,zeroWithSupport=0,nonfinite=0,mean=0,m2=0,finite=0;
      try{
        for(let done=0;done<samples;done+=chunk){
          const values=sampler.batch(Float64Array.from({length:chunk*d},next),d);
          const active=sampler.active_counts();
          assert.equal(active.length,values.length);
          for(const [i,y] of values.entries()){
            if(active[i]>0)contributing++;
            else assert.equal(y,0);
            if(!Number.isFinite(y)){nonfinite++;continue;}
            if(y===0){zeros++;if(active[i]>0)zeroWithSupport++;}
            finite++;
            const delta=y-mean;mean+=delta/finite;m2+=delta*(y-mean);
          }
        }
      }finally{sampler.free();}
      rows.push({dimension:d,seed,rangeMin:min,rangeMax:max,coordinateSeed,samples,
        exactZeros:zeros,contributing,zeroWithSupport,nonfinite,mean,variance:m2/(finite-1),
        exactZeroFraction:zeros/samples,contributingFraction:contributing/samples,nonfiniteFraction:nonfinite/samples});
    }
  }
}
const csv=items=>Object.keys(items[0]).join(',')+'\n'+items.map(row=>Object.entries(row)
  .map(([k,v])=>k==='seed'?JSON.stringify(v):String(v)).join(',')).join('\n')+'\n';
await writeFile('benchmarks/v0.2.1-simplex-diagnostics.csv',csv(rows));
const summary=[];
for(let d=2;d<=16;d++){
  for(const range of [null,...ranges]){
    const results=rows.filter(r=>r.dimension===d&&(!range||(r.rangeMin===range[0]&&r.rangeMax===range[1])));
    const result={dimension:d,rangeMin:range?.[0]??'all',rangeMax:range?.[1]??'all',
      replicates:results.length,samples:samples*results.length};
    for(const key of ['exactZeroFraction','contributingFraction','mean','variance','nonfiniteFraction']){
      const values=results.map(r=>r[key]);
      result[key+'Mean']=values.reduce((a,b)=>a+b)/values.length;
      result[key+'Min']=Math.min(...values);result[key+'Max']=Math.max(...values);
    }
    summary.push(result);
  }
}
await writeFile('benchmarks/v0.2.1-simplex-summary.csv',csv(summary));
console.log(rows.length+' strata, '+(rows.length*samples).toLocaleString('en')+' actual WASM samples');
