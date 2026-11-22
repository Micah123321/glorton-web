import {test,expect} from '@playwright/test';

test('peach rockets climb, travel forward on both sides, and detonate on terrain without hurting their launcher',async({page})=>{
 const errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 await page.goto('/');await page.locator('[data-action="versus"]').click();
 await page.locator('[data-player="0"][data-character="peach"]').click();
 await page.locator('[data-player="1"][data-character="trash"]').click();
 await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.phase==='playing'&&e.timeMs>3200&&(window as any).__ARENA__.assets().loaded;});
 for(const facing of [1,-1]){
  await page.evaluate(facing=>{
   const api=(window as any).__ARENA__,e=api.engine;api.input.reset();e.projectiles=[];e.explosions=[];e.effects=[];
   for(const [id,f]of e.fighters.entries())Object.assign(f,{x:id===0?(facing===1?500:700):(facing===1?350:850),y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',facing,invulnerableMs:0,spawnMs:0,stunMs:0,hitstopMs:0,state:'idle',action:'none',actionMs:0,actionFrame:0,jumpCount:0,upSpecialReady:true,damage:0,fired:false,actionHit:[]});
  },facing);
  await page.keyboard.down('KeyW');await page.keyboard.press('KeyK');await page.keyboard.up('KeyW');
  await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.projectiles.some((p:any)=>p.kind==='rocket'&&p.ageMs>=50);});
  const first=await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.paused=true;return {...e.projectiles.find((p:any)=>p.kind==='rocket')};});
  expect(first.vx*facing).toBeCloseTo(7.5);expect(first.vy).toBeLessThan(0);
  await page.waitForFunction(()=>(window as any).__ARENA__.assets().pending===0);
  await page.screenshot({path:'artifacts/peach-rocket-'+(facing===1?'right':'left')+'.png',fullPage:true});
  await page.evaluate(()=>(window as any).__ARENA__.engine.paused=false);
  await page.waitForFunction(()=>{const p=(window as any).__ARENA__.engine.projectiles.find((p:any)=>p.kind==='rocket');return p&&p.ageMs>=800;});
  const far=await page.evaluate(()=>({...((window as any).__ARENA__.engine.projectiles.find((p:any)=>p.kind==='rocket'))}));
  expect((far.x-first.x)*facing).toBeGreaterThan(200);
 }
 await page.evaluate(()=>{
  const api=(window as any).__ARENA__,e=api.engine;api.input.reset();e.projectiles=[];e.explosions=[];e.effects=[];
  for(const [id,f]of e.fighters.entries())Object.assign(f,{x:600+id*30,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',invulnerableMs:0,spawnMs:0,stunMs:0,hitstopMs:0,state:'idle',action:'none',damage:0,targetId:null});
  e.projectiles.push({id:99999,kind:'rocket',owner:0,x:600,y:125,vx:0,vy:40,ageMs:0,lifeMs:3000});
 });
 await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.explosions.length)).toBe(1);
 const impact=await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.paused=true;return {projectiles:e.projectiles.length,x:e.explosions[0].x,y:e.explosions[0].y,damage:e.fighters.map((f:any)=>f.damage),state:e.fighters[0].state};});
 expect(impact.projectiles).toBe(0);expect(impact.y).toBeCloseTo(152.65);expect(impact.damage).toEqual([0,25]);expect(impact.state).toBe('idle');
 await page.waitForFunction(()=>(window as any).__ARENA__.assets().pending===0);
 await page.screenshot({path:'artifacts/peach-rocket-terrain-impact.png',fullPage:true});
 await page.evaluate(()=>(window as any).__ARENA__.engine.paused=false);await page.waitForTimeout(350);
 expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].damage)).toBe(0);expect(errors).toEqual([]);
});
