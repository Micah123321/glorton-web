import {test,expect,type Page} from '@playwright/test';

const action=(p:Page,id:string)=>p.locator(`[data-action="${id}"]`);
const card=(p:Page,id:number,ch:string)=>({click:async()=>{if(id>0)await p.locator(`[data-edit-player="${id}"]`).first().click();await p.locator(`[data-player="${id}"][data-character="${ch}"]`).click();}});
const field=(p:Page,id:number,f:string)=>p.locator(`[data-slot="${id}"][data-field="${f}"]`);
async function selection(p:Page,mode:string){await p.goto('/');await action(p,mode).click();}
async function knockout(p:Page,id:number,killer:number|null){await p.evaluate(([id,killer])=>{const e=(window as any).__ARENA__.engine,f=e.fighters[id!];f.x=10000;f.lastAttacker=killer;},[id,killer]);}
function errors(p:Page){const out:string[]=[];p.on('pageerror',e=>out.push(e.message));p.on('console',m=>{if(m.type()==='error')out.push(m.text());});p.on('response',r=>{if(r.status()>=400)out.push(`${r.status()} ${r.url()}`);});return out;}

test('four seats carry independent teams, colors and CPU levels into a timed stage and ranked result',async({page})=>{
 const issues=errors(page);await selection(page,'versus');await expect(page.locator('.fighter-card')).toHaveCount(6);
 await card(page,0,'strawberry').click();await card(page,1,'strawberry').click();await expect(page.locator('[data-player="1"][data-skin="blue"]')).toHaveAttribute('aria-pressed','true');await page.locator('[data-player="1"][data-skin="orange"]').click();
 await field(page,2,'role').selectOption('cpu');await card(page,2,'coffee').click();const difficulty=field(page,2,'level');await expect(difficulty.locator('option')).toHaveText(['简单','普通','困难','噩梦']);await expect(difficulty).toHaveValue('7');await difficulty.selectOption({label:'噩梦'});await field(page,2,'team').selectOption('0');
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

// Tutorial completion is covered by tutorial-ultimate.spec.ts on keyboard and touch.
// Ranked endurance submission and persistence are covered by endurance-d1.spec.ts.
test('endurance renews opponents and reports the actual knockout count',async({page})=>{
 const issues=errors(page);await selection(page,'endurance');await expect(page.locator('.slot-fields').last()).toContainText('简单起步 · 每 5 次 KO 升一档，最高噩梦');await card(page,0,'coffee').click();await action(page,'map').click();await expect(page.locator('#item-frequency')).toHaveCount(0);await action(page,'start').click();await page.waitForFunction(()=>(window as any).__ARENA__.engine?.phase==='playing');
 for(let i=1;i<=2;i++){await knockout(page,1,0);await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.enduranceKills)).toBe(i);await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[1].stocks)).toBeGreaterThan(0);}
 await expect(page.locator('#match-clock')).toHaveText('简单 · 2 KO');await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].stocks=1);await knockout(page,0,1);await expect(page.locator('#endurance-result')).toContainText('击落 2 人');await expect(page.locator('#score-form')).toHaveAttribute('data-state','ready');await page.screenshot({path:'artifacts/full-endurance.png',fullPage:true});expect(issues).toEqual([]);
});
test('legacy keyboard settings upgrade in place on a narrow viewport',async({page})=>{
 await page.setViewportSize({width:390,height:844});const issues=errors(page);await page.goto('/');await page.evaluate(()=>localStorage.setItem('glorton-rooftop-v1',JSON.stringify({bindings:[{left:'KeyA',right:'KeyD',up:'KeyW',down:'KeyS',punch:'KeyV',special:'KeyK',shield:'ShiftLeft'},{left:'ArrowLeft',right:'ArrowRight',up:'ArrowUp',down:'ArrowDown',punch:'KeyI',special:'KeyO',shield:'KeyL'}],volume:.41,muted:true})));await page.reload();
 await action(page,'controls').click();await expect(page.locator('.key-edit')).toHaveCount(40);await expect(page.locator('[data-bind-player="0"][data-bind-action="punch"]')).toHaveText('V');await page.locator('[data-bind-player="3"][data-bind-action="shield"]').click();await page.keyboard.press('KeyX');await expect(page.locator('[data-bind-player="3"][data-bind-action="shield"]')).toHaveText('X');await expect(page.locator('#volume')).toHaveValue('41');expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);await page.screenshot({path:'artifacts/full-controls-mobile.png',fullPage:true});
 await page.reload();await action(page,'controls').click();await expect(page.locator('[data-bind-player="3"][data-bind-action="shield"]')).toHaveText('X');expect(issues).toEqual([]);
});
