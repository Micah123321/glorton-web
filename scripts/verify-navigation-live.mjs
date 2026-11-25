import {chromium} from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const output=path.resolve('artifacts/ai-navigation-live');await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000},storageState:{cookies:[],origins:[]}});
await context.route('**/*',route=>{const u=new URL(route.request().url());return u.origin==='http://127.0.0.1:5173'&&!u.pathname.startsWith('/api/')||u.protocol==='data:'?route.continue():route.abort();});
// Keep the Vite connection healthy while holding this test page on one loaded version.
await context.routeWebSocket('**/*',socket=>{const server=socket.connectToServer();server.onMessage(message=>{let type;try{type=JSON.parse(String(message)).type;}catch{}if(type!=='update'&&type!=='full-reload')socket.send(message);});});
const page=await context.newPage(),errors=[],results=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
const cases=[{name:'mogadishu-seam',stage:'mogadishu',from:'fixed4',x:0,to:'fixed3',targetX:-160,cpu:'strawberry',endurance:true},
 {name:'mogadishu-gap',stage:'mogadishu',from:'fixed4',x:146,to:'fixed6',targetX:390,via:'fixed5'},{name:'mogadishu-left',stage:'mogadishu',from:'fixed4',x:40,to:'fixed3',targetX:-120},{name:'rooftop-drop',stage:'rooftop',from:'upper',x:600,to:'roof',targetX:600},{name:'b52-moving',stage:'b52',from:'fixed2',x:305,to:'moving1',targetX:120},{name:'space-drop',stage:'space',from:'moving1',x:-520,to:'fixed5',targetX:-500}];
try{
 for(const s of cases){
  await page.goto('http://127.0.0.1:5173/');await page.locator('[data-action="solo"]').click();await page.locator('[data-player="0"][data-character="peach"]').click();await page.locator('[data-player="1"][data-character="'+(s.cpu??'trash')+'"]').click();await page.locator('[data-action="map"]').click();await page.locator('[data-stage="'+s.stage+'"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
  await page.waitForFunction(()=>{const a=window.__ARENA__;return a?.engine?.phase==='playing'&&a.engine.timeMs>3100&&a.assets().pending===0;});
  await page.evaluate(s=>{const api=window.__ARENA__,e=api.engine;e.paused=true;api.input.reset();e.projectiles=[];e.specialFields=[];e.explosions=[];e.effects=[];e.timeMs=0;e.updatePlatforms();e.config.aiLevels[1]=1;
   for(const [i,f]of e.fighters.entries()){e.respawn(f);const p=e.platforms.find(p=>p.id===(i===1?s.from:s.to));Object.assign(f,{x:i===1?s.x:s.targetX,y:p.y,vx:0,vy:0,grounded:true,platformId:p.id,state:'idle',action:'none',actionMs:0,actionFrame:0,spawnMs:0,invulnerableMs:0,hitstopMs:0,stunMs:0,aiCooldownMs:0,damage:0,downSpecialCooldownMs:0,stocks:99});if(s.endurance){e.config.mode='endurance';e.config.teams=[0,1];f.team=i;f.damage=i===1?85:52;}}
   const trace=window.__NAV_TRACE__={landings:[s.from],transitions:[s.from],started:e.timeMs,done:false,previousDirection:0,lastTurn:-1e9,rapidTurns:0,turns:0};const original=e.step.bind(e);e.step=inputs=>{const before=e.fighters[1].platformId;original(inputs);const f=e.fighters[1],direction=Math.sign(f.vx);if(direction&&trace.previousDirection&&direction!==trace.previousDirection){trace.turns++;if(e.timeMs-trace.lastTurn<200)trace.rapidTurns++;trace.lastTurn=e.timeMs;}if(direction)trace.previousDirection=direction;if(f.platformId!==before)trace.transitions.push(f.platformId);if(f.platformId&&trace.landings.at(-1)!==f.platformId)trace.landings.push(f.platformId);if(f.platformId===s.to){trace.done=true;trace.arrivalMs=e.timeMs-trace.started;e.paused=true;}};
  },s);
  await page.waitForTimeout(80);const before=path.join(output,s.name+'-before.png');await page.screenshot({path:before,fullPage:true});await page.evaluate(()=>window.__ARENA__.engine.paused=false);
  await page.waitForFunction(()=>window.__NAV_TRACE__.done,{},{timeout:12000});
  const result=await page.evaluate(()=>{const api=window.__ARENA__,e=api.engine;return {trace:window.__NAV_TRACE__,fighter:{...e.fighters[1]},assets:api.assets(),performance:api.performance()};});
  assert.equal(result.trace.rapidTurns,0);assert.equal(result.fighter.platformId,s.to);assert.equal(result.fighter.stocks,99);assert.ok(result.trace.arrivalMs<7000);if(s.via)assert.ok(result.trace.landings.includes(s.via));assert.ok(result.trace.transitions.includes(null));
  await page.waitForTimeout(50);const after=path.join(output,s.name+'-after.png');await page.screenshot({path:after,fullPage:true});results.push({scenario:s,url:page.url(),before,after,...result});console.log(JSON.stringify({name:s.name,...result.trace}));
 }
 assert.deepEqual(errors,[]);await fs.writeFile(path.join(output,'results.json'),JSON.stringify({url:'http://127.0.0.1:5173/',viewport:'1440x1000',isolation:'Fresh browser context, game origin only, no API calls, synthetic matches and no CPU keyboard input.',errors,results},null,2));
}catch(error){const state=await page.evaluate(()=>({trace:window.__NAV_TRACE__,fighters:window.__ARENA__?.engine?.fighters})).catch(()=>null);console.log(JSON.stringify({state,errors}));await page.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});throw error;}finally{await context.close();await browser.close();}
