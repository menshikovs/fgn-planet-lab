import type {Vec3} from '../core/config';
export interface Mesh {n:number; xyz:Float64Array; faces:Uint32Array; area:Float64Array}
const magnitude=(x:number,y:number,z:number)=>Math.sqrt(x*x+y*y+z*z);
export const unit=(x:number,y:number,z:number):Vec3=>{const d=magnitude(x,y,z);return [x/d,y/d,z/d];};
export function cross(a:Vec3,b:Vec3):Vec3 {
  return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
}
export function cubeSphere(n:number):Mesh {
  if(!Number.isInteger(n)||n<2||n>128)throw new Error('Invalid mesh resolution.');
  const stride=n+1, plane=stride*stride, count=6*n*n+2;
  const xyz=new Float64Array(count*3), area=new Float64Array(count);
  const keys=new Map<number,number>();
  const code=(x:number,y:number,z:number)=>x+stride*y+plane*z;
  const edge=(x:number)=>x===0||x===n;
  // Match R's ascending cube key, including edge and corner welding.
  for(let z=0;z<=n;z++)for(let y=0;y<=n;y++)for(let x=0;x<=n;x++){
    if(!edge(x)&&!edge(y)&&!edge(z))continue;
    const i=keys.size;keys.set(code(x,y,z),i);
    const a=2*x/n-1,b=2*y/n-1,c=2*z/n-1;
    const aa=a*a,bb=b*b,cc=c*c;
    xyz.set([a*Math.sqrt(1-bb/2-cc/2+bb*cc/3),b*Math.sqrt(1-aa/2-cc/2+aa*cc/3),
       c*Math.sqrt(1-aa/2-bb/2+aa*bb/3)],3*i);
  }
  const faces=new Uint32Array(36*n*n);
  let at=0;
  const face=(a:number,b:number,c:number)=>{
    const ax=xyz[3*a],ay=xyz[3*a+1],az=xyz[3*a+2];
    const ux=xyz[3*b]-ax,uy=xyz[3*b+1]-ay,uz=xyz[3*b+2]-az;
    const vx=xyz[3*c]-ax,vy=xyz[3*c+1]-ay,vz=xyz[3*c+2]-az;
    const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;
    if(x*ax+y*ay+z*az<0)[b,c]=[c,b];
    faces[at++]=a;faces[at++]=b;faces[at++]=c;
    const w=magnitude(x,y,z)/6;
    area[a]+=w;area[b]+=w;area[c]+=w;
  };
  for(let axis=0;axis<3;axis++)for(const side of [0,n]){
    const get=(u:number,v:number)=>{
      const xyz=[u,v];xyz.splice(axis,0,side);
      return keys.get(code(xyz[0],xyz[1],xyz[2]))!;
    };
    for(let half=0;half<2;half++)for(let v=0;v<n;v++)for(let u=0;u<n;u++){
      const a=get(u,v),d=get(u+1,v+1);
      if(half===0)face(a,get(u+1,v),d);else face(a,d,get(u,v+1));
    }
  }
  return {n,xyz,faces,area};
}
export function equirectangular(w:number,h:number,start=0,end=w*h){
  const out=new Float64Array((end-start)*3);
  for(let i=start;i<end;i++){
    const lon=2*Math.PI*((i%w+.5)/w-.5);
    const lat=Math.PI*(.5-(Math.floor(i/w)+.5)/h);
    out.set([Math.cos(lat)*Math.sin(lon),Math.sin(lat),Math.cos(lat)*Math.cos(lon)],3*(i-start));
  }
  return out;
}
