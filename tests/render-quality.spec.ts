import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs';
async function start(page:Page){await page.goto('/');await page.locator('[data-action=versus]').click();await page.locator('[data-player="0"][data-character=trash]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character=trash]').click();await page.locator('[data-action=map]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action=start]').click();await page.waitForFunction(()=>(window as any).__ARENA__?.engine?.timeMs>700);}
async function settings(page:Page){await page.locator('[data-action=pause]').click();await page.locator('[data-action=options]').click();}
async function resume(page:Page){await page.locator('[data-action=close-modal]').click();await page.locator('[data-action=resume]').click();}
async function resolution(page:Page){return page.locator('canvas').evaluate((canvas:HTMLCanvasElement)=>{const rect=canvas.getBoundingClientRect();return {width:canvas.width,height:canvas.height,cssWidth:rect.width,cssHeight:rect.height,dpr:devicePixelRatio,native:document.fullscreenElement!==null};});}
async function matched(page:Page,scale=1){await expect.poll(async()=>{const r=await resolution(page);return Math.abs(r.width-r.cssWidth*r.dpr*scale)/r.width;}).toBeLessThan(.005);}
test.describe('2K rendering',()=>{
 test.use({viewport:{width:2560,height:1440},deviceScaleFactor:1});
 test('balanced page fullscreen renders at real 2K dimensions and remains responsive',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await start(page);await page.locator('[data-action=fullscreen]').click();await matched(page);const size=await resolution(page);expect(size.width).toBe(2560);expect(size.height).toBeGreaterThan(1300);expect(size.native).toBe(false);await page.screenshot({path:'artifacts/quality-2k-balanced.png',fullPage:true});
  const metrics=await page.evaluate(async()=>{const api=(window as any).__ARENA__,times:number[]=[],start=performance.now(),initial=api.performance().paintedFrames;let previous=start;while(performance.now()-start<2200){const now=await new Promise<number>(requestAnimationFrame);times.push(now-previous);previous=now;}times.sort((a,b)=>a-b);const end=performance.now();return {elapsed:end-start,frames:api.performance().paintedFrames-initial,p95:times[Math.floor(times.length*.95)],paint:api.performance().paintP95,resolution:api.performance().resolution};});
  expect(metrics.frames/(metrics.elapsed/1000)).toBeGreaterThan(50);expect(metrics.p95).toBeLessThan(34);fs.writeFileSync('artifacts/quality-2k-performance.json',JSON.stringify({size,metrics,errors},null,2));console.log('2K rendering',JSON.stringify({size,metrics}));expect(errors).toEqual([]);
 });
 test('sharp adds sampling and performance stays cheaper without moving the paused camera',async({page})=>{
  await start(page);await page.locator('[data-action=fullscreen]').click();await matched(page);await settings(page);const before=await page.evaluate(()=>(window as any).__ARENA__.performance().camera);await page.locator('#render-quality').selectOption('sharp');await matched(page,1.25);expect((await resolution(page)).width).toBe(3200);expect(await page.evaluate(()=>(window as any).__ARENA__.performance().camera)).toEqual(before);await page.locator('#render-quality').selectOption('performance');await expect.poll(async()=> (await resolution(page)).width).toBeLessThan(1921);const low=await resolution(page);expect(low.width*low.height).toBeLessThanOrEqual(2_000_000);await page.locator('#render-quality').selectOption('balanced');await matched(page);await resume(page);
 });
});
test.describe('Retina density',()=>{
 test.use({viewport:{width:1280,height:720},deviceScaleFactor:2});
 test('a HiDPI page fullscreen renders one backing pixel per screen pixel',async({page})=>{
  await start(page);await page.locator('[data-action=fullscreen]').click();await matched(page);const size=await resolution(page);expect(size.width).toBe(2560);expect(size.native).toBe(false);await page.screenshot({path:'artifacts/quality-retina-page.png',fullPage:true});
 });
});
test('a display density change updates backing resolution while the viewport and paused camera stay fixed',async({page})=>{
 await page.setViewportSize({width:1280,height:720});await start(page);await page.locator('[data-action=fullscreen]').click();await matched(page);await settings(page);const before=await page.evaluate(()=>(window as any).__ARENA__.performance().camera),cdp=await page.context().newCDPSession(page);await cdp.send('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:2,mobile:false});await matched(page);expect((await resolution(page)).width).toBe(2560);expect(await page.evaluate(()=>(window as any).__ARENA__.performance().camera)).toEqual(before);
});
test('rounding a small canvas resolution never changes the paused scene framing',async({page})=>{
 await start(page);await page.addStyleTag({content:'.arena-frame {width:360px!important;height:139px!important;aspect-ratio:auto!important}'});await expect.poll(async()=> (await resolution(page)).width).toBe(900);await settings(page);const before=await page.evaluate(()=>(window as any).__ARENA__.performance().camera);await page.locator('#render-quality').selectOption('performance');await expect.poll(async()=> (await resolution(page)).width).toBe(600);expect(await page.evaluate(()=>(window as any).__ARENA__.performance().camera)).toEqual(before);
});

