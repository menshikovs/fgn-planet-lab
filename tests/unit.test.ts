import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import init,{Sampler} from '../src/core/wasm/fgn';
import {config,defaults,presets,share,unshare,stateNames,actualDimension} from '../src/core/config';
import {cubeSphere} from '../src/planet/geometry';
import {Layers,packed,geography,terrainFields,cloud,PlanetGenerator} from '../src/planet/fields';
import {timeline} from '../src/animation/timeline';
await init({module_or_path:await readFile('src/core/wasm/fgn_bg.wasm')});

test('read all reference presets and preserve exact unsigned seeds in unicode share links',()=>{
  assert.equal(Object.keys(presets).length,8);
  const p=config({...defaults,name:'World ?',seed:'18446744073709551615',humidity:.83});
  const v={mode:3,rotation:.2,target:[.2,-.1,.07] as [number,number,number]};
  const restored=unshare(share(p,v));
  assert.deepEqual(restored.config,p);assert.deepEqual(restored.view,v);
  assert.throws(()=>config({...p,seed:18446744073709551615}));
  assert.throws(()=>config({...p,seed:'18446744073709551616'}));
  assert.throws(()=>config({...p,schemaVersion:9}));
  assert.throws(()=>unshare('e'.repeat(4100)));
  assert.throws(()=>unshare('%%%'));
  assert.equal(config({model:'octonion',rank:16}).rank,1);
});
test('welded geometry is nested, closed and outward',()=>{
  const n=8,a=cubeSphere(n),b=cubeSphere(2*n);
  assert.equal(a.xyz.length/3,6*n*n+2);assert.equal(a.faces.length/3,12*n*n);
  assert.deepEqual(a,cubeSphere(8));
  const edge=new Map<string,number>(),coords=new Set<string>();
  for(let i=0;i<b.xyz.length;i+=3)coords.add([...b.xyz.subarray(i,i+3)].map(v=>v.toFixed(12)).join(':'));
  for(let i=0;i<a.xyz.length;i+=3){
    const row=[...a.xyz.subarray(i,i+3)];
    assert.ok(coords.has(row.map(v=>v.toFixed(12)).join(':')));
    assert.ok(Math.abs(Math.hypot(...row)-1)<1e-14);
  }
  for(let i=0;i<a.faces.length;i+=3){
    const row=[...a.faces.subarray(i,i+3)];
    assert.equal(new Set(row).size,3);
    for(let j=0;j<3;j++){
      const k=[row[j],row[(j+1)%3]].sort((x,y)=>x-y).join(':');
      edge.set(k,(edge.get(k)||0)+1);
    }
    const p=row.map(idx=>a.xyz.subarray(3*idx,3*idx+3));
    const u=p[1].map((v,j)=>v-p[0][j]),v=p[2].map((v,j)=>v-p[0][j]);
    assert.ok((u[1]*v[2]-u[2]*v[1])*p[0][0]+(u[2]*v[0]-u[0]*v[2])*p[0][1]+(u[0]*v[1]-u[1]*v[0])*p[0][2]>0);
  }
  assert.ok([...edge.values()].every(n=>n===2));
});
test('all environmental axes genuinely affect FGN and the circular trajectory closes',()=>{
  const p=config({dimension:16}),x=cubeSphere(4).xyz.map(v=>v+.117);
  const noise=new Sampler(p.model,p.seed,p.rank);
  try{
    const base=packed(x,p),y=noise.batch(base.values,base.dimension);
    for(const k of stateNames){
      const q=packed(x,{...p,[k]:p[k]+.04});
      const changed=noise.batch(q.values,q.dimension);
      assert.ok(changed.some((v,i)=>Math.abs(v-y[i])>1e-6),k);
      for(let j=0;j<q.values.length;j+=q.dimension)assert.deepEqual(q.values.subarray(j,j+3),base.values.subarray(j,j+3));
    }
    for(const d of [3,4,6,8,10,12,16]){
      const a=timeline({...p,dimension:d},'freeze',0,true).params;
      const b=timeline({...p,dimension:d},'freeze',1,true).params;
      assert.deepEqual(packed(x,a),packed(x,b));
      assert.equal(packed(x,a).dimension,actualDimension(a));
    }
  }finally{noise.free();}
});
test('climate changes material and density while base geography remains invariant',()=>{
  const a=config({dimension:10}),b=config({...a,temperature:.2,humidity:.88,time:.6});
  const la=new Layers(a),lb=new Layers(b),x=cubeSphere(5).xyz;
  try{
    const ag=geography(x,a,la),bg=geography(x,b,lb);
    assert.deepEqual(ag,bg);
    assert.deepEqual(terrainFields(x,a,la,ag.base),terrainFields(x,b,lb,bg.base));
    assert.ok(cloud(x,a,la).some((v,i)=>Math.abs(v-cloud(x,b,lb)[i])>.021));
  }finally{la.dispose();lb.dispose();}
});
test('cancelled frame does not poison subsequent work and cache retention is bounded',async()=>{
  const gen=new PlanetGenerator(),p=config(defaults);
  await assert.rejects(gen.frame(p,12,1,async f=>{if(f===1)throw Error('cancel');}),/cancel/);
  const a=await gen.frame(p,12,1),b=await gen.frame(p,12,1);
  assert.deepEqual(a.packet,b.packet);
  const distinct=[13,14,15,16,17];
  for(const n of distinct)await gen.frame({...p,seed:String(n)},n,1);
  assert.ok(gen.retainedBytes<650000);
});
