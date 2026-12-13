import {chromium,firefox,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {serve} from '../tools/static-server.mjs';
const web=await serve();
const alternateOnly=process.argv.includes('--alternate-engines');
const results=alternateOnly?JSON.parse(await readFile('benchmarks/browser-results.json','utf8')):
  {urlBase:'/fgn-planet-lab/',browsers:{},notes:[]};
const hardware=process.env.CHROME_PATH;
const chromeOptions={...(hardware?{executablePath:hardware}:{}),args:['--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']};
let sceneChecks=results.sceneChecks||0;
const golden=JSON.parse(await readFile('reference/fixtures/golden_v2.json','utf8'));
const reference=JSON.parse(await readFile('reference/fixtures/planet-v1.json','utf8'));
const workerName=(await readdir('dist/assets')).find(name=>/^lab\.worker-.*\.js$/.test(name));
const workerURL=new URL('assets/'+workerName,web.url).href;
async function workerSmoke(page){
  const grid=await page.evaluate(({url,params})=>new Promise((resolve,reject)=>{
    const worker=new Worker(url,{type:'module'});
    const timeout=setTimeout(()=>finish(null,new Error('Worker smoke timed out')),15000);
    function finish(grid,error){
      clearTimeout(timeout);
      worker.terminate();
      if(error)reject(error);
      else resolve(grid);
    }
    worker.onerror=event=>finish(null,new Error(event.message));
    worker.onmessage=({data})=>{
      if(data.type==='result')finish(data.value.info.grid);
      if(data.type==='error'||data.type==='fatal')finish(null,new Error(data.error));
    };
    worker.postMessage({id:1,revision:1,kind:'planet',params,preview:true});
  }),{url:workerURL,params:reference.planets[0].params});
  assert.equal(grid,26);
}
const status=page=>page.locator('#status').textContent();
const state=page=>page.evaluate(()=>Array.from(window.planetLab.viewport.surface.geometry.attributes.position.array.slice(210,330)));
const stamp=(message)=>{sceneChecks++;console.log('PASS',message);};
const tab=(page,name)=>page.getByRole('tab',{name,exact:true}).click();
const wanted=new URL(web.url);wanted.searchParams.set('verify','1');
let mainFailure;
try{
  for(const [name,engine,options] of [
    ['chromium',chromium,chromeOptions],['firefox',firefox,{firefoxUserPrefs:{'webgl.force-enabled':true}}],
    ['webkit',webkit,{}]
  ]){
    if(alternateOnly&&name==='chromium')continue;
    let browser;
    try{browser=await engine.launch(options);}
    catch(e){
      if(name==='chromium')throw e;
      results.browsers[name]={available:false,reason:e.message.split('\n')[0]};continue;
    }
    const page=await browser.newPage({viewport:{width:1440,height:910},acceptDownloads:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',e=>{if(e.type()==='error'&&e.text().includes('Shader Error'))errors.push(e.text());});
    try{
      const from=web.responses.length;
      await page.goto(wanted.href);
      try{await page.waitForFunction(()=>window.planetLab?.firstPaint,null,{timeout:16000});}
      catch(e){
        const reason=await status(page);
        if(name==='chromium'||!reason?.includes('WebGL'))throw Error(name+' startup: '+reason+' '+errors.join('; '));
        results.browsers[name]={available:true,version:browser.version(),rendered:false,reason};
        await workerSmoke(page);
        results.browsers[name].smoke='WASM worker sample passed independently of WebGL';
        continue;
      }
      await page.waitForFunction(()=>window.planetLab?.stats?.grid===80,null,{timeout:25000});
      const init=await page.evaluate(()=>({firstPaint:window.planetLab.firstPaint,device:window.planetLab.viewport.device,
        info:window.planetLab.stats,compression:performance.getEntriesByType('resource').map(e=>[e.name,e.encodedBodySize])}));
      results.browsers[name]={available:true,version:browser.version(),rendered:true,...init,
        assetBytes:web.responses.slice(from).reduce((a,r)=>a+r.bytes,0)};
      if(name!=='chromium'){
        await tab(page,'Climate');
        const temp=page.getByRole('spinbutton',{name:'Temperature numeric value'});
        const initialTemperature=await page.evaluate(()=>window.planetLab.viewport.shared.sampleData.array[301]);
        await temp.fill('0.79');await temp.press('Tab');
        await page.waitForFunction(previous=>window.planetLab.settings.temperature===.79&&
          window.planetLab.stats?.grid===80&&
          Math.abs(window.planetLab.viewport.shared.sampleData.array[301]-previous)>.01,initialTemperature);
        await page.locator('#render-mode').selectOption('4');
        assert.equal(await page.locator('.swatch').count(),9);
        assert.deepEqual(errors,[]);
        results.browsers[name].smoke='Climate update and biome diagnostic passed';
        continue;
      }
      stamp('Production initialization under GitHub Pages subpath');
      await mkdir('screenshots',{recursive:true});
      await page.screenshot({path:'screenshots/desktop-interface.png'});
      const verification=await page.evaluate(({golden,reference})=>window.planetLab.verify({golden,reference}),{golden,reference});
      results.verification=verification;stamp('WASM historical golden vectors and R field, coordinate and mesh parity');
      const viewport=page.locator('#planet-viewport canvas');
      const box=await viewport.boundingBox();
      const camera=await page.evaluate(()=>window.planetLab.viewport.camera.position.toArray());
      await page.mouse.move(box.x+box.width*.50,box.y+box.height*.52);
      await page.mouse.down();await page.mouse.move(box.x+box.width*.56,box.y+box.height*.49,{steps:10});await page.mouse.up();
      await page.waitForFunction(old=>window.planetLab.viewport.camera.position.toArray().some((x,i)=>Math.abs(x-old[i])>.08),camera);
      const distance=await page.evaluate(()=>window.planetLab.viewport.camera.position.length());
      await page.mouse.wheel(0,-620);
      await page.waitForFunction(old=>window.planetLab.viewport.camera.position.length()<old-.1,distance);
      await page.getByRole('button',{name:'Reset camera'}).click();
      stamp('Orbit, zoom and reset camera');
      const terrain=await state(page);
      await tab(page,'Climate');
      const temp=page.getByRole('spinbutton',{name:'Temperature numeric value'});
      await temp.fill('.82');await temp.press('Tab');
      await page.waitForFunction(()=>window.planetLab.settings.temperature===.82&&window.planetLab.stats?.grid===26);
      await page.waitForFunction(()=>window.planetLab.stats?.grid===80);
      assert.deepEqual(await state(page),terrain);stamp('Temperature changes retain geographic vertices');
      await tab(page,'Planet');await page.locator('#preset').selectOption('Pelagia');
      await page.waitForFunction(()=>window.planetLab.stats?.sea===.32&&window.planetLab.stats?.grid===80);
      await page.locator('#render-mode').selectOption('4');
      assert.equal(await page.locator('.swatch').count(),9);
      await page.locator('#render-mode').selectOption('0');stamp('Reference preset and diagnostic modes');
      await tab(page,'FGN');await page.locator('#seed').fill('bad');await page.locator('#seed').press('Tab');
      await page.waitForFunction(()=>document.querySelector('#status-led').dataset.state==='error');
      await page.locator('#model').selectOption('octonion');
      await page.locator('#seed').fill('18446744073709551615');await page.locator('#seed').press('Tab');
      await page.locator('#dimension').selectOption('16');
      await page.waitForFunction(()=>window.planetLab.stats?.model==='octonion'&&window.planetLab.stats?.dimension===16&&window.planetLab.stats?.grid===80);
      assert.equal(await page.locator('#rank').inputValue(),'1');stamp('Stale request recovery, exact largest u64 and Octonion limit');
      await tab(page,'Learn');await page.locator('.lesson-result canvas').waitFor();
      assert.ok(await page.locator('.lesson-result dt').count()>=7);
      await page.locator('#panel select').selectOption('4');
      await page.waitForFunction(()=>document.querySelector('.lesson-result dt:nth-child(7)')?.textContent==='Time');
      assert.equal(await page.getByRole('slider',{name:'Humidity',exact:true}).count(),0);
      assert.equal(await page.getByRole('slider',{name:'Time',exact:true}).count(),1);
      await page.locator('#panel select').selectOption('3');
      await page.waitForFunction(()=>document.querySelectorAll('.lesson-result dl:first-of-type dt').length===3);
      assert.equal(await page.getByRole('slider',{name:'Time',exact:true}).count(),0);
      stamp('Native educational slice and actual observation vector');
      await tab(page,'Animation');await page.locator('#clip').selectOption('freeze');
      await page.locator('#timeline').evaluate(e=>{e.value='.5';e.dispatchEvent(new Event('input',{bubbles:true}));});
      await page.waitForFunction(()=>window.planetLab.settings.temperature<.08&&window.planetLab.stats?.dimension===17);
      await page.getByRole('button',{name:'Add current climate at playhead'}).click();
      await page.getByRole('button',{name:'Play',exact:true}).click();
      await page.getByRole('button',{name:'Pause',exact:true}).click();
      stamp('Timeline, keyframe, playback and circular coordinate');
      await page.context().grantPermissions(['clipboard-read','clipboard-write']);
      await page.getByRole('button',{name:'Share',exact:true}).click();
      const link=await page.evaluate(()=>navigator.clipboard.readText());
      assert.ok(link.includes('world='));
      const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
      await mobile.goto(link);
      await mobile.waitForFunction(()=>window.planetLab?.stats?.dimension===17,null,{timeout:25000});
      assert.equal(await mobile.evaluate(()=>window.planetLab.settings.seed),'18446744073709551615');
      await mobile.getByRole('button',{name:'Settings',exact:true}).tap();
      assert.equal(await mobile.getByRole('button',{name:'Settings',exact:true}).getAttribute('aria-expanded'),'false');
      await mobile.locator('#planet-viewport canvas').tap();
      await mobile.waitForFunction(()=>window.planetLab.viewport.camera.fov>40);
      await mobile.goto(web.url);
      await mobile.waitForFunction(()=>window.planetLab?.stats?.grid===40,null,{timeout:25000});
      await mkdir('screenshots',{recursive:true});await mobile.screenshot({path:'screenshots/mobile-interface.png'});
      await mobile.close();stamp('Exact shareable configuration and mobile touch viewport');
      await tab(page,'Planet');await page.locator('#preset').selectOption('Terra');
      await page.waitForFunction(()=>window.planetLab.stats?.model==='scalar'&&window.planetLab.stats?.grid===80&&window.planetLab.stats?.dimension===10);
      await tab(page,'Export');
      const png=page.waitForEvent('download');await page.getByRole('button',{name:'Download PNG'}).click();
      const image=await readFile(await (await png).path());
      assert.equal(image.readUInt32BE(16),1920);assert.equal(image.readUInt32BE(20),1080);
      const mesh=page.waitForEvent('download');await page.locator('#panel select').nth(1).selectOption('mesh');
      await page.getByRole('button',{name:'Generate export'}).click();
      assert.match(await readFile(await (await mesh).path(),'utf8'),/^f \d+ \d+ \d+/m);
      const map=page.waitForEvent('download');
      await page.locator('#panel select').nth(1).selectOption('elevation');
      await page.locator('#panel select').nth(2).selectOption('512');
      await page.getByRole('button',{name:'Generate export'}).click();
      const bmp=await readFile(await (await map).path());
      assert.equal(bmp.readUInt32BE(16),512);assert.equal(bmp.readUInt32BE(20),256);
      stamp('Browser PNG, equirectangular map and OBJ downloads');
      const recording=page.waitForEvent('download',{timeout:15000});
      await page.getByRole('button',{name:'Record 5 seconds'}).click();
      const video=await recording;
      assert.match(video.suggestedFilename(),/\.(webm|mp4)$/);
      assert.ok((await readFile(await video.path())).length>1000);
      stamp('Client-side MediaRecorder clip download');
      await tab(page,'Performance');await page.getByRole('button',{name:'Run cache benchmark'}).click();
      await page.locator('.plot canvas').waitFor({timeout:30000});
      const b=await page.evaluate(()=>window.planetLab.lastBenchmark);
      assert.deepEqual([...new Set(b.data.map(r=>r.dimension))],[3,6,8,12,16,32,64,128,512]);
      assert.ok(Math.max(...b.data.map(r=>r.max_abs_error))<1e-12);
      const dl=page.waitForEvent('download');await page.getByRole('link',{name:'Raw timing CSV'}).click();
      await (await dl).saveAs('benchmarks/cache-trials.csv');
      const il=page.waitForEvent('download');await page.getByRole('link',{name:'Initialization CSV'}).click();
      await (await il).saveAs('benchmarks/cache-init.csv');
      results.benchmark={workerMs:b.workerMs,wasmMiB:b.wasmMiB,roundtrip:b.roundtrip,
        rows:b.data.length,retainedBytes512:b.initialization.at(-1).retained_bytes};
      stamp('512D cache benchmark, measurements and CSV exports');
      await page.getByRole('button',{name:'Orbit',exact:true}).click();
      const fps=[];
      for(let i=0;i<4;i++){await page.waitForTimeout(1100);fps.push(await page.evaluate(()=>window.planetLab.viewport.fps));}
      results.browsers.chromium.fps=fps;
      results.browsers.chromium.final=await page.evaluate(()=>window.planetLab.stats);
      assert.deepEqual(errors,[]);
      stamp('No shader compilation errors or uncaught exceptions');
    }catch(e){
      results.browsers[name]={...results.browsers[name],error:e.message};
      if(name==='chromium'){mainFailure=e;break;}
    }finally{await browser.close();}
  }
}finally{
  results.sceneChecks=sceneChecks;
  await mkdir('benchmarks',{recursive:true});
  await writeFile('benchmarks/browser-results.json',JSON.stringify(results,null,2));
  web.close();
}
if(mainFailure)throw mainFailure;
console.log(sceneChecks+' production checks passed');
