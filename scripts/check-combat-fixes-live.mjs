import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const target='http://127.0.0.1:5173';
const dir='artifacts/combat-fixes/live';
fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const results=[];
try {
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  const context=await browser.newContext({viewport,hasTouch:viewport.width<500,isMobile:viewport.width<500});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());if(m.text().startsWith('PRELOAD'))console.log(m.text());});
  await page.route('**/api/**',route=>route.fulfill({status:200,contentType:'application/json',body:'{"entries":[]}'}));
  await page.route('**/*',route=>{const u=new URL(route.request().url());return u.hostname==='127.0.0.1'?route.fallback():route.abort();});
  await page.routeWebSocket(/ws:\/\/127\.0\.0\.1:5173/,socket=>{const server=socket.connectToServer();server.onMessage(message=>{try{const event=JSON.parse(String(message));if(event.type==='update'||event.type==='full-reload')return;}catch{}socket.send(message);});});
  await page.goto(target);
  await page.locator('[data-action="versus"]').click();
  await page.locator('[data-player="0"][data-character="coffee"]').click();
  await page.locator('[data-edit-player="1"]').first().click();
  await page.locator('[data-player="1"][data-character="peach"]').click();
  await page.locator('[data-action="map"]').click();
  await page.locator('#item-frequency').selectOption('0');
  await page.locator('[data-action="start"]').click();
  await page.waitForFunction(()=>window.__ARENA__?.engine?.timeMs>100&&window.__ARENA__.assets().pending===0);
  await page.evaluate(async()=>{
   const a=window.__ARENA__,e=a.engine;e.paused=true;a.input.reset();
   const assetUrl=performance.getEntriesByType('resource').map(entry=>entry.name).find(url=>new URL(url).pathname==='/src/game/original-assets.ts');
   const assets=await import(assetUrl??'/src/game/original-assets.ts');await assets.loadOriginalAssets(e.fighters,true);
   console.log('PRELOAD',JSON.stringify({assetUrl,active:a.assets(),loaded:assets.originalAssetStatus()}));
   if(a.assets().pinned!==assets.originalAssetStatus().pinned)throw Error('Asset module instance mismatch');
   e.config.ai=e.fighters.map(()=>false);
   window.resetCombat=(character)=>{
    e.paused=true;a.input.reset();e.projectiles=[];e.superAttacks=[];e.specialFields=[];e.explosions=[];e.effects=[];
    e.fighters.forEach((f,i)=>Object.assign(f,{character:i===0?character:'peach',x:i===0?480:730,y:152.65,vx:0,vy:0,facing:i===0?1:-1,grounded:true,platformId:'upper',state:'idle',action:'none',actionMs:0,actionFrame:0,spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,damage:0,combo:2,shield:100,stocks:9,actionHit:[],fired:false,downSpecialCooldownMs:0,superSpecialCooldownMs:0,voidMs:0,electricMs:0,jumpCount:0,targetId:null}));
    const snapshot=e.exportState();for(const m of snapshot.memory){m.previous={left:false,right:false,down:false,shield:false,jump:false,punch:false,special:false,upModifier:false};m.buffered=undefined;m.defenseLockMs=0;}e.importState(snapshot);
   };
   window.resetCombat('coffee');
   const original=e.step.bind(e);
   e.step=(...args)=>{original(...args);const phase=window.checkPhase;
    if(phase==='coffee'&&e.effects.some(f=>f.kind==='coffeeBurst')){e.paused=true;window.checkPhase='coffee-held';}
    if(phase==='swords'&&e.projectiles.some(p=>p.rainSuper&&p.ageMs>=50)){e.paused=true;window.checkPhase='swords-held';}
   };
  });
  const press=async(action,key)=>{if(viewport.width<500)await page.locator('[data-touch-action="'+action+'"]').tap();else await page.keyboard.press(key);};
  await page.evaluate(()=>{window.checkPhase='coffee';window.__ARENA__.engine.paused=false;});
  await press('special','KeyK');
  await page.waitForFunction(()=>window.checkPhase==='coffee-held');
  const coffee=await page.evaluate(()=>{const e=window.__ARENA__.engine;return {damage:e.fighters[1].damage,radius:e.effects.find(f=>f.kind==='coffeeBurst').size};});
  assert.deepEqual(coffee,{damage:12,radius:42});
  await page.screenshot({path:dir+'/coffee-'+viewport.width+'.png',fullPage:true});
  await page.evaluate(()=>{window.resetCombat('trash');const e=window.__ARENA__.engine;Object.assign(e.fighters[0],{y:70,grounded:false,platformId:null,state:'air',hitstopMs:1000});e.paused=false;window.checkPhase='air';});
  await page.waitForFunction(()=>document.querySelector('#down-special-0 span')?.textContent==='需落地');
  await page.evaluate(()=>{window.__ARENA__.engine.fighters[0].hitstopMs=0;});
  await press('downSpecial','KeyQ');
  await page.waitForTimeout(50);
  const air=await page.evaluate(()=>{const e=window.__ARENA__.engine;e.paused=true;const f=e.fighters[0];return {action:f.action,cd:f.downSpecialCooldownMs,fields:e.specialFields.length,hud:document.querySelector('#down-special-0 span').textContent};});
  assert.equal(air.action,'none');assert.equal(air.cd,0);assert.equal(air.fields,0);assert.equal(air.hud,'需落地');
  await page.screenshot({path:dir+'/air-ground-skill-'+viewport.width+'.png',fullPage:true});
  await page.evaluate(()=>{window.resetCombat('trash');window.__ARENA__.engine.paused=false;window.checkPhase='vortex';});
  await press('downSpecial','KeyQ');
  await page.waitForFunction(()=>{const e=window.__ARENA__.engine;return e.specialFields.length&&e.fighters[0].action==='none';});
  const vortex=await page.evaluate(()=>{const e=window.__ARENA__.engine;e.paused=true;return {action:e.fighters[0].action,age:e.specialFields[0].ageMs};});
  assert.ok(vortex.age<750);
  await page.screenshot({path:dir+'/vortex-free-'+viewport.width+'.png',fullPage:true});
  await page.evaluate(()=>{window.resetCombat('aubergine');window.checkPhase='swords';window.__ARENA__.engine.paused=false;});
  await press('superSpecial','KeyR');
  await page.waitForFunction(()=>window.checkPhase==='swords-held');
  const swords=await page.evaluate(()=>{const e=window.__ARENA__.engine,a=e.superAttacks.find(a=>a.kind==='swordRain');window.swordAnchor={x:a.x,y:a.y,facing:a.facing};return {y:a.y,ownerY:e.fighters[0].y,rows:e.projectiles.filter(p=>p.rainSuper).map(p=>p.y)};});
  assert.ok(Math.abs(swords.ownerY-swords.y-52)<.001);assert.equal(swords.rows.length,5);assert.ok(Math.abs(Math.max(...swords.rows)-Math.min(...swords.rows)-96)<.001);
  await page.screenshot({path:dir+'/sword-rows-'+viewport.width+'.png',fullPage:true});
  const locked=await page.evaluate(async()=>{const e=window.__ARENA__.engine,{idleInput}=await import('/src/game/model.ts');e.paused=false;window.checkPhase='turn';for(let n=0;n<40;n++)e.step([{...idleInput(),left:true},idleInput()]);e.paused=true;const a=e.superAttacks.find(a=>a.kind==='swordRain');return {anchor:window.swordAnchor,current:{x:a.x,y:a.y,facing:a.facing},facing:e.fighters[0].facing,waves:a.wavesEmitted};});
  assert.deepEqual(locked.current,locked.anchor);assert.equal(locked.facing,-1);assert.ok(locked.waves>=2);
  await page.screenshot({path:dir+'/sword-turn-'+viewport.width+'.png',fullPage:true});
  const layout=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,hud:!!document.querySelector('.battle-hud'),assets:window.__ARENA__.assets()}));
  assert.equal(layout.overflow,false);assert.equal(layout.assets.misses,0);assert.deepEqual(errors,[]);
  results.push({viewport,coffee,air,vortex,swords,locked,layout,errors});
  await context.close();
 }
 fs.writeFileSync(dir+'/results.json',JSON.stringify({url:target,results},null,2));
 console.log(JSON.stringify({url:target,results},null,2));
}finally{await browser.close();}
