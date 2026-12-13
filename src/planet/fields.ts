import {Sampler} from '../core/wasm/fgn';
import {actualDimension,clamp,fields,palette,rgb,seedValue,smooth,stateNames,wrap} from '../core/config';
import type {PlanetConfig,Vec3} from '../core/config';
import {cubeSphere} from './geometry';
import type {Mesh} from './geometry';

type Layer=keyof typeof fields;
type Stream={values:Float64Array,dimension:number};
const STEP=0x9e3779b97f4a7c15n;
const colors=Object.values(palette).map(rgb);
export function spatial(x:Float64Array,scale:number,shift:Vec3){
  return x.map((v,i)=>v*scale+shift[i%3]);
}
export function packed(x:Float64Array,p:PlanetConfig,d=p.dimension,advect=false):Stream {
  const phase=wrap(p.time)*2*Math.PI;
  const angle=(p.wind-.15)*.64*(p.loop?Math.sin(phase):p.time-.5);
  const twist=advect&&d>=4;
  const si=twist?Math.sin(angle):0,co=twist?Math.cos(angle):1;
  let extra=stateNames.slice(0,d-3).map(key=>.147+1.63*p[key]);
  if(p.loop&&extra.length)extra=[.997+.69*Math.cos(phase),1.157+.69*Math.sin(phase),...extra.slice(1)];
  const dimension=3+extra.length, count=x.length/3, values=new Float64Array(count*dimension);
  for(let i=0;i<count;i++){
    const j=i*3,k=i*dimension;
    values[k]=twist?x[j]*co+x[j+2]*si:x[j];values[k+1]=x[j+1];
    values[k+2]=twist?-x[j]*si+x[j+2]*co:x[j+2];
    values.set(extra,k+3);
  }
  return {values,dimension};
}

export interface LayerRuntime {
  key:string;
  fixed3D:boolean;
  batchSize:number;
  make:(seed:string)=>Pick<Sampler,'batch'|'free'>;
  gain:(dimension:number)=>number;
  measure:(layer:string,dimension:number,duration:number,points:number)=>void;
}
export class Layers {
  readonly seed:bigint;
  readonly pool=new Map<string,Pick<Sampler,"batch"|"free">>();
  constructor(readonly p:PlanetConfig,readonly runtime?:LayerRuntime){this.seed=seedValue(p.seed);}
  dispose(){for(const sampler of this.pool.values())sampler.free();this.pool.clear();}
  noise(layer:Layer,o=0){
    const key=layer+o;
    let sampler=this.pool.get(key);
    if(!sampler){
      const base=this.seed^BigInt(fields[layer]*1009);
      const seed=BigInt.asUintN(64,base+BigInt(o)*STEP);
      sampler=this.runtime?.make(seed.toString())??new Sampler(this.p.model,seed.toString(),this.p.rank);
      this.pool.set(key,sampler);
    }
    return sampler;
  }
  evaluate(layer:Layer,q:Stream,o:number){
    const sampler=this.noise(layer,o);
    if(!this.runtime)return sampler.batch(q.values,q.dimension);
    const start=performance.now();
    const values=sampler.batch(q.values,q.dimension);
    this.runtime.measure(layer,q.dimension,performance.now()-start,values.length);
    const gain=this.runtime.gain(q.dimension);
    if(gain!==1)for(let i=0;i<values.length;i++)values[i]*=gain;
    return values;
  }
  sample(layer:Layer,q:Stream){return this.evaluate(layer,q,0);}
  fbm(layer:Layer,q:Stream,octaves:number,ridged=false){
    const out=new Float64Array(q.values.length/q.dimension);
    let frequency=1;
    const scaled=q.values.slice();
    for(let o=0;o<octaves;o++){
      if(o>0){
        for(let i=0;i<scaled.length;i+=q.dimension)for(let k=0;k<3;k++)scaled[i+k]=q.values[i+k]*frequency;
      }
      const y=this.evaluate(layer,{values:scaled,dimension:q.dimension},o);
      const amp=this.p.persistence**o;
      for(let j=0;j<y.length;j++){
        const s=ridged?Math.max(1-1.75*Math.abs(y[j]),0):0;
        out[j]+=amp*(ridged?s*s:y[j]);
      }
      frequency*=this.p.lacunarity;
    }
    return out;
  }
}
const spatialStream=(x:Float64Array,s:number,t:Vec3)=>({values:spatial(x,s,t),dimension:3});
export interface StaticFields { continent:Float64Array; massif:Float64Array;base:Float64Array }
export function geography(x:Float64Array,p:PlanetConfig,layers:Layers):StaticFields {
  const s=p.scale*p.continental;
  const low=layers.fbm('continental',spatialStream(x,s,[.273,.416,1.775]),4);
  const shelf=layers.fbm('continent_detail',spatialStream(x,s*1.72,[3.229,1.153,-2.943]),3);
  const continent=low.map((v,i)=>Math.tanh(4*v+.53*shelf[i]));
  const ridge=layers.fbm('mountain',spatialStream(x,s*2.35,[1.37,2.71,.47]),Math.min(5,p.octaves),true);
  const massif=continent.map((v,i)=>p.mountains*smooth(-.27,.53,shelf[i])*smooth(-.08,.42,v)*
    clamp((ridge[i]-.56)*2.6)**1.55);
  const base=continent.map((v,i)=>.73*v+.46*massif[i]);
  return {continent,massif,base};
}
export interface Terrain {h:Float64Array; raw:Float64Array; grit:Float64Array}
export function terrainFields(x:Float64Array,p:PlanetConfig,layers:Layers,base:Float64Array):Terrain {
  const loc=spatial(x,p.scale*p.detail,[5.41,-2.61,4.27]);
  let q:Stream;
  if(p.experimental)q=packed(loc,p);
  else if(layers.runtime?.fixed3D)q={values:loc,dimension:3};
  else{
    const values=new Float64Array(x.length/3*5);
    for(let i=0;i<x.length/3;i++)values.set([loc[i*3],loc[i*3+1],loc[i*3+2],.179+1.86*p.geology,.253+1.74*p.terrain],i*5);
    q={values,dimension:5};
  }
  const body=layers.fbm('detail',q,p.octaves);
  const raw=layers.sample('detail',q);
  const grit=layers.fbm('micro',spatialStream(x,p.scale*p.detail*3.1,[1.817,5.383,-3.971]),3);
  const h=base.map((v,i)=>v+p.roughness*(.35*body[i]+.11*grit[i])+(p.experimental?.42*Math.tanh(2.4*body[i]):0));
  return {h,raw,grit};
}
export function cloud(x:Float64Array,p:PlanetConfig,layers:Layers,level=0,dimension=p.dimension){
  const q=packed(spatial(x,p.scale*(3.46+.33*level),[2.37,1.715,-4.58-.27*level]),p,dimension,true);
  const coarse=layers.fbm('cloud',q,4);
  for(let i=0;i<q.values.length;i+=q.dimension){
    q.values[i]=2.46*q.values[i]+.417;
    q.values[i+1]=2.46*q.values[i+1]+3.179;
    q.values[i+2]=2.46*q.values[i+2]+1.017;
  }
  const edge=layers.fbm('cloud_detail',q,2);
  return coarse.map((v,i)=>p.clouds*smooth(.145,.64,1.53*v+.73*edge[i]+.22*(1-Math.abs(x[3*i+1])**1.3)+
    .83*(p.humidity-.52)+.23*(p.atmosphere-.5)-.085*level));
}

function surface(h:number,t:number,m:number,lat:number,grit:number,sea:number,tint:number[]){
  const coast=1-smooth(.015,.135,h-sea);
  const w=[
    coast*.85,
    smooth(.52,.77,t)*smooth(.50,.75,m),
    smooth(.21,.45,t)*(1-smooth(.67,.89,t))*smooth(.36,.65,m),
    smooth(.22,.50,t)*(1-smooth(.53,.73,m))*.71,
    smooth(.51,.73,t)*smooth(.18,.36,m)*(1-smooth(.47,.67,m)),
    smooth(.34,.66,t)*(1-smooth(.23,.48,m)),
    (1-smooth(.20,.45,t))*smooth(.06,.32,t),
    1-smooth(.07,.26,t),
    smooth(.39,.89,h)*(.59+.41*smooth(.38,.66,t)),
  ];
  let sum=0,best=-1,id=0,r=0,g=0,b=0;
  for(let i=0;i<w.length;i++){
    const z=(w[i]+.002)*(i===0?1:1-.84*coast);
    if(z>best){best=z;id=i;}
    sum+=z;r+=z*colors[i][0];g+=z*colors[i][1];b+=z*colors[i][2];
  }
  const shade=clamp(.97+.18*grit+.05*Math.sin(lat*Math.PI),.73,1.10);
  return [clamp(r/sum*shade*tint[0]),clamp(g/sum*shade*tint[1]),
    clamp(b/sum*shade*tint[2]),id+1];
}
export const stride=15;
// This slice is in binary64, including materials, until packet construction.
export function fieldsFor(x:Float64Array,p:PlanetConfig,layers:Layers,t:Terrain,depth:number):Float64Array {
  const temp=layers.sample('temperature',packed(spatial(x,p.scale*2.26,[.53,2.1,1.31]),p));
  const wet=layers.sample('humidity',packed(spatial(x,p.scale*2.26,[-3.23,1.53,.81]),p));
  const c0=cloud(x,p,layers),c1=depth>1?cloud(x,p,layers,1/1.35):c0.map(v=>.65*v);
  const c2=depth>2?cloud(x,p,layers,2/1.35):depth===2?c1.map(v=>.55*v):c0.map(v=>.38*v);
  const season=.13*Math.cos(2*Math.PI*p.season);
  const out=new Float64Array(t.h.length*stride),tint=rgb(p.landTint);
  for(let i=0;i<t.h.length;i++){
    const k=3*i,y=x[k+1],h=t.h[i],grit=t.grit[i];
    const a=clamp(.87-.77*Math.abs(y)**1.55-.33*Math.max(h,0)+.94*(p.temperature-.56)+season*y+.24*temp[i]);
    const b=clamp(.22+.68*p.humidity+.72*wet[i]-.13*Math.max(h,0)+.11*(1-smooth(0,.35,h-p.sea)));
    out.set([x[k],y,x[k+2],h,a,b,t.raw[i],c0[i],c1[i],c2[i],...surface(h,a,b,y,grit,p.sea,tint),grit],i*stride);
  }
  return out;
}

export interface FrameInfo {
  grid:number;vertices:number;triangles:number;sea:number;model:string;rank:number;
  dimension:number;terrainDim:number;layerDimensions:Record<string,number>;octaves:number;coverage:number;ms:number;bytes:number;
  meshMiB:number;wasmMiB?:number;cacheMiB?:number;meshWorkMs?:number;
}
export class PlanetGenerator {
  private meshes=new Map<number,Mesh>();
  private statics=new Map<string,Float64Array>();
  private terrain=new Map<string,Terrain>();
  private keep<K,V>(cache:Map<K,V>,k:K,data:V){
    cache.set(k,data);
    if(cache.size>3)cache.delete(cache.keys().next().value!);
  }
  get retainedBytes(){
    let bytes=0;
    for(const mesh of this.meshes.values())bytes+=mesh.xyz.byteLength+mesh.faces.byteLength+mesh.area.byteLength;
    for(const staticField of this.statics.values())bytes+=staticField.byteLength;
    for(const t of this.terrain.values())bytes+=t.h.byteLength+t.raw.byteLength+t.grit.byteLength;
    return bytes;
  }
  async frame(p:PlanetConfig,n:number,depth:number,check:(progress:number)=>Promise<void>=async()=>{},runtime?:LayerRuntime){
    const start=performance.now();
    let mesh=this.meshes.get(n);
    if(!mesh){mesh=cubeSphere(n);this.keep(this.meshes,n,mesh);}
    const count=mesh.xyz.length/3;
    const meshWorkMs=performance.now()-start;
    const key=[runtime?.key,n,p.model,p.seed,p.rank,p.scale,p.continental,p.mountains,p.octaves,p.lacunarity,p.persistence].join('/');
    const detailKey=[key,p.detail,p.roughness,p.experimental,...(p.experimental?
      [p.dimension,p.loop,...stateNames.map(k=>p[k])]:[p.geology,p.terrain])].join('/');
    const saved=this.statics.get(key),old=this.terrain.get(detailKey);
    const base=saved||new Float64Array(count);
    const t=old||{h:new Float64Array(count),raw:new Float64Array(count),grit:new Float64Array(count)};
    const packet=new ArrayBuffer(12+4*(count*stride+mesh.faces.length));
    new Uint32Array(packet,0,3).set([count,mesh.faces.length,stride]);
    const values=new Float32Array(packet,12,count*stride);
    new Uint32Array(packet,12+values.byteLength).set(mesh.faces);
    const layers=new Layers(p,runtime);
    let ocean=0,area=0;
    try{
      const batchSize=runtime?.batchSize??1536;
      for(let i=0;i<count;i+=batchSize){
        await check(i/count);
        const j=Math.min(count,i+batchSize),x=mesh.xyz.subarray(3*i,3*j);
        if(!saved)base.set(geography(x,p,layers).base,i);
        const sub=old?{h:t.h.subarray(i,j),raw:t.raw.subarray(i,j),grit:t.grit.subarray(i,j)}:
          terrainFields(x,p,layers,base.subarray(i,j));
        if(!old){t.h.set(sub.h,i);t.raw.set(sub.raw,i);t.grit.set(sub.grit,i);}
        values.set(fieldsFor(x,p,layers,sub,depth),i*stride);
        for(let k=i;k<j;k++){const a=mesh.area[k];area+=a;if(t.h[k]<p.sea)ocean+=a;}
      }
      await check(1);
      this.keep(this.statics,key,base);this.keep(this.terrain,detailKey,t);
    }finally{layers.dispose();}
    const environmentDim=packed(new Float64Array(3),p).dimension;
    const terrainDim=p.experimental?environmentDim:runtime?.fixed3D?3:5;
    const layerDimensions={continental:3,continent_detail:3,mountain:3,detail:terrainDim,micro:3,
      temperature:environmentDim,humidity:environmentDim,cloud:environmentDim,cloud_detail:environmentDim};
    const info:FrameInfo={grid:n,vertices:count,triangles:mesh.faces.length/3,sea:p.sea,
      model:p.model,rank:p.rank,dimension:actualDimension(p),terrainDim,layerDimensions,
      octaves:p.octaves,coverage:100*ocean/area,ms:performance.now()-start,bytes:packet.byteLength,
      meshMiB:(mesh.xyz.byteLength+mesh.faces.byteLength+mesh.area.byteLength)/1048576,
      cacheMiB:this.retainedBytes/1048576,meshWorkMs};
    return {packet,info};
  }
}
