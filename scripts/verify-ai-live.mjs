import {chromium} from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const output=path.resolve('artifacts/ai-special-live');await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000},storageState:{cookies:[],origins:[]}});
await context.route('**/*',route=>{const u=new URL(route.request().url());return u.origin==='http://127.0.0.1:5173'||u.protocol==='data:'?route.continue():route.abort();});
const page=await context.newPage(),errors=[],results=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
try{
 for(const character of ['strawberry','peach','trash','coffee','default','aubergine']){
  await page.goto('http://127.0.0.1:5173/');await page.locator('[data-action="solo"]').click();await page.locator('[data-player="0"][data-character="strawberry"]').click();await page.locator('[data-player="1"][data-character="'+character+'"]').click();await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
  await page.waitForFunction(()=>{const a=window.__ARENA__;return a?.engine?.phase==='playing'&&a.engine.timeMs>3100&&a.assets().pending===0;});
  await page.evaluate(character=>{const api=window.__ARENA__,e=api.engine;api.input.reset();e.effects=[];e.projectiles=[];e.specialFields=[];e.explosions=[];e.events=[];
   e.fighters.forEach((f,i)=>Object.assign(f,{x:i===1?650:(character==='coffee'?505:575),y:152.65,vx:0,vy:0,state:'idle',action:'none',actionMs:0,actionFrame:0,grounded:true,platformId:'upper',spawnMs:0,invulnerableMs:0,hitstopMs:0,stunMs:0,downSpecialCooldownMs:0,aiCooldownMs:0,damage:0,fired:false,actionHit:[]}));
   const stats=window.__AI_STATS__={casts:0,releases:0,firstMs:0,start:e.timeMs};const original=e.step.bind(e);e.step=inputs=>{const before=e.fighters[1].action;original(inputs);const f=e.fighters[1];if(before!=='downSpecial'&&f.action==='downSpecial'){stats.casts++;stats.firstMs=e.timeMs-stats.start;}stats.releases+=e.events.filter(v=>v.player===1&&v.kind==='shoot'&&f.action==='downSpecial').length;};
  },character);
  await page.waitForFunction(()=>{const s=window.__AI_STATS__,e=window.__ARENA__.engine;return s.releases===1&&e.fighters[1].actionMs>=250;});
  const state=await page.evaluate(()=>{const api=window.__ARENA__,e=api.engine;e.paused=true;return {stats:window.__AI_STATS__,character:e.fighters[1].character,action:e.fighters[1].action,cooldownMs:e.fighters[1].downSpecialCooldownMs,fields:e.specialFields.length,projectiles:e.projectiles.filter(p=>p.downSpecial).length,assets:api.assets(),performance:api.performance()};});
  assert.equal(state.stats.casts,1);assert.equal(state.stats.releases,1);assert.ok(state.stats.firstMs<=50);assert.ok(state.cooldownMs>0);
  const screenshot=path.join(output,character+'-cpu.png');await page.screenshot({path:screenshot,fullPage:true});results.push({url:page.url(),screenshot,...state});
 }
 assert.deepEqual(errors,[]);await fs.writeFile(path.join(output,'results.json'),JSON.stringify({url:'http://127.0.0.1:5173/',viewport:'1440x1000',isolation:'Fresh browser context; game origin only; synthetic matches; no gameplay keys supplied to CPU.',errors,results},null,2));console.log(JSON.stringify({output,characters:results.map(r=>r.character),errors}));
}catch(error){const state=await page.evaluate(()=>{const a=window.__ARENA__;return {route:a?.route,engine:a?.engine?{phase:a.engine.phase,timeMs:a.engine.timeMs,paused:a.engine.paused,fighters:a.engine.fighters}:null,assets:a?.assets(),text:document.body.innerText};}).catch(e=>({error:String(e)}));await page.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});console.log(JSON.stringify({errors,state}));throw error;}finally{await context.close();await browser.close();}
