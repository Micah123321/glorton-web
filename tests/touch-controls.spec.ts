import {test,expect,type Page,type CDPSession} from '@playwright/test';
const key=(page:Page,action:string)=>page.locator('[data-touch-action="'+action+'"]');
async function center(page:Page,action:string,id:number){const rect=await key(page,action).boundingBox();if(!rect)throw Error('Key hidden: '+action);return {x:rect.x+rect.width/2,y:rect.y+rect.height/2,id};}
async function touches(cdp:CDPSession,type:'touchStart'|'touchMove'|'touchEnd'|'touchCancel',touchPoints:{x:number;y:number;id:number}[]){await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});}
async function play(page:Page,mode='solo'){
 await page.goto('/');await page.locator('[data-action="'+mode+'"]').click();
 if(mode!=='tutorial'){await page.locator('[data-player="0"][data-character=default]').click();if(mode==='solo'){await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character=coffee]').click();}await page.locator('[data-action=map]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action=start]').click();}
 await page.waitForFunction(()=>{const api=(window as any).__ARENA__;return api?.engine?.phase==='playing'&&api.engine.timeMs>650&&api.assets().pending===0;});
}
async function prepare(page:Page){await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.config.ai=e.fighters.map(()=>false);e.projectiles=[];e.specialFields=[];e.explosions=[];e.effects=[];e.fighters.forEach((f:any,i:number)=>Object.assign(f,{x:i===0?500:780,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',spawnMs:0,invulnerableMs:5000,stunMs:0,hitstopMs:0,action:'none',actionMs:0,actionFrame:0,state:'idle',fired:false,actionHit:[],downSpecialCooldownMs:0,upSpecialReady:true,jumpCount:0}));});}

test.describe('phone controls',()=>{
 test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
 test('real simultaneous fingers move and punch; lifting the attack finger keeps movement held',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await play(page);await prepare(page);const cdp=await page.context().newCDPSession(page),right=await center(page,'right',1),punch=await center(page,'punch',2);
  await touches(cdp,'touchStart',[right]);await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].x>510);await touches(cdp,'touchStart',[right,punch]);await page.waitForFunction(()=>['punch','runPunch'].includes((window as any).__ARENA__.engine.fighters[0].action));
  await touches(cdp,'touchEnd',[punch]);await expect(key(page,'right')).toHaveAttribute('aria-pressed','true');await expect(key(page,'punch')).toHaveAttribute('aria-pressed','false');await touches(cdp,'touchEnd',[]);await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return f.action==='none'&&f.vx===0;});const x=await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].x);await page.waitForTimeout(100);expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].x)).toBe(x);expect(errors).toEqual([]);
 });
 test('up and down skill shortcuts perform the real actions and jump still works',async({page})=>{
  await play(page);const cdp=await page.context().newCDPSession(page);
  for(const action of ['downSpecial','upSpecial']){await prepare(page);const point=await center(page,action,1);await touches(cdp,'touchStart',[point]);await page.waitForFunction(action=>(window as any).__ARENA__.engine.fighters[0].action===action,action);await touches(cdp,'touchEnd',[]);await expect(key(page,action)).toHaveAttribute('aria-pressed','false');}
  await prepare(page);await key(page,'up').tap();await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].jumpCount===1);await expect(key(page,'up')).toHaveAttribute('aria-pressed','false');
 });
 test('direction slides, cancellation and paused play never leave a movement key stuck',async({page})=>{
  await play(page);await prepare(page);const cdp=await page.context().newCDPSession(page),left=await center(page,'left',1),right=await center(page,'right',1);
  await touches(cdp,'touchStart',[left]);await expect(key(page,'left')).toHaveClass(/pressed/);await touches(cdp,'touchMove',[right]);await expect(key(page,'left')).not.toHaveClass(/pressed/);await expect(key(page,'right')).toHaveClass(/pressed/);await touches(cdp,'touchCancel',[]);await expect(page.locator('[data-touch-action].pressed')).toHaveCount(0);
  await touches(cdp,'touchStart',[right]);await page.locator('[data-action=pause]').click();await expect(page.getByRole('dialog',{name:'游戏暂停'})).toBeVisible();await expect(page.locator('[data-touch-action].pressed')).toHaveCount(0);await touches(cdp,'touchEnd',[]);await page.locator('[data-action=resume]').click();await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].vx===0);
  await touches(cdp,'touchStart',[right]);await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await expect(page.getByRole('dialog',{name:'游戏暂停'})).toBeVisible();await expect(page.locator('[data-touch-action].pressed')).toHaveCount(0);await touches(cdp,'touchEnd',[]);
 });
 test('holding shield and adding a direction performs a dodge',async({page})=>{
  await play(page);await prepare(page);const cdp=await page.context().newCDPSession(page),shield=await center(page,'shield',1),left=await center(page,'left',2);await touches(cdp,'touchStart',[shield]);await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].state==='shield');await touches(cdp,'touchStart',[shield,left]);await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].action==='dodge');await touches(cdp,'touchEnd',[]);
 });
 test('phone viewport fills the screen without stretching the world or hiding the HUD',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await play(page);await page.locator('[data-action=fullscreen]').tap();await page.locator('[data-action=fullscreen]').tap();await expect(page.locator('[data-action=fullscreen]')).toHaveAttribute('data-display-mode','fullscreen');await prepare(page);
  for(const viewport of [{width:390,height:844},{width:844,height:390},{width:320,height:740},{width:667,height:375},{width:1024,height:768}]){
   await page.setViewportSize(viewport);await expect(key(page,'punch')).toBeVisible();
   await expect.poll(()=>page.evaluate(()=>{const frame=document.querySelector('.arena-frame')!.getBoundingClientRect(),canvas=document.querySelector('#game-mount canvas')!.getBoundingClientRect();return Math.abs(frame.width-canvas.width)+Math.abs(frame.height-canvas.height);})).toBeLessThan(3);
   await expect.poll(()=>page.evaluate(()=>{const c=document.querySelector<HTMLCanvasElement>('#game-mount canvas')!,r=c.getBoundingClientRect();return Math.abs(r.width/r.height-c.width/c.height);})).toBeLessThan(.01);
   const layout=await page.evaluate(()=>{const rect=(el:Element)=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};};const canvas=document.querySelector<HTMLCanvasElement>('#game-mount canvas')!;return {arena:rect(document.querySelector('.arena-frame')!),canvas:rect(canvas),resolution:{w:canvas.width,h:canvas.height},hud:rect(document.querySelector('.battle-hud')!),keys:Array.from(document.querySelectorAll('[data-touch-action]')).map(rect),width:document.documentElement.scrollWidth};});
   expect(layout.width).toBe(viewport.width);const sideControls=viewport.width>=660&&viewport.height<=520&&viewport.width>viewport.height;expect(layout.arena.w).toBeCloseTo(viewport.width-(sideControls?292:0),0);if(sideControls)expect(layout.arena.x).toBeCloseTo(160,0);expect(layout.arena.h).toBeGreaterThan(viewport.height*(viewport.width>viewport.height?.8:.58));expect(Math.abs(layout.canvas.w/layout.canvas.h-layout.resolution.w/layout.resolution.h)).toBeLessThan(.01);
   for(const button of layout.keys){expect(button.w).toBeGreaterThanOrEqual(44);expect(button.h).toBeGreaterThanOrEqual(44);expect(button.x).toBeGreaterThanOrEqual(0);expect(button.x+button.w).toBeLessThanOrEqual(viewport.width+1);expect(button.y+button.h).toBeLessThanOrEqual(viewport.height+1);const overlap=Math.min(button.x+button.w,layout.hud.x+layout.hud.w)-Math.max(button.x,layout.hud.x),vertical=Math.min(button.y+button.h,layout.hud.y+layout.hud.h)-Math.max(button.y,layout.hud.y);expect(overlap<=0||vertical<=0).toBe(true);}
   await page.screenshot({path:'artifacts/mobile-viewport-'+viewport.width+'x'+viewport.height+'.png',fullPage:true});
  }expect(errors).toEqual([]);
 });
 test('rotating while paused and changing quality redraws a full undistorted viewport',async({page})=>{
  await play(page);await page.locator('[data-action=pause]').click();const time=await page.evaluate(()=>(window as any).__ARENA__.engine.timeMs);await page.setViewportSize({width:844,height:390});await page.locator('[data-action=options]').click();await page.locator('#render-quality').selectOption('sharp');
  await expect.poll(()=>page.evaluate(()=>{const canvas=document.querySelector<HTMLCanvasElement>('#game-mount canvas')!;return canvas.width;})).toBe(1200);expect(await page.evaluate(()=>(window as any).__ARENA__.engine.timeMs)).toBe(time);await page.locator('[data-action=close-modal]').click();await page.locator('[data-action=resume]').click();await page.waitForFunction(()=>(window as any).__ARENA__.engine.timeMs>0);await key(page,'punch').tap();await page.waitForFunction(()=>['punch','runPunch'].includes((window as any).__ARENA__.engine.fighters[0].action));
 });
 test('tutorial labels describe the virtual keys and P1 movement advances the lesson',async({page})=>{
  await play(page,'tutorial');await expect(page.locator('[data-touch-seat]')).toHaveAttribute('data-touch-seat','0');await expect(page.locator('#tutorial')).toContainText('←');const cdp=await page.context().newCDPSession(page),point=await center(page,'right',1);await touches(cdp,'touchStart',[point]);await page.waitForFunction(()=>(window as any).__ARENA__.tutorialStep>=1);await touches(cdp,'touchEnd',[]);await page.screenshot({path:'artifacts/touch-tutorial.png',fullPage:true});
 });
 test('virtual movement releases independently from a connected physical keyboard',async({page})=>{
  await play(page);await prepare(page);const cdp=await page.context().newCDPSession(page),right=await center(page,'right',1);await page.keyboard.down('KeyD');await touches(cdp,'touchStart',[right]);await touches(cdp,'touchEnd',[]);await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].vx>0);await page.keyboard.up('KeyD');await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].vx===0);
 });
});

test('a narrow desktop browser keeps the virtual pad hidden and keyboard movement works',async({page})=>{
 await page.setViewportSize({width:390,height:844});await play(page);await expect(page.locator('.touch-controls')).toBeHidden();await prepare(page);await page.keyboard.down('KeyD');await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].x>510);await page.keyboard.up('KeyD');await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].vx===0);
});
