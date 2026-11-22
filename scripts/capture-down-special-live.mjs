import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
const output=path.resolve('artifacts/down-special-live');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000},storageState:{cookies:[],origins:[]}});
await context.route('**/*',route=>{const u=new URL(route.request().url());return u.origin==='http://127.0.0.1:5173'||u.protocol==='data:'?route.continue():route.abort();});
const page=await context.newPage(),errors=[],results=[];
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
try {
 for(const character of ['strawberry','peach','trash','coffee','default','aubergine']){
  await page.goto('http://127.0.0.1:5173/');await page.locator('[data-action="versus"]').click();
  if(character==='strawberry')await page.screenshot({path:path.join(output,'selection-desktop.png'),fullPage:true});
  await page.locator('[data-player="0"][data-character="'+character+'"]').click();await page.locator('[data-player="1"][data-character="peach"]').click();
  await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
  await page.waitForFunction(()=>{const api=window.__ARENA__;return api?.engine?.phase==='playing'&&api.engine.timeMs>3100&&api.assets().pending===0;});
  await page.evaluate(character=>{const api=window.__ARENA__,e=api.engine;api.input.reset();e.projectiles=[];e.specialFields=[];e.effects=[];e.explosions=[];e.fighters.forEach((f,i)=>Object.assign(f,{x:i===0?(character==='aubergine'?620:500):740,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',facing:i===0?1:-1,invulnerableMs:0,spawnMs:0,stunMs:0,hitstopMs:0,state:'idle',action:'none',actionMs:0,actionFrame:0,downSpecialCooldownMs:0,damage:0,fired:false,actionHit:[]}));},character);
  await page.keyboard.down('KeyS');await page.waitForTimeout(60);await page.keyboard.press('KeyK');await page.keyboard.up('KeyS');
  await page.waitForFunction(character=>{const e=window.__ARENA__.engine;return character==='coffee'?e.fighters[0].actionMs>=200&&e.effects.some(v=>v.kind==='coffeeDash'):character==='aubergine'?e.projectiles.filter(p=>p.downSpecial).length===5&&e.projectiles[0].ageMs>=50:e.specialFields.some(v=>v.ageMs>=200);},character);
  const state=await page.evaluate(()=>{const api=window.__ARENA__,e=api.engine;e.paused=true;return {character:e.fighters[0].character,action:e.fighters[0].action,cooldown:e.fighters[0].downSpecialCooldownMs,fields:structuredClone(e.specialFields),projectiles:structuredClone(e.projectiles),assets:api.assets(),performance:api.performance()};});
  assert.equal(state.action,'downSpecial');assert.ok(state.cooldown>0);assert.equal(state.assets.pending,0);
  const shot=path.join(output,character+'-desktop.png');await page.screenshot({path:shot,fullPage:true});results.push({url:page.url(),viewport:'1440x1000',screenshot:shot,...state});
  if(character==='default'){
   await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(output,'electric-mobile.png'),fullPage:true});
   const bounds=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth,skills:[...document.querySelectorAll('.hud-skill:not(.vacant-skill)')].map(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth,name:el.textContent}))}));assert.equal(bounds.width,390);assert.ok(bounds.skills.every(b=>b.scrollWidth<=b.width+1));results.push({viewport:'390x844',...bounds});await page.setViewportSize({width:1440,height:1000});
  }
 }
 assert.deepEqual(errors,[]);
 await writeFile(path.join(output,'results.json'),JSON.stringify({url:'http://127.0.0.1:5173/',isolation:'Fresh ephemeral browser context with no credentials, only the game origin allowed; synthetic matches.',errors,results},null,2));
 console.log(JSON.stringify({output,characters:results.filter(r=>r.character).map(r=>r.character),errors}));
} finally {await context.close();await browser.close();}
