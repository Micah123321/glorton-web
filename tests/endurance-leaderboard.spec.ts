import {expect,test,type Page,type Route} from '@playwright/test';
import {compositeScore,scoreBreakdown,type BoardRules,type GlobalScoreEntry,type GlobalLeaderboard} from '../src/leaderboard-rules';

const action=(p:Page,id:string)=>p.locator('[data-action="'+id+'"]');
const result=(p:Page)=>p.getByRole('dialog',{name:'对局结果'});
const rules:BoardRules={opponents:3,stage:'rooftop',stocks:3,itemFrequency:3,starItems:false};
const row:GlobalScoreEntry={id:'score-1',name:'<em>小桃</em>',character:'peach',kills:7,durationMs:65432,createdAt:1730000000000,rules,rank:1,isMine:true,score:compositeScore(7,65432,rules),breakdown:scoreBreakdown(7,65432,rules)};
const board=(entries:GlobalScoreEntry[]=[row]):GlobalLeaderboard=>({entries,personalBest:entries.find(e=>e.isMine)??null,gapToPrevious:null,totalPlayers:entries.length,rulesVersion:'global-v2',verified:false});
const json=(route:Route,data:unknown,status=200)=>route.fulfill({status,json:data});
function gate(){let release!:()=>void;const wait=new Promise<void>(resolve=>{release=resolve;});return {wait,release};}
async function start(page:Page,n:number){
 await page.goto('/');await action(page,'endurance').click();await page.locator('[data-opponents="'+n+'"]').click();
 await expect(page.locator('.slot')).toHaveCount(1+n);await page.locator('[data-character="peach"]').click();
 await page.locator('[data-skin="green"][data-player="0"]').click();await action(page,'map').click();await action(page,'start').click();
 await expect(page.locator('.battle-bar')).toContainText('1 打 '+n);await expect(page.locator('.fighter-hud:not(.vacant)')).toHaveCount(1+n);
}
async function end(page:Page,kills:number){
 await page.waitForFunction(()=>(window as any).__ARENA__?.engine);
 await page.evaluate(k=>{const e=(window as any).__ARENA__.engine;e.enduranceKills=k;e.timeMs=65432;e.phase='finished';},kills);
 await expect(result(page)).toBeVisible();
}

test('result submission retries the same run, stays single-flight and preserves the completed global best',async({page})=>{
 await page.addInitScript(()=>{if(!localStorage.getItem('glorton-rooftop-v1'))localStorage.setItem('glorton-rooftop-v1',JSON.stringify({bestEndurance:80}));});
 const starts:any[]=[],submits:any[]=[],pending=gate();
 await page.route('**/api/endurance/start',r=>{starts.push(r.request().postDataJSON());return json(r,{runToken:'this-run'});});
 await page.route('**/api/endurance/finish',async r=>{submits.push(r.request().postDataJSON());if(submits.length===1)return json(r,{error:'temporary'},503);await pending.wait;return json(r,{entry:row});});
 await page.route('**/api/leaderboard',r=>json(r,board()));
 await start(page,3);const cfg=await page.evaluate(()=>(window as any).__ARENA__.engine.config);
 expect(cfg.ai).toEqual([false,true,true,true]);expect(cfg.teams).toEqual([0,1,1,1]);expect(cfg.skins[0]).toBe('green');expect(new Set(cfg.skins).size).toBe(4);
 await expect.poll(()=>starts.length).toBe(1);expect(starts[0]).toMatchObject({opponents:3,stage:'rooftop',stocks:3,itemFrequency:3,starItems:false,character:'peach'});
 expect(submits).toHaveLength(0);await end(page,7);await expect(page.locator('#endurance-result')).toContainText('1 打 3 · 击落 7 人');await expect(page.locator('.global-result-score')).toContainText('本机新高！');await expect(page.locator('.global-result-score')).toContainText(row.score.toLocaleString('zh-CN')+' 分');
 const field=page.locator('#score-name'),submit=page.locator('#submit-score');await expect(field).toHaveAttribute('maxlength','16');await field.fill('   ');await submit.click();expect(submits).toHaveLength(0);
 await field.fill(' '+row.name+' ');await submit.click();await expect(submit).toHaveText('重试提交');await expect(field).toHaveValue(row.name);await expect(field).toBeEditable();await submit.click();await expect(submit).toBeDisabled();await expect(submit).toHaveText('提交中…');await expect(action(page,'save-player-name')).toBeDisabled();
 pending.release();await expect(submit).toHaveText('已提交');await expect(submit).toBeDisabled();expect(submits).toHaveLength(2);expect(submits[1]).toEqual(submits[0]);expect(submits[1]).toMatchObject({runToken:'this-run',name:row.name,kills:7,durationMs:65432});
 await action(page,'leaderboard').click();await expect(page.locator('[data-filter]')).toHaveCount(0);await expect(page.locator('.gb-row')).toContainText(row.name);await expect(page.locator('.gb-row em')).toHaveCount(0);await expect(page.locator('.gb-personal')).toContainText(row.score.toLocaleString('zh-CN'));await action(page,'close-modal').click();await expect(submit).toBeDisabled();
 await action(page,'select').click();await expect(page.locator('.endurance-best b')).toHaveText(row.score.toLocaleString('zh-CN'));await page.locator('[data-opponents="2"]').click();await expect(page.locator('.endurance-best b')).toHaveText(row.score.toLocaleString('zh-CN'));
 await page.reload();await action(page,'endurance').click();await expect(page.locator('.endurance-best b')).toHaveText(row.score.toLocaleString('zh-CN'));await page.locator('[data-opponents="3"]').click();await expect(page.locator('.endurance-best b')).toHaveText(row.score.toLocaleString('zh-CN'));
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

test('mobile total board recovers from errors and ignores an older refresh response',async({page})=>{
 await page.setViewportSize({width:390,height:844});const blocked=gate(),urls:string[]=[];let calls=0;
 await page.route('**/api/leaderboard',async r=>{urls.push(r.request().url());const call=++calls;if(call===1)return json(r,{error:'offline'},503);if(call===2)return json(r,board([]));if(call===3){await blocked.wait;return json(r,board([{...row,name:'过期响应'}]));}return json(r,board());});
 await page.goto('/');await action(page,'leaderboard').click();const dialog=page.getByRole('dialog',{name:'综合战力总榜'}),output=page.locator('#board-results');
 await expect(dialog).toContainText('每位玩家只展示最高综合积分');await expect(dialog.locator('select,[data-filter]')).toHaveCount(0);await expect(output).toHaveAttribute('data-state','error');
 await output.locator('[data-action=retry-board]').click();await expect(output).toHaveAttribute('data-state','empty');await expect(page.locator('.gb-personal')).toContainText('未上榜');
 await action(page,'retry-board').click();await expect.poll(()=>calls).toBe(3);await expect(output).toHaveAttribute('data-state','loading');await action(page,'retry-board').click();await expect(output).toContainText(row.name);
 const oldResponse=page.waitForResponse(async r=>r.url().endsWith('/api/leaderboard')&&(await r.json()).entries?.[0]?.name==='过期响应');blocked.release();await (await oldResponse).finished();await expect(output).toContainText(row.name);await expect(output).not.toContainText('过期响应');
 await page.locator('.gb-row summary').click();await expect(page.locator('.gb-detail')).toContainText('1:05.432');expect(urls).toHaveLength(4);expect(urls.every(url=>new URL(url).search==='')).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(action(page,'leaderboard')).toBeFocused();
});

test('completed challenges share one local points record while abandoned runs do not replace it',async({page})=>{
 await page.route('**/api/endurance/start',r=>json(r,{runToken:'local-run'}));
 await start(page,1);await end(page,7);const first=compositeScore(7,65432,{...rules,opponents:1});
 expect(await page.evaluate(()=>localStorage.getItem('glorton-global-best-v2'))).toBe(String(first));
 await start(page,3);await end(page,5);const best=compositeScore(5,65432,rules);expect(best).toBeGreaterThan(first);
 await start(page,1);await end(page,1);expect(await page.evaluate(()=>localStorage.getItem('glorton-global-best-v2'))).toBe(String(best));
 await action(page,'restart').click();await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.enduranceKills=100;});await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('glorton-rooftop-v1')!).enduranceRecords['endurance-v3:1:rooftop:3:3:0'])).toBe(100);expect(await page.evaluate(()=>localStorage.getItem('glorton-global-best-v2'))).toBe(String(best));await action(page,'pause').click();await action(page,'home').click();
 await page.reload();await action(page,'endurance').click();await expect(page.locator('.endurance-best b')).toHaveText(best.toLocaleString('zh-CN'));
});

test('legacy kill records stay separate from global points and practice never registers a score',async({page})=>{
 const key='endurance-v2:1:mogadishu:3:5:0';let starts=0,finishes=0;
 await page.addInitScript(({key})=>{if(!localStorage.getItem('glorton-rooftop-v1'))localStorage.setItem('glorton-rooftop-v1',JSON.stringify({bestEndurance:80,enduranceRecords:{[key]:4}}));},{key});
 await page.route('**/api/endurance/start',r=>{starts++;return json(r,{runToken:'unexpected'});});await page.route('**/api/endurance/finish',r=>{finishes++;return json(r,{entry:row});});await page.route('**/api/leaderboard',r=>json(r,board([])));
 await page.goto('/');await action(page,'endurance').click();await expect(page.locator('.endurance-best b')).toHaveText('0');await action(page,'leaderboard').click();await expect(page.locator('.gb-personal')).toContainText('暂无成绩');await expect(page.locator('[data-filter]')).toHaveCount(0);await action(page,'close-modal').click();
 await action(page,'endurance-practice').click();await page.locator('[data-character=peach]').click();await action(page,'map').click();await page.locator('[data-stage=mogadishu]').click();await page.locator('#item-frequency').selectOption('5');await action(page,'start').click();await end(page,6);
 await expect(page.locator('#score-form')).toHaveCount(0);await expect(result(page)).toContainText('自由练习仅保留本机战绩');expect(starts).toBe(0);expect(finishes).toBe(0);
 const saved=await page.evaluate(()=>({settings:JSON.parse(localStorage.getItem('glorton-rooftop-v1')!),points:localStorage.getItem('glorton-global-best-v2')}));expect(saved.settings.bestEndurance).toBe(80);expect(saved.settings.enduranceRecords[key]).toBe(4);expect(saved.settings.enduranceRecords['endurance-v3:1:mogadishu:3:5:0']).toBe(6);expect(saved.points).toBeNull();
 await page.reload();await action(page,'endurance').click();await expect(page.locator('.endurance-best b')).toHaveText('0');
});