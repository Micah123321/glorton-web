import {test,expect} from '@playwright/test';
import fs from 'node:fs';
test('cold and warm combat frames retain responsive keyboard movement and visible trash',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="trash"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="peach"]').click();await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.phase==='playing'&&e.timeMs>700;});
 const measure=async(label:string)=>{
  await page.evaluate(()=>{
   const e=(window as any).__ARENA__.engine;e.fighters.forEach((f:any,i:number)=>Object.assign(f,{x:450+i*280,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',action:'none',actionMs:0,actionFrame:0,spawnMs:0,invulnerableMs:0,hitstopMs:0,stunMs:0}));
   const metrics:any={gaps:[],longTasks:[],start:performance.now(),sim:e.timeMs,paint:(window as any).__ARENA__.performance?.(),resources:performance.getEntriesByType('resource').length};(window as any).__PERF__=metrics;let previous=performance.now();
   const loop=(now:number)=>{metrics.gaps.push(now-previous);previous=now;if(!metrics.done)requestAnimationFrame(loop);};requestAnimationFrame(loop);
   metrics.observer=new PerformanceObserver(list=>metrics.longTasks.push(...list.getEntries().map(x=>x.duration)));metrics.observer.observe({type:'longtask',buffered:false});
  });
  const x=await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].x);const start=Date.now();await page.keyboard.down('KeyD');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].x),{intervals:[10]}).toBeGreaterThan(x+3);const latency=Date.now()-start;await page.keyboard.up('KeyD');
  for(let i=0;i<4;i++){
   await page.keyboard.press('KeyK');await page.waitForTimeout(520);await page.keyboard.press('KeyJ');await page.waitForTimeout(350);await page.keyboard.press('KeyW');await page.waitForTimeout(250);await page.keyboard.down('ShiftLeft');await page.waitForTimeout(150);await page.keyboard.up('ShiftLeft');
  }
  return await page.evaluate(({label,latency})=>{const m=(window as any).__PERF__,api=(window as any).__ARENA__;m.done=true;m.observer.disconnect();const sorted=m.gaps.filter((v:number)=>v>0).sort((a:number,b:number)=>a-b);return {label,latency,elapsed:performance.now()-m.start,sim:api.engine.timeMs-m.sim,frames:sorted.length,p50:sorted[Math.floor(sorted.length*.50)],p95:sorted[Math.floor(sorted.length*.95)],max:Math.max(...sorted),over33:sorted.filter((v:number)=>v>33.5).length,longTasks:m.longTasks,resources:performance.getEntriesByType('resource').slice(m.resources).map((r:any)=>({name:r.name.split('/').pop(),duration:r.duration})),assets:api.assets(),paint:api.performance?.(),paintedDuring:(api.performance?.()?.paintedFrames??0)-(m.paint?.paintedFrames??0),fps:api.fps};},{label,latency});
 };
 const result={cold:await measure('cold'),warm:await measure('warm'),errors};fs.writeFileSync('artifacts/performance-trash.json',JSON.stringify(result,null,2));console.log('combat performance',JSON.stringify(result));await page.screenshot({path:'artifacts/performance-trash.png',fullPage:true});expect(errors).toEqual([]);for(const metric of [result.cold,result.warm]){expect(metric.p95).toBeLessThan(30);expect(metric.paintedDuring/(metric.elapsed/1000)).toBeGreaterThan(53);expect(metric.resources).toEqual([]);expect(metric.assets.misses).toBe(0);expect(metric.sim/metric.elapsed).toBeGreaterThan(.95);}
});
