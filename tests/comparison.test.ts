import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import init,{GradientBaseline,Sampler} from '../src/core/wasm/fgn';
import {config,defaults,stateNames} from '../src/core/config';
import {perlinCorners,planetPlan,sliceCount} from '../src/core/comparison';
import {packed,PlanetGenerator} from '../src/planet/fields';

await init({module_or_path:await readFile('src/core/wasm/fgn_bg.wasm')});

test('both WASM baselines reproduce native applied-study reference values',async()=>{
  const text=await readFile('reference/fixtures/baselines-v02.csv','utf8');
  for(const row of text.trim().split(/\r?\n/).slice(1)){
    const [dText,pText,seed,perlin,simplex]=row.split(',');
    const d=Number(dText),p=Number(pText);
    const point=Float64Array.from({length:d},(_,i)=>(i*37+13)%101/101+.137+(p*17+i*p*3)%113/13-2);
    for(const [name,target] of [['perlin',perlin],['simplex',simplex]]){
      const noise=new GradientBaseline(name,seed);
      try{
        const y=noise.batch(point,d);
        assert.ok(Math.abs(y[0]-Number(target))<1e-12,[name,d,seed,y[0],target].join(' '));
        assert.deepEqual(noise.batch(point,d),y);
        if(name==='simplex'&&y[0]!==0)assert.ok(noise.active_counts()[0]>0);
      }finally{noise.free();}
    }
  }
});

test('Perlin is gradient noise; Simplex explicitly reports unsupported vertices',()=>{
  const p=new GradientBaseline('perlin','123'), s=new GradientBaseline('simplex','123');
  assert.equal(p.batch(new Float64Array([2,-1,3]),3)[0],0);
  assert.notEqual(p.batch(new Float64Array([2.31,-.92,3.01]),3)[0],0);
  assert.throws(()=>p.batch(new Float64Array([0,NaN,0]),3));
  assert.throws(()=>p.batch(new Float64Array(16*129),16));
  const points=Float64Array.from({length:64*16},(_,i)=>Math.sin(i*28.07)*8);
  const values=s.batch(points,16), active=s.active_counts();
  assert.ok(active.filter(x=>x===0).length>48);
  for(let i=0;i<64;i++)if(!active[i])assert.equal(values[i],0);
  p.free();s.free();
});

test('every dimension routes the same active coordinates and 3D terrain stays fixed',async()=>{
  const points=new Float64Array([1,0,0,.2,.4,.6]);
  const p=config({...defaults,dimension:16,rank:1});
  for(const [i,key] of stateNames.entries()){
    const altered=config({...p,[key]:1});
    const options={...p,dimension:i+4},changed={...altered,dimension:i+4};
    assert.notEqual(packed(points,options).values[i+3],packed(points,changed).values[i+3]);
    if(i>0)assert.deepEqual(packed(points,{...options,dimension:i+3}),packed(points,{...changed,dimension:i+3}));
  }
  const layer={key:'test',fixed3D:true,batchSize:32,make:(seed:string)=>new Sampler('scalar',seed,1),gain:()=>1,measure:()=>{}};
  const generator=new PlanetGenerator(), snapshot=(packet:ArrayBuffer)=>{
    const [n]=new Uint32Array(packet,0,3);
    const f=new Float32Array(packet,12,n*15);return f.filter((_,i)=>i%15===3);
  };
  const a=await generator.frame(p,5,1,undefined,layer);
  assert.deepEqual(a.info.layerDimensions,{continental:3,continent_detail:3,mountain:3,detail:3,micro:3,
    temperature:16,humidity:16,cloud:16,cloud_detail:16});
  const b=await generator.frame(config({...p,temperature:.99,time:.73}),5,1,undefined,layer);
  assert.deepEqual(snapshot(a.packet),snapshot(b.packet));
  const c=await generator.frame(config({...p,experimental:true,temperature:.99,time:.73}),5,1,undefined,layer);
  assert.deepEqual(c.info.layerDimensions,{continental:3,continent_detail:3,mountain:3,detail:16,micro:3,
    temperature:16,humidity:16,cloud:16,cloud_detail:16});
  assert.notDeepEqual(snapshot(a.packet),snapshot(c.packet));
});

test('shared workloads use honest reductions and Perlin rejects an unaffordable 16D mesh',()=>{
  const p=config({...defaults,quality:'High',dimension:8});
  const plan=planetPlan(p,20_000_000,true,false);
  assert.equal(plan.n,28);assert.ok(plan.estimated<=20_000_000&&perlinCorners(p,38,2)>20_000_000);
  assert.equal(planetPlan(config({...p,dimension:16}),20_000_000,true,false).allowPerlin,false);
  assert.equal(sliceCount(16,20_000_000,true).allowPerlin,false);
});

test('batched Rust cache edits agree with equally sized fresh batches to 512D',()=>{
  const s=new Sampler('scalar','18446744073709551615',1);
  for(const d of [4,16,128,512]){
    const points=Float64Array.from({length:d*16},(_,i)=>Math.sin(i*3.93)*7);
    const c=s.cache_batch(points,d);
    for(let k=0;k<8;k++){
      const changed=Float64Array.from({length:16},(_,i)=>i*.31+k*.21);
      changed.forEach((v,i)=>{points[d*i+d-1]=v;});
      const fresh=s.batch(points,d),cached=c.update(d-1,changed);
      assert.ok(Math.max(...fresh.map((v,i)=>Math.abs(v-cached[i])))<1e-12);
    }
    assert.ok(c.retained_bytes()>128);c.free();
  }
  s.free();
});

test('classical Simplex separates cancellation from missing contributing vertices',()=>{
  const noise=new GradientBaseline('simplex','7041361');
  try{
    assert.equal(noise.batch(new Float64Array(3),3)[0],0);
    assert.equal(noise.active_counts()[0],1);
    // The independently computed support counts from the applied-study script.
    for(const [d, expected] of [[2,32],[3,32],[4,32],[8,13],[12,2],[16,1]]){
      const samples=Float64Array.from({length:32*d},(_,k)=>{
        const i=k%d,p=Math.floor(k/d);
        return (i*37+13)%101/101+.137+(p*17+i*p*3)%113/13;
      });
      noise.batch(samples,d);
      assert.equal(noise.active_counts().filter(v=>v>0).length,expected);
    }
  }finally{noise.free();}
});
