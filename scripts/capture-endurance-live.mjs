import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const output=path.resolve('artifacts/endurance-live');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000},storageState:{cookies:[],origins:[]}});
await context.route('**/*',route=>{const u=new URL(route.request().url());return u.origin==='http://127.0.0.1:5173'||u.protocol==='data:'?route.continue():route.abort();});
const page=await context.newPage(),errors=[],results=[];
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
async function capture(name){const shot=path.join(output,name+'.png');await page.screenshot({path:shot,fullPage:true});const bounds=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));assert.equal(bounds.width,bounds.viewport);results.push({url:page.url(),screenshot:shot,...bounds});}
try{
 await page.goto('http://127.0.0.1:5173/');await capture('home-desktop');
 for(const n of [1,2,3]){
  await page.goto('http://127.0.0.1:5173/');await page.locator('[data-action=endurance]').click();await page.locator('[data-opponents="'+n+'"]').click();await page.locator('[data-character=peach]').click();assert.equal(await page.locator('.slot').count(),n+1);await capture('selection-1v'+n);
  if(n===3){await page.setViewportSize({width:390,height:844});await capture('selection-mobile');await page.setViewportSize({width:1440,height:1000});}
  await page.locator('[data-action=map]').click();await page.locator('#stocks').fill('1');await page.locator('#stocks').dispatchEvent('change');await page.locator('#item-frequency').selectOption('0');
  const started=page.waitForResponse(r=>r.url().endsWith('/api/endurance/start'));await page.locator('[data-action=start]').click();assert.equal((await started).status(),201);
  await page.waitForFunction(()=>window.__ARENA__?.engine?.phase==='playing'&&window.__ARENA__.engine.timeMs>600&&window.__ARENA__.assets().pending===0);
  const state=await page.evaluate(()=>{const e=window.__ARENA__.engine;e.paused=true;return {fighters:e.fighters.length,teams:e.config.teams,ai:e.config.ai,stocks:e.config.stocks};});assert.equal(state.fighters,n+1);assert.deepEqual(state.teams,[0,...Array(n).fill(1)]);results.push({bracket:n,...state});await capture('battle-1v'+n);
  if(n===3){await page.setViewportSize({width:390,height:844});await capture('battle-mobile');await page.setViewportSize({width:1440,height:1000});}
  await page.evaluate(()=>{const e=window.__ARENA__.engine;e.config.ai=e.fighters.map(()=>false);for(const f of e.fighters.slice(1))Object.assign(f,{x:e.bounds.right+200,hitstopMs:1000,lastAttacker:0});e.paused=false;});
  await page.waitForFunction(n=>window.__ARENA__.engine.enduranceKills===n,n);
  await page.evaluate(()=>{const e=window.__ARENA__.engine;Object.assign(e.fighters[0],{x:e.bounds.right+200,hitstopMs:1000});});
  await page.waitForFunction(()=>document.querySelector('#score-form')?.dataset.state==='ready');await page.locator('#score-name').fill('联调样本'+n);await page.locator('#submit-score').click();await page.waitForFunction(()=>document.querySelector('#score-form')?.dataset.state==='sent');await capture('result-1v'+n);
  await page.locator('[data-action=leaderboard]').click();await page.waitForFunction(()=>document.querySelector('#board-results')?.dataset.state==='ready');assert.equal(await page.locator('.board-table tbody tr').count(),1);await capture('leaderboard-1v'+n);
  if(n===3){await page.setViewportSize({width:390,height:844});await capture('leaderboard-mobile');await page.setViewportSize({width:1440,height:1000});}
 }
 assert.deepEqual(errors,[]);await writeFile(path.join(output,'results.json'),JSON.stringify({url:'http://127.0.0.1:5173/',isolation:'Fresh browser with no credentials; only game origin allowed. Synthetic matches use dedicated .verification/endurance-live-state D1, separate from persistent .local/state.',errors,results},null,2));console.log(JSON.stringify({output,errors,checks:results.length}));
}finally{await context.close();await browser.close();}
