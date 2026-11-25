import {test,expect,type Page} from '@playwright/test';

const action=(p:Page,id:string)=>p.locator(`[data-action="${id}"]`);
const card=(p:Page,id:number,ch:string)=>p.locator(`[data-player="${id}"][data-character="${ch}"]`);
const field=(p:Page,id:number,f:string)=>p.locator(`[data-slot="${id}"][data-field="${f}"]`);
async function selection(p:Page,mode:string){await p.goto('/');await action(p,mode).click();}
async function go(p:Page){await action(p,'map').click();await action(p,'start').click();await p.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.phase==='playing'&&e.timeMs>700;});}
async function knockout(p:Page,id:number,killer:number|null){await p.evaluate(([id,killer])=>{const e=(window as any).__ARENA__.engine,f=e.fighters[id!];f.x=10000;f.lastAttacker=killer;},[id,killer]);}
function errors(p:Page){const out:string[]=[];p.on('pageerror',e=>out.push(e.message));p.on('console',m=>{if(m.type()==='error')out.push(m.text());});p.on('response',r=>{if(r.status()>=400)out.push(`${r.status()} ${r.url()}`);});return out;}

test('four seats carry independent teams, colors and CPU levels into a timed stage and ranked result',async({page})=>{
 const issues=errors(page);await selection(page,'versus');await expect(page.locator('.fighter-card')).toHaveCount(6);
 await card(page,0,'strawberry').click();await card(page,1,'strawberry').click();await expect(page.locator('[data-player="1"][data-skin="blue"]')).toHaveAttribute('aria-pressed','true');await page.locator('[data-player="1"][data-skin="orange"]').click();
 await field(page,2,'role').selectOption('cpu');await card(page,2,'coffee').click();await field(page,2,'level').selectOption('20');await field(page,2,'team').selectOption('0');
 await field(page,3,'role').selectOption('human');await card(page,3,'aubergine').click();await page.screenshot({path:'artifacts/full-four-select.png',fullPage:true});
 await action(page,'map').click();await expect(page.locator('[data-stage]')).toHaveCount(4);await page.locator('[data-stage] img').evaluateAll(imgs=>Promise.all(imgs.map(img=>(img as HTMLImageElement).decode())));await page.locator('[data-stage="space"]').click();await page.locator('[data-rule="time"]').click();await page.locator('#time-limit').fill('90');await page.locator('#item-frequency').selectOption('5');await page.screenshot({path:'artifacts/full-four-map.png',fullPage:true});
 await action(page,'start').click();await page.waitForFunction(()=>!!(window as any).__ARENA__.engine);const cfg=await page.evaluate(()=>(window as any).__ARENA__.engine.config);
 expect(cfg).toMatchObject({characters:['strawberry','strawberry','coffee','aubergine'],ai:[false,false,true,false],teams:[0,1,0,3],skins:['red','orange','red','red'],aiLevels:[7,7,20,7],rule:'time',stage:'space',itemFrequency:5,timeLimitMs:90000});
 await expect(page.locator('.fighter-hud:not(.vacant)')).toHaveCount(4);await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.phase==='playing'&&e.timeMs>800;});await page.screenshot({path:'artifacts/full-four-battle.png',fullPage:true});
 await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;[2,1,2,5].forEach((v,i)=>{e.fighters[i].score=v;e.fighters[i].kills=v;});e.remainingMs=e.stepMs;});
 await expect(page.getByRole('dialog',{name:'对局结果'})).toBeVisible();await expect(page.locator('[data-rank="1"]')).toHaveAttribute('data-player','3');await expect(page.locator('[data-rank="2"]')).toHaveCount(2);await expect(page.locator('[data-rank="4"]')).toHaveAttribute('data-player','1');await page.screenshot({path:'artifacts/full-rank.png',fullPage:true});expect(issues).toEqual([]);
});

test('disabled middle slot preserves physical P4 controls and stock elimination order',async({page})=>{
 await selection(page,'versus');await card(page,0,'default').click();await card(page,1,'peach').click();await field(page,3,'role').selectOption('human');await card(page,3,'trash').click();await action(page,'map').click();await page.locator('#stocks').fill('1');await page.locator('#item-frequency').selectOption('0');await action(page,'start').click();await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.phase==='playing'&&e.timeMs>1200;});
 await expect(page.locator('[data-seat="2"]')).toHaveClass(/vacant/);const before=await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[2].x);await page.keyboard.down('Digit6');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[2].x)).toBeGreaterThan(before+4);await page.keyboard.up('Digit6');
 await knockout(page,1,0);await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[1].stocks)).toBe(0);await knockout(page,2,0);await expect(page.locator('[data-rank="2"]')).toHaveAttribute('data-player','3');await expect(page.locator('[data-rank="3"]')).toHaveAttribute('data-player','1');
});

test('tutorial advances only through real actions, acknowledges a ring-out, and exits',async({page})=>{
 const issues=errors(page);await selection(page,'tutorial');const progress=page.locator('#tutorial');await expect(progress).toHaveAttribute('data-step','0');await expect(progress).toContainText('1/10');
 const ready=()=>page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine,f=e.fighters[0];return f.grounded&&f.action==='none'&&f.spawnMs<=0&&f.stunMs<=0&&!e.effects.some((v:any)=>v.kind==='superCast');});
 const blocked=async(step:string)=>{const time=await page.evaluate(()=>(window as any).__ARENA__.engine.timeMs);await page.waitForFunction(t=>(window as any).__ARENA__.engine.timeMs>t+100,time);await expect(progress).toHaveAttribute('data-step',step);};
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.phase==='playing'&&e.fighters[0].grounded;});await page.keyboard.press('KeyJ');await expect(progress).toHaveAttribute('data-step','0');
 await page.keyboard.down('KeyD');await expect(progress).toHaveAttribute('data-step','1');await page.keyboard.up('KeyD');await page.keyboard.press('KeyW');await expect(progress).toHaveAttribute('data-step','2');
 await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return !f.grounded&&f.jumpCount===1&&f.vy>=-2;});await page.keyboard.press('KeyW');await expect(progress).toHaveAttribute('data-step','3');
 await page.keyboard.press('KeyJ');await expect(progress).toHaveAttribute('data-step','4');await ready();
 await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs=60000);await page.keyboard.press('KeyK');await expect(progress).toHaveAttribute('data-step','5');await expect(progress).toContainText('6/10 · 下招');
 expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs)).toBe(0);
 await ready();await page.keyboard.press('KeyK');await blocked('5');await ready();
 await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs=60000);await page.keyboard.down('KeyS');await page.keyboard.press('KeyK');await page.keyboard.up('KeyS');await blocked('5');
 await page.evaluate(()=>{const f=(window as any).__ARENA__.engine.fighters[0];f.downSpecialCooldownMs=0;f.superSpecialCooldownMs=60000;});await ready();await page.keyboard.down('KeyS');await page.keyboard.press('KeyK');await page.keyboard.up('KeyS');await expect(progress).toHaveAttribute('data-step','6');await expect(progress).toContainText('7/10 · 终极技');
 expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs)).toBeGreaterThan(0);expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].superSpecialCooldownMs)).toBe(0);
 await ready();await page.keyboard.press('KeyK');await blocked('6');await ready();
 await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].superSpecialCooldownMs=60000);await page.keyboard.down('KeyS');await page.keyboard.down('KeyD');await page.keyboard.press('KeyK');await page.keyboard.up('KeyD');await page.keyboard.up('KeyS');await blocked('6');
 await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].superSpecialCooldownMs=0);await ready();await page.keyboard.down('KeyS');await page.keyboard.down('KeyD');await page.keyboard.press('KeyK');await page.keyboard.up('KeyD');await page.keyboard.up('KeyS');await expect(progress).toHaveAttribute('data-step','7');
 expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].superSpecialCooldownMs)).toBeGreaterThan(0);
 await ready();await page.keyboard.down('ShiftLeft');await expect(progress).toHaveAttribute('data-step','8');await page.keyboard.down('KeyA');await expect(progress).toHaveAttribute('data-step','9');await page.keyboard.up('KeyA');await page.keyboard.up('ShiftLeft');
 await page.screenshot({path:'artifacts/full-tutorial.png',fullPage:true});await knockout(page,1,0);await expect(page.getByRole('dialog',{name:'教程完成'})).toBeVisible();await action(page,'home').click();await expect(action(page,'tutorial')).toBeVisible();expect(issues).toEqual([]);
});

test('endurance renews its opponent and saves the highest actual knockout count',async({page})=>{
 await selection(page,'endurance');await card(page,0,'coffee').click();await go(page);
 for(let i=1;i<=2;i++){await knockout(page,1,0);await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.enduranceKills)).toBe(i);}
 await expect(page.locator('#match-clock')).toContainText('Lv. 3');await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.fighters[0].stocks=1;});await knockout(page,0,1);await expect(page.locator('#endurance-result')).toContainText('最高纪录 2');await page.screenshot({path:'artifacts/full-endurance.png',fullPage:true});
 await page.reload();await action(page,'endurance').click();await expect(page.locator('.endurance-best')).toContainText('2');
});

test('legacy keyboard settings upgrade in place on a narrow viewport',async({page})=>{
 await page.setViewportSize({width:390,height:844});const issues=errors(page);await page.goto('/');await page.evaluate(()=>localStorage.setItem('glorton-rooftop-v1',JSON.stringify({bindings:[{left:'KeyA',right:'KeyD',up:'KeyW',down:'KeyS',punch:'KeyV',special:'KeyK',shield:'ShiftLeft'},{left:'ArrowLeft',right:'ArrowRight',up:'ArrowUp',down:'ArrowDown',punch:'KeyI',special:'KeyO',shield:'KeyL'}],volume:.41,muted:true})));await page.reload();
 await action(page,'controls').click();await expect(page.locator('.key-edit')).toHaveCount(28);await expect(page.locator('[data-bind-player="0"][data-bind-action="punch"]')).toHaveText('V');await page.locator('[data-bind-player="3"][data-bind-action="shield"]').click();await page.keyboard.press('KeyX');await expect(page.locator('[data-bind-player="3"][data-bind-action="shield"]')).toHaveText('X');await expect(page.locator('#volume')).toHaveValue('41');expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);await page.screenshot({path:'artifacts/full-controls-mobile.png',fullPage:true});
 await page.reload();await action(page,'controls').click();await expect(page.locator('[data-bind-player="3"][data-bind-action="shield"]')).toHaveText('X');expect(issues).toEqual([]);
});
