import type {PlanetConfig} from './config';

export const algorithms = ['perlin', 'simplex', 'fgn'] as const;
export type Algorithm = typeof algorithms[number];
export const names = {perlin:'Perlin', simplex:'Simplex', fgn:'FGN'} as const;
export const budgets = [6_000_000,20_000_000,48_000_000] as const;
export type Budget = typeof budgets[number];
export type Status = 'Supported'|'Unsupported'|'Computational limit reached'|'Degenerate field detected';

export function perlinCorners(p:PlanetConfig, n:number, depth:number) {
  const ordinary=4+3+Math.min(5,p.octaves)+3+(p.experimental?0:p.octaves+1);
  const expanded=2+6*depth+(p.experimental?p.octaves+1:0);
  return (6*n*n+2)*(ordinary*8+expanded*2**p.dimension);
}

export function planetPlan(p:PlanetConfig,budget:number,includePerlin:boolean,preview:boolean){
  const desired=preview?12:({Interactive:24,High:38,Cinematic:52}[p.quality]);
  const depth=preview||p.quality==='Interactive'?1:2;
  const levels=[52,38,28,24,20,16,12,10].filter(n=>n<=desired);
  const chosen=levels.find(n=>perlinCorners(p,n,depth)<=budget);
  const n=includePerlin&&chosen?chosen:desired;
  return {n,depth,allowPerlin:chosen!==undefined,reduced:n<desired,estimated:perlinCorners(p,n,depth),
    minimum:perlinCorners(p,10,depth)};
}

export function sliceCount(d:number,budget:number,includePerlin:boolean){
  const widths=[96,72,48,32,24];
  const width=widths.find(n=>n*n*2**d<=budget);
  return {n:includePerlin&&width?width:96, allowPerlin:width!==undefined};
}
