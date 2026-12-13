import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import vertex from '../shaders/planet.vert?raw';
import terrain from '../shaders/terrain.frag?raw';
import sea from '../shaders/water.frag?raw';
import cloud from '../shaders/cloud.frag?raw';
import air from '../shaders/atmosphere.frag?raw';
const material=(fragmentShader,uniforms,opts={})=>new T.ShaderMaterial(
  {vertexShader:vertex,fragmentShader,uniforms,toneMapped:false,...opts});
const rgb=hex=>new T.Color().setRGB(...[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255));
export const displayModes=['Planet','Elevation','Temperature','Moisture','Biomes','Cloud density',
  'Raw field','Wireframe','Normals','Squared field'];

function starfield(){
  const p=[],c=[];let s=6021199;
  const rand=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);
  for(let i=0;i<6800;i++){
    const z=2*rand()-1,a=rand()*Math.PI*2,r=35*Math.sqrt(1-z*z),v=.12+rand()**12*.63;
    p.push(r*Math.cos(a),r*Math.sin(a),35*z);c.push(v*.70,v*.82,v);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  g.setAttribute('color',new T.Float32BufferAttribute(c,3));
  return new T.Points(g,new T.PointsMaterial({size:1.04,sizeAttenuation:false,
    vertexColors:true,transparent:true,opacity:.8,depthWrite:false,toneMapped:false}));
}

function decode(bytes,prior){
  const view=new DataView(bytes);
  const n=view.getUint32(0,true),m=view.getUint32(4,true),stride=view.getUint32(8,true);
  if(stride!==15||!n||12+4*(n*stride+m)!==bytes.byteLength)throw new Error('Invalid planet payload');
  const raw=new Float32Array(bytes,12,n*stride),idx=m?new Uint32Array(bytes,12+4*n*stride,m):prior;
  if(!idx?.length) throw new Error('Missing planet topology');
  const dir=new Float32Array(n*3), pos=new Float32Array(n*3), state=new Float32Array(n*4);
  const clouds=new Float32Array(n*3), colors=new Float32Array(n*3), detail=new Float32Array(n*2);
  for(let i=0;i<n;i++){
    const j=i*stride,k=i*3,r=1+.041*raw[j+3];
    for(let d=0;d<3;d++){
      dir[k+d]=raw[j+d];pos[k+d]=raw[j+d]*r;clouds[k+d]=raw[j+7+d];colors[k+d]=raw[j+10+d];
    }
    for(let d=0;d<4;d++)state[i*4+d]=raw[j+3+d];
    detail[i*2]=raw[j+13];detail[i*2+1]=raw[j+14];
  }
  return {dir,pos,state,clouds,colors,detail,idx};
}

export class PlanetViewport {
  constructor(parent){
    this.parent=parent;
    this.renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
    this.renderer.setClearColor(0x040810,1);
    this.ratio=Math.min(window.devicePixelRatio||1,matchMedia('(max-width:680px)').matches?1.25:1.7);
    this.renderer.setPixelRatio(this.ratio);
    this.contextLost=false;this.slowFrames=0;
    this.renderer.domElement.addEventListener('webglcontextlost',event=>{
      event.preventDefault();this.contextLost=true;this.onContext?.(true);
    });
    this.renderer.domElement.addEventListener('webglcontextrestored',()=>{
      this.contextLost=false;this.onContext?.(false);
    });
    this.renderer.domElement.setAttribute('aria-label','Interactive planet. Drag to orbit and scroll to zoom.');
    parent.append(this.renderer.domElement);
    const gl=this.renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info');
    this.device=info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
    this.scene=new T.Scene();this.world=new T.Group();
    this.scene.add(starfield(),this.world);
    this.camera=new T.PerspectiveCamera(40,1,.028,90);
    this.controls=new OrbitControls(this.camera,this.renderer.domElement);
    Object.assign(this.controls,{enableDamping:true,dampingFactor:.075,minDistance:1.30,maxDistance:8.5,zoomSpeed:.63});
    const u=this.uniforms={sunlight:{value:new T.Vector3()},airTint:{value:rgb('#65adff')},
      sea:{value:-.13},clockTime:{value:0},mode:{value:0},density:{value:.85}};
    this.surfaceMaterial=material(terrain,u);
    this.waterMaterial=material(sea,u);
    this.atmosphere=new T.Mesh(new T.SphereGeometry(1.16,96,60),
      material(air,u,{transparent:true,side:T.BackSide,depthTest:false,depthWrite:false}));
    this.atmosphere.renderOrder=12;this.scene.add(this.atmosphere);
    this.cloudMaterials=[.69,.45,.32].map((opacity,i)=>material(cloud,
      {...u,layer:{value:i},opacity:{value:opacity}},{transparent:true,depthWrite:false}));
    this.settings={camera:[2.45,.90,2.55],azimuth:-18,sunAltitude:27,airColor:'#65adff',airDensity:.85};
    this.mode=0;this.autoRotate=false;this.clock=0;
    this.frames=0;this.lastFps=this.previous=performance.now();this.topologies=new Map();
    this.configure(this.settings);this.resetCamera();
    new ResizeObserver(()=>this.resize()).observe(parent);
    this.resize();this.animate=this.animate.bind(this);requestAnimationFrame(this.animate);
  }
  configure(params){
    Object.assign(this.settings,params);
    const a=this.settings.azimuth*Math.PI/180,b=this.settings.sunAltitude*Math.PI/180;
    this.uniforms.sunlight.value.set(Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b));
    this.uniforms.airTint.value.copy(rgb(this.settings.airColor));
    this.uniforms.density.value=this.settings.airDensity;
  }
  resetCamera(inspection=false){
    this.controls.target.set(0,0,0);
    this.camera.position.fromArray(this.settings.camera);
    if(inspection)this.camera.position.setLength(1.58);
    this.controls.update();
  }
  resize(){
    if(this.recording)return;
    const {clientWidth:w,clientHeight:h}=this.parent;
    if(!w||!h)return;
    this.renderer.setSize(w,h,false);this.setProjection(w,h);
  }
  setMode(mode){
    this.mode=mode;this.uniforms.mode.value=mode;
    this.surfaceMaterial.wireframe=mode===7;this.atmosphere.visible=mode===0;
    if(this.water)this.water.visible=mode===0;
    this.clouds?.forEach(m=>m.visible=mode===0);
  }
  setFrame(bytes,meta){
    const t=performance.now(),data=decode(bytes,this.topologies.get(meta.grid));
    this.topologies.set(meta.grid,data.idx);
    if(this.topologies.size>6)this.topologies.delete(this.topologies.keys().next().value);
    const recreate=this.grid!==meta.grid;
    if(recreate){
      for(const m of [this.surface,this.water,...(this.clouds||[])])
        if(m){this.world.remove(m);m.geometry.dispose();}
      const make=m=>{
        const mesh=new T.Mesh(new T.BufferGeometry(),m);
        this.world.add(mesh);return mesh;
      };
      this.surface=make(this.surfaceMaterial);this.water=make(this.waterMaterial);
      this.clouds=this.cloudMaterials.map((m,i)=>{
        const mesh=make(m);mesh.renderOrder=7+i;return mesh;
      });
      this.grid=meta.grid;
    }
    const buf=(a,n)=>new T.BufferAttribute(a,n);
    const raw={sampleData:[data.state,4],cloudData:[data.clouds,3],
      materialColor:[data.colors,3],detailData:[data.detail,2]};
    if(recreate){
      this.shared=Object.fromEntries(Object.entries(raw).map(([k,[v,width]])=>[k,buf(v,width)]));
      this.radial=buf(data.dir,3);
    }else{
      for(const [name,[v]] of Object.entries(raw)){
        this.shared[name].array.set(v);
        this.shared[name].needsUpdate=true;
      }
    }
    const faces=recreate?buf(data.idx,1):null;
    const meshUpdate=(mesh,positions)=>{
      const g=mesh.geometry,old=g.getAttribute('position');
      if(recreate)g.setIndex(faces);
      if(old){old.array.set(positions);old.needsUpdate=true;}else g.setAttribute('position',buf(positions,3));
      if(mesh!==this.surface&&recreate)g.setAttribute('normal',this.radial);
      if(recreate)for(const [name,value] of Object.entries(this.shared))g.setAttribute(name,value);
      g.boundingSphere=new T.Sphere(new T.Vector3(),1.19);
    };
    meshUpdate(this.surface,data.pos);this.surface.geometry.computeVertexNormals();
    meshUpdate(this.water,data.dir.map(v=>v*(1+.041*meta.sea)));
    if(recreate)this.clouds.forEach((m,i)=>meshUpdate(m,data.dir.map(v=>v*(1.056+i*.011))));
    this.uniforms.sea.value=meta.sea;this.setMode(this.mode);this.latest=meta;
    this.meshMs=performance.now()-t;this.renderer.render(this.scene,this.camera);
    return this.meshMs;
  }
  animate(t){
    requestAnimationFrame(this.animate);
    if(this.active===false||this.recording||this.contextLost||document.hidden)return;
    const dt=Math.min(.09,(t-this.previous)/1000);this.previous=t;
    if(this.autoRotate)this.world.rotation.y+=dt*.118;
    if(!this.freezeClock)this.clock+=dt;this.render(this.clock);this.frames++;
    if(t-this.lastFps>=1050){
      this.fps=this.frames*1000/(t-this.lastFps);      this.frames=0;this.lastFps=t;this.onFps?.(this.fps);
      if(!this.lockPixelRatio&&this.fps<29&&this.ratio>1&&++this.slowFrames>=3){
        this.ratio=Math.max(1,this.ratio-.2);
        this.renderer.setPixelRatio(this.ratio);this.resize();this.slowFrames=0;
      }else if(this.fps>36)this.slowFrames=0;
    }
  }
  render(time){
    this.uniforms.clockTime.value=time;this.controls.update();this.renderer.render(this.scene,this.camera);
  }
  setProjection(w,h){
    const aspect=w/h;
    this.camera.aspect=aspect;
    // Keep the sphere framed across narrow viewports without moving the orbit camera.
    this.camera.fov=aspect<1?T.MathUtils.radToDeg(2*Math.atan(Math.tan(Math.PI/9)/aspect)):40;
    this.camera.updateProjectionMatrix();
  }
  capture(w,h){
    const pixel=this.renderer.getPixelRatio(),size=this.renderer.getSize(new T.Vector2());
    this.recording=true;
    try{
      this.renderer.setPixelRatio(1);this.renderer.setSize(w,h,false);
      this.setProjection(w,h);this.render(this.clock);
      return this.renderer.domElement.toDataURL('image/png');
    } finally{
      this.renderer.setPixelRatio(pixel);this.renderer.setSize(size.x,size.y,false);
      this.setProjection(size.x,size.y);this.recording=false;
    }
  }
}
