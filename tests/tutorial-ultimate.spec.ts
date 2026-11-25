import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs';
const dir='artifacts/tutorial-ultimate';fs.mkdirSync(dir,{recursive:true});
const key=(p:Page,a:string)=>p.locator('[data-touch-action="'+a+'"]');
const lesson=(p:Page,n:number)=>expect(p.locator('#tutorial')).toHaveAttribute('data-step',String(n));
async function ready(p:Page){await p.waitForFunction(()=>{const a=(window as any).__ARENA__,f=a?.engine?.fighters[0];return a?.engine?.phase==='playing'&&f?.grounded&&f.action==='none'&&f.spawnMs===0;});}
async function start(p:Page,mode='tutorial'){
 await p.goto('/');await p.locator('[data-action="'+mode+'"]').click();if(mode!=='tutorial'){await p.locator('[data-player="0"][data-character="default"]').click();await p.locator('[data-player="1"][data-character="trash"]').click();await p.locator('[data-action="map"]').click();await p.locator('#item-frequency').selectOption('0');await p.locator('[data-action="start"]').click();}await ready(p);
}
async function stable(p:Page){await p.evaluate(()=>{const a=(window as any).__ARENA__,e=a.engine;a.input.reset();e.config.ai=e.fighters.map(()=>false);e.fighters.forEach((f:any,i:number)=>Object.assign(f,{x:440+i*220,y:254.05,vx:0,vy:0,grounded:true,platformId:'roof',state:'idle',action:'none',actionMs:0,actionFrame:0,spawnMs:0,invulnerableMs:i?120000:0,stunMs:0,hitstopMs:0,electricMs:0,voidMs:0,jumpCount:0}));});}
test.beforeEach(async({page})=>{await page.route('**/api/**',r=>r.fulfill({status:200,contentType:'application/json',body:'{"entries":[]}'}));await page.routeWebSocket(new RegExp('^ws:'),socket=>{const server=socket.connectToServer();server.onMessage(message=>{try{if(['update','full-reload'].includes(JSON.parse(String(message)).type))return;}catch{}socket.send(message);});});});
for(const mobile of [false,true])test.describe(mobile?'touch tutorial':'keyboard tutorial',()=>{
 test.use(mobile?{hasTouch:true,isMobile:true,viewport:{width:390,height:844}}:{viewport:{width:1440,height:1000}});
 test('separate down and ultimate lessons require successful casts then finish all ten steps',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});await start(page);await lesson(page,0);
  await page.keyboard.down('KeyD');await lesson(page,1);await page.keyboard.up('KeyD');await page.keyboard.press('KeyW');await lesson(page,2);await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return !f.grounded&&f.jumpCount===1&&f.vy>=-2;});await page.keyboard.press('KeyW');await lesson(page,3);await page.keyboard.press('KeyJ');await lesson(page,4);await ready(page);
  // A down move must not satisfy the ordinary ranged lesson.
  if(mobile)await key(page,'downSpecial').tap();else{await page.keyboard.down('KeyS');await page.keyboard.press('KeyK');await page.keyboard.up('KeyS');}await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs>0);await lesson(page,4);await ready(page);
  if(mobile)await key(page,'special').tap();else await page.keyboard.press('KeyK');await lesson(page,5);await expect(page.locator('#tutorial')).toContainText('下招');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs)).toBe(0);await ready(page);await stable(page);
  await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs=5000);
  if(mobile)await key(page,'downSpecial').tap();else{await page.keyboard.down('KeyS');await page.keyboard.press('KeyK');await page.keyboard.up('KeyS');}await page.waitForTimeout(100);await lesson(page,5);await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs=0);
  await page.screenshot({path:dir+'/'+(mobile?'mobile':'desktop')+'-down-lesson.png',fullPage:true});
  if(mobile)await key(page,'downSpecial').tap();else{await page.keyboard.down('KeyS');await page.keyboard.press('KeyK');await page.keyboard.up('KeyS');}await lesson(page,6);await ready(page);await stable(page);await expect(page.locator('#tutorial')).toContainText('终极技');
  await page.screenshot({path:dir+'/'+(mobile?'mobile':'desktop')+'-ultimate-lesson.png',fullPage:true});
  await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].superSpecialCooldownMs=5000);
  if(mobile)await key(page,'superSpecial').tap();else{await page.keyboard.down('KeyS');await page.keyboard.down('KeyD');await page.keyboard.press('KeyK');await page.keyboard.up('KeyD');await page.keyboard.up('KeyS');}await page.waitForTimeout(100);await lesson(page,6);
  await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].superSpecialCooldownMs=0);
  if(mobile)await key(page,'superSpecial').tap();else{await page.keyboard.down('KeyS');await page.keyboard.down('KeyD');await page.keyboard.press('KeyK');await page.keyboard.up('KeyD');await page.keyboard.up('KeyS');}await lesson(page,7);await ready(page);await stable(page);
  await page.keyboard.down('ShiftLeft');await lesson(page,8);await page.keyboard.down('KeyA');await lesson(page,9);await page.keyboard.up('KeyA');await page.keyboard.up('ShiftLeft');await page.evaluate(()=>{const f=(window as any).__ARENA__.engine.fighters[1];f.x=10000;f.lastAttacker=0;});await expect(page.getByRole('dialog',{name:'教程完成'})).toBeVisible();await expect(page.getByRole('dialog',{name:'教程完成'})).toContainText('10 项实战任务全部达成');await page.screenshot({path:dir+'/'+(mobile?'mobile':'desktop')+'-complete.png',fullPage:true});expect(errors).toEqual([]);
 });
});
test.describe('ultimate touch shortcut',()=>{
 test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
 for(const facing of [-1,1])test('one finger uses facing '+facing+' and cooldown prevents a second cast',async({page})=>{
  await start(page,'versus');await stable(page);await page.evaluate(facing=>{const a=(window as any).__ARENA__;a.engine.fighters[0].facing=facing;(window as any).__casts=[];const original=a.engine.step.bind(a.engine);a.engine.step=(...args:any[])=>{original(...args);for(const e of a.engine.events)if(e.kind==='superCast')(window as any).__casts.push({direction:a.engine.fighters[0].facing,down:a.engine.fighters[0].downSpecialCooldownMs});};},facing);
  const before=await page.evaluate(()=>(window as any).__ARENA__.audio().superPlayed);await key(page,'superSpecial').tap();await expect.poll(()=>page.evaluate(()=>(window as any).__casts.length)).toBe(1);expect(await page.evaluate(()=>(window as any).__casts[0])).toEqual({direction:facing,down:0});await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.audio().superPlayed)).toBe(before+1);await ready(page);await key(page,'superSpecial').tap();await page.waitForTimeout(150);expect(await page.evaluate(()=>(window as any).__casts.length)).toBe(1);
 });
 test('ultimate remains reachable in portrait landscape and narrow screens',async({page})=>{
  await start(page);await page.locator('[data-action=fullscreen]').tap();for(const viewport of [{width:390,height:844},{width:844,height:390},{width:320,height:740},{width:667,height:375}]){
   await page.setViewportSize(viewport);await expect(key(page,'superSpecial')).toBeVisible();const b=await key(page,'superSpecial').boundingBox();expect(b!.width).toBeGreaterThanOrEqual(44);expect(b!.height).toBeGreaterThanOrEqual(44);expect(b!.x).toBeGreaterThanOrEqual(0);expect(b!.x+b!.width).toBeLessThanOrEqual(viewport.width);expect(b!.y+b!.height).toBeLessThanOrEqual(viewport.height);expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);await page.screenshot({path:dir+'/controls-'+viewport.width+'x'+viewport.height+'.png',fullPage:true});
  }
 });
});
