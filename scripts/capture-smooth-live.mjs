import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
const output=path.resolve('artifacts/smooth-live');await mkdir(output,{recursive:true});
// A new ephemeral browser profile, synthetic matches and an origin allowlist isolate live verification.
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000},storageState:{cookies:[],origins:[]}});
await context.route('**/*',route=>{const u=new URL(route.request().url());return u.origin==='http://127.0.0.1:5173'||u.protocol==='data:'?route.continue():route.abort();});
const page=await context.newPage(),errors=[],results=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
async function start(stage,four=false,attempt=0){
 console.log(JSON.stringify({starting:stage,attempt}));
 await page.goto('http://127.0.0.1:5173/');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="trash"]').click();await page.locator('[data-player="1"][data-character="trash"]').click();
 if(four)for(const id of [2,3]){await page.locator('[data-slot="'+id+'"][data-field="role"]').selectOption('human');await page.locator('[data-player="'+id+'"][data-character="trash"]').click();}
 await page.locator('[data-action="map"]').click();await page.locator('[data-stage="'+stage+'"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();try{await page.waitForFunction(()=>window.__ARENA__?.engine?.timeMs>700);}catch(error){if(attempt<2&&await page.evaluate(()=>window.__ARENA__?.route==='home')){console.log(JSON.stringify({retry:'source hot reload returned to menu',stage}));return start(stage,four,attempt+1);}console.log(JSON.stringify({stage,errors,url:page.url(),state:await page.evaluate(()=>({text:document.body.innerText,route:window.__ARENA__?.route,snapshot:window.__ARENA__?.snapshot(),performance:window.__ARENA__?.performance(),assets:window.__ARENA__?.assets()}))}));await page.screenshot({path:path.join(output,'startup-failure.png'),fullPage:true});throw error;}
}
async function options(){await page.locator('[data-action="pause"]').click();await page.locator('[data-action="options"]').click();}
async function resume(){await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="resume"]').click();}
try{
 for(const stage of ['rooftop','mogadishu','b52','space']){
  await start(stage);assert.equal(await page.locator('canvas').getAttribute('width'),'900');
  const latencies=[];
  for(const code of ['KeyD','KeyA','KeyD']){
   await page.evaluate(code=>{const api=window.__ARENA__,x=api.performance().presented[0].x;window.__INPUT_MEASURE__={x,start:0,result:null};const m=window.__INPUT_MEASURE__;window.addEventListener('keydown',event=>{if(event.code===code)m.start=performance.now();},{once:true});const check=()=>{const pos=api.performance().presented[0].x;if(m.start&&Math.abs(pos-m.x)>.2)m.result=performance.now()-m.start;else requestAnimationFrame(check);};requestAnimationFrame(check);},code);
   await page.keyboard.down(code);await page.waitForFunction(()=>window.__INPUT_MEASURE__.result!==null);latencies.push(await page.evaluate(()=>window.__INPUT_MEASURE__.result));await page.keyboard.up(code);await page.waitForTimeout(60);
  }
  await page.keyboard.press('KeyW');await page.waitForTimeout(300);await page.keyboard.press('KeyK');await page.waitForTimeout(150);
  await page.screenshot({path:path.join(output,stage+'-desktop.png'),fullPage:true});results.push({stage,latencies,diagnostics:await page.evaluate(()=>window.__ARENA__.performance())});
 }
 await options();await page.screenshot({path:path.join(output,'settings-desktop.png'),fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(output,'settings-mobile.png'),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);await page.locator('#render-quality').selectOption('performance');await resume();assert.equal(await page.locator('canvas').getAttribute('width'),'600');await page.screenshot({path:path.join(output,'battle-mobile.png'),fullPage:true});await page.setViewportSize({width:1440,height:1000});
 await start('b52',true);const cdp=await context.newCDPSession(page);
 for(const rate of [1,4])for(const quality of ['sharp','balanced','performance']){
  await options();await page.locator('#render-quality').selectOption(quality);await resume();await cdp.send('Emulation.setCPUThrottlingRate',{rate});await page.waitForTimeout(400);
  const measure=await page.evaluate(async()=>{
   const api=window.__ARENA__,e=api.engine,gaps=[],costs=[],start=performance.now();let previous=start;const initial=api.performance();
   const trigger=()=>{for(const f of e.fighters)Object.assign(f,{x:300+f.id*140,y:-50,vx:0,vy:0,grounded:false,platformId:null,state:'attack',action:'upSpecial',actionMs:0,actionFrame:1,fired:false,actionHit:[],invulnerableMs:10000,spawnMs:0,hitstopMs:0,stunMs:0});};trigger();const timer=setInterval(trigger,800);
   while(performance.now()-start<2200){const t=await new Promise(requestAnimationFrame);gaps.push(t-previous);previous=t;costs.push(api.performance().paintP95);}
   clearInterval(timer);gaps.sort((a,b)=>a-b);return {elapsed:performance.now()-start,p95:gaps[Math.floor(gaps.length*.95)],max:Math.max(...gaps),frames:api.performance().paintedFrames-initial.paintedFrames,diagnostics:api.performance(),assets:api.assets()};
  });results.push({rate,quality,...measure});await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
 }
 await options();await page.locator('#render-quality').selectOption('balanced');await resume();await page.screenshot({path:path.join(output,'four-player-b52.png'),fullPage:true});assert.deepEqual(errors,[]);
 await writeFile(path.join(output,'results.json'),JSON.stringify({url:'http://127.0.0.1:5173/',viewports:['1440x1000','390x844'],errors,results},null,2));console.log(JSON.stringify({output,errors,measurements:results.map(r=>({stage:r.stage,latencies:r.latencies,rate:r.rate,quality:r.quality,p95:r.p95,paintP95:r.diagnostics?.paintP95,paintMax:r.diagnostics?.paintMax}))}));
}finally{await context.close();await browser.close();}
