import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const target=new URL(process.argv[2]??'http://127.0.0.1:5173/'),remote=target.protocol==='https:';
const output=path.resolve('artifacts/quality-live/'+(remote?'public':'local'));await mkdir(output,{recursive:true});
const proxyUrl=remote?(process.env.HTTPS_PROXY??process.env.HTTP_PROXY):undefined;let proxy;if(proxyUrl){const u=new URL(proxyUrl);proxy={server:u.protocol+'//'+u.host,...(u.username?{username:decodeURIComponent(u.username),password:decodeURIComponent(u.password)}:{})};}
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe',...(proxy?{proxy}:{})});
const errors=[],results=[];
async function state(page){return page.locator('canvas').evaluate(canvas=>{const r=canvas.getBoundingClientRect();return {width:canvas.width,height:canvas.height,cssWidth:r.width,cssHeight:r.height,dpr:devicePixelRatio,nativeFullscreen:!!document.fullscreenElement,nativeCalls:window.__nativeCalls??0};});}
async function matched(page,multiplier=1){await page.waitForFunction(mult=>{const c=document.querySelector('canvas'),r=c.getBoundingClientRect();return Math.abs(c.width-r.width*devicePixelRatio*mult)/c.width<.005;},multiplier);}
try{
 for(const options of [{viewport:{width:2560,height:1440},deviceScaleFactor:1,label:'2k'},{viewport:{width:1280,height:720},deviceScaleFactor:2,label:'retina'}]){
  const c=await browser.newContext({...options,storageState:{cookies:[],origins:[]}});
  await c.addInitScript(()=>{window.__nativeCalls=0;for(const name of ['requestFullscreen','webkitRequestFullscreen'])Object.defineProperty(HTMLElement.prototype,name,{value:()=>{window.__nativeCalls++;throw Error('Native fullscreen invoked');},configurable:true});});
  await c.route('**/*',r=>{const u=new URL(r.request().url());return (u.origin===target.origin||u.protocol==='data:')&&r.request().method()==='GET'?r.continue():r.abort();});
  const page=await c.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
  await page.goto(target.href);await page.locator('[data-action=versus]').click();await page.locator('[data-player="0"][data-character=trash]').click();await page.locator('[data-player="1"][data-character=trash]').click();await page.locator('[data-action=map]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action=start]').click();await page.waitForFunction(()=>document.querySelector('#countdown')?.textContent==='GO!');await page.waitForFunction(()=>document.querySelector('#countdown')?.textContent==='');
  await page.locator('[data-action=fullscreen]').click();await matched(page);const balanced=await state(page);assert.equal(balanced.width,2560);assert.equal(balanced.nativeFullscreen,false);assert.equal(balanced.nativeCalls,0);
  await page.keyboard.press('KeyK');await page.screenshot({path:path.join(output,options.label+'-balanced.png'),fullPage:true});
  const metrics=await page.evaluate(async()=>{let previous=performance.now(),start=previous;const gaps=[];while(performance.now()-start<2200){const now=await new Promise(requestAnimationFrame);gaps.push(now-previous);previous=now;}gaps.sort((a,b)=>a-b);return {frames:gaps.length,elapsed:performance.now()-start,p95:gaps[Math.floor(gaps.length*.95)],paint:window.__ARENA__?.performance().paintP95};});assert.ok(metrics.p95<34);assert.ok(metrics.frames/(metrics.elapsed/1000)>50);
  if(options.label==='2k'){
   await page.locator('[data-action=pause]').click();await page.locator('[data-action=options]').click();await page.locator('#render-quality').selectOption('sharp');await matched(page,1.25);const sharp=await state(page);assert.equal(sharp.width,3200);await page.locator('[data-action=close-modal]').click();await page.locator('[data-action=resume]').click();await page.screenshot({path:path.join(output,'2k-sharp.png'),fullPage:true});results.push({label:'sharp',...sharp});
  }
  await page.keyboard.press('Escape');assert.equal(await page.locator('[data-action=fullscreen]').getAttribute('aria-pressed'),'false');assert.equal((await state(page)).nativeCalls,0);results.push({label:options.label,balanced,metrics});await c.close();
 }
 assert.deepEqual(errors,[]);await writeFile(path.join(output,'results.json'),JSON.stringify({url:target.href,errors,results},null,2));console.log(JSON.stringify({url:target.href,output,errors,results}));
}finally{await browser.close();}
