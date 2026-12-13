import {chromium} from 'playwright';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {serve} from './static-server.mjs';
import {join} from 'node:path';

const scene=await serve();
const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),
  args:['--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1440,height:910}});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',e=>{if(e.type()==='error'&&e.text().includes('Shader Error'))errors.push(e.text());});
const stats=[];
const mode=process.argv[2]||'all';
try{
  await page.goto(scene.url+'?verify=1');
  await page.waitForFunction(()=>window.planetLab?.stats?.grid===80,null,{timeout:25000});
  await mkdir('screenshots',{recursive:true});await mkdir('recordings',{recursive:true});
  await page.screenshot({path:'screenshots/desktop-interface.png'});
  const device=await page.evaluate(()=>window.planetLab.viewport.device);
  console.log(device);
  const manifest=JSON.parse(await readFile('reference/fixtures/visual-cases.json','utf8'));
  async function capture(row,file,variant){
    const t=performance.now();
    const [image,info,renderMs]=await page.evaluate(async({row,variant})=>{
      const lab=window.planetLab, viewport=lab.viewport;
      const frame=variant?lab.animateFrame(row.params,variant.name,variant.phase):{params:row.params,rotation:0};
      const {packet,info}=await lab.sample(frame.params,row.n);
      viewport.recording=true;
      viewport.configure(frame.params);viewport.resetCamera();viewport.world.rotation.y=frame.rotation;
      viewport.clock=variant?.time??.16;
      viewport.setFrame(packet,info);viewport.render(viewport.clock);
      const img=viewport.capture(row.w,row.h);
      viewport.recording=true;
      return [img,info,viewport.meshMs];
    },{row,variant});
    if(errors.length)throw Error(errors.join('; '));
    await writeFile(file,Buffer.from(image.split(',')[1],'base64'));
    stats.push({file,device,vertices:info.vertices,samplingMs:info.ms,meshMs:renderMs,captureMs:performance.now()-t});
  }
  if(mode==='stills'||mode==='all'){
    for(const row of manifest){
      console.log('Still',row.name);
      await capture(row,join('screenshots',row.name+'.png'));
    }
  }
  if(mode==='clips'||mode==='all'){
    const base=manifest[0];
    for(const [name,clip] of [['rotation','terra-orbit'],['seasons','seasonal-cycle'],
      ['freeze','temperate-to-frozen'],['air','atmospheric-evolution']]){
      console.log('Clip',clip);
      const work=join('.tooling','frames',clip);await mkdir(work,{recursive:true});
      const row={...base,n:40,w:960,h:540};
      for(let j=0;j<48;j++){
        const phase=j/48;
        await capture(row,join(work,String(j).padStart(3,'0')+'.png'),{name,phase,time:.55*Math.sin(2*Math.PI*phase)+.1});
      }
      const encoding=spawnSync(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-loglevel','error','-y',
        '-framerate','12','-i',join(work,'%03d.png'),'-c:v','libvpx-vp9','-b:v','0','-crf','32',
        '-pix_fmt','yuv420p',join('recordings',clip+'.webm')],{stdio:'inherit'});
      if(encoding.error||encoding.status!==0)throw Error('FFmpeg encoding failed: '+(encoding.error||encoding.status));
    }
  }
}finally{
  await writeFile('benchmarks/capture-'+mode+'.json',JSON.stringify(stats,null,2));
  await browser.close();scene.close();
}
