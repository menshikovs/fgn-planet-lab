import catalog from './reference-presets.json';
export type Model = 'scalar' | 'quaternion' | 'octonion';
export type Quality = 'Interactive' | 'High' | 'Cinematic';
export type Vec3 = [number, number, number];
export interface PlanetConfig {
  name:string;seed:string;model:Model;rank:number;dimension:number;quality:Quality;
  experimental:boolean;loop:boolean;camera:Vec3;
  scale:number;continental:number;detail:number;mountains:number;roughness:number;
  sea:number;octaves:number;lacunarity:number;persistence:number;
  temperature:number;humidity:number;time:number;season:number;geology:number;
  terrain:number;atmosphere:number;jet:number;aerosol:number;solar:number;
  ion:number;moisture2:number;storm:number;wind:number;clouds:number;airDensity:number;
  airColor:string;landTint:string;azimuth:number;sunAltitude:number;
}
export interface ViewState { rotation:number; mode:number; target:Vec3 }
export const dimensions=[3,4,5,6,8,10,12,16] as const;
export const qualities={Interactive:40,High:80,Cinematic:128} as const;
export const stateNames=['time','temperature','humidity','geology','season','terrain','atmosphere','jet',
  'aerosol','solar','ion','moisture2','storm'] as const;
export const stateLabels=['Time','Temperature','Humidity','Geological variation','Climate cycle','Terrain variation',
  'Atmospheric state','Jet structure','Aerosol variation','Solar variation','Ionosphere variation',
  'Moisture structure','Storm variation'];
export const palette={coast:"#c3ae75",tropical:"#254830",temperate:"#465838",grassland:"#74834c",
  savanna:"#9c824d",desert:"#bd8658",tundra:"#7a8a82",ice:"#dde9ed",rock:"#76666a"};
export const fields={continental:3,continent_detail:11,mountain:17,detail:23,micro:31,
  temperature:41,humidity:47,cloud:53,cloud_detail:59} as const;
export const clamp=(n:number,min=0,max=1)=>Math.min(max,Math.max(min,n));
export const smooth=(a:number,b:number,x:number)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
export const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
export const wrap=(t:number)=>t<0?(t%1+1)%1:t%1;
export const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
export const defaults=catalog.presets.Terra as PlanetConfig;
const bounds={
  scale:[.45,2],continental:[.6,2.7],detail:[2.5,11],mountains:[0,1.5],roughness:[0,1.1],
  sea:[-.55,.50],octaves:[2,6],lacunarity:[1.6,2.7],persistence:[.30,.71],
  temperature:[0,1],humidity:[0,1],time:[0,1],season:[0,1],geology:[0,1],terrain:[0,1],
  atmosphere:[0,1],jet:[0,1],aerosol:[0,1],solar:[0,1],ion:[0,1],moisture2:[0,1],storm:[0,1],wind:[0,1],
  clouds:[0,1.2],airDensity:[0,1.7],azimuth:[-180,180],sunAltitude:[-75,85],
} as const;
export function seedValue(x:unknown):bigint {
  if(typeof x!=='string'||!/^(0x[0-9a-f]{1,16}|[0-9]{1,20})$/i.test(x)||BigInt(x)>0xffffffffffffffffn)
    throw new Error('Seed must be an unsigned 64-bit decimal or hexadecimal string.');
  return BigInt(x);
}
function object(x:unknown):Record<string,unknown> {
  if(!x || typeof x!=='object' || Array.isArray(x))throw new Error('Expected a configuration object.');
  return x as Record<string,unknown>;
}
function choice<T>(input:unknown,choices:readonly T[],name:string):T {
  if(!choices.includes(input as T))throw new Error('Invalid '+name+'.');
  return input as T;
}
export function config(input:unknown):PlanetConfig {
  const x=object(input);
  if('schemaVersion' in x&&x.schemaVersion!==1)throw new Error('Unsupported preset schema version.');
  const p={...defaults,camera:[...defaults.camera]} as PlanetConfig;
  for(const key of Object.keys(bounds) as (keyof typeof bounds)[]){
    const v=x[key];if(v===undefined)continue;
    if(typeof v!=='number'||!Number.isFinite(v))throw new Error('Invalid '+key+'.');
    p[key]=clamp(v,...bounds[key]);
  }
  p.octaves=Math.floor(p.octaves);
  p.model=choice(x.model??p.model,['scalar','quaternion','octonion'] as const,'architecture');
  p.rank=choice(x.rank??p.rank,[1,2,4,8,16],'rank');
  if(p.model==='octonion')p.rank=1;
  p.dimension=choice(x.dimension??p.dimension,dimensions,'dimension');
  p.quality=choice(x.quality??p.quality,Object.keys(qualities) as Quality[],'quality');
  if(x.seed!==undefined) {seedValue(x.seed);p.seed=x.seed as string;}
  for(const k of ['loop','experimental'] as const) {
    if(x[k]!==undefined&&typeof x[k]!=='boolean')throw new Error('Invalid '+k+'.');
    p[k]=(x[k]??p[k]) as boolean;
  }
  for(const key of ['airColor','landTint'] as const){
    const value=x[key]??p[key];
    if(typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value))throw new Error('Invalid '+key+'.');
    p[key]=value;
  }
  if(x.name!==undefined){
    if(typeof x.name!=='string')throw new Error('Invalid name.');
    p.name=x.name.trim().slice(0,48)||'Custom';
  }
  if(x.camera!==undefined){
    if(!Array.isArray(x.camera)||x.camera.length!==3||x.camera.some(v=>!Number.isFinite(v))||
      Math.hypot(...x.camera)<1.25||Math.hypot(...x.camera)>9)throw new Error('Invalid camera.');
    p.camera=[...x.camera] as Vec3;
  }
  return p;
}
export const presets=Object.fromEntries(Object.entries(catalog.presets).map(([k,v])=>[k,config(v)]));
export const climates=Object.fromEntries(Object.entries(catalog.climates).map(([k,v])=>[k,config(v)]));
export function readView(input:unknown):ViewState {
  const x=object(input), v=x.view;
  if(v===undefined)return {rotation:0,mode:0,target:[0,0,0]};
  const a=object(v);
  if(typeof a.rotation!=='number'||!Number.isFinite(a.rotation)||!Number.isInteger(a.mode)||
     Number(a.mode)<0||Number(a.mode)>9||!Array.isArray(a.target)||a.target.length!==3||
     a.target.some(k=>!Number.isFinite(k))||Math.hypot(...a.target)>5)throw new Error('Invalid camera viewpoint.');
  return {rotation:a.rotation%(2*Math.PI),mode:Number(a.mode),target:[...a.target] as Vec3};
}
export function share(p:PlanetConfig, view:ViewState):string {
  const small=Object.fromEntries(Object.entries(p).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(defaults[k as keyof PlanetConfig])));
  const bytes=new TextEncoder().encode(JSON.stringify({schemaVersion:1,...small,view}));
  return btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
}
export function unshare(text:string) {
  if(text.length>4096||!/^[a-z0-9_-]+$/i.test(text))throw new Error('Invalid shared configuration.');
  const raw=atob(text.replace(/-/g,'+').replace(/_/g,'/'));
  const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(raw,c=>c.charCodeAt(0))));
  return {config:config(parsed),view:readView(parsed)};
}
export const actualDimension=(p:PlanetConfig,d=p.dimension)=>d+Number(p.loop&&d>3);


