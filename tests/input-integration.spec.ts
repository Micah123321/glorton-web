import {test,expect} from '@playwright/test';
for(const mode of ['modern','classic'] as const)test(mode+' event timestamps and held direction semantics survive delayed delivery without repeating attacks',async({page})=>{
 await page.goto('/');await page.locator('[data-action=controls]').click();await page.locator('#input-mode').selectOption(mode);await page.keyboard.press('Escape');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="strawberry"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="peach"]').click();await page.locator('[data-action="map"]').click();await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e?.phase==='playing'&&e.timeMs>700;});
 await page.evaluate(()=>{const now=performance.now();const up=new KeyboardEvent('keydown',{code:'KeyW'});Object.defineProperty(up,'timeStamp',{value:now-100});const special=new KeyboardEvent('keydown',{code:'KeyK'});Object.defineProperty(special,'timeStamp',{value:now-20});window.dispatchEvent(up);window.dispatchEvent(special);});
 await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].action)).toBe(mode==='modern'?'upSpecial':'special');
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'继续战斗'}).click();await page.waitForTimeout(650);
 await page.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyJ',repeat:true})));await page.waitForTimeout(80);expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].action)).toBe('none');
});
