import {test,expect} from '@playwright/test';
import fs from 'node:fs';
async function trashMatch(page:any,four=false){
 await page.goto('/');await page.locator('[data-action="versus"]').click();
 await page.locator('[data-player="0"][data-character="trash"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="trash"]').click();
 if(four)for(const seat of [2,3]){await page.locator('[data-slot="'+seat+'"][data-field="role"]').selectOption('human');await page.locator('[data-player="'+seat+'"][data-character="trash"]').click();}
 await page.locator('[data-action="map"]').click();if(four)await page.locator('[data-stage="b52"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__?.engine;return e?.phase==='playing'&&e.timeMs>700;});
}
test('trash upper renders its garbage with every opponent below the attacker',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await trashMatch(page);
 await page.evaluate(()=>{const api=(window as any).__ARENA__,e=api.engine;api.input.reset();e.fighters.forEach((f:any,i:number)=>Object.assign(f,{x:430+i*300,y:i?254.05:152.65,vx:0,vy:0,grounded:true,platformId:i?'roof':'upper',state:'idle',action:'none',actionMs:0,actionFrame:0,fired:false,invulnerableMs:0,spawnMs:0,stunMs:0,hitstopMs:0}));});
 const before=await page.evaluate(()=>(window as any).__ARENA__.performance().garbageDraws);await page.keyboard.down('KeyW');await page.keyboard.down('KeyK');await page.keyboard.up('KeyK');await page.keyboard.up('KeyW');
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.projectiles.some((p:any)=>p.kind==='garbage');});
 await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.performance().garbageDraws)).toBeGreaterThan(before);
 await page.evaluate(()=>(window as any).__ARENA__.engine.paused=true);await page.screenshot({path:'artifacts/trash-upper-fixed.png',fullPage:true});expect(await page.evaluate(()=>(window as any).__ARENA__.assets().misses)).toBe(0);expect(errors).toEqual([]);
});
test('four colored trash supers keep B52 frames smooth without loading during combat',async({page})=>{
 await trashMatch(page,true);
 const result=await page.evaluate(async()=>{
  const api=(window as any).__ARENA__,e=api.engine,resources=performance.getEntriesByType('resource').length,initial=api.performance(),gaps:number[]=[];let previous=performance.now(),done=false;const start=previous;
  const frame=(time:number)=>{gaps.push(time-previous);previous=time;if(!done)requestAnimationFrame(frame);};requestAnimationFrame(frame);
  const trigger=()=>{for(const f of e.fighters)Object.assign(f,{x:300+f.id*140,y:-100,vx:0,vy:0,grounded:false,platformId:null,state:'attack',action:'upSpecial',actionMs:0,actionFrame:1,fired:false,actionHit:[],invulnerableMs:10000,spawnMs:0,hitstopMs:0,stunMs:0});};
  trigger();const repeat=setInterval(trigger,800);await new Promise(r=>setTimeout(r,4000));clearInterval(repeat);done=true;const elapsed=performance.now()-start;gaps.sort((a,b)=>a-b);
  return {elapsed,p95:gaps[Math.floor(gaps.length*.95)],max:Math.max(...gaps),painted:api.performance().paintedFrames-initial.paintedFrames,garbageDraws:api.performance().garbageDraws-initial.garbageDraws,paint:api.performance(),resources:performance.getEntriesByType('resource').length-resources,assets:api.assets()};
 });
 fs.writeFileSync('artifacts/performance-four-trash.json',JSON.stringify(result,null,2));console.log('four trash stress',JSON.stringify(result));expect(result.garbageDraws).toBeGreaterThan(100);expect(result.resources).toBe(0);expect(result.assets.misses).toBe(0);expect(result.p95).toBeLessThan(34);expect(result.painted/(result.elapsed/1000)).toBeGreaterThan(50);await page.screenshot({path:'artifacts/four-trash-stress.png',fullPage:true});
});
