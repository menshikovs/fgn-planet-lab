import { PlanetViewport } from '../rendering/viewport.js';
import { config, defaults, dimensions, stateNames, seedValue, unshare } from '../core/config';
import { algorithms, budgets, names } from '../core/comparison';
import { showBench, csv } from './plots.js';

const $=id=>document.getElementById(id);
const mk=(tag,text,className)=>Object.assign(document.createElement(tag),{
  ...(text===undefined?{}:{textContent:text}),...(className?{className}:{}),
});
const narrow=matchMedia('(max-width:700px)');
let preferences={raw:false,budget:budgets[1],normalize:true,slicePosition:.735};
const original=config({...defaults,name:'',rank:1,model:'scalar',dimension:3,quality:narrow.matches?'Interactive':'High',loop:false});
let settings=config(original), orientation={target:[0,0,0],rotation:0,position:settings.camera}, notice='';
const locationURL=new URL(location.href);
try{
  const encoded=locationURL.searchParams.get('world');
  if(encoded){
    const shared=unshare(encoded);
    settings=config({...shared.config,loop:false,name:''});
    orientation={target:shared.view.target,rotation:shared.view.rotation,position:settings.camera};
  }
  const state=locationURL.searchParams.get('experiment');
  if(state&&state.length<500){
    const v=JSON.parse(state);
    if(v.version===2){
      if(typeof v.raw==='boolean')preferences.raw=v.raw;
      if(typeof v.normalize==='boolean')preferences.normalize=v.normalize;
      if(budgets.includes(v.budget))preferences.budget=v.budget;
      if(Number.isFinite(v.slicePosition))preferences.slicePosition=Math.min(1,Math.max(0,v.slicePosition));
    }
  }
}catch(e){notice='The shared scene could not be loaded. '+e.message;}

const cards={};
let sceneId=0, issued=0, refineTimer, currentPreview=false, ready=false, syncInProgress=false;
let benchId=0, benchBusy=false, benchURL='', benchResults=null;
const chartHidden=new Set();
const scenes=new Worker(new URL('../workers/compare.worker.ts',import.meta.url),{type:'module'});
const bench=new Worker(new URL('../workers/compare.worker.ts',import.meta.url),{type:'module'});
const variationLabels={geology:'Variation 1',season:'Variation 2',terrain:'Variation 3',atmosphere:'Variation 4',jet:'Variation 5',
  aerosol:'Variation 6',solar:'Variation 7',ion:'Variation 8',moisture2:'Variation 9',storm:'Variation 10'};
const asPercent=x=>Math.round(x*100)+'%';
const fmt=x=>Number(x).toLocaleString('en-US',{maximumFractionDigits:2});
const precise=x=>Number(x).toExponential(3);

for(const a of algorithms){
  const card=mk('article',undefined,'algorithm-panel');card.dataset.algorithm=a;
  const header=mk('header',undefined,'panel-heading'),h=mk('h2',names[a],'algorithm-name');
  const state=mk('span','','panel-state');state.hidden=true;header.append(h,state);
  const bay=mk('div',undefined,'scene-bay');
  const vpHost=mk('div',undefined,'viewport');
  const raw=mk('div',undefined,'raw');const canvas=mk('canvas');canvas.setAttribute('aria-label',names[a]+' noise field');raw.append(canvas);raw.hidden=true;
  const placeholder=mk('div','Generating the first field…','visual-placeholder');
  bay.append(vpHost,raw,placeholder);
  const message=mk('aside',undefined,'field-explanation');message.hidden=true;
  const readout=mk('div',undefined,'result-summary');
  const times=mk('div',undefined,'summary-times');
  const noiseMetric=mk('div',undefined,'summary-metric');
  const timeLabel=mk('span','Noise computation','summary-label');
  const time=mk('strong','Waiting…','time-value summary-value');noiseMetric.append(timeLabel,time);
  const totalMetric=mk('div',undefined,'summary-metric');
  const totalLabel=mk('span','Total generation','summary-label');
  const totalTime=mk('strong','Waiting…','summary-value total-value');totalMetric.append(totalLabel,totalTime);
  times.append(noiseMetric,totalMetric);
  const zeroMetric=mk('div',undefined,'zero-metric');
  const zeroHeading=mk('div',undefined,'zero-heading');
  const zeroLabel=mk('span','Zero-valued samples','summary-label');zeroHeading.append(zeroLabel);
  const zeroValue=mk('strong','Waiting…','zero-value');zeroHeading.append(zeroValue);
  const zeroMeter=mk('progress',undefined,'zero-meter');zeroMeter.max=100;zeroMeter.value=0;
  zeroMeter.setAttribute('aria-label','Zero-valued samples');
  zeroMetric.append(zeroHeading,zeroMeter);
  const summaryNote=mk('p','','summary-note');summaryNote.hidden=true;
  readout.append(times,zeroMetric,summaryNote);
  card.append(header,message,bay,readout);$('scene').append(card);
  cards[a]={card,state,vpHost,raw,canvas,placeholder,message,time,totalTime,timeLabel,totalLabel,zeroLabel,zeroValue,zeroMeter,summaryNote,readout,
    vp:null,result:null,lastPlanet:null,lastRaw:null,workerDelivery:null};
}

function cameraApply(){
  syncInProgress=true;
  for(const c of Object.values(cards)){
    if(!c.vp)continue;
    c.vp.controls.target.fromArray(orientation.target);
    c.vp.camera.position.fromArray(orientation.position);
    c.vp.world.rotation.y=orientation.rotation;
    c.vp.controls.update();
  }
  syncInProgress=false;
}
function createViewport(c){
  if(c.vp)return c.vp;
  const vp=new PlanetViewport(c.vpHost);
  vp.controls.enableDamping=false;vp.lockPixelRatio=true;vp.renderer.setPixelRatio(1);vp.ratio=1;vp.resize();vp.freezeClock=true;
  vp.onContext=lost=>{if(lost)showMessage(c,'Planet view unavailable','Raw noise and benchmarks are still available in this browser.');else schedule(false);};
  vp.controls.addEventListener('change',()=>{
    if(syncInProgress)return;
    orientation={target:vp.controls.target.toArray(),position:vp.camera.position.toArray(),rotation:vp.world.rotation.y};cameraApply();
  });
  c.vp=vp;cameraApply();return vp;
}
function fieldLabel(key){return variationLabels[key]||({time:'Time',temperature:'Temperature',humidity:'Humidity'}[key]||key);}
function displayNumber(value,step){
  if(Number(step)>=1)return String(Math.round(Number(value)));
  return String(Number(value).toFixed(2)).replace(/0+$/,'').replace(/\.$/,'');
}
function displaySlice(value){return Number(value).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');}
const controlItems={};
function makeControl(key,title,type,opts={}){
  const field=mk('label',undefined,'control'+(type==='checkbox'?' control-check':''));
  const caption=mk('span',title,'control-label'),output=mk('output',undefined,'control-value');
  const input=mk(type==='select'?'select':'input');input.id='field-'+key;
  if(type==='select')for(const [v,label] of Object.entries(opts.options??{})){const item=mk('option',label);item.value=v;input.append(item);}
  else{input.type=type;for(const k of ['min','max','step'])if(opts[k]!==undefined)input[k]=opts[k];}
  const read=()=>key in preferences?preferences[key]:settings[key];
  if(type==='range')field.append(caption,output,input);
  else if(type==='checkbox')field.append(input,caption);
  else field.append(caption,input);
  const event=type==='range'?'input':'change';
  input.addEventListener(event,()=>{
    try{
      let value=type==='checkbox'?input.checked:(type==='range'||opts.numeric)?Number(input.value):input.value;
      if(key==='seed')seedValue(value);
      if(['budget','normalize'].includes(key))preferences[key]=value;
      else settings=config({...settings,[key]:value});
      notice='';updateControls();schedule(type!=='range');
    }catch(error){$('status').textContent=error.message;input.value=String(read());}
  });
  $(opts.group||'controls').append(field);controlItems[key]={input,output,field,type,opts};
  return field;
}
function controls(){
  for(const d of dimensions){
    const label=mk('label',undefined,'dimension-option'),input=mk('input');input.type='radio';input.name='dimension';input.value=String(d);
    input.onchange=()=>{settings=config({...settings,dimension:d});notice='';updateControls();schedule(true);};
    label.append(input,mk('span',d+'D'));$('dimensions').append(label);
  }
  makeControl('seed','Seed','text');makeControl('scale','Noise scale','range',{min:.45,max:2,step:.01});
  for(const key of stateNames.slice(0,3))makeControl(key,fieldLabel(key),'range',{min:0,max:1,step:.01,group:'active-controls'});
  for(const key of stateNames.slice(3))makeControl(key,fieldLabel(key),'range',{min:0,max:1,step:.01,group:'extras'});
  makeControl('detail','Terrain detail','range',{min:2.5,max:11,step:.05,group:'planet-controls'});
  makeControl('roughness','Terrain roughness','range',{min:0,max:1.1,step:.01,group:'planet-controls'});
  makeControl('sea','Sea level','range',{min:-.55,max:.5,step:.01,group:'planet-controls'});
  makeControl('azimuth','Sun direction','range',{min:-180,max:180,step:1,group:'planet-controls'});
  makeControl('sunAltitude','Sun height','range',{min:-75,max:85,step:1,group:'planet-controls'});
  makeControl('octaves','Terrain detail layers','range',{min:2,max:6,step:1,group:'planet-controls'});
  makeControl('quality','Rendering quality','select',{group:'planet-controls',options:{Interactive:'Interactive',High:'High',Cinematic:'Cinematic'}});
  makeControl('experimental','Apply extra coordinates to terrain','checkbox',{group:'advanced'});
  makeControl('normalize','Amplitude normalization','checkbox',{group:'advanced'});
  makeControl('model','Architecture','select',{group:'fgn-model-controls',options:{scalar:'Scalar',quaternion:'Quaternion',octonion:'Octonion Tree'}});
  makeControl('rank','Rank','select',{group:'fgn-model-controls',numeric:true,options:{1:'1',2:'2',4:'4',8:'8',16:'16'}});
  makeControl('budget','Perlin workload limit','select',{group:'advanced',numeric:true,options:{6000000:'6 million corner visits',20000000:'20 million corner visits',48000000:'48 million corner visits'}});
  $('slice-position').value=preferences.slicePosition;$('slice-value').value=displaySlice(preferences.slicePosition);
  $('slice-position').addEventListener('input',()=>{
    preferences.slicePosition=Number($('slice-position').value);$('slice-value').value=displaySlice(preferences.slicePosition);schedule(true);
  });
  $('randomize-seed').addEventListener('click',()=>{
    const bytes=new Uint32Array(2);crypto.getRandomValues(bytes);
    const seed=((BigInt(bytes[0])<<32n)|BigInt(bytes[1])).toString();settings=config({...settings,seed});updateControls();schedule(true);
  });
  $('reset').addEventListener('click',()=>resetAll());
}
function updateControls(){
  for(const input of $('dimensions').querySelectorAll('input'))input.checked=Number(input.value)===settings.dimension;
  for(const [key,c] of Object.entries(controlItems)){
    const value=key in preferences?preferences[key]:settings[key];
    if(c.type==='checkbox')c.input.checked=Boolean(value);
    else if(c.input!==document.activeElement||c.type!=='range')c.input.value=String(value);
    if(c.type==='range')c.output.textContent=displayNumber(value,c.input.step);
    const stateIndex=stateNames.indexOf(key),active=stateIndex<0||stateIndex<settings.dimension-3;
    c.field.hidden=!active||(preferences.raw&&key==='experimental');
    c.input.disabled=(key==='rank'&&settings.model==='octonion');
  }
  $('world-evolution').hidden=settings.dimension<=3;
  $('raw-controls').hidden=!preferences.raw;
  $('planet-settings').hidden=preferences.raw;
  $('more').hidden=settings.dimension<=6;
  $('fgn-model-hint').textContent=settings.model==='octonion'?
    'Applies only to FGN. Octonion Tree uses rank 1.':'Applies only to FGN.';
  $('slice-position').value=preferences.slicePosition;$('slice-value').value=displaySlice(preferences.slicePosition);
  if(settings.model==='octonion'&&settings.rank!==1)settings=config({...settings,rank:1});
}
function showMessage(c,title,description='',extra=''){
  c.message.replaceChildren();c.message.hidden=false;
  if(title)c.message.append(mk('h3',title,'explanation-title'));
  if(description)c.message.append(mk('p',description,'explanation-copy'));
  if(extra)c.message.append(mk('p',extra,'explanation-extra'));
}
function resetAll(){
  settings=config(original);
  preferences={raw:false,budget:budgets[1],normalize:true,slicePosition:.735};
  notice='';orientation={target:[0,0,0],rotation:0,position:settings.camera};
  updateControls();syncMode();cameraApply();schedule(true);
}
function syncMode(){
  $('reset-camera').hidden=preferences.raw;
  $('representation').querySelector(preferences.raw?'[value="raw"]':'[value="planet"]').checked=true;
  $('legend').textContent=preferences.raw?'Blue and amber show negative and positive values on one shared scale.':'Drag to orbit · Scroll or pinch to zoom';
  for(const c of Object.values(cards)){
    c.raw.hidden=!preferences.raw;c.vpHost.hidden=preferences.raw;
    const current=preferences.raw?c.lastRaw:c.lastPlanet;
    c.placeholder.hidden=Boolean(current);
    if(c.vp)c.vp.active=!preferences.raw;
  }
  $('planet-settings').hidden=preferences.raw;
  updateControls();
}
function beginUpdate(){
  for(const c of Object.values(cards)){
    c.card.classList.add('is-updating');c.state.hidden=false;
    c.message.hidden=true;c.card.classList.remove('is-sparse','is-blocked');
    const previous=preferences.raw?c.lastRaw:c.lastPlanet;
    c.zeroLabel.textContent=preferences.raw?'Zero-valued samples':'Zero-valued cloud-noise samples';
    c.state.textContent=previous?'Updating · showing last '+previous.dimension+'D '+(previous.raw?'raw slice':'planet'):'Generating view…';
    if(previous){
      c.timeLabel.textContent=noiseLabel(previous);c.time.textContent=formatTime(previous.noiseMs);
      c.totalLabel.textContent='Last total generation';c.totalTime.textContent=formatTime(previous.elapsed);
      c.summaryNote.hidden=false;c.summaryNote.className='summary-note';
      c.summaryNote.textContent='Showing the last completed '+previous.dimension+'D field while the next field updates.';
    }else{
      c.timeLabel.textContent=noiseLabel(null);c.time.textContent='Calculating…';
      c.totalLabel.textContent='Total generation';c.totalTime.textContent='Calculating…';
      c.zeroValue.textContent='Calculating…';c.zeroMeter.value=0;c.summaryNote.hidden=true;
    }
  }
}
function schedule(preview){
  clearTimeout(refineTimer);if(!ready)return;
  syncMode();issued=performance.now();$('scene').setAttribute('aria-busy','true');beginUpdate();updateTechnical();
  const post=quick=>{
    currentPreview=quick;$('scene').setAttribute('aria-busy','true');$('scene-progress').value=0;
    $('status').textContent=notice||(quick?'Updating the shared world…':'Finishing the full-resolution comparison…');
    scenes.postMessage({id:++sceneId,kind:'scene',params:settings,preview:quick,...preferences,slicePosition:preferences.slicePosition});
  };
  post(preview);
}
function formatTime(ms){
  if(!Number.isFinite(ms)||ms<=0)return 'Below timer resolution';
  if(ms<1){const us=ms*1000;return Number(us.toPrecision(3)).toLocaleString('en-US',{maximumFractionDigits:2})+' µs';}
  if(ms<1000)return Number(ms.toFixed(ms<10?2:1)).toLocaleString('en-US',{maximumFractionDigits:2})+' ms';
  return Number((ms/1000).toFixed(2)).toLocaleString('en-US',{maximumFractionDigits:2})+' s';
}
function paintSlice(canvas,values,n){
  canvas.width=n;canvas.height=n;
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(n,n);
  const zero=[28,37,48],cool=[76,145,242],warm=[255,172,78];
  for(let i=0;i<values.length;i++){
    const t=Math.min(1,Math.abs(values[i])/.55),to=values[i]<0?cool:warm;
    for(let k=0;k<3;k++)image.data[4*i+k]=zero[k]+t*(to[k]-zero[k]);
    image.data[4*i+3]=255;
  }
  ctx.putImageData(image,0,0);
}
function expectedPlanetNoiseDimensions(d,experimental=settings.experimental){
  return [...new Set([3,experimental?d:3,d])].sort((a,b)=>a-b);
}
function noiseLabel(result){
  if(result?.raw||(!result&&preferences.raw))return 'Noise computation · '+(result?.dimension??settings.dimension)+'D slice';
  const dimensions=result?.layerTimings?
    [...new Set(Object.values(result.layerTimings).map(x=>x.dimension))].sort((a,b)=>a-b):
    expectedPlanetNoiseDimensions(result?.dimension??settings.dimension);
  return 'Noise computation · '+dimensions.map(d=>d+'D').join(' + ')+' layers';
}
function simplexExplanation(result,d){
  if(!result.raw&&result.frame?.info?.layerDimensions){
    if(d.zero>=.25)return 'Base terrain remains visible because its base geography uses 3D noise. The '+result.dimension+'D cloud noise is losing variation ('+asPercent(d.zero)+' exact-zero samples).';
    if(d.contributing!==null&&d.contributing<.5)
      return 'Base terrain remains visible because its base geography uses 3D noise. The '+result.dimension+'D cloud noise has limited nearby gradient support.';
    return 'Base terrain uses 3D noise while the '+result.dimension+'D environmental fields add climate and cloud variation.';
  }
  if(d.zero>=.25)return asPercent(d.zero)+' of sampled points are zero. The noise is losing structure at this dimension.';
  if(d.contributing!==null&&d.contributing<.5)
    return asPercent(d.zero)+' of sampled points are zero. Nearby gradient support is limited at this dimension.';
  return 'The sampled field retains visible variation at this dimension.';
}
function updateFieldMessage(c,result,d){
  c.message.className='field-explanation';c.message.replaceChildren();c.message.hidden=true;c.card.classList.remove('is-sparse','is-blocked');
  c.summaryNote.hidden=false;c.summaryNote.className='summary-note';
  if(result.algorithm==='simplex'&&(d.zero>=.25||(d.contributing!==null&&d.contributing<.5))){
    c.card.classList.add('is-sparse');c.summaryNote.classList.add('is-sparse');
    c.summaryNote.textContent=simplexExplanation(result,d)+' Zero share is a sparsity indicator, not an overall quality score.';
  }else if(result.status==='Degenerate field detected'){
    c.summaryNote.textContent=result.raw?'The sampled field has very little variation at this dimension.':
      'The '+result.dimension+'D cloud field has very little variation; 3D base geography remains visible.';
  }else{
    c.summaryNote.textContent=result.raw?'The sampled field retains visible variation.':
      'The '+result.dimension+'D cloud field retains variation over the 3D base geography.';
  }
}
function samplingCard(c,result,received){
  const previous=result.raw?c.lastRaw:c.lastPlanet;
  c.result=result;c.workerDelivery=received;c.state.hidden=true;c.card.classList.remove('is-updating');
  if(!result.points){
    c.card.classList.add('is-blocked');c.state.hidden=false;c.state.textContent=previous?'Previous view · '+previous.dimension+'D':'No current view';
    c.timeLabel.textContent='Noise computation · not run';c.time.textContent='Generation paused';
    c.totalLabel.textContent='Total generation';c.totalTime.textContent='Paused';
    c.zeroLabel.textContent=preferences.raw?'Zero-valued samples':'Zero-valued cloud-noise samples';
    c.zeroValue.textContent='Not available';c.zeroMeter.value=0;c.summaryNote.hidden=false;
    c.summaryNote.textContent='No current field was generated, so zero-valued samples are unavailable.';
    c.placeholder.hidden=Boolean(previous);c.placeholder.textContent='No current field was generated.';
    c.message.className='field-explanation limit-explanation';c.message.replaceChildren();c.message.hidden=false;
    c.message.append(mk('h3','Too expensive to generate','explanation-title'));
    c.message.append(mk('p',"Perlin’s computational cost grows rapidly with each additional dimension. This scene requires too many calculations for responsive browser interaction.",'explanation-copy'));
    c.message.append(mk('p','Generation has been paused to keep the page responsive.','explanation-extra'));
    if(previous)c.message.append(mk('p','The image above is the previous '+previous.dimension+'D view. No current Perlin timing is available.','explanation-stat'));
    const why=mk('details',undefined,'why-details');why.append(mk('summary','Why does this happen?'));
    why.append(mk('p','Each additional dimension doubles the grid corners considered by conventional Perlin interpolation: 3D uses 8, 8D uses 256, and 16D uses 65,536 corners per point. A full image repeats the calculation for thousands of points. This is a limit of the current browser workload, not a mathematical limit of Perlin noise.'));
    c.message.append(why);updateTechnical();return;
  }
  c.card.classList.remove('is-blocked');c.placeholder.hidden=true;c.state.hidden=true;c.time.textContent=formatTime(result.noiseMs);
  c.timeLabel.textContent=noiseLabel(result);c.zeroLabel.textContent=result.raw?'Zero-valued samples':'Zero-valued cloud-noise samples';
  c.zeroMeter.setAttribute('aria-label',c.zeroLabel.textContent);
  c.totalLabel.textContent='Total generation';c.totalTime.textContent=formatTime(result.elapsed);
  const d=result.sliceStats??result.diagnostic;
  c.zeroValue.textContent=asPercent(d.zero);c.zeroMeter.value=100*d.zero;
  c.zeroMeter.title=asPercent(d.zero)+' of '+fmt(d.count)+(result.raw?' displayed samples':' planet cloud-noise samples')+' returned exact zero.';
  if(result.raw){c.lastRaw=result;paintSlice(c.canvas,new Float32Array(result.pixels),result.n);}
  else{
    c.lastPlanet=result;
    try{
      const vp=createViewport(c);vp.configure(settings);vp.clock=settings.time*4;vp.active=true;vp.setFrame(result.frame.packet,result.frame.info);
    }catch{showMessage(c,'Planet view unavailable','This browser cannot create a WebGL 2 planet. Raw noise and benchmarks are still available.');}
  }
  updateFieldMessage(c,result,d);updateTechnical();
}
function addDlRow(dl,label,value){dl.append(mk('dt',label),mk('dd',String(value)));}
function updateTechnical(){
  const host=$('technical-content');host.replaceChildren();
  const updating=$('scene').getAttribute('aria-busy')==='true';
  if(updating)host.append(mk('p','These are the last completed measurements while the shared view updates.','technical-intro'));
  const columns=mk('div',undefined,'technical-grid');
  for(const a of algorithms){
    const c=cards[a],r=c.result;if(!r)continue;
    const section=mk('section',undefined,'technical-card');section.append(mk('h3',names[a]));
    const dl=mk('dl',undefined,'technical-values');
    if(!r.points){
      addDlRow(dl,'Current result','Generation paused');
      addDlRow(dl,'Estimated corner visits',fmt(r.estimate));addDlRow(dl,'Configured workload limit',fmt(r.budget));
      const last=c.lastRaw||c.lastPlanet;addDlRow(dl,'Last valid view',last?last.dimension+'D '+(last.raw?'raw slice':'planet'):'None');
      section.append(dl);columns.append(section);continue;
    }
    const d=r.sliceStats??r.diagnostic,gain=r.normalizations?.[r.dimension]??1;
    addDlRow(dl,r.raw?'Raw-slice dimension':'Selected environmental dimension',r.dimension+'D');
    const axes=['x','y','z','time','temperature','humidity',...Array.from({length:10},(_,i)=>'p'+(i+1))];
    addDlRow(dl,r.raw?'Raw-slice coordinate vector':'Environmental coordinate vector','['+axes.slice(0,r.dimension).join(', ')+']');
    if(!r.raw){
      const layerDims=r.frame.info.layerDimensions??{};
      const layerNames={continental:'continental mass',continent_detail:'continent relief',mountain:'mountain relief',
        detail:'terrain detail',micro:'microtexture',temperature:'temperature shading',humidity:'humidity shading',
        cloud:'cloud shells',cloud_detail:'cloud edges'};
      addDlRow(dl,'Planet layer input dimensions',Object.entries(layerDims).map(([key,value])=>
        layerNames[key]+' '+value+'D').join('; '));
      const byDimension=new Map();
      for(const [key,timing] of Object.entries(r.layerTimings??{})){
        const group=byDimension.get(timing.dimension)??{ms:0,samples:0,layers:[]};
        group.ms+=timing.ms;group.samples+=timing.samples;group.layers.push(layerNames[key]??key);byDimension.set(timing.dimension,group);
      }
      addDlRow(dl,'Noise computation by input dimension',[...byDimension.entries()].sort((a,b)=>a[0]-b[0]).map(([dimension,group])=>
        dimension+'D '+formatTime(group.ms)+' / '+fmt(group.samples)+' sampler point calls ('+group.layers.join(', ')+')').join('; '));
    }
    addDlRow(dl,'Field sample count',fmt(d.count));
    addDlRow(dl,'Samples evaluated for timing',fmt(r.evaluations));
    addDlRow(dl,'Noise computation (sampler calls)',formatTime(r.noiseMs));
    addDlRow(dl,'Total generation pipeline',formatTime(r.elapsed));
    addDlRow(dl,'Pipeline work outside sampler calls',formatTime(Math.max(0,r.elapsed-r.noiseMs)));
    addDlRow(dl,'Normalization calibration (included)',formatTime(r.normalizationMs??0));
    addDlRow(dl,'Cooperative progress waits (excluded)',formatTime(r.cooperativeYieldMs??0));
    addDlRow(dl,'Worker progress dispatch (excluded)',formatTime(r.progressDispatchMs??0));
    addDlRow(dl,'Additional coverage probe',r.raw?'Uses the displayed slice samples':formatTime(r.diagnosticMs));
    addDlRow(dl,'Coverage-probe cooperative waits (excluded)',r.raw?'Not applicable':formatTime(r.diagnosticYieldMs??0));
    addDlRow(dl,'Exact-zero outputs',asPercent(d.zero));
    addDlRow(dl,'Samples with a contributing vertex',d.contributing===null?'Not reported for this algorithm':asPercent(d.contributing));
    addDlRow(dl,'Non-finite outputs',fmt(d.nonfinite));
    addDlRow(dl,'Mean output',Number(d.mean).toExponential(3));
    addDlRow(dl,'Raw output variance',precise(d.variance));
    addDlRow(dl,'Applied normalization gain',Number(gain).toPrecision(5));
    addDlRow(dl,'Variance after gain',precise(r.normalizedVariance??d.normalizedVariance??d.variance));
    addDlRow(dl,'Zero/support diagnostic source',r.raw?'The displayed raw slice':'The cloud-noise layer at the displayed planet mesh vertices');
    addDlRow(dl,'Seed',r.seed);
    if(r.raw)addDlRow(dl,'Shared raw color range','-0.55 to +0.55');
    addDlRow(dl,'Typed-array copy probe (64 points)',formatTime(r.bridgeMs));
    addDlRow(dl,'Worker delivery',formatTime(c.workerDelivery));
    addDlRow(dl,'Mesh topology construction',formatTime(r.meshWorkMs));
    addDlRow(dl,'WASM linear memory',fmt(r.wasmBytes/1048576)+' MiB');
    addDlRow(dl,'GPU execution time','Not measured');
    if(a==='fgn')addDlRow(dl,'FGN architecture and rank',r.model+' / '+r.rank);
    if(r.estimated!=null){addDlRow(dl,'Estimated Perlin corner visits',fmt(r.estimated));addDlRow(dl,'Configured workload limit',fmt(r.budget));}
    section.append(dl);columns.append(section);
  }
  host.append(columns);
}

function updateStatus(){
  $('status').textContent=notice||'Live · '+settings.dimension+'D · Three algorithms';
}
function benchDraw(){if(benchResults)showBench(benchResults,$('plots'),$('bench-details'),$('log').checked,chartHidden,benchDraw);}
controls();updateControls();syncMode();
const settingsToggle=$('settings-toggle');
const settingsPanel=$('settings-panel');
function toggleSettings(open){
  settingsToggle.setAttribute('aria-expanded',String(open));
}
settingsToggle.onclick=()=>toggleSettings(settingsToggle.getAttribute('aria-expanded')==='false');
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&settingsToggle.getAttribute('aria-expanded')==='true'&&settingsToggle.getClientRects().length){
    toggleSettings(false);
    settingsToggle.focus();
  }
});
document.addEventListener('pointerdown',event=>{
  if(!settingsPanel.parentElement.contains(event.target))toggleSettings(false);
});
$('representation').onchange=e=>{preferences.raw=e.target.value==='raw';schedule(true);};
$('reset-camera').onclick=()=>{orientation={target:[0,0,0],rotation:0,position:[...original.camera]};cameraApply();};
$('bench-run').onclick=()=>{
  if(benchBusy){bench.postMessage({id:++benchId,kind:'cancel'});benchBusy=false;$('bench-run').textContent='Run benchmarks';$('bench-status').textContent='Benchmark run cancelled.';return;}
  benchBusy=true;$('bench-run').textContent='Cancel benchmark';$('bench-progress').value=0;
  $('bench-status').textContent='Measuring repeated samples on this device…';bench.postMessage({id:++benchId,kind:'benchmark',params:settings});
};
bench.onmessage=({data})=>{
  if(data.id!==benchId)return;
  if(data.type==='progress')$('bench-progress').value=data.progress;
  if(!['done','error'].includes(data.type))return;
  benchBusy=false;$('bench-run').textContent='Run benchmarks';
  if(data.error){$('bench-status').textContent=data.error;return;}
  benchResults=data.value;$('bench-status').textContent='Measured '+fmt(benchResults.filter(r=>r.ns!==null).length)+' timed trials in '+formatTime(data.elapsed)+' on this device.';
  if(benchURL)URL.revokeObjectURL(benchURL);
  benchURL=URL.createObjectURL(new Blob([csv(benchResults)],{type:'text/csv'}));$('csv').href=benchURL;$('csv').hidden=false;benchDraw();
};
$('log').onchange=benchDraw;
scenes.onmessage=({data})=>{
  if(data.type==='ready'){ready=true;updateStatus();schedule(true);return;}
  if(data.id!==sceneId)return;
  if(data.type==='progress')$('scene-progress').value=data.progress;
  if(data.type==='card')samplingCard(cards[data.algorithm],data,Math.max(0,performance.timeOrigin+performance.now()-data.sentAt));
  if(data.type==='done'){
    if(currentPreview){$('status').textContent='Preview ready · refining full detail…';refineTimer=setTimeout(()=>schedule(false),75);}
    else{$('scene').setAttribute('aria-busy','false');$('scene-progress').value=1;updateStatus();updateTechnical();}
  }
  if(data.type==='error'){
    $('scene').setAttribute('aria-busy','false');$('status').textContent=notice||data.error;
    for(const c of Object.values(cards))if(c.card.classList.contains('is-updating')){
      c.state.hidden=false;c.state.textContent='Update failed';c.card.classList.remove('is-updating');c.timeLabel.textContent='Last valid result';
      c.totalLabel.textContent='Last valid generation';
    }
  }
};
scenes.onerror=e=>{$('status').textContent=e.message||'The field worker is unavailable.';};
$('scene').setAttribute('aria-busy','true');
$('bench-run').setAttribute('aria-describedby','bench-status');
window.addEventListener('pagehide',e=>{if(!e.persisted){scenes.terminate();bench.terminate();if(benchURL)URL.revokeObjectURL(benchURL);}});
if(locationURL.searchParams.has('verify')){
  window.planetLab={
    get settings(){return settings;},get cards(){return cards;},get orientation(){return orientation;},get benchmark(){return benchResults;},
    get preferences(){return preferences;},get busy(){return $('scene').getAttribute('aria-busy')==='true';},
    verify:data=>new Promise((resolve,reject)=>{
      const w=new Worker(new URL('../workers/compare.worker.ts',import.meta.url),{type:'module'});
      w.onerror=e=>{w.terminate();reject(Error(e.message));};
      w.onmessage=({data})=>{
        if(data.type==='error'){w.terminate();reject(Error(data.error));}
        if(data.type==='done'){w.terminate();resolve(data.value);}
      };
      w.postMessage({id:1,kind:'verify',params:settings,data});
    }),
  };
}
