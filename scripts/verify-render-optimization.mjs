import {chromium} from '@playwright/test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const phase=process.argv[2]??'after',target='http://127.0.0.1:5173';
const dir='.verification/render-'+phase;fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const results=[];
try {
 for(const cfg of [{stage:'rooftop',width:1440,height:1000},{stage:'b52',width:1440,height:1000},{stage:'space',width:2560,height:1440},{stage:'mogadishu',width:390,height:844,touch:true}]){
  const context=await browser.newContext({viewport:{width:cfg.width,height:cfg.height},hasTouch:!!cfg.touch,isMobile:!!cfg.touch,deviceScaleFactor:cfg.touch?3:1,serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.pathname.startsWith('/api/'))return route.fulfill({status:200,contentType:'application/json',body:'{"entries":[]}'});if(url.origin!==target)return route.abort();return route.continue();});
  await page.routeWebSocket('**/*',socket=>{if(new URL(socket.url()).pathname.startsWith('/api/'))return socket.close();const server=socket.connectToServer();server.onMessage(message=>{try{if(['update','full-reload'].includes(JSON.parse(String(message)).type))return;}catch{}socket.send(message);});});
  await page.goto(target);await page.locator('[data-action="versus"]').click();
  await page.locator('[data-player="0"][data-character="strawberry"]').click();await page.locator('[data-player="1"][data-character="peach"]').click();
  await page.locator('[data-skin="blue"][data-player="1"]').click();await page.locator('[data-action="map"]').click();
  await page.locator('[data-stage="'+cfg.stage+'"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
  await page.waitForFunction(()=>window.__ARENA__?.engine?.timeMs>3400&&window.__ARENA__.assets().pending===0,{},{timeout:60000});
  if(cfg.width===2560)await page.locator('[data-action="fullscreen"]').click();
  await page.evaluate(()=>{const e=window.__ARENA__.engine;e.config.ai=e.fighters.map(()=>false);});
  const metrics=await page.evaluate(async()=>{const a=window.__ARENA__,samples=[],start=performance.now(),initial=a.performance().paintedFrames;let before=start;while(performance.now()-start<1600){const now=await new Promise(requestAnimationFrame);samples.push(now-before);before=now;}samples.sort((a,b)=>a-b);return {elapsed:performance.now()-start,frames:a.performance().paintedFrames-initial,rafP95:samples[Math.floor(samples.length*.95)],paint:a.performance(),assets:a.assets(),scenes:a.sceneAssets?.()};});
  await page.locator('[data-action="pause"]').click();await page.locator('[data-action="options"]').click();
  if(phase!=='before'){await page.locator('#frame-limit').selectOption('60');await page.locator('#render-quality').selectOption('performance');await page.locator('#render-quality').selectOption('balanced');}
  await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="resume"]').click();
  await page.screenshot({path:dir+'/'+cfg.stage+'-'+cfg.width+'.png',fullPage:true});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false);assert.deepEqual(errors,[]);
  await page.locator('[data-action="pause"]').click();await page.waitForTimeout(70);const count=await page.evaluate(()=>window.__ARENA__.performance().paintedFrames);await page.waitForTimeout(150);const paused=await page.evaluate(()=>window.__ARENA__.performance().paintedFrames);if(phase!=='before')assert.equal(paused,count);
  await page.locator('[data-action="home"]').click();const released=await page.evaluate(()=>window.__ARENA__.assets());if(phase!=='before'){assert.equal(released.textures,0);const scenes=await page.evaluate(()=>window.__ARENA__.sceneAssets());assert.equal(scenes.images,0);assert.equal(scenes.bakes,0);assert.equal(scenes.imageLoads,0);}
  results.push({cfg,metrics,pausedSamples:paused-count,released,errors,overflow});console.log(JSON.stringify(results.at(-1)));await context.close();
 }
}finally{await browser.close();fs.writeFileSync(dir+'/results.json',JSON.stringify(results,null,2));}
