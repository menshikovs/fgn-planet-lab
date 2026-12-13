import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {serve} from '../tools/static-server.mjs';

const site=await serve();
const address=site.url+'?verify=1';
const dir='screenshots/v0.2.1';
const out={base:'/fgn-planet-lab/',browsers:{},checks:[]};
await mkdir(dir,{recursive:true});
const golden=JSON.parse(await readFile('reference/fixtures/golden_v2.json','utf8'));
const reference=JSON.parse(await readFile('reference/fixtures/planet-v1.json','utf8'));
const chrome=process.env.CHROME_PATH;
const chromeOptions={...(chrome?{executablePath:chrome}:{}),args:['--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']};
const marks=name=>{out.checks.push(name);console.log('PASS',name);};
const a=['perlin','simplex','fgn'];
const screenshot=(page,name,fullPage=false)=>page.screenshot({path:dir+'/'+name+'.png',fullPage});
const stable=(page,d,grid)=>page.waitForFunction(({d,grid})=>{
  const lab=window.planetLab;
  const visible=Object.values(lab?.cards??{}).filter(c=>!c.card.hidden);
  return visible.length&&visible.every(c=>c.result?.dimension===d&&(!grid||c.result?.frame?.info.grid===grid))&&
    document.querySelector('#scene').getAttribute('aria-busy')==='false';
},{d,grid},{timeout:42000});
const dim=async(page,d)=>{await page.locator('#dimensions label').filter({hasText:new RegExp('^'+d+'D$')}).click();};
const control=(page,id)=>page.locator('#field-'+id);

async function primary(browser){
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error'&&e.text().includes('Shader Error'))errors.push(e.text());});
  await page.goto(address);
  await stable(page,3,38);
  const benchmarkLink=page.getByRole('link',{name:'Benchmarks',exact:true});
  assert.ok((await benchmarkLink.boundingBox()).y<480);
  assert.ok((await page.locator('#dimensions').boundingBox()).y<420);
  assert.equal(await benchmarkLink.getAttribute('href'),'#benchmarks');
  assert.deepEqual(await page.locator('#scene h3').allTextContents(),['PerlinCubic gradient','SimplexClassical skew simplex','FGNFactorized gradient']);
  const initial=await page.evaluate(()=>{
    const x=window.planetLab;return {rank:x.settings.rank,topology:Object.values(x.cards).map(c=>{
      const g=c.vp.surface.geometry;return [g.index.count,Array.from(g.index.array.slice(30,90))];
    }),renderer:x.cards.fgn.vp.device,stats:Object.values(x.cards).map(c=>c.result.noiseMs)};
  });
  assert.equal(initial.rank,1);assert.deepEqual(initial.topology[0],initial.topology[1]);assert.deepEqual(initial.topology[1],initial.topology[2]);
  assert.ok(initial.stats.every(m=>m>0));
  out.device=initial.renderer;
  await screenshot(page,'default-comparison');await screenshot(page,'comparison-3d');
  marks('Default three genuine WASM algorithms share a 3D mesh, scene and topology');
  const results=await page.evaluate(({golden,reference})=>window.planetLab.verify({golden,reference}),{golden,reference});
  assert.equal(results.values,820);assert.equal(results.cacheSequences,12);
  for(const key of ['maximumValueError','maximumGradientError','maximumCacheError','maximumRParityError'])assert.ok(results[key]<1e-12);
  out.verification=results;marks('Original golden values, analytical gradients, caches and R-reference fixtures');

  const box=await page.locator('[data-algorithm=perlin] .viewport canvas').boundingBox();
  const camera=await page.evaluate(()=>window.planetLab.orientation.position);
  await page.mouse.move(box.x+box.width*.50,box.y+box.height*.52);
  await page.mouse.down();await page.mouse.move(box.x+box.width*.60,box.y+box.height*.45,{steps:10});await page.mouse.up();
  await page.mouse.wheel(0,-270);
  await page.waitForFunction(old=>window.planetLab.orientation.position.some((x,i)=>Math.abs(x-old[i])>.08),camera);
  assert.ok(await page.evaluate(()=>Object.values(window.planetLab.cards).every(c=>
    c.vp.camera.position.distanceTo(window.planetLab.cards.fgn.vp.camera.position)<1e-12)));
  const changed=await page.evaluate(()=>window.planetLab.orientation.position);
  await page.locator('#view label').filter({hasText:'Single view'}).click();
  await stable(page,3,38);
  await page.locator('#algorithm label').filter({hasText:'Simplex'}).click();
  await stable(page,3,38);
  assert.deepEqual(await page.evaluate(()=>window.planetLab.orientation.position),changed);
  assert.equal(await page.locator('.card:visible').count(),1);
  await page.locator('#reset-camera').click();
  await screenshot(page,'single-planet');
  marks('Camera rotation and zoom synchronize and survive single-view algorithm switching');

  await page.locator('#view label').filter({hasText:'Comparison'}).click();
  await dim(page,5);await stable(page,5);
  assert.equal(await control(page,'humidity').isDisabled(),true);
  assert.equal(await control(page,'temperature').isEnabled(),true);
  await dim(page,6);await stable(page,6,38);
  assert.equal(await control(page,'humidity').isEnabled(),true);
  const six=await page.evaluate(()=>Object.values(window.planetLab.cards).map(c=>Array.from(c.vp.surface.geometry.attributes.position.array.slice(0,200))));
  await control(page,'humidity').evaluate(el=>{el.value='.91';el.dispatchEvent(new Event('input',{bubbles:true}));});
  await stable(page,6,38);
  assert.deepEqual(await page.evaluate(()=>Object.values(window.planetLab.cards).map(c=>Array.from(c.vp.surface.geometry.attributes.position.array.slice(0,200)))),six);
  await screenshot(page,'comparison-6d');
  marks('5D and 6D enable the correct coordinates and humidity retains geography in all three worlds');

  await dim(page,8);await stable(page,8,28);
  assert.ok((await page.locator('#vector').textContent()).includes('p2'));
  assert.ok(await control(page,'geology').isEnabled());
  await screenshot(page,'comparison-8d');
  await page.locator('#view label').filter({hasText:'Single view'}).click();await stable(page,8,28);
  await page.locator('#algorithm label').filter({hasText:'FGN'}).click();await stable(page,8,28);
  await page.locator('#algorithm label').filter({hasText:'Perlin'}).click();await stable(page,8,28);
  await page.locator('#view label').filter({hasText:'Comparison'}).click();await stable(page,8,28);
  marks('8D uses a shared reduced-resolution mesh across single and comparison modes');
  await dim(page,16);
  await page.waitForFunction(()=>window.planetLab.cards.perlin.result?.status==='Computational limit reached'&&
    window.planetLab.cards.fgn.result?.dimension===16&&document.querySelector('#scene').getAttribute('aria-busy')==='false',null,{timeout:42000});
  assert.ok(await page.locator('[data-algorithm=perlin] .card-message').isVisible());
  assert.equal(await page.locator('[data-algorithm=simplex] .chip').textContent(),'Degenerate field detected');
  await screenshot(page,'workload-limit');
  marks('High-dimensional work is bounded and sparse Simplex is visibly flagged');

  await dim(page,12);await dim(page,4);await dim(page,6);
  await page.locator('#representation label').filter({hasText:'Raw noise'}).click();
  await stable(page,6);
  const raw=await page.evaluate(()=>Object.values(window.planetLab.cards).map(c=>[c.canvas.width,c.canvas.height,c.result.diagnostic.nonfinite]));
  assert.deepEqual(raw,[raw[0],raw[0],raw[0]]);
  assert.ok(raw[0][0]>20);assert.equal(raw[0][2],0);
  await screenshot(page,'raw-noise');
  const normalizations=await page.evaluate(()=>Object.fromEntries(Object.entries(planetLab.cards).map(([a,c])=>
    [a,{gain:c.result.normalizations[6],pixels:[...new Float32Array(c.result.pixels).slice(0,256)]}])));
  await page.getByText('Advanced comparison settings',{exact:true}).click();
  await control(page,'normalize').uncheck();
  await stable(page,6);
  assert.ok(await page.evaluate(reference=>Object.entries(planetLab.cards).every(([a,c])=>{
    const report=c.result,later=new Float32Array(report.pixels);
    return report.normalizations[6]===1&&report.normalizedVariance===report.sliceStats.variance&&reference[a].gain>0&&
      reference[a].pixels.every((v,i)=>Math.abs(v-later[i]*reference[a].gain)<2e-7);
  }),normalizations));
  await control(page,'normalize').check();
  await stable(page,6);
  marks('Rapid requests cancel, raw slices share sample counts, and amplitude normalization matches on/off values');

  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  await control(page,'seed').fill('18446744073709551615');await control(page,'seed').press('Tab');
  await stable(page,6);
  await page.locator('#share').click();
  const link=await page.evaluate(()=>navigator.clipboard.readText());
  assert.match(link,/world=/);
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  await mobile.goto(link+'&verify=1');
  await stable(mobile,6);
  assert.equal(await mobile.locator('.card:visible').count(),1);
  assert.equal(await mobile.evaluate(()=>window.planetLab.settings.seed),'18446744073709551615');
  await mobile.goto(address);
  await stable(mobile,3,24);
  await mobile.locator('#algorithm label').filter({hasText:'Perlin'}).tap();
  await stable(mobile,3,24);
  assert.equal(await mobile.locator('.card:visible').getAttribute('data-algorithm'),'perlin');
  await mobile.locator('.card:visible .viewport canvas').tap();
  await screenshot(mobile,'mobile');
  await mobile.close();
  marks('Share settings retain exact u64 seeds; mobile defaults to one tap-switchable viewport');

  await page.locator('#bench-run').click();
  await page.locator('#csv').waitFor({state:'visible',timeout:165000});
  const measured=await page.evaluate(()=>window.planetLab.benchmark);
  for(const r of measured.filter(r=>r.repeats)){
    assert.equal(r.samples,r.points*r.repeats);
    assert.ok(Number.isFinite(r.checksum)&&r.maxError<=1e-12);
    if(r.elapsedMs===0)assert.equal(r.ns,null);
    else assert.ok(Math.abs(r.ns-r.elapsedMs*1e6/r.samples)<1e-8);
    if(r.timing==='Target reached')assert.ok(r.elapsedMs>=60);
    if(r.method==='perlin')assert.ok(r.samples*2**r.dimension<=2**23);
    if(r.method==='cache'){
      assert.ok(r.scalarRebases>=1&&r.scalarRebases===Math.floor(r.repeats/r.dimension));
      assert.equal(r.ordinarySamples,r.points*r.ordinaryRepeats);
      assert.ok(r.ordinaryElapsedMs>=60&&r.ordinaryNs>0&&Number.isFinite(r.ordinaryChecksum));
    }
  }
  assert.ok(measured.every(r=>r.seed==='18446744073709551615'&&r.fgnModel==='scalar'&&r.fgnRank===1));
  const slices=(mode,d)=>measured.filter(r=>r.mode===mode&&r.dimension===d&&r.ns!==null);
  for(const d of [2,3,4,6,8,10,12,16]){
    const rows=slices('evaluation',d);
    assert.deepEqual([...new Set(rows.map(r=>r.method))].sort(),[...a].sort());
    assert.ok(rows.every(r=>r.points===64&&r.nonfinite===0));
  }
  assert.ok(slices('evaluation',16).some(r=>r.method==='simplex'&&r.status==='Degenerate field detected'));
  assert.ok(slices('update',512).some(r=>r.method==='cache'&&r.bytes>0&&r.maxError<1e-12));
  assert.ok(slices('update',512).every(r=>['fgn','cache'].includes(r.method)));
  assert.equal(await page.locator('#plots svg').count(),2);
  const download=page.waitForEvent('download');await page.locator('#csv').click();
  await (await download).saveAs('benchmarks/v0.2.1-comparison.csv');
  out.benchmark={rows:measured.length,measured:measured.filter(r=>r.ns!==null).length,seed:'18446744073709551615'};
  await page.locator('#log').uncheck();await page.locator('#log').check();
  await page.locator('#benchmark-title').scrollIntoViewIfNeeded();
  await page.locator('.benchmark').screenshot({path:dir+'/benchmark-graphs.png'});
  marks('Both live benchmark graphs, comparable precision and samples, cache agreement through 512D and raw CSV');

  assert.deepEqual(errors,[]);
  assert.ok(site.responses.some(r=>r.mime==='application/wasm'&&r.path.startsWith('/fgn-planet-lab/')));
  await page.close();
  return {version:browser.version(),rendered:true};
}

try{
  const c=await chromium.launch(chromeOptions);
  try{out.browsers.chromium=await primary(c);}finally{await c.close();}
  for(const [name,engine,options] of [['firefox',firefox,{firefoxUserPrefs:{'webgl.force-enabled':true}}],['webkit',webkit,{}]]){
    let b;
    try{
      b=await engine.launch(options);
      const p=await b.newPage({viewport:{width:1280,height:900}});
      await p.goto(address);await stable(p,3,38);
      const rendered=await p.evaluate(()=>Object.values(planetLab.cards).every(c=>Boolean(c.vp)));
      await p.locator('#representation label').filter({hasText:'Raw noise'}).click();await stable(p,3);
      out.browsers[name]={version:b.version(),rendered,raw:true};
    }catch(error){out.browsers[name]={rendered:false,error:error.message.split('\n')[0]};}
    finally{await b?.close();}
  }
}finally{
  await writeFile('benchmarks/v0.2.1-browser-results.json',JSON.stringify(out,null,2)+'\n');
  site.close();
}
console.log(out.checks.length+' production comparison checks passed');
