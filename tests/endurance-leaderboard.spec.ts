import {expect,test,type Page,type Route} from '@playwright/test';

const action=(p:Page,id:string)=>p.locator('[data-action="'+id+'"]');
const result=(p:Page)=>p.getByRole('dialog',{name:'对局结果'});
const row={id:'score-1',name:'<em>小桃</em>',character:'peach',kills:7,durationMs:65432,createdAt:1730000000000};
const json=(route:Route,data:unknown,status=200)=>route.fulfill({status,json:data});
function gate(){let release!:()=>void;const wait=new Promise<void>(resolve=>{release=resolve;});return {wait,release};}
async function start(page:Page,n:number){
 await page.goto('/');await action(page,'endurance').click();await page.locator('[data-opponents="'+n+'"]').click();
 await expect(page.locator('.slot')).toHaveCount(1+n);await page.locator('[data-character="peach"]').click();
 await page.locator('[data-skin="green"][data-player="0"]').click();await action(page,'map').click();await action(page,'start').click();
 await expect(page.locator('.battle-bar')).toContainText('1 打 '+n);await expect(page.locator('.fighter-hud:not(.vacant)')).toHaveCount(1+n);
}
async function end(page:Page,kills:number){
 await page.evaluate(k=>{const e=(window as any).__ARENA__.engine;e.enduranceKills=k;e.timeMs=65432;e.phase='finished';},kills);
 await expect(result(page)).toBeVisible();
}

test('result submission retries the same run, stays single-flight and preserves rule-specific records',async({page})=>{
 await page.addInitScript(()=>{if(!localStorage.getItem('glorton-rooftop-v1'))localStorage.setItem('glorton-rooftop-v1',JSON.stringify({bestEndurance:80}));});
 const starts:any[]=[],submits:any[]=[],pending=gate();
 await page.route('**/api/endurance/start',r=>{starts.push(r.request().postDataJSON());return json(r,{runToken:'this-run'});});
 await page.route('**/api/endurance/finish',async r=>{submits.push(r.request().postDataJSON());if(submits.length===1)return json(r,{error:'temporary'},503);await pending.wait;return json(r,{entry:row});});
 await page.route('**/api/leaderboard?*',r=>json(r,{entries:[row]}));
 await start(page,3);const cfg=await page.evaluate(()=>(window as any).__ARENA__.engine.config);
 expect(cfg.ai).toEqual([false,true,true,true]);expect(cfg.teams).toEqual([0,1,1,1]);expect(cfg.skins[0]).toBe('green');expect(new Set(cfg.skins).size).toBe(4);
 await expect.poll(()=>starts.length).toBe(1);expect(starts[0]).toMatchObject({opponents:3,stage:'rooftop',stocks:3,itemFrequency:3,starItems:false,character:'peach'});
 expect(submits).toHaveLength(0);await end(page,7);await expect(page.locator('#endurance-result')).toContainText('1 打 3 · 新纪录！ · 最高纪录 7');
 const field=page.locator('#score-name'),submit=page.locator('#submit-score');await expect(field).toHaveAttribute('maxlength','16');await field.fill('   ');await submit.click();expect(submits).toHaveLength(0);
 await field.fill(' 小桃 ');await submit.click();await expect(submit).toHaveText('重试提交');await expect(field).toHaveValue('小桃');await expect(field).toBeEditable();await submit.click();await expect(submit).toBeDisabled();await expect(submit).toHaveText('提交中…');await expect(action(page,'save-player-name')).toBeDisabled();
 pending.release();await expect(submit).toHaveText('已提交');await expect(submit).toBeDisabled();expect(submits).toHaveLength(2);expect(submits[1]).toEqual(submits[0]);expect(submits[1]).toMatchObject({runToken:'this-run',name:'小桃',kills:7,durationMs:65432});
 await action(page,'leaderboard').click();await expect(page.locator('[data-filter="opponents"]')).toHaveValue('3');await expect(page.locator('.board-table')).toContainText(row.name);await expect(page.locator('.board-table em')).toHaveCount(0);await action(page,'close-modal').click();await expect(submit).toBeDisabled();
 await action(page,'select').click();await expect(page.locator('.endurance-best b')).toHaveText('7');await page.locator('[data-opponents="2"]').click();await expect(page.locator('.endurance-best b')).toHaveText('0');
 await page.reload();await action(page,'endurance').click();await expect(page.locator('.endurance-best b')).toHaveText('0');await page.locator('[data-opponents="3"]').click();await expect(page.locator('.endurance-best b')).toHaveText('7');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('glorton-rooftop-v1')!).bestEndurance)).toBe(80);
});

test('a saved name returns after replay and reload without submitting a score',async({page})=>{
 await page.setViewportSize({width:390,height:844});const pending=gate(),saves:string[]=[],players:string[]=[];let profile='<b>初名</b>',finishes=0;
 await page.route('**/api/endurance/start',r=>{players.push(r.request().headers()['x-player-id']);return json(r,{runToken:'run-'+players.length,playerName:profile});});
 await page.route('**/api/player',async r=>{expect(r.request().method()).toBe('POST');expect(r.request().headers()['x-player-id']).toBe(players[0]);const {name}=r.request().postDataJSON();saves.push(name);if(saves.length===1)return json(r,{error:'暂时离线'},503);await pending.wait;profile=name;return json(r,{name:profile});});
 await page.route('**/api/endurance/finish',r=>{finishes++;return json(r,{entry:row});});
 await start(page,1);await end(page,2);const field=page.locator('#score-name'),save=action(page,'save-player-name'),submit=page.locator('#submit-score'),status=page.locator('#score-status');
 await expect(field).toHaveValue(profile);await expect(field).toBeFocused();await expect(page.locator('#score-help')).toContainText('同一浏览器和同一 IP');
 await field.fill('  ');await save.click();expect(saves).toHaveLength(0);await field.fill(' <em>新名</em> ');await save.click();await expect(status).toContainText('名称保存失败：暂时离线');await expect(field).toBeEditable();await expect(submit).toBeEnabled();
 await save.click();await expect(save).toHaveText('保存中…');await expect(save).toBeDisabled();await expect(submit).toBeDisabled();await expect(field).not.toBeEditable();
 await page.locator('#score-form').evaluate(f=>(f as HTMLFormElement).requestSubmit());pending.release();await expect(status).toContainText('名称已保存');await expect(submit).toBeEnabled();await expect(field).toHaveValue('<em>新名</em>');expect(saves).toEqual(['<em>新名</em>','<em>新名</em>']);expect(finishes).toBe(0);
 expect(await result(page).evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);await action(page,'restart').click();await end(page,1);await expect(field).toHaveValue(profile);
 await start(page,1);await end(page,1);await expect(field).toHaveValue(profile);expect(players).toHaveLength(3);expect(players[0]).toBeTruthy();expect(new Set(players).size).toBe(1);
});

test('a delayed profile save never changes the restarted result or its draft',async({page})=>{
 const pending=gate();let runs=0,saves=0;
 await page.route('**/api/endurance/start',r=>json(r,{runToken:'run-'+(++runs),playerName:'玩家'+runs}));
 await page.route('**/api/player',async r=>{saves++;await pending.wait;return json(r,{name:'旧局名称'});});
 await start(page,1);await end(page,1);const field=page.locator('#score-name'),save=action(page,'save-player-name');await expect(field).toHaveValue('玩家1');await field.fill('旧局名称');await save.click();await expect.poll(()=>saves).toBe(1);
 await action(page,'restart').click();await end(page,1);await expect(field).toHaveValue('玩家2');await field.fill('新局草稿');const response=page.waitForResponse(r=>r.url().endsWith('/api/player'));pending.release();await (await response).finished();await expect(field).toHaveValue('新局草稿');await expect(page.locator('#score-status')).not.toContainText('名称已保存');await expect(save).toBeEnabled();
});

test('a delayed token from an abandoned game never replaces the restarted game token',async({page})=>{
 const first=gate(),tokens:string[]=[];let n=0;
 await page.route('**/api/endurance/start',async r=>{const index=++n;if(index===1)await first.wait;return json(r,{runToken:'attempt-'+index,playerName:'玩家'+index});});
 await page.route('**/api/endurance/finish',r=>{tokens.push(r.request().postDataJSON().runToken);return json(r,{entry:row});});
 await start(page,2);await expect.poll(()=>n).toBe(1);await action(page,'pause').click();await action(page,'restart').click();await expect.poll(()=>n).toBe(2);await end(page,2);await expect(page.locator('#score-form')).toHaveAttribute('data-state','ready');
 const oldResponse=page.waitForResponse(async r=>r.url().endsWith('/api/endurance/start')&&(await r.json()).runToken==='attempt-1');first.release();await oldResponse;await expect(page.locator('#score-name')).toHaveValue('玩家2');
 await page.locator('#score-name').fill('挑战者');await page.locator('#submit-score').click();await expect(page.locator('#score-form')).toHaveAttribute('data-state','sent');expect(tokens).toEqual(['attempt-2']);
});

test('start failure keeps the fight and replay available without a late score submission',async({page})=>{
 let finishes=0;await page.route('**/api/endurance/start',r=>json(r,{error:'挑战创建较频繁，请稍后再试。'},429));await page.route('**/api/endurance/finish',r=>{finishes++;return json(r,{entry:row});});await start(page,1);await end(page,1);
 await expect(page.locator('#score-form')).toHaveAttribute('data-state','offline');await expect(page.locator('#score-status')).toContainText('挑战创建较频繁');await expect(page.locator('#submit-score')).toBeDisabled();await action(page,'restart').click();await expect(page.locator('.fighter-hud:not(.vacant)')).toHaveCount(2);await expect(result(page)).toHaveCount(0);expect(finishes).toBe(0);
});

test('mobile leaderboard filters all rules and ignores slow responses after changing bracket',async({page})=>{
 await page.setViewportSize({width:390,height:844});const blocked=gate(),queries:URLSearchParams[]=[];let calls=0;
 await page.route('**/api/leaderboard?*',async r=>{const q=new URL(r.request().url()).searchParams;queries.push(q);calls++;if(calls===1)return json(r,{error:'offline'},503);if(calls===2)return json(r,{entries:[]});if(q.get('opponents')==='2'){await blocked.wait;return json(r,{entries:[{...row,name:'过期的双人榜'}]});}return json(r,{entries:[row]});});
 await page.goto('/');await action(page,'leaderboard').click();const board=page.getByRole('dialog',{name:'耐力排行榜'}),output=page.locator('#board-results');await expect(board).toContainText('每位玩家仅展示本规则最佳成绩');await expect(board).toContainText('同分用时少');await expect(output).toHaveAttribute('data-state','error');await action(page,'retry-board').click();await expect(output).toHaveAttribute('data-state','empty');
 const filter=(name:string)=>board.locator('[data-filter="'+name+'"]');await filter('opponents').selectOption('2');await expect(output).toHaveAttribute('data-state','loading');await expect.poll(()=>queries.some(q=>q.get('opponents')==='2')).toBe(true);await filter('opponents').selectOption('3');await expect(output).toContainText(row.name);
 const oldResponse=page.waitForResponse(r=>new URL(r.url()).searchParams.get('opponents')==='2');blocked.release();await (await oldResponse).finished();await expect(output).toContainText(row.name);await expect(output).not.toContainText('过期的双人榜');
 await filter('stage').selectOption('space');await filter('stocks').selectOption('4');await filter('itemFrequency').selectOption('0');await filter('starItems').check();await expect.poll(()=>Object.fromEntries(queries[queries.length-1])).toEqual({opponents:'3',stage:'space',stocks:'4',itemFrequency:'0',starItems:'true'});await expect(output).toContainText('1:05.432');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);await page.keyboard.press('Escape');await expect(board).toHaveCount(0);await expect(action(page,'leaderboard')).toBeFocused();
});

test('home leaderboard remembers a submitted challenge and edited filters after reload',async({page})=>{
 await page.route('**/api/endurance/start',r=>json(r,{runToken:'remembered-run'}));await page.route('**/api/endurance/finish',r=>json(r,{entry:row}));await page.route('**/api/leaderboard?*',r=>json(r,{entries:[row]}));
 await page.goto('/');await action(page,'endurance').click();await page.locator('[data-opponents="3"]').click();await page.locator('[data-character=peach]').click();await action(page,'map').click();await page.locator('[data-stage=mogadishu]').click();await page.locator('#item-frequency').selectOption('5');await action(page,'start').click();await end(page,7);await page.locator('#score-name').fill('挑战者');await page.locator('#submit-score').click();await expect(page.locator('#score-form')).toHaveAttribute('data-state','sent');await action(page,'home').click();await action(page,'leaderboard').click();
 await expect(page.locator('[data-filter=opponents]')).toHaveValue('3');await expect(page.locator('[data-filter=stage]')).toHaveValue('mogadishu');await expect(page.locator('[data-filter=itemFrequency]')).toHaveValue('5');await expect(page.locator('.board-table')).toContainText(row.name);
 await page.locator('[data-filter=stocks]').selectOption('5');await page.reload();await action(page,'leaderboard').click();await expect(page.locator('[data-filter=stocks]')).toHaveValue('5');await expect(page.locator('[data-filter=stage]')).toHaveValue('mogadishu');
});

test('existing records open their rules and challenger names align with the table header',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('glorton-rooftop-v1',JSON.stringify({enduranceRecords:{'endurance-v2:1:mogadishu:3:5:0':4}})));
 await page.route('**/api/leaderboard?*',r=>json(r,{entries:[{...row,name:'作者',character:'aubergine',kills:4,durationMs:65383}]}));
 await page.goto('/');await action(page,'leaderboard').click();await expect(page.locator('[data-filter=stage]')).toHaveValue('mogadishu');await expect(page.locator('[data-filter=itemFrequency]')).toHaveValue('5');await expect(page.locator('.board-table')).toContainText('作者');
 for(const width of [1440,390]){await page.setViewportSize({width,height:width===1440?1000:844});const alignment=await page.locator('.board-table').evaluate(table=>{const header=table.querySelector('thead tr')!.children[1].getBoundingClientRect();const centers=Array.from(table.querySelectorAll('tbody td:nth-child(2) b,tbody td:nth-child(2) small')).map(el=>{const range=document.createRange();range.selectNodeContents(el);const rect=range.getBoundingClientRect();return rect.x+rect.width/2;});return {header:header.x+header.width/2,centers};});for(const center of alignment.centers)expect(Math.abs(center-alignment.header)).toBeLessThan(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);await page.screenshot({path:'artifacts/board-centered-'+width+'.png',fullPage:true});}
});
