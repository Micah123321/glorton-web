import {test,expect} from '@playwright/test';
test('a lost finish confirms the saved entry; renaming later does not resubmit',async({page})=>{
 const entry={id:'saved',name:'原始昵称',character:'peach',kills:2,durationMs:1000,createdAt:Date.now()};const attemptedNames:string[]=[],profileNames:string[]=[];
 await page.route('**/api/endurance/start',r=>r.fulfill({json:{runToken:'test-token'}}));
 await page.route('**/api/endurance/finish',r=>{attemptedNames.push(r.request().postDataJSON().name);return r.fulfill(attemptedNames.length===1?{status:503,json:{error:'连接中断'}}:{status:409,json:{error:'本局成绩已提交。',entry}});});
 await page.route('**/api/player',r=>{entry.name=r.request().postDataJSON().name;profileNames.push(entry.name);return r.fulfill({json:{name:entry.name}});});
 await page.route('**/api/leaderboard?*',r=>r.fulfill({json:{entries:[entry]}}));
 await page.goto('/');await page.locator('[data-action=endurance]').click();await page.locator('[data-character=peach]').click();await page.locator('[data-action=map]').click();await page.locator('[data-action=start]').click();
 await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.enduranceKills=2;e.timeMs=1000;e.phase='finished';});
 const form=page.locator('#score-form'),field=page.locator('#score-name'),submit=page.locator('#submit-score'),status=page.locator('#score-status');
 await expect(form).toHaveAttribute('data-state','ready');await field.fill('原始昵称');await submit.click();await expect(form).toHaveAttribute('data-state','failed');await expect(field).toBeEditable();await expect(status).toContainText('连接中断');
 await field.fill('重试时的草稿');await submit.click();await expect(form).toHaveAttribute('data-state','sent');await expect(field).toHaveValue('原始昵称');await expect(submit).toBeDisabled();
 await field.fill('<em>新昵称</em>');await page.getByRole('button',{name:'保存名称'}).click();await expect(status).toContainText('名称已保存');await expect(submit).toBeDisabled();await expect(field).toBeEditable();
 await form.evaluate(f=>(f as HTMLFormElement).requestSubmit());await page.locator('[data-action=leaderboard]').click();await expect(page.locator('.board-table')).toContainText('<em>新昵称</em>');await expect(page.locator('.board-table em')).toHaveCount(0);
 await page.locator('[data-action=close-modal]').click();await expect(field).toHaveValue('<em>新昵称</em>');await expect(submit).toBeDisabled();expect(attemptedNames).toEqual(['原始昵称','重试时的草稿']);expect(profileNames).toEqual(['<em>新昵称</em>']);
});
