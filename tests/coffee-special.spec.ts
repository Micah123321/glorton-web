import {test,expect} from '@playwright/test';

for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
 test('coffee special keyboard shot and area impact at '+viewport.width+'px',async({page})=>{
  await page.setViewportSize(viewport);
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
  await page.goto('/');await page.locator('[data-action="versus"]').click();
  for(const slot of [2,3])await page.locator('[data-field="role"][data-slot="'+slot+'"]').selectOption('human');
  for(const [slot,character]of ['coffee','peach','trash','aubergine'].entries()){
   await page.locator('[data-edit-player="'+slot+'"]').first().click();
   await page.locator('[data-player="'+slot+'"][data-character="'+character+'"]').click();
  }
  await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
  await page.waitForFunction(()=>{const a=(window as any).__ARENA__;return a.engine.phase==='playing'&&a.engine.timeMs>3200&&a.assets().loaded;});
  await page.evaluate(()=>{
   const a=(window as any).__ARENA__,e=a.engine;a.input.reset();e.projectiles=[];e.effects=[];
   e.fighters.forEach((f:any,id:number)=>Object.assign(f,{x:[500,740,740,980][id],y:id===2?90:152.65,vx:0,vy:0,grounded:id!==2,platformId:id===2?null:'upper',facing:id===0?1:-1,state:'idle',action:'none',actionMs:0,actionFrame:0,damage:0,combo:2,stunMs:0,hitstopMs:id>=2?2000:0,invulnerableMs:0,spawnMs:0,fired:false,actionHit:[]}));
  });
  await page.keyboard.press('KeyK');
  await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;if(e.projectiles.some((p:any)=>p.kind==='poop'&&p.ageMs>=100)){e.paused=true;return true;}return false;});
  const shot=await page.evaluate(()=>({...((window as any).__ARENA__.engine.projectiles[0])}));
  expect(shot.kind).toBe('poop');expect(shot.damage).toBe(24);expect(shot.power).toBe(4.5);expect(shot.vx).toBe(9);
  await page.waitForFunction(()=>(window as any).__ARENA__.assets().pending===0);
  await page.waitForTimeout(60);await page.screenshot({path:'artifacts/coffee-special-flight-'+viewport.width+'.png',fullPage:true});
  await page.evaluate(()=>(window as any).__ARENA__.engine.paused=false);
  await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;if(e.effects.some((fx:any)=>fx.kind==='coffeeBurst'&&fx.ageMs>=100)){e.paused=true;return true;}return false;});
  const impact=await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;return {damage:e.fighters.map((f:any)=>f.damage),radius:e.effects.find((fx:any)=>fx.kind==='coffeeBurst').size,projectiles:e.projectiles.length};});
  expect(impact).toEqual({damage:[0,24,24,0],radius:70,projectiles:0});
  await page.waitForFunction(()=>(window as any).__ARENA__.assets().pending===0);await page.waitForTimeout(60);
  await page.screenshot({path:'artifacts/coffee-special-impact-'+viewport.width+'.png',fullPage:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.evaluate(()=>(window as any).__ARENA__.engine.paused=false);await page.waitForTimeout(500);
  expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters.map((f:any)=>f.damage))).toEqual([0,24,24,0]);
  expect(errors).toEqual([]);
 });
}
