import {test,expect} from '@playwright/test';

test('profile validation blocks blank and control-character names before network writes',async({page})=>{
 const writes:string[]=[];
 await page.route('**/api/endurance/start',route=>route.fulfill({json:{runToken:'synthetic-profile-validation',playerName:''}}));
 await page.route('**/api/player',async route=>{writes.push(route.request().postData()??'');await route.fulfill({json:{name:'有效昵称'}});});
 await page.goto('/');await page.locator('[data-action=endurance]').click();await page.locator('[data-character=peach]').click();await page.locator('[data-action=map]').click();await page.locator('[data-action=start]').click();
 await page.waitForFunction(()=>(window as any).__ARENA__?.engine);await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.timeMs=1000;e.enduranceKills=2;e.phase='finished';});
 await expect(page.locator('#score-form')).toHaveAttribute('data-state','ready');
 const name=page.locator('#score-name'),save=page.locator('[data-action=save-player-name]');
 for(const value of ['   ','bad\u0001name']){await name.fill(value);await save.click();expect(await name.evaluate((el:HTMLInputElement)=>el.validity.valid)).toBe(false);expect(writes).toEqual([]);}
 await name.fill('有效昵称');expect(await name.evaluate((el:HTMLInputElement)=>el.validity.valid)).toBe(true);await save.click();await expect(page.locator('#score-status')).toContainText('名称已保存');expect(writes).toHaveLength(1);expect(JSON.parse(writes[0])).toMatchObject({name:'有效昵称'});
});
