import {test,expect,type Page} from '@playwright/test';
const cases=[{character:'strawberry',action:'special',dx:200,damage:6},{character:'default',action:'special',dx:160,damage:7},{character:'trash',action:'special',dx:200,damage:8},{character:'trash',action:'upSpecial',dx:10,damage:18},{character:'aubergine',action:'downSpecial',dx:10,damage:24},{character:'coffee',action:'special',dx:120,damage:24},{character:'peach',action:'upSpecial',dx:240,damage:0}] as const;
async function start(page:Page,character:string,dx:number){
 await page.goto('/');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="'+character+'"]').click();await page.locator('[data-player="1"][data-character="strawberry"]').click();await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const a=(window as any).__ARENA__;return a.engine?.phase==='playing'&&a.engine.timeMs>3100&&a.assets().pending===0;});
 await page.evaluate(dx=>{const a=(window as any).__ARENA__,e=a.engine;a.input.reset();e.projectiles=[];e.specialFields=[];e.effects=[];e.explosions=[];e.fighters.forEach((f:any,i:number)=>Object.assign(f,{x:500+(i?dx:0),y:152.65,vx:0,vy:0,facing:i?-1:1,state:'idle',action:'none',actionMs:0,actionFrame:0,actionHit:[],fired:false,grounded:true,platformId:'upper',jumpCount:0,spawnMs:0,invulnerableMs:0,hitstopMs:0,stunMs:0,damage:0,combo:2,downSpecialCooldownMs:0,upSpecialReady:true}));},dx);
}
for(const cfg of cases)test('balanced '+cfg.character+' '+cfg.action+' keyboard and visual',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 await start(page,cfg.character,cfg.dx);const began=await page.evaluate(()=>(window as any).__ARENA__.engine.timeMs);
 if(cfg.action==='upSpecial')await page.keyboard.down('KeyW');if(cfg.action==='downSpecial'){await page.keyboard.down('KeyS');await page.waitForTimeout(60);}await page.keyboard.press('KeyK');await page.keyboard.up('KeyW');await page.keyboard.up('KeyS');
 if(cfg.character==='peach'){
  await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine,f=e.fighters[0];if(f.action==='upSpecial'&&f.actionMs>=350&&f.actionMs<450){e.paused=true;return true;}return false;});
  const y=await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].y);expect(y).toBeLessThan(125);
 }else{
  await page.waitForFunction(expected=>{const e=(window as any).__ARENA__.engine;if(e.fighters[1].damage===expected&&document.querySelector('#damage-1')?.textContent===expected+'%'){e.paused=true;return true;}return false;},cfg.damage);
  const damage=await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[1].damage);expect(damage).toBe(cfg.damage);
 }
 await page.waitForTimeout(80);await page.screenshot({path:'artifacts/balance-'+cfg.character+'-'+cfg.action+'.png',fullPage:true});
 await page.evaluate(()=>(window as any).__ARENA__.engine.paused=false);
 await page.waitForFunction(start=>(window as any).__ARENA__.engine.timeMs-start>1800,began);
 const damage=await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[1].damage);expect(damage).toBe(cfg.damage);
 expect(errors).toEqual([]);
});
test('balanced beam and combat HUD fit a narrow viewport',async({page})=>{
 await page.setViewportSize({width:390,height:844});await start(page,'strawberry',200);await page.keyboard.press('KeyK');
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;if(e.fighters[1].damage===6&&document.querySelector('#damage-1')?.textContent==='6%'){e.paused=true;return true;}return false;});
 await page.waitForTimeout(60);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);await page.screenshot({path:'artifacts/balance-mobile.png',fullPage:true});
});
