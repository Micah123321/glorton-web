import {test,expect,type APIRequestContext} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {compositeScore,type BoardRules,type GlobalLeaderboard,type ScoreEntry} from '../src/leaderboard-rules';

const rules:BoardRules={opponents:2,stage:'b52',stocks:2,itemFrequency:3,starItems:false};
const query=(r:BoardRules)=>new URLSearchParams(Object.entries(r).map(([k,v])=>[k,String(v)])).toString();
async function submit(request:APIRequestContext,player:string,r:BoardRules,kills:number,durationMs:number,name:string){
 const headers={'X-Player-ID':player};
 const start=await request.post('/api/endurance/start',{headers,data:{...r,character:'coffee'}});expect(start.status()).toBe(201);const {runToken}=await start.json();
 const body={runToken,kills,durationMs,name};const response=await request.post('/api/endurance/finish',{headers,data:body});expect(response.status()).toBe(200);const saved=await response.json();
 expect(saved.score).toBe(compositeScore(kills,durationMs,r));expect(saved.eligible).toBe(true);
 const retry=await request.post('/api/endurance/finish',{headers,data:body});expect(retry.status()).toBe(200);expect(await retry.json()).toEqual(saved);
 expect((await request.post('/api/endurance/finish',{headers,data:{...body,kills:kills+1}})).status()).toBe(409);
 return {...saved.entry,score:saved.score} as ScoreEntry & {score:number};
}

test('real D1 keeps legacy rule queries while the UI ranks each player by their best composite score',async({page,request})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const players=[randomUUID(),randomUUID(),randomUUID()],suffix=players[0].slice(0,4),names=['四击落'+suffix,'<b>五击落</b>'+suffix,'同分更快'+suffix];
 const records:(ScoreEntry & {score:number})[]=[];
 for(const [index,kills,durationMs] of [[0,4,1000],[1,5,1200],[2,5,900]])records.push(await submit(request,players[index],rules,kills,durationMs,names[index]));
 // Match only this test's run IDs; other suites share the isolated service.
 const ids=new Set(records.map(e=>e.id));
 const legacy=await request.get('/api/leaderboard?'+query(rules));expect(legacy.status()).toBe(200);
 expect((await legacy.json()).entries.filter((e:ScoreEntry)=>ids.has(e.id)).map((e:ScoreEntry)=>e.id)).toEqual([records[2].id,records[1].id,records[0].id]);
 const other=await request.get('/api/leaderboard?'+query({...rules,opponents:3}));expect(other.status()).toBe(200);expect((await other.json()).entries.filter((e:ScoreEntry)=>ids.has(e.id))).toEqual([]);
 const stronger={...rules,opponents:3,stocks:1},lower=await submit(request,players[0],stronger,3,1000,names[0]);
 const extraLives={...rules,stocks:9},moreKills=await submit(request,players[0],extraLives,7,1000,names[0]);
 const best=records[0];expect(best.score).toBe(742);expect(lower.score).toBe(680);expect(moreKills.score).toBe(346);
 const headers={'X-Player-ID':players[0]},response=await request.get('/api/leaderboard',{headers});expect(response.status()).toBe(200);const data=await response.json() as GlobalLeaderboard;
 expect(data.personalBest).toMatchObject({id:best.id,kills:4,score:742,rules,isMine:true});expect(data.entries.filter(e=>e.isMine)).toHaveLength(1);
 const owned=new Set([...ids,lower.id,moreKills.id]);expect(data.entries.filter(e=>owned.has(e.id)).map(e=>e.id)).toEqual([records[2].id,records[1].id,best.id]);expect(data.entries.some(e=>e.id===lower.id||e.id===moreKills.id)).toBe(false);
 const legacyAfter=await request.get('/api/leaderboard?'+query(rules));expect((await legacyAfter.json()).entries.some((e:ScoreEntry)=>e.id===records[0].id)).toBe(true);
 await page.addInitScript(id=>localStorage.setItem('glorton-player-browser-v1',id),players[0]);const urls:string[]=[];page.on('request',r=>{if(new URL(r.url()).pathname==='/api/leaderboard')urls.push(r.url());});
 await page.goto('/');await page.locator('[data-action=leaderboard]').click();await expect(page.locator('#board-results')).toHaveAttribute('data-state','ready');await expect(page.locator('[data-filter],.board-panel select')).toHaveCount(0);
 await expect(page.locator('.gb-mine')).toHaveCount(1);await expect(page.locator('.gb-mine')).toContainText(names[0]);await expect(page.locator('.gb-mine .gb-record')).toContainText('4 击落');await expect(page.locator('.gb-personal')).toContainText(data.personalBest!.score.toLocaleString('zh-CN'));
 const escaped=page.locator('.gb-row').filter({hasText:names[1]});await expect(escaped).toHaveCount(1);await expect(escaped.locator('.gb-player bdi')).toHaveText(names[1]);await expect(escaped.locator('.gb-player bdi b')).toHaveCount(0);
 await page.screenshot({path:'artifacts/endurance-d1-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);await page.screenshot({path:'artifacts/endurance-d1-mobile.png',fullPage:true});
 await page.locator('[data-action=retry-board]').click();await expect.poll(()=>urls.length).toBe(2);await expect(page.locator('.gb-mine')).toContainText(names[0]);await page.reload();await page.locator('[data-action=leaderboard]').click();await expect(page.locator('.gb-mine')).toContainText(names[0]);expect(urls).toHaveLength(3);expect(urls.every(url=>new URL(url).search==='')).toBe(true);expect(errors).toEqual([]);
});

test('real ranked result submits its registered rules and remains single-entry after retries',async({page,request})=>{
 const player=randomUUID(),name='实战'+player.slice(0,8);await page.addInitScript(id=>localStorage.setItem('glorton-player-browser-v1',id),player);
 await page.goto('/');await page.locator('[data-action=endurance]').click();await page.locator('[data-opponents="3"]').click();await page.locator('[data-character=peach]').click();await page.locator('[data-action=map]').click();await expect(page.locator('#item-frequency')).toHaveCount(0);await page.locator('#stocks').fill('1');await page.locator('#stocks').dispatchEvent('change');
 const registered=page.waitForResponse(r=>r.url().endsWith('/api/endurance/start'));await page.locator('[data-action=start]').click();const start=await registered;expect(start.status()).toBe(201);const {runToken}=await start.json();const registeredRules:BoardRules={...rules,opponents:3,stage:'rooftop',stocks:1};expect(start.request().postDataJSON()).toMatchObject({...registeredRules,character:'peach'});
 await page.waitForFunction(()=>(window as any).__ARENA__?.engine);await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.enduranceKills=3;e.timeMs=1000;e.phase='finished';});
 await expect(page.locator('#score-form')).toHaveAttribute('data-state','ready');await page.locator('#score-name').fill(name);const submitted=page.waitForResponse(r=>r.url().endsWith('/api/endurance/finish'));await page.locator('#submit-score').click();const finish=await submitted;expect(finish.status()).toBe(200);const saved=await finish.json();await expect(page.locator('#score-form')).toHaveAttribute('data-state','sent');expect(saved.score).toBe(compositeScore(3,1000,registeredRules));expect(saved.eligible).toBe(true);
 const headers={'X-Player-ID':player};const retry=await request.post('/api/endurance/finish',{headers,data:{runToken,name,kills:3,durationMs:1000}});expect(retry.status()).toBe(200);expect(await retry.json()).toEqual(saved);
 const board=await (await request.get('/api/leaderboard',{headers})).json() as GlobalLeaderboard;expect(board.personalBest?.id).toBe(saved.entry.id);expect(board.entries.filter(e=>e.isMine)).toHaveLength(1);
 await page.screenshot({path:'artifacts/endurance-result-submitted.png',fullPage:true});await page.locator('[data-action=leaderboard]').click();await expect(page.locator('.gb-mine')).toContainText(name);await expect(page.locator('.gb-mine')).toHaveCount(1);await page.locator('[data-action=close-modal]').click();await expect(page.locator('#submit-score')).toBeDisabled();await expect(page.locator('#score-name')).toHaveValue(name);
});

test('production Worker serves bundled game and routes missing API paths as JSON',async({request})=>{
 const home=await request.get('http://127.0.0.1:8787/');expect(home.status()).toBe(200);const html=await home.text();expect(html).toContain('/assets/');const asset=html.match(/src="([^"]+\.js)"/)?.[1];expect(asset).toBeTruthy();const bundle=await request.get('http://127.0.0.1:8787'+asset);expect(bundle.ok()).toBeTruthy();expect(await bundle.text()).not.toContain('__ARENA__');
 const missing=await request.get('http://127.0.0.1:8787/api/not-found');expect(missing.status()).toBe(404);expect(missing.headers()['content-type']).toContain('application/json');
});

test('profile rename persists across reloads and later results without duplicate global entries',async({page,request})=>{
 const player=randomUUID(),name='保存'+player.slice(0,8),renamed='更名'+player.slice(0,8),errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(id=>localStorage.setItem('glorton-player-browser-v1',id),player);
 const result=async()=>{
  await page.goto('/');await page.locator('[data-action=endurance]').click();await page.locator('[data-character=peach]').click();await page.locator('[data-action=map]').click();await expect(page.locator('#item-frequency')).toHaveCount(0);
  await page.locator('#stocks').fill('7');await page.locator('#stocks').dispatchEvent('change');await page.locator('[data-action=start]').click();await page.waitForFunction(()=>(window as any).__ARENA__?.engine);
  await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.timeMs=1000;e.enduranceKills=2;e.phase='finished';});await expect(page.locator('#score-form')).toHaveAttribute('data-state','ready');
 };
 await result();await page.locator('#score-name').fill(name);await page.locator('[data-action=save-player-name]').click();await expect(page.locator('#score-status')).toContainText('保存');await page.locator('#submit-score').click();await expect(page.locator('#score-form')).toHaveAttribute('data-state','sent');
 await result();await expect(page.locator('#score-name')).toHaveValue(name);expect(await page.evaluate(()=>localStorage.getItem('glorton-player-browser-v1'))).toBe(player);
 await page.locator('#score-name').fill(renamed);await page.locator('[data-action=save-player-name]').click();await expect(page.locator('#score-status')).toContainText('保存');await page.screenshot({path:'artifacts/player-profile-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'artifacts/player-profile-mobile.png',fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
 await page.locator('#submit-score').click();await expect(page.locator('#score-form')).toHaveAttribute('data-state','sent');await page.locator('[data-action=leaderboard]').click();await expect(page.locator('.gb-mine')).toHaveCount(1);await expect(page.locator('.gb-mine')).toContainText(renamed);
 await result();await expect(page.locator('#score-name')).toHaveValue(renamed);
 const other=await request.post('/api/endurance/start',{headers:{'X-Player-ID':randomUUID()},data:{opponents:1,stage:'rooftop',stocks:7,itemFrequency:3,starItems:false,character:'peach'}});expect(other.status()).toBe(201);expect((await other.json()).playerName).toBe('');expect(errors).toEqual([]);
});
