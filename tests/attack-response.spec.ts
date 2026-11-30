import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs';
async function start(page:Page){
 await page.goto('/');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="peach"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="trash"]').click();await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const a=(window as any).__ARENA__;return a?.engine?.timeMs>3200&&a.assets().pending===0;});
 await page.evaluate(()=>{const a=(window as any).__ARENA__,e=a.engine;a.input.reset();e.projectiles=[];e.effects=[];e.explosions=[];e.specialFields=[];for(const [i,f]of e.fighters.entries())Object.assign(f,{x:i?800:500,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',action:'none',actionMs:0,actionFrame:0,spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,damage:0,combo:2,jumpCount:0,targetId:null,fired:false,actionHit:[]});});
}
function errors(page:Page){const out:string[]=[];page.on('pageerror',e=>out.push(e.message));page.on('console',m=>{if(m.type()==='error')out.push(m.text());});page.on('response',r=>{if(r.status()>=400)out.push(r.status()+' '+r.url());});return out;}
for(const viewport of [{width:1440,height:1000},{width:390,height:844}])test('late real jump tap links from punch at '+viewport.width+'px',async({page})=>{
 await page.setViewportSize(viewport);const problems=errors(page);await start(page);
 await page.keyboard.press('KeyJ');await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return f.action==='punch'&&f.actionMs>=120;});
 const at=await page.evaluate(()=>(window as any).__ARENA__.engine.timeMs);await page.keyboard.press('KeyW');
 await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return f.jumpCount===1&&f.vy<0&&f.action==='none';});
 const result=await page.evaluate(at=>{const e=(window as any).__ARENA__.engine;return {delay:e.timeMs-at,player:{x:e.fighters[0].x,y:e.fighters[0].y,jumps:e.fighters[0].jumpCount},damage:e.fighters.map((f:any)=>f.damage)};},at);
 expect(result.delay).toBeLessThanOrEqual(130);expect(result.damage).toEqual([0,0]);
 await page.screenshot({path:'artifacts/response-jump-'+viewport.width+'.png',fullPage:true});fs.writeFileSync('artifacts/response-jump-'+viewport.width+'.json',JSON.stringify({result,problems},null,2));expect(problems).toEqual([]);
});
test('ordinary aerial punch reverses on real direction input within a frame',async({page})=>{
 const problems=errors(page);await start(page);await page.keyboard.press('KeyW');await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].jumpCount===1);
 await page.keyboard.down('KeyD');await page.keyboard.press('KeyJ');await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].action==='airPunch');await page.keyboard.up('KeyD');
 const before=await page.evaluate(()=>{const a=(window as any).__ARENA__;return {x:a.engine.fighters[0].x,time:a.engine.timeMs,action:a.engine.fighters[0].action};});await page.keyboard.down('KeyA');
 await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].vx),{timeout:400,intervals:[10]}).toBeLessThan(0);
 const after=await page.evaluate(()=>{const a=(window as any).__ARENA__;return {x:a.engine.fighters[0].x,time:a.engine.timeMs,action:a.engine.fighters[0].action,facing:a.engine.fighters[0].facing};});
 expect(after.action).toBe('airPunch');expect(after.facing).toBe(-1);expect(after.time-before.time).toBeLessThanOrEqual(70);await page.keyboard.up('KeyA');await page.screenshot({path:'artifacts/response-air-turn.png',fullPage:true});fs.writeFileSync('artifacts/response-air-turn.json',JSON.stringify({before,after,problems},null,2));expect(problems).toEqual([]);
});
test('fast buffered attack links once without repeating after its key is released',async({page})=>{
 const problems=errors(page);await start(page);await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;(window as any).__responseActions=[];let last=0;const monitor=()=>{const f=e.fighters[0];if(f.action==='punch'&&f.actionMs<last)(window as any).__responseActions.push(e.timeMs);last=f.actionMs;if(e.timeMs<12000)requestAnimationFrame(monitor);};requestAnimationFrame(monitor);});
 await page.keyboard.press('KeyJ');await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return f.action==='punch'&&f.actionMs>=130;});
 await page.keyboard.press('KeyJ');await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return f.action==='punch'&&f.actionMs<90;});
 await page.waitForTimeout(400);expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].action)).toBe('none');expect(problems).toEqual([]);
});
