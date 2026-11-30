import {test,expect} from '@playwright/test';
import fs from 'node:fs';
const roster=['strawberry','peach','trash','coffee','default','aubergine'];
for(const character of roster)test(character+' CPU chooses and releases its new skill without player input',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('/');await page.locator('[data-action="solo"]').click();await page.locator('[data-player="0"][data-character="strawberry"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="'+character+'"]').click();
 await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const a=(window as any).__ARENA__;return a?.engine?.phase==='playing'&&a.engine.timeMs>3100&&a.assets().pending===0;});
 await page.evaluate(character=>{const api=(window as any).__ARENA__,e=api.engine;api.input.reset();e.effects=[];e.projectiles=[];e.specialFields=[];e.explosions=[];e.events=[];
  e.fighters.forEach((f:any,i:number)=>{e.respawn(f);Object.assign(f,{x:i===1?650:(character==='coffee'?505:575),y:152.65,vx:0,vy:0,state:'idle',action:'none',actionMs:0,actionFrame:0,grounded:true,platformId:'upper',spawnMs:0,invulnerableMs:0,hitstopMs:0,stunMs:0,downSpecialCooldownMs:0,aiCooldownMs:0,damage:0,fired:false,actionHit:[]});});
  const stats=(window as any).__AI_SKILL__={casts:0,releases:0,firstMs:0,start:e.timeMs};const original=e.step.bind(e);e.step=(inputs:any)=>{const before=e.fighters[1].action;original(inputs);const f=e.fighters[1];if(before!=='downSpecial'&&f.action==='downSpecial'){stats.casts++;stats.firstMs=e.timeMs-stats.start;}stats.releases+=e.events.filter((v:any)=>v.player===1&&v.kind==='shoot'&&f.action==='downSpecial').length;};
 },character);
 await page.waitForFunction(()=>{const s=(window as any).__AI_SKILL__,e=(window as any).__ARENA__.engine;return s.releases===1&&e.fighters[1].actionMs>=250;});
 const result=await page.evaluate(()=>{const api=(window as any).__ARENA__,e=api.engine;e.paused=true;return {stats:(window as any).__AI_SKILL__,fighter:{...e.fighters[1]},fields:e.specialFields.length,projectiles:e.projectiles.filter((v:any)=>v.downSpecial).length,assets:api.assets()};});
 expect(result.stats.casts).toBe(1);expect(result.stats.releases).toBe(1);expect(result.stats.firstMs).toBeLessThanOrEqual(50);expect(result.fighter.downSpecialCooldownMs).toBeGreaterThan(0);expect(result.fighter.facing).toBe(-1);
 await expect(page.locator('#down-special-1')).toHaveAttribute('data-ready','false');
 await page.screenshot({path:'artifacts/ai-special-'+character+'.png',fullPage:true});fs.writeFileSync('artifacts/ai-special-'+character+'.json',JSON.stringify(result,null,2));expect(errors).toEqual([]);
});
