import {test,expect} from '@playwright/test';

const rules={opponents:2,stage:'b52',stocks:2,itemFrequency:0,starItems:false};
const query=(r=rules)=>new URLSearchParams(Object.entries(r).map(([k,v])=>[k,String(v)])).toString();
test('real Worker and D1 persist, sort and partition scores through the browser',async({page,request})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 for(const [kills,durationMs,name] of [[4,1000,'集成四击落'],[5,1200,'<b>五击落</b>'],[5,900,'集成同分更快']] as const){
  const headers={'X-Player-ID':'00000000-0000-4000-8000-'+String(kills*10000+durationMs).padStart(12,'0')};
  const start=await request.post('/api/endurance/start',{headers,data:{...rules,character:'coffee'}});expect(start.status()).toBe(201);const {runToken}=await start.json();
  const body={runToken,kills,durationMs,name};const submit=await request.post('/api/endurance/finish',{headers,data:body});expect(submit.ok()).toBeTruthy();const saved=await submit.json();
  const retry=await request.post('/api/endurance/finish',{headers,data:body});expect(await retry.json()).toEqual(saved);
  expect((await request.post('/api/endurance/finish',{headers,data:{...body,kills:kills+1}})).status()).toBe(409);
 }
 const entries=(await (await request.get('/api/leaderboard?'+query())).json()).entries;expect(entries.map((e:any)=>e.name)).toEqual(['集成同分更快','<b>五击落</b>','集成四击落']);
 expect((await (await request.get('/api/leaderboard?'+query({...rules,opponents:3}))).json()).entries).toEqual([]);
 await page.goto('/');await page.locator('[data-action=leaderboard]').click();
 await page.locator('[data-filter=opponents]').selectOption('2');await page.locator('[data-filter=stage]').selectOption('b52');await page.locator('[data-filter=stocks]').selectOption('2');await page.locator('[data-filter=itemFrequency]').selectOption('0');
 await expect(page.locator('#board-results')).toHaveAttribute('data-state','ready');await expect(page.locator('.board-table tbody tr')).toHaveCount(3);await expect(page.locator('.board-table tbody tr').first()).toContainText('集成同分更快');await expect(page.locator('.board-table td b b')).toHaveCount(0);
 await page.screenshot({path:'artifacts/endurance-d1-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);await page.screenshot({path:'artifacts/endurance-d1-mobile.png',fullPage:true});
 await page.reload();await page.locator('[data-action=leaderboard]').click();await page.locator('[data-filter=opponents]').selectOption('2');await page.locator('[data-filter=stage]').selectOption('b52');await page.locator('[data-filter=stocks]').selectOption('2');await page.locator('[data-filter=itemFrequency]').selectOption('0');await expect(page.locator('.board-table tbody tr')).toHaveCount(3);expect(errors).toEqual([]);
});

test('real game result submits its registered rules and remains single-entry after retries',async({page,request})=>{
 await page.goto('/');await page.locator('[data-action=endurance]').click();await page.locator('[data-opponents="3"]').click();await page.locator('[data-character=peach]').click();await page.locator('[data-action=map]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('#stocks').fill('1');await page.locator('#stocks').dispatchEvent('change');
 const registered=page.waitForResponse(r=>r.url().endsWith('/api/endurance/start'));await page.locator('[data-action=start]').click();const start=await registered;expect(start.status()).toBe(201);const {runToken}=await start.json();
 await page.waitForFunction(()=>(window as any).__ARENA__?.engine?.phase==='playing');
 await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.config.ai=[false,false,false,false];for(const f of e.fighters.slice(1))Object.assign(f,{x:e.bounds.right+200,hitstopMs:1000,lastAttacker:0});});
 await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.enduranceKills)).toBe(3);
 await page.screenshot({path:'artifacts/endurance-three-battle.png',fullPage:true});
 await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;Object.assign(e.fighters[0],{x:e.bounds.right+200,hitstopMs:1000});});
 await expect(page.locator('#score-form')).toHaveAttribute('data-state','ready');await page.locator('#score-name').fill('三人实战验证');const submitted=page.waitForResponse(r=>r.url().endsWith('/api/endurance/finish'));await page.locator('#submit-score').click();const saved=await (await submitted).json();await expect(page.locator('#score-form')).toHaveAttribute('data-state','sent');
 const browserId=(await page.evaluate(()=>localStorage.getItem('glorton-player-browser-v1')))!;const retry=await request.post('/api/endurance/finish',{headers:{'X-Player-ID':browserId},data:{runToken,name:'三人实战验证',kills:3,durationMs:saved.entry.durationMs}});expect(await retry.json()).toEqual(saved);
 await page.screenshot({path:'artifacts/endurance-result-submitted.png',fullPage:true});await page.locator('[data-action=leaderboard]').click();await expect(page.locator('.board-table')).toContainText('三人实战验证');await expect(page.locator('.board-table tbody tr')).toHaveCount(1);
});

test('production Worker serves bundled game and routes missing API paths as JSON',async({request})=>{
 const home=await request.get('http://127.0.0.1:8787/');expect(home.status()).toBe(200);const html=await home.text();expect(html).toContain('/assets/');const asset=html.match(/src="([^"]+\.js)"/)?.[1];expect(asset).toBeTruthy();const bundle=await request.get('http://127.0.0.1:8787'+asset);expect(bundle.ok()).toBeTruthy();expect(await bundle.text()).not.toContain('__ARENA__');
 const missing=await request.get('http://127.0.0.1:8787/api/not-found');expect(missing.status()).toBe(404);expect(missing.headers()['content-type']).toContain('application/json');
});
