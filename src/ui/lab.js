import {PlanetViewport,displayModes} from '../rendering/viewport.js';
import {config,defaults,presets,climates,readView,share,unshare,stateNames,stateLabels,palette} from '../core/config';
import {timeline} from '../animation/timeline';
import {createWorker} from '../workers/client';
import {csv} from '../benchmarks/cache';
const $=id=>document.getElementById(id);
const f=(x,n=1)=>Number(x).toFixed(n);
const el=(tag,cls,text)=>{
  const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;
};
const data={fields:stateNames,labels:stateLabels,palettes:palette};
let startup=null, startupError='';
try{
  const encoded=new URL(location.href).searchParams.get('world');
  if(encoded)startup=unshare(encoded);
}catch(e){startupError=e.message;}
let p=config(startup?.config||defaults);
if(!startup&&matchMedia('(max-width:680px)').matches)p.quality='Interactive';
let active='Planet',renderTimer,previewTimer,revision=0,issued=0,displayed=0;
let main,aux,firstPaint=false,refineFirst=null, mainId=0,auxId=0,recording=false,benchRoundtrip=0,benchmarkUrls=[];
let ready=false, pending=false, vp, lastStats, lessonQueued=false, auxBusy=false, auxRevision=0;
let lessonDimension=6, lessonSeed=false, lessonResult, benchmark;
let playback=false, clockTick=0, speed=1, phase=0, clip='rotation', timer, keyframes=[], loopEnabled=true, benchmarkEdits=1;
let screenshotSize=1920, textureSize=1024, map='color';
const tabs=['Planet','Terrain','Climate','Atmosphere','FGN','Animation','Performance','Export','Learn'];
const stage=$('stage'),panel=$('panel');
const modelLabels={scalar:'Scalar',quaternion:'Quaternion',octonion:'Octonion Tree'};
const setStatus=(label,state='active')=>{
  $('status').textContent=label;$('status-led').dataset.state=state;
};
const fmtInt=x=>Number(x).toLocaleString('en-US');
const key=(name,...children)=>{
  const div=el('label','control');div.append(el('span','label',name),...children);return div;
};
const hint=t=>el('p','hint',t);
const title=t=>el('h3','group-title',t);
const btn=(label,fn,cls='')=>{
  const b=el('button',cls,label);b.type='button';b.onclick=fn;return b;
};
const choose=(label,options,value,fn,id)=>{
  const select=el('select');if(id)select.id=id;
  Object.entries(options).forEach(([v,l])=>{const o=el('option','',l);o.value=v;select.append(o);});
  select.value=value;
  select.onchange=()=>fn(select.value);
  return key(label,select);
};
function change(field,value,mode='sample'){
  p[field]=value;
  if(mode==='optics')vp?.configure(p);else schedule();
  if(active==='Learn') queueLesson();
}
function range(label,field,min,max,step,mode='sample'){
  const wrap=el('div','range-pair'),slider=el('input'),number=el('input');
  slider.type='range'; number.type='number';slider.id='input-'+field;
  slider.setAttribute('aria-label',label);number.setAttribute('aria-label',label+' numeric value');
  for(const input of [slider,number]){
    input.min=min;input.max=max;input.step=step;input.value=p[field];
  }
  slider.oninput=()=>{number.value=slider.value;change(field,Number(slider.value),mode);};
  number.onchange=()=>{const value=Math.max(min,Math.min(max,Number(number.value)));
    slider.value=number.value=value;change(field,value,mode);};
  wrap.append(slider,number);return key(label,wrap);
}
function binary(label,value,fn){
  const k=el('label','toggle');const box=el('input');box.type='checkbox';box.checked=value;
  box.onchange=()=>fn(box.checked);k.append(box,el('span','',label));return k;
}
const sep=()=>el('hr');
function schedule(forcePreview=false){
  if(!ready)return;
  clearTimeout(renderTimer);clearTimeout(previewTimer);
  const rev=++revision;
  issued=performance.now();
  $("world-name").textContent=p.name;
  setStatus('Sampling FGN','working');
  $('stage').setAttribute('aria-busy','true');
  const current={...p};
  const send=preview=>{mainId=main.send({kind:'planet',revision:rev,params:current,preview});};
  if(forcePreview){send(true);return;}
  previewTimer=setTimeout(()=>send(true),firstPaint?78:0);
  if(firstPaint)renderTimer=setTimeout(()=>send(false),395);
  else refineFirst=()=>{if(rev===revision)send(false);};
}
function applyView(v){
  vp.world.rotation.y=v.rotation;
  vp.controls.target.fromArray(v.target);vp.controls.update();
  $('render-mode').value=v.mode;vp.setMode(v.mode);legend(v.mode);
}
function preset(x,v={rotation:0,mode:0,target:[0,0,0]}){
  const next=config(x);
  if(playback)togglePlay(false);
  p=next;vp.configure(p);vp.resetCamera();applyView(v);
  $("world-name").textContent=p.name;renderPanel();schedule();
}
function task(kind,extra={}){
  if(!ready||auxBusy)return false;
  auxBusy=true;auxRevision++;benchRoundtrip=performance.now();
  auxId=aux.send({kind,revision:auxRevision,params:{...p},...extra});
  renderPanel();return true;
}
function queueLesson(){
  if(!task('lesson',{dimension:lessonDimension,alternate:lessonSeed}))lessonQueued=true;
}
function dataLink(label,url,name){
  const a=el('a','download',label);a.href=url;a.download=name||'';return a;
}
function download(url,name){
  const a=dataLink('',url,name);document.body.append(a);a.click();a.remove();
}
function getOptions(names){return Object.fromEntries(names.map(x=>[x,x]));}
function statusSummary(){
  const m=lastStats;if(!m)return hint('Run a field update to measure sampling and rendering.');
  const d=el('dl','measurements');
  const fields={
    Model:modelLabels[m.model]+' / rank '+m.rank,
    'Observation dimensions':m.dimension,
    'Vertices / triangles':fmtInt(m.vertices)+' / '+fmtInt(m.triangles),
    'Terrain octaves':m.octaves,
    'CPU sample pipeline':f(m.ms,0)+' ms',
    'Mesh upload preparation':f(vp.meshMs,1)+' ms',
    'Interaction to draw':f(m.latency,0)+' ms',
    'Rendered frames / s':vp.fps?f(vp.fps,0):'measuring',
    'WASM memory':f(m.wasmMiB,1)+' MiB',
    'Retained field cache':f(m.cacheMiB,2)+' MiB',
    'Payload':f(m.bytes/1048576,2)+' MiB', 'Worker delivery':f(m.delivery,1)+' ms'
  };
  Object.entries(fields).forEach(([k,v])=>d.append(el('dt','',k),el('dd','',v)));return d;
}
function benchPlot(){
  const wrap=el('div','plot'),canvas=el('canvas');canvas.width=592;canvas.height=312;
  canvas.setAttribute('aria-label','Fresh and incremental evaluation median time by dimension');
  wrap.append(canvas);
  const ctx=canvas.getContext('2d'), data=benchmark.data.filter(r=>r.edits===benchmarkEdits);
  const dims=[...new Set(data.map(r=>r.dimension))];
  const median=xs=>xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)];
  const series=['fresh_ms','incremental_ms'].map(k=>dims.map(n=>median(data.filter(r=>r.dimension===n).map(r=>r[k]))));
  const top=Math.max(1,...series.flat())*1.12,x=i=>54+i*475/(dims.length-1),y=t=>250-(t/top)*190;
  ctx.font='20px system-ui';ctx.lineWidth=1;
  for(let j=0;j<=4;j++){const v=top*j/4;ctx.strokeStyle='#29384a';ctx.beginPath();ctx.moveTo(52,y(v));ctx.lineTo(545,y(v));ctx.stroke();ctx.fillStyle='#849ab0';ctx.fillText(f(v,1),2,y(v)+6);}
  dims.forEach((v,i)=>ctx.fillText(String(v),x(i)-10,282));
  ctx.fillText('Dimension',250,306);ctx.fillText('ms',2,27);
  series.forEach((s,i)=>{ctx.strokeStyle=['#7ccaea','#e8af72'][i];ctx.lineWidth=3;ctx.beginPath();
    s.forEach((v,j)=>j?ctx.lineTo(x(j),y(v)):ctx.moveTo(x(j),y(v)));ctx.stroke();});
  return wrap;
}
function lessonDisplay(){
  if(!lessonResult)return hint(auxBusy?'Sampling lesson slice…':'Run the slice to see the selected observation vector.');
  const wrap=el('div','lesson-result'),cv=el('canvas');
  const n=lessonResult.axis;cv.width=cv.height=n;cv.setAttribute('aria-label','FGN cloud slice');
  const c=cv.getContext('2d'),pixels=c.createImageData(n,n);
  lessonResult.values.forEach((v,i)=>{
    const x=Math.min(1,Math.max(0,v));
    pixels.data[i*4]=Math.round(9+231*x);
    pixels.data[i*4+1]=Math.round(27+224*x);
    pixels.data[i*4+2]=Math.round(48+207*x);
    pixels.data[i*4+3]=255;
  });
  c.putImageData(pixels,0,0);
  const list=el('dl','measurements');
  lessonResult.names.forEach((name,i)=>list.append(el('dt','',name),el('dd','',f(lessonResult.vector[i],3))));
  const rows=el('dl','measurements');
  [lessonResult.ranks].flat().forEach((r,i)=>{
    const ms=[lessonResult.rankMs].flat()[i];
    rows.append(el('dt','','Rank '+r),el('dd','',f(ms,2)+' ms'));
  });
  wrap.append(cv,el('h4','','Observation at center'),list,hint('Seed '+lessonResult.seed),
    el('h4','','Batch time by rank'),hint('Mean of four fresh evaluations on the same slice. Higher ranks combine more independently seeded components, which costs more and can reduce higher-order dependence.'),rows);
  return wrap;
}
function renderPanel(){
  panel.replaceChildren();
  const add=(...x)=>panel.append(...x);
  if(active==='Planet'){
    const options={...getOptions(Object.keys(presets)),...getOptions(Object.keys(climates))};
    const initial=Object.hasOwn(options,p.name)?p.name:'';
    if(!initial)options['']='Custom';
    const note=el('div','overview');
    note.append(hint('Change climate, atmosphere and time without changing the seed. Each control moves through the same noise field.'),
      hint('Powered by Factorized Gradient Noise. Sampling runs locally in WebAssembly.'));
    add(note,title('Preset'),choose('Planet',options,initial,x=>preset(presets[x]||climates[x]),'preset'));
    const descriptions={Terra:'Broad continents, cool oceans and a blue atmospheric limb.',
      Cryos:'An ice-dominated surface with a cold blue atmosphere.',Arida:'Dry continental plateaus and warm dust tones.',
      Pelagia:'An ocean world with islands and exposed shelves.',Viridia:'A humid forest world with thick clouds.',
      Borealis:'Cold high relief with stronger ridges.',Vulcan:'Dry rocky terrain and an amber atmosphere.',
      Alien:'A violet atmosphere with 16-dimensional environmental fields.'};
    add(hint(descriptions[p.name]||'Terra geography with a different environmental state.'));
    add(sep(),title('Surface'),range('Sea level','sea',-.55,.50,.01),
      choose('Render quality',getOptions(['Interactive','High','Cinematic']),p.quality,v=>change('quality',v),'quality'),
      hint('Ocean coverage is estimated from area-weighted mesh samples.'));
    add(sep(),title('Sunlight'),range('Azimuth','azimuth',-180,180,1,'optics'),
      range('Altitude','sunAltitude',-75,85,1,'optics'));
  }else if(active==='Terrain'){
    add(title('Continents & relief'),range('Continental scale','continental',.6,2.7,.01),
      range('Mountain intensity','mountains',0,1.5,.01),
      range('Roughness','roughness',0,1.1,.01),range('Detail frequency','detail',2.5,11,.05),
      range('Octaves','octaves',2,6,1),range('Lacunarity','lacunarity',1.6,2.7,.01),
      range('Persistence','persistence',.30,.71,.01),sep(),title('Terrain variation'),
      range('Geological variation','geology',0,1,.01),range('Fine terrain state','terrain',0,1,.01),
      binary('Experimental full-state terrain',p.experimental,v=>{change('experimental',v);renderPanel();}),
      hint(p.experimental?'Environmental coordinates also drive displacement in this mode.':
        'Continents and primary ridges persist across climate changes. Geological variation changes the detail layer.'));
  }else if(active==='Climate'){
    add(title('Environmental state'),range('Temperature','temperature',0,1,.01),range('Humidity','humidity',0,1,.01),
      range('Season','season',0,1,.01),hint('Temperature and moisture are artistic controls for materials and cloud density. This is a procedural climate model for visualization.'),
      sep(),title('Same-seed states'),
      ...Object.entries(climates).map(([name,value])=>btn(name.replace('Terra ',''),()=>preset(value),'preset-chip')));
  }else if(active==='Atmosphere'){
    const color=el('input');color.type='color';color.value=p.airColor;color.oninput=()=>change('airColor',color.value,'optics');
    add(title('Atmosphere & clouds'),range('Atmospheric state','atmosphere',0,1,.01),
      range('Optical density','airDensity',0,1.7,.01,'optics'),key('Scattering tint',color),
      range('Cloud coverage','clouds',0,1.2,.01),range('Wind advection','wind',0,1,.01),
      hint('The halo approximates Rayleigh and forward scattering. High and Cinematic use three sampled cloud shells.'));
  }else if(active==='FGN'){
    const seed=el('input');seed.type='text';seed.id='seed';seed.value=p.seed;
    seed.onchange=()=>change('seed',seed.value.trim());
    add(title('Native sampler'),key('Unsigned seed',seed),
      choose('Architecture',{scalar:'Scalar',quaternion:'Quaternion',octonion:'Octonion Tree'},p.model,
        x=>{p.model=x;if(x==='octonion')p.rank=1;renderPanel();schedule();},'model'),
      choose('Rank',getOptions(p.model==='octonion'?[1]:[1,2,4,8,16]),p.rank,x=>change('rank',Number(x)),'rank'),
      choose('Environmental dimensions',getOptions([3,4,6,8,10,12,16]),p.dimension,
        x=>{change('dimension',Number(x));renderPanel();},'dimension'),
      range('Coordinate scaling','scale',.45,2,.01),hint('Rank combines independently seeded factors. The three architectures can share ideal covariance while producing different realizations.'));
    const phaseLabels=data.labels.slice(0,p.dimension-3);
    if(p.loop&&phaseLabels.length)phaseLabels.splice(0,1,'Time cosine','Time sine');
    add(sep(),title('Field observations'),hint('Geography and primary ridges: X, Y, Z.'),
      hint(p.experimental?'Terrain detail follows the full environmental vector.':'Terrain detail: X, Y, Z, geological variation, terrain state.'),
      el('div','vector',['X','Y','Z',...phaseLabels].join(' · ')));
    for(let i=7;i<p.dimension-3;i++)add(range(data.labels[i],data.fields[i],0,1,.01));
  }else if(active==='Animation'){
    const timeline=el('input');timeline.type='range';timeline.min=0;timeline.max=1;timeline.step=.001;timeline.value=phase;
    timeline.id='timeline';timeline.setAttribute('aria-label','Timeline position');
    const readout=el('output','time-value',f(phase*100,1)+'%');
    const scrub=()=>{phase=Number(timeline.value);readout.value=f(phase*100,1)+'%';applyTime(false);};
    timeline.oninput=scrub;
    add(title('Timeline'),choose('Sequence',{rotation:'Rotating Terra',seasons:'Seasonal climate',
      freeze:'Temperate - frozen',air:'Atmospheric evolution',custom:'Custom keyframes'},clip,x=>{clip=x;applyTime(false);},'clip'),
      key('Playhead',timeline,readout),choose('Playback rate',{'0.5':'??',1:'1?',2:'2?',4:'4?'},speed,x=>speed=Number(x)),
      btn(playback?'Pause':'Play',()=>togglePlay(!playback),'primary'),
      binary('Loop time with sine and cosine',loopEnabled,x=>{loopEnabled=x;p.loop=x;schedule();}),
      hint('Circular time replaces one coordinate with two. The 10D vector becomes 11D during a loop.'));
    add(sep(),title('Keyframes'),btn('Add current climate at playhead',()=>{
      keyframes=keyframes.filter(k=>Math.abs(k.t-phase)>.003);
      keyframes.push({t:phase,temperature:p.temperature,humidity:p.humidity,atmosphere:p.atmosphere,season:p.season});
      keyframes.sort((a,b)=>a.t-b.t);clip='custom';renderPanel();
    }),...keyframes.map(k=>el('p','hint',f(k.t*100,1)+'% · '+f(k.temperature,2)+' temperature · '+f(k.humidity,2)+' humidity')));
  }else if(active==='Performance'){
    add(title('Live measurement'),statusSummary(),sep(),title('Cache comparison'),
      btn(auxBusy?'Working…':'Run cache benchmark',()=>task('bench'),'primary'),
      hint('Compare one and two edits across 144 points. The main viewport continues to use native batches.'));
    if(benchmark){
      add(choose('Coordinates edited',{1:'One',2:'Two'},benchmarkEdits,x=>{benchmarkEdits=Number(x);renderPanel();}),
        benchPlot(),hint('Blue: fresh batch. Orange: cached edits with value retrieval.'));
      const table=el('dl','measurements');benchmark.initialization.forEach(r=>
        table.append(el('dt','',r.dimension+'D initialization'),el('dd','',f(r.init_ms,1)+' ms · '+f(r.r_pointer_list_bytes/1024,1)+' KiB R')));
      add(table,hint('Worker: '+f(benchmark.workerMs,0)+' ms · round trip: '+f(benchmark.roundtrip,0)+' ms · WASM linear memory: '+f(benchmark.wasmMiB,1)+' MiB'),dataLink('Raw timing CSV',benchmark.url,'fgn-cache-timings.csv'),
        dataLink('Initialization CSV',benchmark.initUrl,'fgn-cache-init.csv'));
    }
  }else if(active==='Export'){
    const file=el('input');file.type='file';file.accept='application/json,.json';file.onchange=async()=>{
      try{
        if(!file.files[0]||file.files[0].size>65536)throw new Error('Choose a preset JSON smaller than 64 KiB.');
        const x=JSON.parse(await file.files[0].text());
        const view=readView(x);
        preset(x,view);
      }
      catch(e){setStatus(e.message,'error');}
    };
    add(title('Still render'),choose('Resolution',{1920:'1920 ? 1080',2560:'2560 ? 1440',3840:'3840 ? 2160'},
      screenshotSize,x=>screenshotSize=Number(x)),
      btn('Download PNG',()=>{if(vp.latest)download(vp.capture(screenshotSize,screenshotSize*9/16),'fgn-planet.png');},'primary'),
      sep(),title('Production maps'),choose('Output',{color:'Color texture',elevation:'Elevation',normal:'Normals',
        temperature:'Temperature',moisture:'Moisture',biome:'Biome mask',cloud:'Cloud density',mesh:'OBJ mesh'},map,x=>map=x),
      choose('Texture width',getOptions([512,1024,2048]),textureSize,x=>textureSize=Number(x)),
      btn(auxBusy?'Working…':'Generate export',()=>task('export',{format:map,width:textureSize})),
      hint('Equirectangular textures use a 2:1 frame. The OBJ contains displaced positions and triangle faces.'),
      sep(),title('Reproducibility'),
      btn('Save preset JSON',()=>saveText(JSON.stringify(snapshot(),null,2),'fgn-planet.json','application/json')),
      btn('Copy shareable URL',()=>copyShare()),
      key('Load preset JSON',file),
      sep(),title('Short clip'),
      btn(recording?'Recording…':'Record 5 seconds',recordClip),
      hint('Uses the browser recorder when available, or downloads sampled PNG frames.'),
      hint('Environmental controls are procedural. FGN runs locally in WebAssembly.'),
      hint('Codex assisted the browser port, numerical verification, and documentation.'));
  }else{
    add(title('Why higher-dimensional noise?'),hint('Keep the spatial sample positions fixed. Sweep an added coordinate to move through a continuous field. A different seed selects a different field.'),
      choose('Observation vector',{3:'3D · Space',4:'4D · Space + time',6:'6D · Space + time + climate'},
        lessonDimension,x=>{lessonDimension=Number(x);renderPanel();queueLesson();}),
      ...(lessonDimension>=4?[range('Time','time',0,1,.01)]:[]),
      ...(lessonDimension>=6?[range('Temperature','temperature',0,1,.01),range('Humidity','humidity',0,1,.01)]:[]),
      binary('Compare a different seed',lessonSeed,x=>{lessonSeed=x;queueLesson();}),
      btn('Update slice',()=>queueLesson(),'primary'),lessonDisplay());
  }
}
function applyTime(preview){
  const next=timeline(p,clip,phase,loopEnabled,keyframes);
  p=next.params;
  if(clip==='rotation'||clip==='air')vp.world.rotation.y=next.rotation;
  if(clip!=='rotation'||!preview)schedule(preview);
}
function togglePlay(on){
  playback=on;clearInterval(timer);clockTick=performance.now();renderPanel();
  if(on)timer=setInterval(()=>{
    const now=performance.now(),dt=(now-clockTick)/1000;clockTick=now;
    if(lastStats&&$('status-led').dataset.state==='working'&&clip!=='rotation')return;
    phase=(phase+Math.min(dt,.25)*speed/10)%1;
    const timeline=$('timeline');if(timeline){timeline.value=phase;panel.querySelector('output').value=f(phase*100,1)+'%';}
    applyTime(true);
  },145);
  else applyTime(false);
}
function legend(mode){
  const node=$('legend');node.replaceChildren();
  if(mode===4){
    for(const [name,color] of Object.entries(data.palettes)){
      const row=el('span','swatch',name);row.style.setProperty('--swatch',color);node.append(row);
    }
    return;
  }
  const lm={1:['Below sea level','High relief','terrain-key'],2:['Cool','Warm','temperature-key'],
    3:['Dry','Moist','viridis-key'],5:['Clear','Dense','cloud-key'],
    6:['Negative','Positive','temperature-key'],9:['0','High','viridis-key']};
  if(!lm[mode])return;
  const [a,b,c]=lm[mode];node.append(el('span','',a),el('i',c),el('span','',b));
}
function selectTab(name){
  active=name;
  Array.from($('tabs').children).forEach(b=>b.setAttribute('aria-selected',b.textContent===active));
  renderPanel();
  if(active==='Learn'&&!lessonResult)queueLesson();
}
function saveText(text,name,type='text/csv'){
  saveBlob(new Blob([text],{type}),name);
}
function saveBlob(blob,name){
  if(!blob)throw new Error('Unable to encode export.');
  const url=URL.createObjectURL(blob);
  download(url,name);
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function snapshot(){
  return {schemaVersion:1,...p,camera:vp.camera.position.toArray(),
    view:{rotation:vp.world.rotation.y,mode:vp.mode,target:vp.controls.target.toArray()}};
}
async function copyShare(){
  const o=snapshot(), url=new URL(location.href);
  url.searchParams.delete('verify');
  url.searchParams.set('world',share(config(o),readView(o)));
  try{await navigator.clipboard.writeText(url.href);setStatus('Share URL copied');}
  catch{
    document.querySelector('.share-url')?.remove();
    const box=el('input','share-url');box.setAttribute('aria-label','Shareable URL');
    box.value=url.href;box.readOnly=true;panel.prepend(box);box.select();
  }
}
async function recordClip(){
  if(!vp.latest||recording)return;
  recording=true;renderPanel();
  const was=vp.autoRotate;vp.autoRotate=!playback;
  try{
    const type=['video/webm;codecs=vp8','video/webm','video/mp4'].find(t=>window.MediaRecorder?.isTypeSupported(t));
    if(type&&vp.renderer.domElement.captureStream){
      const stream=vp.renderer.domElement.captureStream(24);
      const recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:6000000});
      const chunks=[];
      recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      const recorded=new Promise((resolve,reject)=>{
        recorder.onstop=()=>resolve(new Blob(chunks,{type}));
        recorder.onerror=()=>reject(new Error('Browser video recording failed.'));
      });
      try{
        recorder.start();
        await new Promise(resolve=>setTimeout(resolve,5000));
        recorder.stop();
        saveBlob(await recorded,'fgn-planet.'+(type.includes('mp4')?'mp4':'webm'));
      }finally{stream.getTracks().forEach(t=>t.stop());}
    }else{
      const angle=vp.world.rotation.y;vp.autoRotate=false;
      for(let i=0;i<8;i++){
        vp.world.rotation.y=angle+.2*i;
        download(vp.capture(960,540),'fgn-frame-'+String(i).padStart(2,'0')+'.png');
        await new Promise(r=>setTimeout(r,140));
      }
      vp.world.rotation.y=angle;
    }
  }catch(error){setStatus(error.message,'error');}
  finally{vp.autoRotate=was;recording=false;renderPanel();}
}
function result(message,channel){
  if(message.type==='ready'){
    if(channel==='main'){ready=true;schedule();}
    return;
  }
  if(message.type==='fatal'){
    setStatus('WebAssembly or worker unavailable. '+message.error,'error');
    return;
  }
  const mainJob=channel==='main';
  if(mainJob?(message.id!==mainId):message.id!==auxId)return;
  if(message.type==='progress'){
    if(mainJob)setStatus('Sampling '+f(message.progress*100,0)+'%','working');
    return;
  }
  if(mainJob&&message.revision!==revision)return;
  if(message.type==='error'){
    if(!mainJob)auxBusy=false;
    setStatus(message.error,'error');
    $('stage').setAttribute('aria-busy','false');
    if(!mainJob)renderPanel();
    return;
  }
  const {kind,value}=message;
  if(kind==='planet'){
    if(message.id<displayed)return;
    try{
      displayed=message.id;
      const meta=value.info;
      vp.configure(p);
      vp.setFrame(value.packet,meta);
      const delivery=message.sentAt?Math.max(0,performance.timeOrigin+performance.now()-message.sentAt):0;
      lastStats={...meta,latency:performance.now()-issued,delivery};
      $('footer-field').textContent=modelLabels[meta.model]+' · R'+meta.rank+' · '+meta.dimension+'D';
      $('footer-ocean').textContent=f(meta.coverage,1)+'% ocean';
      $('footer-latency').textContent=f(meta.ms,0)+' ms sampling';
      $('mesh-readout').textContent=fmtInt(meta.vertices)+' vertices · '+value.quality;
      $('stage-context').textContent=meta.dimension+'D ENVIRONMENT';
      setStatus(startupError|| (value.quality==='Preview'&&!playback?'Preview ready':'Live'),startupError?'error':'active');
      startupError='';
      $('stage').setAttribute('aria-busy','false');
      if(!firstPaint){firstPaint=true;window.planetLab.firstPaint=performance.now();refineFirst?.();}
      if(active==='Performance')renderPanel();
    }catch(error){setStatus(error.message,'error');}
    return;
  }
  auxBusy=false;
  if(kind==='lesson')lessonResult=value;
  if(kind==='bench'){
    benchmarkUrls.forEach(u=>URL.revokeObjectURL(u));
    benchmarkUrls=[value.data,value.initialization].map(rows=>URL.createObjectURL(new Blob([csv(rows)],{type:'text/csv'})));
    benchmark={...value,url:benchmarkUrls[0],initUrl:benchmarkUrls[1],workerMs:message.workerMs,roundtrip:performance.now()-benchRoundtrip};
    window.planetLab.lastBenchmark=benchmark;
  }
  if(kind==='export'){
    if(value.file)saveBlob(new Blob([value.file],{type:'text/plain'}),value.name);
    else{
      const canvas=document.createElement('canvas');canvas.width=value.w;canvas.height=value.h;
      canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(value.pixels),value.w,value.h),0,0);
      canvas.toBlob(blob=>saveBlob(blob,value.name),'image/png');
    }
  }
  if(lessonQueued){lessonQueued=false;if(active==='Learn')queueLesson();}
  if(['Performance','Learn','Export'].includes(active))renderPanel();
}
function setup(){
  try{vp=new PlanetViewport($('planet-viewport'));}
  catch(error){setStatus('WebGL 2 unavailable: '+error.message,'error');return;}
  window.planetLab={viewport:vp,get settings(){return p;},get stats(){return lastStats;}};
  for(const label of tabs)$('tabs').append(btn(label,()=>selectTab(label)));
  $('tabs').setAttribute('role','tablist');
  Array.from($('tabs').children).forEach(b=>b.setAttribute('role','tab'));
  selectTab('Planet');
  displayModes.forEach((mode,i)=>{
    const op=el('option','',mode);op.value=i;$('render-mode').append(op);
  });
  $('render-mode').onchange=event=>{const i=Number(event.target.value);vp.setMode(i);legend(i);};
  $('reset-world').onclick=()=>preset(presets.Terra);
  $('orbit').onclick=()=>{
    vp.autoRotate=!vp.autoRotate;$('orbit').setAttribute('aria-pressed',String(vp.autoRotate));
  };
  $('inspect').onclick=()=>vp.resetCamera(true);
  $('camera-reset').onclick=()=>vp.resetCamera();
  $('fullscreen').onclick=()=>document.fullscreenElement?document.exitFullscreen():stage.requestFullscreen?.();
  vp.onFps=fps=>$('footer-fps').textContent=f(fps,0)+' fps';
  $('panel-toggle').onclick=()=>{
    const collapsed=$('workspace').classList.toggle('is-collapsed');
    $('panel-toggle').setAttribute('aria-expanded',String(!collapsed));
  };
  $('share').onclick=()=>copyShare();
  vp.onContext=lost=>{
    if(lost)setStatus('WebGL context lost. Reconnecting…','error');else schedule();
  };
  const resets={
    Planet:['sea','quality','azimuth','sunAltitude'],
    Terrain:['continental','mountains','roughness','detail','octaves','lacunarity','persistence','geology','terrain','experimental'],
    Climate:['temperature','humidity','season'],
    Atmosphere:['atmosphere','airDensity','airColor','clouds','wind'],
    FGN:['seed','model','rank','dimension','scale','jet','aerosol','solar','ion','moisture2','storm'],
    Animation:['time','loop']
  };
  const oldRender=renderPanel;
  // A small group reset follows the selected control group.
  const appendReset=()=>{
    if(!resets[active])return;
    panel.append(sep(),btn('Reset '+active.toLowerCase(),()=>{
      for(const field of resets[active])p[field]=defaults[field];
      oldRender();appendReset();schedule();
    },'subtle'));
  };
  const observer=new MutationObserver(()=>{
    if(resets[active]&&panel.lastElementChild?.textContent!=='Reset '+active.toLowerCase())appendReset();
  });
  observer.observe(panel,{childList:true});
  if(startup)applyView(startup.view);
  if(!window.Worker||!window.WebAssembly){
    setStatus('A browser with WebAssembly and Web Workers is required.','error');
    return;
  }
  main=createWorker(m=>result(m,'main'));
  aux=createWorker(m=>result(m,'aux'));
  const all=[main,aux];
  window.addEventListener('pagehide',e=>{
    if(!e.persisted){all.forEach(w=>w.stop());observer.disconnect();}
  });
  if(new URL(location.href).searchParams.has('verify')){
    const run=(kind,args)=>new Promise((resolve,reject)=>{
      const w=createWorker(m=>{
        if(m.type==='result'){w.stop();resolve(m.value);}
        if(m.type==='error'||m.type==='fatal'){w.stop();reject(new Error(m.error));}
      });
      w.send({kind,revision:1,params:args.params||p,...args});
    });
    Object.assign(window.planetLab,{
      verify:data=>run('verify',{data}),
      sample:async(params,grid=112)=>run('planet',{params:config(params),grid,preview:false}),
      animateFrame:(params,clip,t)=>timeline(config(params),clip,t,true)
    });
  }
}
setup();