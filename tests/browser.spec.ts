import {test,expect,type Page} from '@playwright/test';
async function start(page:Page,mode='versus'){
 await page.goto('/');await page.locator('[data-action="'+mode+'"]').click();
 await expect(page.locator('[data-action="map"]')).toBeDisabled();
 await page.locator('[data-player="0"][data-character="strawberry"]').click();
 await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="peach"]').click();
 await page.locator('[data-action="map"]').click();await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e?.phase==='playing'&&e.timeMs>3100;});
}
async function arrange(page:Page){await page.waitForTimeout(50);await page.evaluate(()=>{const api=(window as any).__ARENA__;api.input.reset();const e=api.engine;e.fighters.forEach((f:any,i:number)=>Object.assign(f,{x:i===0?510:545,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',facing:i===0?1:-1,invulnerableMs:0,spawnMs:0,stunMs:0,hitstopMs:0,state:'idle',action:'none',actionMs:0,actionFrame:0,jumpCount:0,upSpecialReady:true,damage:0,fired:false,actionHit:[]}));});}
test('full desktop flow, keyboard combat, pause, result and ten restarts',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 await start(page);await expect(page.locator('canvas')).toHaveCount(1);await arrange(page);
 await page.keyboard.press('KeyJ');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[1].damage)).toBeGreaterThan(0);
 await arrange(page);await page.keyboard.down('KeyA');await page.keyboard.down('ArrowRight');await page.waitForTimeout(200);await page.keyboard.up('KeyA');await page.keyboard.up('ArrowRight');
 const pos=await page.evaluate(()=>(window as any).__ARENA__.engine.fighters.map((f:any)=>f.x));expect(pos[0]).toBeLessThan(510);expect(pos[1]).toBeGreaterThan(545);
 await arrange(page);await page.keyboard.press('Numpad1');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].damage)).toBeGreaterThan(0);
 await arrange(page);await page.keyboard.down('KeyW');await page.waitForTimeout(110);await page.keyboard.up('KeyW');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].y)).toBeLessThan(150);
 await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'游戏暂停'})).toBeVisible();const before=await page.evaluate(()=>(window as any).__ARENA__.snapshot());await page.waitForTimeout(200);const after=await page.evaluate(()=>(window as any).__ARENA__.snapshot());expect(after).toEqual(before);
 await page.getByRole('button',{name:'继续战斗'}).click();await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await expect(page.getByRole('dialog',{name:'游戏暂停'})).toBeVisible();await page.getByRole('button',{name:'继续战斗'}).click();
 await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;const f=e.fighters[1];f.stocks=1;f.x=1200;f.lastAttacker=0;});await expect(page.getByRole('dialog',{name:'对局结果'})).toBeVisible();await expect(page.getByText('玩家一，拿下屋顶！')).toBeVisible();await page.screenshot({path:'artifacts/result-desktop.png',fullPage:true});
 await page.getByRole('button',{name:'再来一局'}).click();
 for(let i=0;i<10;i++){await page.waitForTimeout(80);await page.keyboard.press('Escape');await page.getByRole('button',{name:'重新开始',exact:true}).click();await expect(page.locator('canvas')).toHaveCount(1);const snap=await page.evaluate(()=>(window as any).__ARENA__.snapshot());expect(snap.fighters.map((f:any)=>f.stocks)).toEqual([3,3]);expect(snap.projectiles).toHaveLength(0);}
 expect(errors).toEqual([]);
});
test('key rebinding, conflict feedback, audio and storage survive reload',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'操作指南'}).click();await page.getByRole('button',{name:'双人 · 无小键盘'}).click();await expect(page.locator('[data-bind-player="1"][data-bind-action="punch"]')).toHaveText('I');
 await page.locator('[data-bind-player="0"][data-bind-action="punch"]').click();await page.keyboard.press('KeyA');await expect(page.locator('#binding-message')).toContainText('已被使用');await page.keyboard.press('Semicolon');await expect(page.locator('[data-bind-player="0"][data-bind-action="punch"]')).toHaveText(';');
 await page.locator('#volume').fill('60');await page.getByRole('button',{name:'关闭',exact:true}).click();await page.getByRole('button',{name:'关闭声音',exact:true}).click();await page.reload();await expect(page.getByRole('button',{name:'开启声音',exact:true})).toBeVisible();await page.getByRole('button',{name:'操作指南'}).click();await expect(page.locator('#volume')).toHaveValue('60');await expect(page.locator('[data-bind-player="0"][data-bind-action="punch"]')).toHaveText(';');
});
test('solo opponent fights without player input',async({page})=>{await start(page,'solo');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].damage),{timeout:12000}).toBeGreaterThan(0);});
test('narrow layout and selection cards keep readable separated content',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.goto('/');expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);await page.screenshot({path:'artifacts/home-mobile.png',fullPage:true});
 await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="strawberry"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="strawberry"]').click();
 const overlap=await page.locator('.fighter-card').evaluateAll(cards=>cards.some(c=>{const a=c.querySelector('.fighter-art')!.getBoundingClientRect(),b=c.querySelector('.fighter-name')!.getBoundingClientRect();return a.bottom>b.top;}));expect(overlap).toBe(false);await page.screenshot({path:'artifacts/select-mobile.png',fullPage:true});
 await page.locator('[data-action="map"]').click();await page.locator('[data-action="start"]').click();await page.waitForTimeout(4200);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);await page.screenshot({path:'artifacts/battle-mobile.png',fullPage:true});
});

test('production build loads the real static bundle without development hooks',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 await page.goto('http://127.0.0.1:5174/');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="strawberry"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="peach"]').click();await page.locator('[data-action="map"]').click();await page.locator('[data-action="start"]').click();await page.waitForTimeout(4200);await expect(page.locator('canvas')).toHaveCount(1);expect(await page.evaluate(()=>'__ARENA__' in window)).toBe(false);await page.screenshot({path:'artifacts/production-battle.png',fullPage:true});expect(errors).toEqual([]);
});
