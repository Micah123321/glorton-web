import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs';
async function start(page:Page,stage='rooftop',four=false){
 await page.goto('/');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="trash"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="trash"]').click();
 if(four)for(const id of [2,3]){await page.locator('[data-slot="'+id+'"][data-field="role"]').selectOption('human');await page.locator('[data-player="'+id+'"][data-character="trash"]').click();}
 await page.locator('[data-action="map"]').click();await page.locator('[data-stage="'+stage+'"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();await page.waitForFunction(()=>(window as any).__ARENA__?.engine?.timeMs>700);
}
async function settings(page:Page){await page.locator('[data-action="pause"]').click();await page.locator('[data-action="options"]').click();}
async function resume(page:Page){await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="resume"]').click();}
test('display settings apply immediately, persist and fit narrow viewports',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await start(page);expect(await page.evaluate(()=>(window as any).__ARENA__.performance().cameraMode)).toBe('comfortable');await expect(page.locator('canvas')).toHaveAttribute('width','900');
 await settings(page);const camera=await page.evaluate(()=>(window as any).__ARENA__.performance().camera);await page.locator('#render-quality').selectOption('performance');await page.waitForTimeout(50);expect(await page.evaluate(()=>(window as any).__ARENA__.performance().camera)).toEqual(camera);await expect(page.locator('canvas')).toHaveAttribute('width','600');await page.locator('#camera-mode').selectOption('classic');await page.setViewportSize({width:390,height:844});await page.screenshot({path:'artifacts/smooth-settings-mobile.png',fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
 await page.locator('#camera-mode').selectOption('comfortable');await resume(page);await page.screenshot({path:'artifacts/smooth-mobile.png',fullPage:true});await page.reload();await start(page);await expect(page.locator('canvas')).toHaveAttribute('width','600');expect(errors).toEqual([]);
});
test('four stages present intermediate positions and pause without camera drift',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));const results=[];
 for(const stage of ['rooftop','mogadishu','b52','space']){
  await start(page,stage);await page.keyboard.down('KeyD');await page.waitForTimeout(180);await page.keyboard.up('KeyD');
  const frames=await page.evaluate(async()=>{const api=(window as any).__ARENA__,rows:any[]=[];for(let i=0;i<36;i++){await new Promise(requestAnimationFrame);const d=api.performance();rows.push({blend:d.blend,renderTime:d.renderTime,sim:api.engine.timeMs,camera:d.camera});}return rows;});expect(frames.some(f=>f.blend>0&&f.blend<1)).toBe(true);expect(frames.every(f=>f.renderTime<=f.sim+1e-5&&f.sim-f.renderTime<17)).toBe(true);
  await page.keyboard.press('KeyK');await page.waitForTimeout(350);await page.keyboard.press('KeyW');await page.waitForTimeout(350);await page.locator('[data-action="pause"]').click();const before=await page.evaluate(()=>(window as any).__ARENA__.performance().camera);await page.waitForTimeout(100);expect(await page.evaluate(()=>(window as any).__ARENA__.performance().camera)).toEqual(before);await page.locator('[data-action="resume"]').click();await page.screenshot({path:'artifacts/smooth-'+stage+'.png',fullPage:true});results.push({stage,frames});
 }
 fs.writeFileSync('artifacts/smooth-stages.json',JSON.stringify({results,errors},null,2));expect(errors).toEqual([]);
});
test('balanced rendering lowers pixel work under four-player pressure',async({page})=>{
 await start(page,'b52',true);const results=[];
 for(const quality of ['sharp','balanced','performance']){
  await settings(page);await page.locator('#render-quality').selectOption(quality);await resume(page);await page.waitForTimeout(200);
  const metric=await page.evaluate(async()=>{
   const api=(window as any).__ARENA__,e=api.engine,gaps:number[]=[],draw:number[]=[],start=performance.now(),initial=api.performance(),resources=performance.getEntriesByType('resource').length;let previous=start;
   const reset=()=>{for(const f of e.fighters)Object.assign(f,{x:300+f.id*140,y:-50,vx:0,vy:0,grounded:false,platformId:null,state:'attack',action:'upSpecial',actionMs:0,actionFrame:1,fired:false,actionHit:[],invulnerableMs:10000,spawnMs:0,hitstopMs:0,stunMs:0});};reset();const timer=setInterval(reset,800);
   while(performance.now()-start<2200){const now=await new Promise<number>(requestAnimationFrame);gaps.push(now-previous);previous=now;draw.push(api.performance().paintP95);}
   clearInterval(timer);gaps.sort((a,b)=>a-b);return {elapsed:performance.now()-start,p95:gaps[Math.floor(gaps.length*.95)],max:Math.max(...gaps),paint:api.performance(),drawP95:draw.sort((a,b)=>a-b)[Math.floor(draw.length*.95)],frames:api.performance().paintedFrames-initial.paintedFrames,resources:performance.getEntriesByType('resource').length-resources,assets:api.assets()};
  });results.push({quality,...metric});expect(metric.resources).toBe(0);expect(metric.assets.misses).toBe(0);expect(metric.p95).toBeLessThan(34);expect(metric.frames/(metric.elapsed/1000)).toBeGreaterThan(50);
 }
 fs.writeFileSync('artifacts/smooth-performance.json',JSON.stringify(results,null,2));console.log('quality stress',JSON.stringify(results));await page.screenshot({path:'artifacts/smooth-four-stress.png',fullPage:true});
});
