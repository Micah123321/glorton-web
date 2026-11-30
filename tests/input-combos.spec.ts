import {test,expect,type Page} from '@playwright/test';

async function play(page:Page){
 await page.goto('/');await page.locator('[data-action=versus]').click();
 await page.locator('[data-player="0"][data-character=peach]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character=peach]').click();
 await page.locator('[data-action=map]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action=start]').click();
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__?.engine;return e?.phase==='playing'&&e.timeMs>700;});
 await page.evaluate(()=>{
  const e=(window as any).__ARENA__.engine,step=e.step.bind(e);(window as any).__comboEvidence=[];
  e.step=(...args:any[])=>{step(...args);if(args[0]?.[0]?.specialPressed){const f=e.fighters[0];(window as any).__comboEvidence.push({action:f.action,upReady:f.upSpecialReady,downCooldown:f.downSpecialCooldownMs,superCooldown:f.superSpecialCooldownMs,facing:f.facing});}};
 });
}
async function prepare(page:Page){
 await page.evaluate(()=>{
  const e=(window as any).__ARENA__.engine;e.config.ai=e.fighters.map(()=>false);
  e.platforms=[{id:'combo-floor',x:100,y:200,width:900,height:20,oneWay:false,dx:0,dy:0}];e.updatePlatforms=()=>{};
  e.projectiles=[];e.superAttacks=[];e.specialFields=[];e.explosions=[];e.effects=[];
  e.fighters.forEach((f:any,i:number)=>Object.assign(f,{x:i?850:400,y:200,vx:0,vy:0,grounded:true,platformId:'combo-floor',state:'idle',action:'none',actionMs:0,actionFrame:0,spawnMs:0,stunMs:0,hitstopMs:0,invulnerableMs:5000,downSpecialCooldownMs:0,superSpecialCooldownMs:0,upSpecialReady:true,jumpCount:0,dropMs:0,fired:false,actionHit:[]}));
  (window as any).__comboEvidence=[];
 });
}
async function castEvidence(page:Page,action:string,direction=0){
 await expect.poll(()=>page.evaluate(()=>(window as any).__comboEvidence.length)).toBe(1);
 const [cast]=await page.evaluate(()=>(window as any).__comboEvidence);expect(cast.action).toBe(action);
 if(action==='upSpecial')expect(cast.upReady).toBe(false);
 if(action==='downSpecial')expect(cast.downCooldown).toBeGreaterThan(0);
 if(action==='superSpecial')expect(cast.superCooldown).toBeGreaterThan(0);
 if(direction)expect(cast.facing).toBe(direction);
}
async function released(page:Page){
 await page.evaluate(async()=>{const e=(window as any).__ARENA__.engine,start=e.timeMs;while(e.timeMs<start+100)await new Promise(requestAnimationFrame);});
 expect(await page.evaluate(()=>(window as any).__comboEvidence.length)).toBe(1);
}
test.beforeEach(async({page})=>{await page.route('**/api/**',r=>r.fulfill({status:200,json:{entries:[]}}));});

test('real keyboard direction chords and E/Q/R shortcuts cast once with resource consumption',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await play(page);
 for(const [keys,action,direction] of [
  [['KeyW','KeyK'],'upSpecial',0],[['KeyS','KeyK'],'downSpecial',0],
  [['KeyS','KeyA','KeyK'],'superSpecial',-1],[['KeyS','KeyD','KeyK'],'superSpecial',1],
  [['KeyE'],'upSpecial',0],[['KeyQ'],'downSpecial',0],[['KeyR'],'superSpecial',0],
 ] as const){
  await prepare(page);for(const key of keys)await page.keyboard.down(key);
  await castEvidence(page,action,direction);for(const key of [...keys].reverse())await page.keyboard.up(key);await released(page);
 }
 expect(errors).toEqual([]);
});

test.describe('real multi-touch direction chords',()=>{
 test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
 test('movement plus remote casts all directional skills without tapping shortcuts',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await play(page);const cdp=await page.context().newCDPSession(page);
  for(const [directions,action,facing] of [[['up'],'upSpecial',0],[['down'],'downSpecial',0],[['down','left'],'superSpecial',-1],[['down','right'],'superSpecial',1]] as const){
   await prepare(page);
   const points=[];for(const [i,name] of [...directions,'special'].entries()){const rect=await page.locator('[data-touch-action="'+name+'"]').boundingBox();if(!rect)throw Error('Missing touch key '+name);points.push({x:rect.x+rect.width/2,y:rect.y+rect.height/2,id:i+1});}
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points.slice(0,-1)});
   if(action==='upSpecial')await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].jumpCount===1);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points});
   await castEvidence(page,action,facing);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await expect(page.locator('[data-touch-action].pressed')).toHaveCount(0);await released(page);
  }
  expect(errors).toEqual([]);
 });
});

test('both input modes show directional combos and update them after rebinding',async({page})=>{
 await page.goto('/');await page.locator('[data-action=controls]').click();
 for(const mode of ['modern','classic']){await page.locator('#input-mode').selectOption(mode);await expect(page.locator('.combo-row')).toHaveCount(3);await expect(page.locator('.combo-row').filter({hasText:'终极技组合'})).toContainText('S + (A / D) + K');}
 await page.locator('[data-bind-player="0"][data-bind-action=special]').click();await page.keyboard.press('Semicolon');
 for(const mode of ['modern','classic']){await page.locator('#input-mode').selectOption(mode);await expect(page.locator('.combo-row').filter({hasText:'上招组合'})).toContainText('W + ;');await expect(page.locator('.combo-row').filter({hasText:'终极技组合'})).toContainText('S + (A / D) + ;');}
});
