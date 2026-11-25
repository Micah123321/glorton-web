import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const origin=process.env.ARENA_URL??'http://127.0.0.1:5173';
const output=path.resolve(process.env.ARENA_REPORT??'artifacts/skill-balance/live');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000},storageState:{cookies:[],origins:[]}});
await context.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin||u.protocol==='data:'?r.continue():r.abort();});
// Pin the loaded source during verification; parallel edits must not reload the match.
await context.routeWebSocket('**/*',socket=>{const server=socket.connectToServer();server.onMessage(message=>{let event;try{event=JSON.parse(String(message));}catch{}if(event?.type!=='update'&&event?.type!=='full-reload')socket.send(message);});});
const page=await context.newPage(),errors=[],results=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
try{
for(const [character,upper,damage]of [['strawberry',true,26],['default',true,26],['coffee',false,30],['trash',false,14],['aubergine',false,28]]){
 await page.goto(origin);await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="'+character+'"]').click();await page.locator('[data-player="1"][data-character="peach"]').click();await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();await page.waitForFunction(()=>window.__ARENA__?.engine?.timeMs>3200);
 await page.evaluate(({character,upper})=>{const api=window.__ARENA__,e=api.engine;api.input.reset();e.fighters.forEach((f,i)=>Object.assign(f,{x:i?(upper?800:character==='aubergine'?620:575):500,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',facing:1,damage:0,combo:2,state:'idle',action:'none',actionMs:0,actionFrame:0,actionHit:[],invulnerableMs:0,spawnMs:0,hitstopMs:0,stunMs:0,downSpecialCooldownMs:0,upSpecialReady:true}));
 const step=e.step.bind(e);e.step=(inputs)=>{if(upper){const[a,b]=e.fighters;const active=a.action==='upSpecial'&&a.actionFrame>=(character==='strawberry'?10:11);if(active&&b.damage===0)Object.assign(b,{x:a.x+60,y:a.y-20,vy:a.vy,grounded:false,platformId:null});}step(inputs);};
 },{character,upper});
 await page.keyboard.down(upper?'KeyW':'KeyS');await page.keyboard.press('KeyK');await page.keyboard.up(upper?'KeyW':'KeyS');
 if(character==='trash'){await page.waitForFunction(()=>window.__ARENA__.engine.specialFields.some(f=>f.kind==='vortex'&&f.ageMs>350));await page.evaluate(()=>window.__ARENA__.engine.paused=true);await page.screenshot({path:path.join(output,'trash-radius.png'),fullPage:true});await page.evaluate(()=>window.__ARENA__.engine.paused=false);}
 await page.waitForFunction(d=>window.__ARENA__.engine.fighters[1].damage===d,damage,{timeout:5000});await page.waitForFunction(d=>document.getElementById('damage-1')?.textContent===d+'%',damage);
 const state=await page.evaluate(()=>{const api=window.__ARENA__,e=api.engine;e.paused=true;return {fighters:e.fighters.map(f=>({damage:f.damage,character:f.character,action:f.action,frame:f.actionFrame})),assets:api.assets()};});assert.equal(state.fighters[0].damage,0);assert.equal(state.assets.misses,0);await page.screenshot({path:path.join(output,character+'.png'),fullPage:true});results.push({character,damage,...state});
 if(character==='trash'){await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(output,'trash-mobile.png'),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);await page.setViewportSize({width:1440,height:1000});}
}
assert.deepEqual(errors,[]);await writeFile(path.join(output,'results.json'),JSON.stringify({url:origin,errors,results},null,2));console.log(JSON.stringify({output,errors,results:results.map(r=>({character:r.character,damage:r.damage}))}));
}finally{await context.close();await browser.close();}
