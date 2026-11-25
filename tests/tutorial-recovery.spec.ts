import {test,expect,type Page} from '@playwright/test';

const lesson=(page:Page,id:string)=>expect(page.locator('#tutorial')).toHaveAttribute('data-lesson',id);
async function ready(page:Page){await page.waitForFunction(()=>{const e=(window as any).__ARENA__?.engine,f=e?.fighters[0];return e?.phase==='playing'&&f.grounded&&f.action==='none'&&f.spawnMs===0&&f.stunMs===0&&f.hitstopMs===0;});}
async function reachRecovery(page:Page){
  await page.goto('/');await page.locator('[data-action=tutorial]').click();await ready(page);
  await page.keyboard.down('KeyD');await lesson(page,'jump');await page.keyboard.up('KeyD');
  await page.keyboard.press('KeyW');await lesson(page,'double');
  await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return !f.grounded&&f.vy>=-2;});
  await page.keyboard.press('KeyW');await lesson(page,'punch');await page.keyboard.press('KeyJ');await lesson(page,'ranged');await ready(page);
  await page.keyboard.press('KeyK');await lesson(page,'down');await ready(page);
  await page.keyboard.press('KeyQ');await lesson(page,'super');await ready(page);
  await page.keyboard.press('KeyR');await lesson(page,'shield');await ready(page);
  await page.keyboard.down('ShiftLeft');await lesson(page,'dodge');await page.keyboard.down('KeyA');await lesson(page,'recover');
  await page.keyboard.up('KeyA');await page.keyboard.up('ShiftLeft');await ready(page);
  expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].platformId)).toBe('left');
  await page.evaluate(()=>{const e=(window as any).__ARENA__.engine,step=e.step.bind(e);(window as any).__recoveryEvidence=[];e.step=(...args:any[])=>{step(...args);const f=e.fighters[0];if(document.querySelector('#tutorial')?.getAttribute('data-lesson')==='recover')(window as any).__recoveryEvidence.push({action:f.action,y:f.y,grounded:f.grounded,platform:f.platformId,roofY:e.platforms.find((p:any)=>p.id==='roof').y});};});
}

test.beforeEach(async({page})=>{
  await page.route('**/api/**',r=>r.fulfill({status:200,json:{entries:[]}}));
  await page.routeWebSocket(new RegExp('^ws:'),socket=>{const server=socket.connectToServer();server.onMessage(message=>{try{if(['update','full-reload'].includes(JSON.parse(String(message)).type))return;}catch{}socket.send(message);});});
});

for(const jumpFirst of [false,true])test.describe(jumpFirst?'touch jump before recovery':'keyboard direct recovery',()=>{
  test.use(jumpFirst?{hasTouch:true,isMobile:true,viewport:{width:390,height:844}}:{viewport:{width:1440,height:1000}});
  test('returns from the starting low platform using an actual up special',async({page})=>{
    const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});await reachRecovery(page);
    if(jumpFirst){
      await page.locator('[data-touch-action=up]').tap();
      await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine,f=e.fighters[0];return !f.grounded&&f.y<e.platforms.find((p:any)=>p.id==='roof').y-5;});
      await expect(page.locator('#tutorial')).toHaveAttribute('data-part','1');
      await page.locator('[data-touch-action=upSpecial]').tap();
    }else await page.keyboard.press('KeyE');
    await expect(page.locator('#tutorial')).toHaveAttribute('data-part','2');
    await page.screenshot({path:'artifacts/recovery-'+(jumpFirst?'jump-touch':'direct-desktop')+'-cast.png',fullPage:true});
    await page.keyboard.down('KeyD');await lesson(page,'drop');await page.keyboard.up('KeyD');
    const evidence=await page.evaluate(()=>(window as any).__recoveryEvidence);
    expect(evidence.some((f:any)=>f.action==='upSpecial'&&(!jumpFirst||f.y<f.roofY))).toBe(true);
    expect(evidence.some((f:any)=>f.grounded&&f.platform==='roof')).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await page.screenshot({path:'artifacts/recovery-'+(jumpFirst?'jump-touch':'direct-desktop')+'-landed.png',fullPage:true});expect(errors).toEqual([]);
  });
});

test('jumping onto the roof alone, or casting only after landing there, does not complete recovery',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await reachRecovery(page);
  await page.keyboard.press('KeyW');await page.keyboard.down('KeyD');
  await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return f.grounded&&f.platformId==='roof';});await page.keyboard.up('KeyD');
  await lesson(page,'recover');await expect(page.locator('#tutorial')).toHaveAttribute('data-part','1');
  await page.keyboard.press('KeyE');await ready(page);await lesson(page,'recover');await expect(page.locator('#tutorial')).toHaveAttribute('data-part','1');
  await page.screenshot({path:'artifacts/recovery-jump-only-blocked.png',fullPage:true});
  await page.locator('[data-action=retry-lesson]').click();await ready(page);
  expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].platformId)).toBe('left');
  await page.keyboard.press('KeyE');await expect(page.locator('#tutorial')).toHaveAttribute('data-part','2');
  await page.keyboard.down('KeyD');await lesson(page,'drop');await page.keyboard.up('KeyD');expect(errors).toEqual([]);
});

test('modern input and capped stock coefficient are described precisely',async({page})=>{
  await page.goto('/');await page.locator('[data-action=controls]').click();
  await expect(page.locator('#input-mode-help')).toContainText('地面同时按上方向＋拳可出上勾拳');
  await expect(page.locator('#input-mode-help')).toContainText('单按上方向立即跳跃');
  await expect(page.locator('#input-mode-help')).toContainText('下＋左/右＋特殊出终极技');
  await expect(page.locator('.combo-row')).toHaveCount(3);
  await page.screenshot({path:'artifacts/modern-controls-copy.png',fullPage:true});await page.keyboard.press('Escape');
  await page.locator('[data-action=endurance]').click();await page.locator('[data-character=default]').click();await page.locator('[data-action=map]').click();
  await expect(page.locator('.ranked-rule-note')).toContainText('1–2命封顶，3命起递减');
  await page.screenshot({path:'artifacts/stock-coefficient-copy.png',fullPage:true});
});
