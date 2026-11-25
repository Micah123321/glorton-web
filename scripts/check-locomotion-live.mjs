import {chromium} from '@playwright/test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const target='http://127.0.0.1:5173',dir='artifacts/locomotion-feedback/live';fs.mkdirSync(dir,{recursive:true});
const executablePath=process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser=await chromium.launch({headless:true,executablePath}),results=[];
const cases=[['strawberry',1440,1],['peach',1440,-1],['trash',1440,1],['coffee',1440,-1],['default',1440,1],['aubergine',1440,-1],['trash',390,1],['peach',1440,1,'classic'],['trash',390,-1,'classic']];
try{for(const [character,width,direction,camera='comfortable']of cases){
 const context=await browser.newContext({viewport:{width,height:width===390?844:1000}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 // Match fixtures never access saved profiles or submit leaderboard data.
 await page.route('**/api/**',route=>route.fulfill({status:200,contentType:'application/json',body:'{"entries":[]}'}));
 try{
  await page.addInitScript(camera=>localStorage.setItem('glorton-rooftop-v1',JSON.stringify({cameraMode:camera})),camera);
  await page.goto(target);await page.waitForFunction(()=>window.__ARENA__?.route==='home');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="peach"]').click();await page.locator('[data-player="1"][data-character="'+character+'"]').click();await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();await page.waitForFunction(()=>window.__ARENA__?.engine?.timeMs>3200&&window.__ARENA__.assets().pending===0);
  await page.evaluate(async direction=>{
   const api=window.__ARENA__,e=api.engine;api.input.reset();e.projectiles=[];e.effects=[];e.explosions=[];e.specialFields=[];
   e.fighters.forEach((f,i)=>Object.assign(f,{x:550+(i?30*direction:0),y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',facing:direction,damage:0,combo:2,invulnerableMs:0,spawnMs:0,stunMs:0,hitstopMs:0,electricMs:0,hitAtMs:undefined,state:'idle',action:'none',actionMs:0,actionFrame:0,fired:false,actionHit:[],jumpCount:0,targetId:null}));
   const {originalFighterAnimation}=await import('/src/game/original-assets.ts');window.__POSE__=originalFighterAnimation;
   const step=e.step.bind(e);window.__motionTrace=[];window.__capturePhase='impact';
   e.step=(...args)=>{step(...args);const f=e.fighters[1];if(f.damage>0){const pose=originalFighterAnimation(f,e.timeMs);window.__motionTrace.push({time:e.timeMs,x:f.x,y:f.y,hitstop:f.hitstopMs,state:f.state,...pose});
    if(window.__capturePhase==='impact'&&f.hitstopMs>0&&e.timeMs-f.hitAtMs>=33.33){e.paused=true;window.__capturePhase='held-impact';}
    if(window.__capturePhase==='flight'&&f.hitstopMs===0&&e.timeMs-window.__flightStart>=33.33){e.paused=true;window.__capturePhase='held-flight';}
   }};
  },direction);
  await page.keyboard.press('KeyJ');await page.waitForFunction(()=>window.__capturePhase==='held-impact');
  const impact=await page.evaluate(()=>{const e=window.__ARENA__.engine,f=e.fighters[1];return {pose:window.__POSE__(f,e.timeMs),damage:f.damage,hitstop:f.hitstopMs,x:f.x,y:f.y,facing:f.facing,vx:f.vx};});
  assert.equal(impact.pose.state,'takingHit');assert.equal(impact.pose.facing,-direction);assert.equal(Math.floor(impact.pose.frame),1);
  const prefix=dir+'/'+character+'-'+width+'-'+camera;await page.screenshot({path:prefix+'-impact.png',fullPage:true});
  await page.evaluate(()=>{const e=window.__ARENA__.engine;window.__flightStart=e.timeMs;window.__capturePhase='flight';e.paused=false;});await page.waitForFunction(()=>window.__capturePhase==='held-flight');
  const flight=await page.evaluate(()=>{const e=window.__ARENA__.engine,f=e.fighters[1];return {pose:window.__POSE__(f,e.timeMs),x:f.x,y:f.y,hitstop:f.hitstopMs};});assert.equal(flight.pose.state,'thrown');assert.equal(flight.hitstop,0);assert.ok((flight.x-impact.x)*direction>0);
  await page.screenshot({path:prefix+'-flight.png',fullPage:true});
  let movement;
  if(character==='trash'){
   await page.evaluate(()=>{const api=window.__ARENA__,e=api.engine;window.__capturePhase='run';api.input.reset();e.fighters.forEach((f,i)=>Object.assign(f,{x:i?850:400,y:254.05,platformId:'roof',grounded:true,state:'idle',action:'none',hitstopMs:0,stunMs:0,vx:0,vy:0}));window.__runSample={steps:0};const step=e.step.bind(e);e.step=(...args)=>{const f=e.fighters[0],before=f.x,at=e.timeMs;step(...args);if(window.__capturePhase==='run'&&f.state==='run'){const s=window.__runSample;if(!s.steps){s.x=before;s.at=at;}s.steps++;if(s.steps===30){s.distance=f.x-s.x;s.duration=e.timeMs-s.at;e.paused=true;window.__capturePhase='held-run';}}};e.paused=false;});
   await page.keyboard.down('KeyD');await page.waitForFunction(()=>window.__capturePhase==='held-run');await page.keyboard.up('KeyD');movement=await page.evaluate(()=>window.__runSample);assert.ok(Math.abs(movement.distance-80)<1e-5);assert.ok(Math.abs(movement.duration-500)<1e-5);await page.screenshot({path:prefix+'-run.png',fullPage:true});
  }
  const assets=await page.evaluate(()=>window.__ARENA__.assets());assert.equal(assets.misses,0);assert.equal(assets.pending,0);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
  results.push({character,width,direction,camera,impact,flight,movement,assets,errors,screenshots:[prefix+'-impact.png',prefix+'-flight.png']});console.log(character+' '+width+' '+JSON.stringify({impact,flight,movement}));
 }catch(error){await page.screenshot({path:dir+'/failure-'+character+'-'+width+'.png',fullPage:true}).catch(()=>{});throw error;}finally{await context.close();}
}fs.writeFileSync(dir+'/results.json',JSON.stringify({url:target,results},null,2));}finally{await browser.close();}
