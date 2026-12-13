import type {PlanetConfig} from '../core/config';
import {lerp,wrap} from '../core/config';
export type Clip='rotation'|'seasons'|'freeze'|'air'|'custom';
export interface Keyframe { t:number;temperature:number;humidity:number;atmosphere:number;season:number }
export function timeline(p:PlanetConfig, clip:Clip,t:number,loop:boolean,keys:Keyframe[]=[]){
  const phase=wrap(t),angle=phase*2*Math.PI;
  const next={...p,time:phase,loop};
  if(clip==='rotation')next.time=.16;
  if(clip==='seasons')next.season=phase;
  if(clip==='freeze'){
    const a=(1-Math.cos(angle))/2;
    next.temperature=lerp(.62,.03,a);next.humidity=lerp(.67,.48,a);
    next.atmosphere=lerp(.48,.83,a);next.airColor='#76b7ff';
  }
  if(clip==='air'){
    next.dimension=16;next.humidity=.60+.27*Math.sin(angle);
    next.atmosphere=.56+.38*Math.cos(angle);next.storm=.52+.44*Math.sin(angle);next.wind=.89;
  }
  if(clip==='custom'&&keys.length){
    const a=[...keys].reverse().find(k=>k.t<=phase)||{...keys.at(-1)!,t:keys.at(-1)!.t-1};
    const b=keys.find(k=>k.t>phase)||{...keys[0],t:keys[0].t+1};
    const d=(phase-a.t)/Math.max(.0001,b.t-a.t), s=d*d*(3-2*d);
    for(const k of ['temperature','humidity','atmosphere','season'] as const)next[k]=lerp(a[k],b[k],s);
  }
  return {params:next,rotation:clip==='rotation'?angle:clip==='air'?.54*Math.sin(angle):0};
}
