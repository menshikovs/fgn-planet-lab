import type {PlanetConfig,Vec3} from '../core/config';
import {clamp,lerp,palette,rgb,smooth} from '../core/config';
import {cross,equirectangular,unit} from '../planet/geometry';
import {cloud,fieldsFor,geography,Layers,stride,terrainFields} from '../planet/fields';

export const mapKinds=['color','elevation','normal','temperature','moisture','biome','cloud','mesh'] as const;
export type MapKind=typeof mapKinds[number];
const flat=Object.values(palette).map(rgb);
function normalSamples(x:Float64Array,p:PlanetConfig,layers:Layers,h:Float64Array) {
  const east=new Float64Array(x.length),north=new Float64Array(x.length);
  const e=.0035;
  for(let i=0;i<x.length;i+=3){
    const a:Vec3=[x[i],x[i+1],x[i+2]];
    const b=cross(Math.abs(a[1])<.92?[0,1,0]:[0,0,1],a);
    const u=unit(...b),v=unit(...cross(a,u));
    east.set(unit(a[0]+u[0]*e,a[1]+u[1]*e,a[2]+u[2]*e),i);
    north.set(unit(a[0]+v[0]*e,a[1]+v[1]*e,a[2]+v[2]*e),i);
  }
  const eh=terrainFields(east,p,layers,geography(east,p,layers).base).h;
  const nh=terrainFields(north,p,layers,geography(north,p,layers).base).h;
  const out=new Float64Array(x.length);
  for(let i=0;i<h.length;i++){
    const v=unit(-.041*(eh[i]-h[i])/e,-.041*(nh[i]-h[i])/e,1);
    out.set(v.map(a=>.5+.5*a),3*i);
  }
  return out;
}

export async function texture(p:PlanetConfig,kind:Exclude<MapKind,'mesh'>,w:number,progress:(f:number)=>Promise<void>){
  if(![512,1024,2048].includes(w))throw new Error('Unsupported texture size.');
  const h=w/2,total=w*h,pixels=new Uint8ClampedArray(total*4);
  const layers=new Layers(p);
  try{
    for(let i=0;i<total;i+=3072){
      await progress(i/total);
      const j=Math.min(i+3072,total),x=equirectangular(w,h,i,j);
      const c=kind==='cloud'?cloud(x,p,layers):null;
      const t=c?null:terrainFields(x,p,layers,geography(x,p,layers).base);
      const normal=kind==='normal'&&t?normalSamples(x,p,layers,t.h):null;
      const f=t&&!(kind==='elevation'||kind==='normal')?fieldsFor(x,p,layers,t,1):null;
      for(let k=0;k<j-i;k++){
        let color=[0,0,0];
        const at=k*stride;
        if(c) color.fill(c[k]);
        else if(normal)color=Array.from(normal.subarray(3*k,3*k+3));
        else if(t&&kind==='elevation') color.fill(clamp(.5+.47*t.h[k]));
        else if(f){
          if(kind==='temperature')color.fill(f[at+4]);
          if(kind==='moisture')color.fill(f[at+5]);
          if(kind==='biome')color=flat[f[at+13]-1];
          if(kind==='color'){
            const q=smooth(-.48,.01,f[at+3]-p.sea);
            color=f[at+3]>=p.sea?Array.from(f.subarray(at+10,at+13)):[lerp(.018,.19,q),lerp(.055,.38,q),lerp(.115,.36,q)];
          }
        }
        pixels.set(color.map(v=>255*clamp(v)),4*(i+k));
        pixels[4*(i+k)+3]=255;
      }
    }
  }finally{layers.dispose();}
  return {pixels:pixels.buffer,w,h};
}
export function obj(packet:ArrayBuffer) {
  const [n,count,stride]=new Uint32Array(packet,0,3);
  const data=new Float32Array(packet,12,n*stride);
  const faces=new Uint32Array(packet,12+data.byteLength,count);
  const lines=['# FGN Planet Lab, displaced welded cube-sphere'];
  for(let i=0;i<n;i++){
    const k=stride*i,r=1+.041*data[k+3];
    lines.push('v '+[...data.subarray(k,k+3)].map(v=>(v*r).toFixed(8)).join(' '));
  }
  for(let k=0;k<count;k+=3)lines.push('f '+(faces[k]+1)+' '+(faces[k+1]+1)+' '+(faces[k+2]+1));
  return new TextEncoder().encode(lines.join('\n')+'\n').buffer;
}
