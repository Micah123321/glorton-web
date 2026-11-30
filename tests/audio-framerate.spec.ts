import {test,expect} from '@playwright/test';
test('original audio decodes, music loops and independent gains persist across scenes',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 await page.goto('/');await page.getByRole('button',{name:'操作指南'}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.audio().decoded)).toBe(26);
 await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.audio().musicPlaying)).toBe(true);
 await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.audio().peak)).toBeGreaterThan(.00001);
 await page.locator('#volume').fill('64');await page.locator('#music-volume').fill('22');await page.screenshot({path:'artifacts/audio-settings-60fps.png',fullPage:true});await page.getByRole('button',{name:'关闭',exact:true}).click();
 await page.getByRole('button',{name:'关闭声音',exact:true}).click();await page.waitForTimeout(200);expect(await page.evaluate(()=>(window as any).__ARENA__.audio().peak)).toBeLessThan(.00001);await page.getByRole('button',{name:'开启声音',exact:true}).click();
 await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="strawberry"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="peach"]').click();await page.locator('[data-action="map"]').click();await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>(window as any).__ARENA__.engine.phase==='playing');
 expect(await page.evaluate(()=>(window as any).__ARENA__.audio().track)).toBe('rooftop');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.audio().peak)).toBeGreaterThan(.00001);
 await page.keyboard.press('Escape');const stopped=await page.evaluate(()=>(window as any).__ARENA__.audio());expect(stopped.musicPlaying).toBe(false);await page.waitForTimeout(200);expect((await page.evaluate(()=>(window as any).__ARENA__.audio())).musicPosition).toBeCloseTo(stopped.musicPosition,3);await page.getByRole('button',{name:'继续战斗'}).click();expect(await page.evaluate(()=>(window as any).__ARENA__.audio().musicPlaying)).toBe(true);
 await page.waitForTimeout(800);const count=await page.evaluate(()=>(window as any).__ARENA__.audio().played);await page.keyboard.press('KeyJ');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.audio().played)).toBeGreaterThan(count);
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'返回选人'}).click();expect(await page.evaluate(()=>(window as any).__ARENA__.audio().track)).toBe('menu');
 await page.reload();await page.getByRole('button',{name:'操作指南'}).click();await expect(page.locator('#volume')).toHaveValue('64');await expect(page.locator('#music-volume')).toHaveValue('22');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.audio().decoded)).toBe(26);expect(await page.evaluate(()=>(window as any).__ARENA__.audio().errors)).toEqual([]);expect(errors).toEqual([]);
});
test('actual game advances about sixty logic steps per second without speeding up',async({page})=>{
 await page.goto('/');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="strawberry"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="peach"]').click();await page.locator('[data-action="map"]').click();await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.phase==='playing'&&e.timeMs>1000;});
 const metrics=await page.evaluate(async()=>{const api=(window as any).__ARENA__,e=api.engine;const old=e.step.bind(e);let steps=0;e.step=(...args:any[])=>{steps++;return old(...args);};const start=performance.now(),sim=e.timeMs;await new Promise(r=>setTimeout(r,2000));e.step=old;return {elapsed:performance.now()-start,sim:e.timeMs-sim,steps,stepMs:api.stepMs,renderFps:api.fps};});
 expect(metrics.stepMs).toBeCloseTo(1000/60,8);expect(metrics.steps/(metrics.elapsed/1000)).toBeGreaterThan(53);expect(metrics.steps/(metrics.elapsed/1000)).toBeLessThan(65);expect(metrics.sim/metrics.elapsed).toBeGreaterThan(.90);expect(metrics.sim/metrics.elapsed).toBeLessThan(1.08);
 await page.screenshot({path:'artifacts/battle-60fps.png',fullPage:true});console.log('60Hz metrics',JSON.stringify(metrics));
});
