import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '@playwright/test';
const url='http://127.0.0.1:5174',out=path.resolve('artifacts/forms/combat-refresh');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch(),errors=[],screens=[];
try {
 const ctx=await browser.newContext({viewport:{width:1366,height:820},serviceWorkers:'block'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==url)return r.abort();return u.pathname.startsWith('/api/')?r.fulfill({json:{entries:[]}}):r.continue();});
 // Keep an in-progress match on its loaded build when Vite sees test artifacts.
 await ctx.routeWebSocket('**/*',socket=>{const server=socket.connectToServer();server.onMessage(message=>{let event;try{event=JSON.parse(String(message));}catch{}if(event?.type!=='update'&&event?.type!=='full-reload')socket.send(message);});});
 const p=await ctx.newPage();p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 async function setup(character,form){
  await p.goto(url);await p.locator('[data-action=form-trial]').click();await p.locator('[data-character='+character+']').click();await p.locator('[data-form='+form+']').click();await p.locator('[data-action=trial-start]').click();await p.waitForFunction(()=>window.__ARENA__?.engine?.phase==='playing',null,{timeout:16000}).catch(async err=>{console.error('setup',character,await p.evaluate(()=>({route:window.__ARENA__?.route,phase:window.__ARENA__?.engine?.phase,paused:window.__ARENA__?.engine?.paused,ui:document.body.innerText.slice(-250)})),errors);throw err;});
  await p.evaluate(()=>{const e=window.__ARENA__.engine,floor=e.platforms.find(x=>x.id==='roof');e.config.ai=[false,false];e.platforms=[floor];e.updatePlatforms=()=>{};e.fighters.forEach((f,i)=>Object.assign(f,{x:floor.x+95+i*310,y:floor.y,vx:0,vy:0,grounded:true,platformId:floor.id,state:'idle',action:'none',facing:1,spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,damage:0,superSpecialCooldownMs:0,downSpecialCooldownMs:0,formState:{}}));});
 }
 async function shot(name){
  const colors=await p.locator('#game-mount canvas').evaluate(c=>{const ctx=c.getContext('2d'),s=new Set();for(let j=0;j<16;j++)for(let i=0;i<24;i++)s.add(ctx.getImageData(Math.floor(c.width*i/24),Math.floor(c.height*j/16),1,1).data.toString());return s.size;});assert.ok(colors>12);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));await p.screenshot({path:path.join(out,name+'.png'),fullPage:true});screens.push({name,colors});
 }
 await setup('aubergine','sword_master');await p.keyboard.press('KeyQ');await p.waitForFunction(()=>window.__ARENA__.engine.fighters[0].formState.down?.phase==='ready');
 const parry=await p.evaluate(()=>{const e=window.__ARENA__.engine,f=e.fighters[0];for(const id of [9010,9011])e.projectiles.push({id,owner:1,kind:'bullet',x:f.x+80,y:f.y-20,vx:-90,vy:0,lifeMs:1000,ageMs:0});for(let i=0;i<5;i++)e.step();return [e.formEntities.find(x=>x.kind==='guardSword')?.count,e.projectiles.filter(x=>x.id===9010||x.id===9011).length,f.damage,e.effects.filter(x=>x.effectTag==='parrySlash').length];});assert.deepEqual(parry,[2,0,0,2]);await shot('sword-desktop');
 await p.keyboard.press('KeyJ');await p.waitForFunction(()=>window.__ARENA__.engine.formEntities.find(x=>x.kind==='guardSword')?.count===1);
 await setup('aubergine','sword_master');await p.keyboard.press('KeyR');await p.waitForFunction(()=>window.__ARENA__.engine.fighters[0].formState.ultimate?.phase==='ready');
 assert.equal(await p.evaluate(()=>{const e=window.__ARENA__.engine;for(let i=0;i<Math.ceil(3600/e.stepMs);i++)e.step();return e.formEntities.find(x=>x.kind==='guardSword')?.count;}),6);await p.keyboard.press('KeyR');await p.waitForFunction(()=>window.__ARENA__.engine.formEntities.find(x=>x.kind==='guardSword')?.count===4);
 await setup('coffee','double_espresso');await p.keyboard.press('KeyQ');await p.waitForFunction(()=>window.__ARENA__.engine.fighters[0].formState.down?.phase==='ready');
 const anchor=await p.evaluate(()=>{const e=window.__ARENA__.engine,f=e.fighters[0];for(let i=0;i<Math.ceil(1600/e.stepMs);i++)e.step();const a=e.formEntities.find(x=>x.kind==='afterimage');f.formState.root={untilMs:e.timeMs+4000,owner:1,castId:9001,kind:'magnetic',x:f.x,y:f.y};return a.x;});await p.keyboard.press('KeyQ');await p.waitForFunction(x=>{const f=window.__ARENA__.engine.fighters[0];return Math.abs(f.x-x)<2&&!f.formState.root;},anchor);await shot('coffee-return');
 await setup('coffee','double_espresso');await p.keyboard.press('KeyR');await p.waitForFunction(()=>window.__ARENA__.engine.fighters[0].formState.ultimate?.phase==='ready');
 const hit=await p.evaluate(()=>{const e=window.__ARENA__.engine,[f,b]=e.fighters,s=f.formState.ultimate,deadline=s.windowEndMs;e.formRuntime.h.hit({attacker:b,victim:f,damage:2,power:1,angle:45,meta:{source:'special',shieldProfile:'normal',knockbackScale:1,attackerRecharge:true,victimRecharge:true}});return {stage:s.stage,keep:f.formState.ultimate===s,same:s.windowEndMs===deadline};});assert.ok(hit.keep&&hit.same);await p.waitForFunction(()=>{const f=window.__ARENA__.engine.fighters[0];return f.stunMs<=0&&f.hitstopMs<=0&&f.state!=='down';});await p.keyboard.press('KeyR');await p.waitForFunction(n=>window.__ARENA__.engine.fighters[0].formState.ultimate?.stage===n+1,hit.stage);
 await setup('default','magnetic_core');await p.evaluate(()=>{const [f,b]=window.__ARENA__.engine.fighters;b.x=f.x+230;});await p.keyboard.press('KeyQ');await p.waitForFunction(()=>window.__ARENA__.engine.fighters[1].formState?.root?.kind==='magnetic');assert.ok(await p.evaluate(()=>{const e=window.__ARENA__.engine;return e.fighters[1].formState.root.untilMs-e.timeMs>900;}));await shot('magnetic-desktop');
 await p.setViewportSize({width:390,height:844});await setup('aubergine','sword_master');await p.keyboard.press('KeyQ');await p.waitForFunction(()=>window.__ARENA__.engine.formEntities.find(x=>x.kind==='guardSword')?.count===2);await shot('sword-mobile');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({url,out,parry,screens,errors}));
} finally {await browser.close();}
