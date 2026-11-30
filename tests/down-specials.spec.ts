import {test,expect,type Page} from '@playwright/test';
const skills=[['strawberry','荆棘绽放'],['peach','蜜桃爆弹'],['trash','废铁旋涡'],['coffee','浓缩冲刺'],['default','过载电场'],['aubergine','天降飞剑']] as const;
async function start(page:Page,character:string){
 await page.goto('/');await page.locator('[data-action="versus"]').click();
 await page.locator('[data-player="0"][data-character="'+character+'"]').click();
 await page.locator('[data-player="0"][data-form=classic]').click();
 await page.locator('.form-details summary').first().click();
 await expect(page.locator('.form-details[open]')).toContainText(skills.find(([id])=>id===character)![1]);
 await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="peach"]').click();
 await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const api=(window as any).__ARENA__;return api.engine?.phase==='playing'&&api.engine.timeMs>3100&&api.assets().pending===0;});
 await arrange(page,character);
}
async function arrange(page:Page,character:string){
 await page.evaluate(character=>{const api=(window as any).__ARENA__,e=api.engine;api.input.reset();e.projectiles=[];e.specialFields=[];e.explosions=[];e.effects=[];
 e.fighters.forEach((f:any,i:number)=>Object.assign(f,{x:i===0?(character==='aubergine'?620:500):740,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',facing:i===0?1:-1,invulnerableMs:0,spawnMs:0,stunMs:0,hitstopMs:0,state:'idle',action:'none',actionMs:0,actionFrame:0,jumpCount:0,upSpecialReady:true,downSpecialCooldownMs:0,damage:0,fired:false,actionHit:[]}));
 },character);
 await expect(page.locator('#down-special-0')).toHaveAttribute('data-ready','true');
}
for(const [character,name] of skills)test(character+' down-special real keyboard, visual effect and cooldown',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 await start(page,character);await expect(page.locator('#down-special-0 b')).toHaveText(name);await expect(page.locator('#battle-combos')).toContainText('下招 Q');
 await page.keyboard.press('KeyQ');
 await expect(page.locator('#down-special-0')).toHaveAttribute('data-ready','false');
 await page.waitForFunction(character=>{const e=(window as any).__ARENA__.engine,f=e.fighters[0];
  if(character==='coffee')return f.action==='downSpecial'&&f.actionMs>=200&&e.effects.some((v:any)=>v.kind==='coffeeDash');
  if(character==='aubergine')return e.projectiles.filter((p:any)=>p.downSpecial).length===5&&e.projectiles[0].ageMs>=50;
  return e.specialFields.some((v:any)=>v.ageMs>=200);
 },character);
 const active=await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.paused=true;return {damage:e.fighters[0].damage,action:e.fighters[0].action,cooldown:e.fighters[0].downSpecialCooldownMs,projectiles:e.projectiles.length,fields:e.specialFields.length};});
 expect(active.damage).toBe(0);expect(active.cooldown).toBeGreaterThan(0);expect(active.action).toBe('downSpecial');
 await page.screenshot({path:'artifacts/down-special-'+character+'.png',fullPage:true});
 await page.evaluate(()=>(window as any).__ARENA__.engine.paused=false);
 await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return f.action==='none'&&f.hitstopMs===0;});
 await page.keyboard.press('KeyQ');
 await page.waitForTimeout(60);expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].action)).toBe('none');
 await page.keyboard.press('Escape');const frozen=await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs);await page.waitForTimeout(100);expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs)).toBe(frozen);await page.getByRole('button',{name:'继续战斗'}).click();
 await expect(page.locator('#down-special-0')).toHaveAttribute('data-ready','true',{timeout:10000});
 expect(errors).toEqual([]);
});
test('down skills and four HUD slots remain readable at narrow width; settings show custom combos',async({page})=>{
 await page.setViewportSize({width:390,height:844});await start(page,'default');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
 const overlap=await page.locator('.hud-skill:not(.vacant-skill)').evaluateAll(nodes=>nodes.some(el=>{const b=el.querySelector('b')!.getBoundingClientRect(),s=el.querySelector('span')!.getBoundingClientRect(),box=el.getBoundingClientRect();return b.right>s.left+1||box.scrollWidth>box.clientWidth+1;}));expect(overlap).toBe(false);
 await page.keyboard.press('KeyQ');await expect(page.locator('#down-special-0')).toHaveAttribute('data-ready','false');
 await page.screenshot({path:'artifacts/down-special-mobile.png',fullPage:true});
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'操作设置'}).click();
 await page.locator('[data-bind-player="0"][data-bind-action="downSpecial"]').click();await page.keyboard.press('KeyX');
 await expect(page.locator('[data-bind-player="0"][data-bind-action="downSpecial"]')).toHaveText('X');await expect(page.locator('.combo-row')).toHaveCount(3);await expect(page.locator('.combo-row').filter({hasText:'下招'})).toContainText('S + K');await page.screenshot({path:'artifacts/down-special-controls-mobile.png',fullPage:true});
});
