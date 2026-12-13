import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {serve} from '../tools/static-server.mjs';

const site=await serve();
const address=site.url+'?verify=1';
const shotDir='screenshots/v0.3/after';
const out={base:'/fgn-planet-lab/',browsers:{},checks:[],screenshots:[]};
const golden=JSON.parse(await readFile('reference/fixtures/golden_v2.json','utf8'));
const reference=JSON.parse(await readFile('reference/fixtures/planet-v1.json','utf8'));
const chrome=process.env.CHROME_PATH;
const chromeOptions={...(chrome?{executablePath:chrome}:{}),args:['--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']};
const marks=name=>{out.checks.push(name);console.log('PASS',name);};
const timingSnapshot=async page=>page.evaluate(()=>Object.fromEntries(Object.entries(planetLab.cards).map(([name,c])=>{
  const r=c.result,d=r&&(r.sliceStats??r.diagnostic);
  return [name,r?{status:r.status,dimension:r.dimension,raw:Boolean(r.raw),noiseMs:r.noiseMs,totalMs:r.elapsed,
    layerDimensions:r.frame?.info.layerDimensions,layerTimings:r.layerTimings,
    normalizationMs:r.normalizationMs??0,cooperativeYieldExcludedMs:r.cooperativeYieldMs??0,
    progressDispatchExcludedMs:r.progressDispatchMs??0,
    pipelineOutsideNoiseAndCalibrationMs:Math.max(0,r.elapsed-r.noiseMs-(r.normalizationMs??0)),
    workerDeliveryMs:c.workerDelivery,meshTopologyMs:r.meshWorkMs,coverageProbeMs:r.diagnosticMs,
    zeroFraction:d?.zero,sampleCount:d?.count}:null];
})));
const screenshot=async(page,name,fullPage=false)=>{
  const path=shotDir+'/'+name+'.png';await page.screenshot({path,fullPage});out.screenshots.push(path);return path;
};
const sceneScreenshot=async(page,name)=>{
  const path=shotDir+'/'+name+'.png';await page.locator('#scene').screenshot({path});out.screenshots.push(path);return path;
};
const stable=async(page,d,grid)=>page.waitForFunction(({d,grid})=>{
  const lab=window.planetLab,visible=Object.values(lab?.cards??{}).filter(c=>!c.card.hidden);
  return visible.length&&visible.every(c=>c.result?.dimension===d&&c.result?.points>0&&(!grid||!c.result.frame||c.result.frame.info.grid===grid))&&
    document.querySelector('#scene')?.getAttribute('aria-busy')==='false';
},{d,grid},{timeout:45000});
const stableSlice=async(page,d,slice)=>page.waitForFunction(({d,slice})=>{
  const lab=window.planetLab,visible=Object.values(lab?.cards??{}).filter(c=>!c.card.hidden);
  return visible.length&&visible.every(c=>c.result?.raw&&c.result.dimension===d&&c.result.slicePosition===slice)&&
    document.querySelector('#scene')?.getAttribute('aria-busy')==='false';
},{d,slice},{timeout:45000});
const dim=async(page,d)=>page.locator('#dimensions label').filter({hasText:new RegExp('^'+d+'D$')}).click();
const control=(page,id)=>page.locator('#field-'+id);
const rangeValue=(page,id,value)=>page.locator(id==='slice-position'?'#slice-position':'#field-'+id)
  .evaluate((el,v)=>{el.value=String(v);el.dispatchEvent(new Event('input',{bubbles:true}));},value);

await mkdir(shotDir,{recursive:true});
try{
  const browser=await chromium.launch(chromeOptions);
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    page.on('console',e=>{if(e.type()==='error'&&e.text().includes('Shader Error'))errors.push(e.text());});
    const opened=performance.now();await page.goto(address);await stable(page,3,38);const firstReady=performance.now()-opened;
    assert.ok(firstReady<5000,'First live comparison took '+firstReady+' ms');
    assert.deepEqual(await page.locator('#scene h2').allTextContents(),['Perlin','Simplex','FGN']);
    assert.equal(await page.locator('#dimensions input').count(),8);
    assert.ok((await page.locator('#dimensions').boundingBox()).y<360);
    assert.ok((await page.locator('#scene').boundingBox()).y<520);
    assert.equal(await page.locator('#technical-options').evaluate(e=>e.open),false);
    assert.equal(await page.locator('#more').isVisible(),false);
    const defaultSeed=await page.evaluate(()=>planetLab.settings.seed);
    out.liveTimingSamples={'3D planet':await timingSnapshot(page)};
    assert.equal(await page.locator('#scene .time-value').count(),3);
    assert.ok(await page.locator('#scene .time-value').allTextContents().then(xs=>xs.every(x=>/µs|ms|\bs\b|Below timer resolution/.test(x))));
    assert.deepEqual(await page.locator('.summary-times .summary-label').allTextContents(),[
      'Noise computation · 3D layers','Total generation','Noise computation · 3D layers','Total generation',
      'Noise computation · 3D layers','Total generation']);
    assert.equal(await page.locator('.zero-meter').count(),3);
    const initial=await page.evaluate(()=>({rank:planetLab.settings.rank,topology:Object.values(planetLab.cards).map(c=>[
      c.vp.surface.geometry.index.count,Array.from(c.vp.surface.geometry.index.array.slice(30,90))]),
      timings:Object.values(planetLab.cards).map(c=>({noise:c.result.noiseMs,total:c.result.elapsed,
        normalization:c.result.normalizationMs,yield:c.result.cooperativeYieldMs,progressDispatch:c.result.progressDispatchMs}))}));
    assert.equal(initial.rank,1);assert.deepEqual(initial.topology[0],initial.topology[1]);assert.deepEqual(initial.topology[1],initial.topology[2]);
    assert.ok(initial.timings.every(x=>x.noise>0&&x.total>=x.noise&&x.normalization>=0&&x.yield>=0&&x.progressDispatch>=0));
    assert.doesNotMatch(await page.locator('main').innerText(),/AI-assisted|WASM copy probes|Raw variance|Worker delivery/);
    await screenshot(page,'desktop-1440x1000');await screenshot(page,'planet-3d-comparison');
    await screenshot(page,'settings-desktop-default');
    assert.deepEqual(await control(page,'model').locator('option').allTextContents(),['Scalar','Quaternion','Octonion Tree']);
    assert.deepEqual(await control(page,'rank').locator('option').allTextContents(),['1','2','4','8','16']);
    await control(page,'rank').selectOption('4');
    await control(page,'model').selectOption('quaternion');await stable(page,3,38);
    assert.equal(await page.evaluate(()=>planetLab.cards.fgn.result.model),'quaternion');
    await screenshot(page,'settings-quaternion');
    await control(page,'model').selectOption('octonion');await stable(page,3,38);
    assert.equal(await control(page,'rank').inputValue(),'1');
    assert.ok(await control(page,'rank').isDisabled());
    assert.deepEqual(await page.evaluate(()=>[planetLab.cards.fgn.result.model,planetLab.cards.fgn.result.rank]),['octonion',1]);
    await screenshot(page,'settings-octonion-rank-one');
    await page.locator('#reset').click();await stable(page,3,38);
    marks('First visit explains three live algorithms, offers dimensions immediately, and renders within five seconds');

    const checks=await page.evaluate(({golden,reference})=>window.planetLab.verify({golden,reference}),{golden,reference});
    assert.equal(checks.values,820);assert.equal(checks.cacheSequences,12);
    for(const key of ['maximumValueError','maximumGradientError','maximumCacheError','maximumRParityError'])assert.ok(checks[key]<1e-12);
    out.verification=checks;marks('820 historical FGN point cases, analytic gradients, twelve cache sequences, and R fixtures retain the 1e-12 tolerance');

    await dim(page,5);await stable(page,5);out.liveTimingSamples['5D planet']=await timingSnapshot(page);await sceneScreenshot(page,'planet-5d');
    await dim(page,3);await stable(page,3,38);

    const box=await page.locator('[data-algorithm=perlin] .viewport canvas').boundingBox();
    const camera=await page.evaluate(()=>window.planetLab.orientation.position);
    await page.mouse.move(box.x+box.width*.5,box.y+box.height*.52);await page.mouse.down();
    await page.mouse.move(box.x+box.width*.60,box.y+box.height*.45,{steps:10});await page.mouse.up();await page.mouse.wheel(0,-270);
    await page.waitForFunction(old=>window.planetLab.orientation.position.some((x,i)=>Math.abs(x-old[i])>.08),camera);
    assert.ok(await page.evaluate(()=>Object.values(window.planetLab.cards).every(c=>
      c.vp.camera.position.distanceTo(window.planetLab.cards.fgn.vp.camera.position)<1e-12)));
    assert.equal(await page.locator('.algorithm-panel:visible').count(),3);
    await page.locator('#reset-camera').click();
    assert.deepEqual(await page.evaluate(()=>window.planetLab.orientation.position),camera);
    marks('Planet cameras stay synchronized while orbiting and zooming');

    await dim(page,4);await stable(page,4);
    assert.ok(await control(page,'time').isVisible());
    await dim(page,5);await stable(page,5);
    assert.ok(await control(page,'temperature').isVisible());assert.equal(await control(page,'humidity').isVisible(),false);
    await dim(page,6);await stable(page,6,38);
    assert.ok(await control(page,'humidity').isVisible());
    const beforeHumidity=await page.evaluate(()=>Object.values(planetLab.cards).map(c=>Array.from(
      new Float32Array(c.result.frame.packet,12,c.result.frame.info.vertices*15).filter((_,i)=>i%15===7))));
    const geography=await page.evaluate(()=>Object.values(planetLab.cards).map(c=>Array.from(
      new Float32Array(c.result.frame.packet,12,c.result.frame.info.vertices*15).filter((_,i)=>i%15===3))));
    await rangeValue(page,'temperature',.23);await stable(page,6,38);
    await rangeValue(page,'humidity',.91);await stable(page,6,38);
    const afterHumidity=await page.evaluate(()=>Object.values(planetLab.cards).map(c=>Array.from(
      new Float32Array(c.result.frame.packet,12,c.result.frame.info.vertices*15).filter((_,i)=>i%15===7))));
    assert.ok(afterHumidity.some((x,j)=>x.some((v,i)=>Math.abs(v-beforeHumidity[j][i])>1e-6)));
    assert.deepEqual(await page.evaluate(()=>Object.values(planetLab.cards).map(c=>Array.from(
      new Float32Array(c.result.frame.packet,12,c.result.frame.info.vertices*15).filter((_,i)=>i%15===3)))),geography);
    await screenshot(page,'planet-6d-environment-controls');
    marks('Dimensions reveal time, temperature and humidity only when active; controls change the field while base geography stays fixed');

    await dim(page,8);await stable(page,8,28);out.liveTimingSamples['8D planet']=await timingSnapshot(page);assert.ok(await page.locator('#more').isVisible());
    const planetLayers8=await page.evaluate(()=>Object.fromEntries(Object.entries(planetLab.cards).map(([name,c])=>[
      name,{dimension:c.result.frame.info.dimension,terrainDim:c.result.frame.info.terrainDim,
        layerDimensions:c.result.frame.info.layerDimensions,layerTimings:c.result.layerTimings,
        noiseLabel:c.timeLabel.textContent,noiseMs:c.result.noiseMs,evaluations:c.result.evaluations}])));
    const expectedLayers8={continental:3,continent_detail:3,mountain:3,detail:3,micro:3,
      temperature:8,humidity:8,cloud:8,cloud_detail:8};
    for(const result of Object.values(planetLayers8)){
      assert.equal(result.dimension,8);assert.equal(result.terrainDim,3);
      assert.deepEqual(result.layerDimensions,expectedLayers8);
      assert.equal(result.noiseLabel,'Noise computation · 3D + 8D layers');
      const byLayer=Object.values(result.layerTimings);
      assert.ok(Math.abs(byLayer.reduce((sum,row)=>sum+row.ms,0)-result.noiseMs)<1e-6);
      assert.equal(byLayer.reduce((sum,row)=>sum+row.samples,0),result.evaluations);
    }
    out.planetLayerAudit8D=planetLayers8;
    await page.locator('#more summary').click();assert.ok(await control(page,'geology').isVisible());assert.equal(await control(page,'storm').isVisible(),false);
    await page.locator('#more summary').click();
    await page.locator('#planet-settings summary').click();
    assert.ok(await control(page,'roughness').isVisible());assert.ok(await control(page,'quality').isVisible());
    await screenshot(page,'planet-settings');
    await sceneScreenshot(page,'planet-8d');
    await page.locator('#planet-settings summary').click();
    marks('Higher-dimensional variation controls stay grouped and planet appearance settings are disclosed on demand');

    await dim(page,10);await dim(page,4);await stable(page,4,38);
    assert.ok(await page.evaluate(()=>Object.values(planetLab.cards).every(c=>c.result.dimension===4&&!c.card.classList.contains('is-updating'))));
    marks('Rapid dimension changes reject stale worker results and leave every visible algorithm on the final selection');

    await page.locator('#representation label').filter({hasText:'Raw noise'}).click();await stable(page,4);
    assert.ok(await page.locator('#slice-position').isVisible());assert.equal(await page.locator('#planet-settings').isVisible(),false);
    await dim(page,10);await stableSlice(page,10,.735);out.liveTimingSamples['10D raw slice']=await timingSnapshot(page);
    const sparse10=await page.evaluate(()=>planetLab.cards.simplex.result);
    assert.equal(sparse10.raw,true);assert.equal(sparse10.sliceStats.count,sparse10.points);
    assert.ok(sparse10.sliceStats.zero>=0&&sparse10.sliceStats.zero<=1);
    if(sparse10.sliceStats.contributing!==null){
      assert.ok(sparse10.sliceStats.contributing>=0&&sparse10.sliceStats.contributing<=1);
    }
    assert.ok(await page.locator('[data-algorithm="simplex"] .summary-note').isVisible());
    assert.ok(await page.locator('[data-algorithm="simplex"] .summary-note').innerText().then(t=>
      t.includes(Math.round(sparse10.sliceStats.zero*100)+'% of sampled points are zero.')));
    assert.ok(Math.abs(await page.locator('[data-algorithm="simplex"] .zero-meter').evaluate(el=>el.value)-sparse10.sliceStats.zero*100)<1e-9);
    await screenshot(page,'raw-noise-settings');await sceneScreenshot(page,'simplex-10d-sparse');
    await screenshot(page,'settings-raw-noise');
    const raw10=await page.evaluate(()=>Array.from(new Float32Array(planetLab.cards.simplex.result.pixels)));
    await rangeValue(page,'slice-position',.45);await stableSlice(page,10,.45);
    const otherSlice=await page.evaluate(()=>Array.from(new Float32Array(planetLab.cards.simplex.result.pixels)));
    assert.notDeepEqual(otherSlice,raw10);
    await rangeValue(page,'slice-position',.735);await stableSlice(page,10,.735);
    assert.deepEqual(await page.evaluate(()=>Array.from(new Float32Array(planetLab.cards.simplex.result.pixels))),raw10);
    marks('Raw slice diagnostics use the currently displayed samples and separately report exact zeros and geometric support');

    await dim(page,16);
    await page.waitForFunction(()=>planetLab.cards.perlin.result?.status==='Computational limit reached'&&
      planetLab.cards.simplex.result?.dimension===16&&document.querySelector('#scene').getAttribute('aria-busy')==='false',null,{timeout:45000});
    out.liveTimingSamples['16D raw slice']=await timingSnapshot(page);
    assert.equal(await page.locator('[data-algorithm="perlin"] .time-value').textContent(),'Generation paused');
    assert.match(await page.locator('[data-algorithm="perlin"] .field-explanation').innerText(),/Too expensive to generate[\s\S]*Generation has been paused to keep the page responsive/i);
    assert.ok(await page.locator('[data-algorithm="perlin"] .why-details').isVisible());
    const simplex16=await page.evaluate(()=>planetLab.cards.simplex.result.sliceStats);
    const simpleText=await page.locator('[data-algorithm="simplex"] .summary-note').innerText();
    if(simplex16.zero<1)assert.doesNotMatch(simpleText,/All \d[\d,]* sampled points returned an exact zero/);
    await sceneScreenshot(page,'perlin-16d-workload-limit');

    await page.locator('#representation label').filter({hasText:'Planet'}).click();
    await page.waitForFunction(()=>planetLab.cards.perlin.result?.status==='Computational limit reached'&&
      planetLab.cards.fgn.result?.dimension===16&&document.querySelector('#scene').getAttribute('aria-busy')==='false',null,{timeout:45000});
    assert.equal(await page.locator('#planet-settings').isVisible(),true);assert.equal(await page.locator('#slice-position').isVisible(),false);
    const planetLayers16=await page.evaluate(()=>Object.fromEntries(Object.entries(planetLab.cards).map(([name,c])=>[
      name,{status:c.result?.status,dimension:c.result?.frame?.info.dimension,terrainDim:c.result?.frame?.info.terrainDim,
        layerDimensions:c.result?.frame?.info.layerDimensions,layerTimings:c.result?.layerTimings,
        noiseLabel:c.timeLabel.textContent,note:c.summaryNote.textContent,
        zeroLabel:c.zeroLabel.textContent,zero:c.result?.diagnostic?.zero}])));
    assert.equal(planetLayers16.perlin.status,'Computational limit reached');
    assert.match(await page.locator('[data-algorithm="perlin"] .field-explanation').innerText(),/previous 4D view/i);
    const expectedLayers16={continental:3,continent_detail:3,mountain:3,detail:3,micro:3,
      temperature:16,humidity:16,cloud:16,cloud_detail:16};
    for(const algorithm of ['simplex','fgn']){
      const result=planetLayers16[algorithm];assert.equal(result.dimension,16);assert.equal(result.terrainDim,3);
      assert.deepEqual(result.layerDimensions,expectedLayers16);
      assert.equal(result.noiseLabel,'Noise computation · 3D + 16D layers');
    }
    assert.equal(planetLayers16.simplex.zeroLabel,'Zero-valued cloud-noise samples');
    assert.ok(planetLayers16.simplex.zero>=.25);
    assert.equal(planetLayers16.fgn.status,'Supported');assert.ok(planetLayers16.fgn.zero<.25);
    assert.match(planetLayers16.simplex.note,/3D noise/);assert.match(planetLayers16.simplex.note,/16D/);
    assert.equal(await page.locator('[data-algorithm="simplex"] .zero-value').innerText(),
      Math.round(planetLayers16.simplex.zero*100)+'%');
    await page.locator('#technical-details summary').click();
    const simplexTechnical=await page.locator('#technical-content .technical-card').nth(1).innerText();
    assert.match(simplexTechnical,/Planet layer input dimensions[\s\S]*temperature shading 16D[\s\S]*cloud shells 16D/i);
    assert.match(simplexTechnical,/Noise computation by input dimension[\s\S]*3D[\s\S]*16D/i);
    await page.locator('#technical-details summary').click();
    out.liveTimingSamples['16D planet']=await timingSnapshot(page);out.planetLayerAudit16D=planetLayers16;
    await sceneScreenshot(page,'planet-16d-layer-mix');
    const groups=['#more','#planet-settings','#technical-options'];
    const layout=()=>page.locator('#scene, #scene .scene-bay, #benchmarks').evaluateAll(nodes=>nodes.map(node=>{
      const {x,y,width,height}=node.getBoundingClientRect();
      return [x+scrollX,y+scrollY,width,height];
    }));
    const collapsedLayout=await layout();
    for(const id of groups){
      assert.equal(await page.locator(id).evaluate(node=>node.open),false);
      await page.locator(id+' summary').click();
      assert.deepEqual(await layout(),collapsedLayout);
    }
    assert.equal(await page.locator('#extras .control:visible').count(),10);
    assert.ok(await page.locator('#settings-panel').evaluate(node=>node.clientHeight<node.scrollHeight));
    const panel=page.locator('#settings-panel');
    await panel.evaluate(node=>{
      window.scrollTo({top:0,behavior:'instant'});
      const top=node.querySelector('#more').getBoundingClientRect().top;
      node.scrollTo({top:node.scrollTop+top-node.getBoundingClientRect().top,behavior:'instant'});
    });
    await screenshot(page,'settings-16d-coordinates');
    await panel.evaluate(node=>node.scrollTo({top:node.scrollHeight,behavior:'instant'}));
    await screenshot(page,'settings-desktop-all-expanded');
    for(const id of groups.reverse())await page.locator(id+' summary').click();
    await page.locator('#settings-panel').evaluate(node=>{node.scrollTop=0;});
    marks('16D Planet labels mixed 3D terrain and 16D environmental timing; Simplex cloud sparsity, FGN variation, and the Perlin prior view are distinguished');
    await page.locator('#planet-settings summary').click();assert.equal(await control(page,'sea').isVisible(),true);
    await page.locator('#planet-settings summary').click();
    await dim(page,6);await stable(page,6,38);
    const beforeSeed=await page.evaluate(()=>planetLab.settings.seed);
    await page.locator('#randomize-seed').click();await stable(page,6,38);
    assert.notEqual(await page.evaluate(()=>planetLab.settings.seed),beforeSeed);
    await page.locator('#reset').click();await stable(page,3,38);
    assert.equal(await page.evaluate(()=>planetLab.settings.dimension),3);
    assert.equal(await page.evaluate(()=>planetLab.preferences.raw),false);
    assert.equal(await page.evaluate(()=>planetLab.settings.seed),defaultSeed);
    marks('Seed randomization visibly regenerates the world and Reset restores the default 3D planet');

    await control(page,'seed').fill('18446744073709551615');await control(page,'seed').press('Tab');await stable(page,3,38);
    assert.equal(await page.evaluate(()=>planetLab.settings.seed),'18446744073709551615');
    const link=new URL(address);
    link.searchParams.set('world',Buffer.from(JSON.stringify({schemaVersion:1,dimension:3,seed:'18446744073709551615'})).toString('base64url'));
    link.searchParams.set('experiment',JSON.stringify({version:2,compare:false,selected:'fgn'}));
    const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    await mobile.goto(link.href);await stable(mobile,3);
    assert.equal(await mobile.locator('.algorithm-panel:visible').count(),3);
    assert.equal(await mobile.evaluate(()=>planetLab.settings.seed),'18446744073709551615');
    await mobile.goto(address);await stable(mobile,3,24);
    assert.equal(await mobile.locator('.algorithm-panel:visible').count(),3);
    assert.equal(await mobile.locator('#scene').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
    assert.ok(await mobile.locator('#settings-toggle').isVisible());
    assert.equal(await mobile.locator('#dimensions').isVisible(),false);
    assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
    assert.ok((await mobile.locator('#settings-toggle').boundingBox()).height>=44);
    await screenshot(mobile,'mobile-390x844');
    await mobile.locator('#settings-toggle').click();
    assert.ok(await mobile.locator('#dimensions').isVisible());
    assert.ok(await control(mobile,'model').isVisible());
    assert.ok(await control(mobile,'rank').isVisible());
    await screenshot(mobile,'settings-mobile-drawer');
    await mobile.keyboard.press('Escape');
    assert.equal(await mobile.locator('#dimensions').isVisible(),false);
    await mobile.close();
    marks('Shared links preserve exact unsigned seeds; mobile stacks all three algorithms without horizontal overflow');

    await page.locator('#bench-run').click();await page.locator('#csv').waitFor({state:'visible',timeout:165000});
    const measured=await page.evaluate(()=>window.planetLab.benchmark);
    for(const r of measured.filter(r=>r.repeats)){
      assert.equal(r.samples,r.points*r.repeats);assert.ok(Number.isFinite(r.checksum)&&r.maxError<=1e-12);
      if(r.elapsedMs===0)assert.equal(r.ns,null);else assert.ok(Math.abs(r.ns-r.elapsedMs*1e6/r.samples)<1e-8);
      if(r.timing==='Target reached')assert.ok(r.elapsedMs>=60);
      if(r.method==='perlin')assert.ok(r.samples*2**r.dimension<=2**23);
      if(r.method==='cache'){
        assert.ok(r.scalarRebases>=1&&r.scalarRebases===Math.floor(r.repeats/r.dimension));
        assert.equal(r.ordinarySamples,r.points*r.ordinaryRepeats);assert.ok(r.ordinaryElapsedMs>=60&&r.ordinaryNs>0&&Number.isFinite(r.ordinaryChecksum));
      }
    }
    assert.ok(measured.every(r=>r.seed==='18446744073709551615'&&r.fgnModel==='scalar'&&r.fgnRank===1));
    const slices=(mode,d)=>measured.filter(r=>r.mode===mode&&r.dimension===d&&r.ns!==null);
    for(const d of [2,3,4,6,8,10,12,16]){
      const rows=slices('evaluation',d);assert.deepEqual([...new Set(rows.map(r=>r.method))].sort(),['fgn','perlin','simplex']);
      assert.ok(rows.every(r=>r.points===64&&r.nonfinite===0));
    }
    assert.ok(slices('evaluation',16).some(r=>r.method==='simplex'&&r.status==='Degenerate field detected'));
    assert.ok(slices('update',512).some(r=>r.method==='cache'&&r.bytes>0&&r.maxError<1e-12));
    assert.ok(slices('update',512).every(r=>['fgn','cache'].includes(r.method)));
    assert.equal(await page.locator('#plots svg[role="img"]').count(),3);
    assert.ok((await page.locator('#plots h3').allTextContents()).some(t=>t.includes('How computation time grows')));
    assert.equal(await page.locator('.plots .plot').nth(1).locator('h3').innerText(),'How fast can one coordinate be updated?');
    assert.equal(await page.locator('.plots .plot').nth(1).locator('.chart-copy').innerText(),
      'Measures the cost of updating noise when only one input coordinate changes. Perlin and Simplex use fresh evaluations; FGN includes fresh and cached evaluations.');
    assert.ok(await page.locator('#log').isChecked());
    const expectedStyles=[
      ['perlin','#F4B860','','circle'],['simplex','#B49AF5','','circle'],['fgn','#38D9C5','','circle'],
      ['cache','#60A5FA','7 4','rect'],['cache-ordinary','#E879A9','1 4','polygon'],
    ];
    const actualStyles=await page.locator('.plots .plot').nth(1).locator('.series-key').evaluateAll(icons=>icons.map(icon=>{
      const line=icon.querySelector('line'),marker=icon.querySelector('circle,rect,polygon');
      return [icon.dataset.series,line.getAttribute('stroke'),line.getAttribute('stroke-dasharray')||'',marker.localName];
    }));
    assert.deepEqual(actualStyles,expectedStyles);
    const cacheTooltip=await page.locator('.plots .plot').nth(1).locator('svg[role="img"] polygon[tabindex="0"] title').first().textContent();
    assert.match(cacheTooltip,/FGN ordinary cache \| dotted line, diamond marker/);
    assert.ok((await page.locator('#plots h3').allTextContents()).some(t=>t.includes('Why Simplex becomes sparse')));
    const download=page.waitForEvent('download');await page.locator('#csv').click();await (await download).saveAs('benchmarks/v0.3-benchmark-confirmation.csv');
    await page.locator('#technical-details > summary').click();
    assert.ok(await page.locator('#technical-content').innerText().then(t=>t.includes('Raw output variance')&&
      t.includes('Samples with a contributing vertex')&&t.includes('Cooperative progress waits (excluded)')));
    await page.locator('#bench-details details summary').click();
    assert.ok(await page.locator('#bench-details table').isVisible());
    await page.locator('#technical-details').scrollIntoViewIfNeeded();
    await screenshot(page,'technical-details');
    for(const [index,name] of [[0,'benchmark-dimension-scaling'],[1,'benchmark-coordinate-update']]){
      const path=shotDir+'/'+name+'.png';await page.locator('.plots .plot').nth(index).screenshot({path});out.screenshots.push(path);
    }
    const benchmarkShot=shotDir+'/benchmark-section.png';
    await page.locator('.benchmark').screenshot({path:benchmarkShot});out.screenshots.push(benchmarkShot);
    await page.setViewportSize({width:390,height:844});
    const mobileBenchShot=shotDir+'/benchmark-mobile.png';await page.locator('#plots').screenshot({path:mobileBenchShot});out.screenshots.push(mobileBenchShot);
    await page.setViewportSize({width:1440,height:1000});
    out.benchmark={rows:measured.length,measured:measured.filter(r=>r.ns!==null).length,seed:'18446744073709551615'};
    marks('Three plain-language benchmark graphs, complete CSV, matching sample counts, cache accuracy through 512D and timing checks');

    await page.locator('#how-it-works summary').click();
    assert.ok(await page.locator('#how-it-works').innerText().then(t=>t.includes('not necessarily faster in 2D or 3D')));
    assert.deepEqual(errors,[]);
    assert.ok(site.responses.some(r=>r.mime==='application/wasm'&&r.path.startsWith('/fgn-planet-lab/')));
    out.firstReadyMs=firstReady;await page.close();out.browsers.chromium={version:browser.version(),rendered:true};
  }finally{await browser.close();}

  for(const [name,engine,options] of [['firefox',firefox,{firefoxUserPrefs:{'webgl.force-enabled':true}}],['webkit',webkit,{}]]){
    let b;
    try{
      b=await engine.launch(options);const p=await b.newPage({viewport:{width:1280,height:900}});
      await p.goto(address);await stable(p,3,38);
      const rendered=await p.evaluate(()=>Object.values(planetLab.cards).every(c=>Boolean(c.vp)));
      await p.locator('#representation label').filter({hasText:'Raw noise'}).click();await stable(p,3);
      out.browsers[name]={version:b.version(),rendered,raw:true};
    }catch(error){
      const missing=error.message.includes("Executable doesn't exist");
      out.browsers[name]={rendered:false,error:missing?'Playwright browser executable is missing.':error.message.split('\n')[0]};
    }
    finally{await b?.close();}
  }
}finally{
  await writeFile('benchmarks/v0.3-browser-results.json',JSON.stringify(out,null,2)+'\n');site.close();
}
console.log(out.checks.length+' v0.3 production journeys passed');
