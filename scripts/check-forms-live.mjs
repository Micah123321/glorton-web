import {chromium} from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const url=process.env.ARENA_FORMS_URL||'http://127.0.0.1:5173/';
if(new URL(url).hostname!=='127.0.0.1')throw new Error('Only isolated local UI verification is supported');
const out='artifacts/forms/live';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true});
const cases=[['strawberry','thorn_queen','荆棘女王'],['peach','demolition','爆破工兵'],['trash','scrap_fortress','废铁堡垒'],['coffee','double_espresso','双倍浓缩'],['default','magnetic_core','磁极核心'],['aubergine','sword_master','御剑宗师']];
const results=[],errors=[];let activePage;
try{
 for(const viewport of [{width:1375,height:825},{width:390,height:844},{width:844,height:390},{width:320,height:740}]){
  const mobile=viewport.width<900,context=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,storageState:{cookies:[],origins:[]}});
  await context.route('**/api/**',r=>r.fulfill({status:200,contentType:'application/json',body:'{"entries":[]}'}));
  const page=await context.newPage();activePage=page;page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(url);await page.locator('[data-action=form-trial]').click();
  await page.locator('[data-character=strawberry]').click();await page.locator('[data-form=thorn_queen]').click();
  await page.locator('.form-details summary').click();
  await page.screenshot({path:out+'/selection-'+viewport.width+'x'+viewport.height+'.png',fullPage:true});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'horizontal overflow '+viewport.width);
  await page.locator('[data-action=trial-start]').click();await page.waitForFunction(()=>window.__ARENA__?.engine?.phase==='playing');await page.locator('[data-action=trial-cooldown][aria-pressed=true]').click();
  assert.equal(await page.evaluate(()=>window.__ARENA__.engine.fighters[0].form),'thorn_queen');
  assert.match(await page.locator('#down-special-0').innerText(),/寄生种子/);
  await page.screenshot({path:out+'/battle-'+viewport.width+'x'+viewport.height+'.png',fullPage:true});
  if(!mobile){
   for(const [character,form,name] of cases){
    await page.goto(url);await page.locator('[data-action=form-trial]').click();await page.locator('[data-character='+character+']').click();await page.locator('[data-form='+form+']').click();await page.locator('[data-action=trial-start]').click();await page.waitForFunction(()=>window.__ARENA__?.engine?.phase==='playing');await page.locator('[data-action=trial-cooldown][aria-pressed=true]').click();
    const state=await page.evaluate(()=>{const e=window.__ARENA__.engine;e.paused=true;e.resetTutorial();e.phase='playing';e.countdownMs=0;e.timeMs=1000;e.config.ai=[false,false];const p=e.platforms.find(p=>p.id==='roof');for(const [i,f] of e.fighters.entries())Object.assign(f,{x:p.x+160+i*200,y:p.y,vx:0,vy:0,grounded:true,platformId:p.id,action:'none',state:'idle',spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,downSpecialCooldownMs:0,superSpecialCooldownMs:0,facing:i?-1:1});e.paused=false;return {form:e.fighters[0].form};});
    assert.equal(state.form,form);await page.keyboard.press('KeyQ');await page.waitForFunction(()=>window.__ARENA__.engine.fighters[0].downSpecialCooldownMs>0);
    await page.waitForTimeout(form==='thorn_queen'?650:180);await page.evaluate(()=>window.__ARENA__.engine.paused=true);
    await page.screenshot({path:out+'/'+form+'-down.png',fullPage:true});
    const ultimate=await page.evaluate(()=>{const e=window.__ARENA__.engine;e.resetTutorial();e.phase='playing';e.countdownMs=0;e.timeMs=1000;e.config.ai=[false,false];const p=e.platforms.find(p=>p.id==='roof');for(const [i,f] of e.fighters.entries())Object.assign(f,{x:p.x+160+i*190,y:p.y,vx:0,vy:0,grounded:true,platformId:p.id,action:'none',state:'idle',spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,downSpecialCooldownMs:0,superSpecialCooldownMs:0,facing:i?-1:1});e.paused=false;const idle=()=>({left:false,right:false,down:false,shield:false,jump:false,punch:false,special:false,upModifier:false});e.step([{...idle(),special:true,specialPressed:true,superPressed:true,superDirection:1},idle()]);e.paused=true;return {form:e.fighters[0].form,cooldown:e.fighters[0].superSpecialCooldownMs};});
    assert.ok(ultimate.cooldown>0,name+' ultimate did not activate');await page.evaluate(()=>window.__ARENA__.engine.paused=false);await page.waitForTimeout(85);await page.evaluate(()=>window.__ARENA__.engine.paused=true);await page.screenshot({path:out+'/'+form+'-cinematic.png',fullPage:true});
    const active=await page.evaluate(()=>{const e=window.__ARENA__.engine;e.paused=false;const idle={left:false,right:false,down:false,shield:false,jump:false,punch:false,special:false,upModifier:false};for(let i=0;i<58;i++)e.step([idle,idle]);e.paused=true;return {entities:e.formEntities?.map(x=>({kind:x.kind,phase:x.phase})),state:e.fighters[0].formState};});
    await page.evaluate(()=>window.__ARENA__.engine.paused=false);await page.waitForTimeout(85);await page.evaluate(()=>window.__ARENA__.engine.paused=true);await page.screenshot({path:out+'/'+form+'-ultimate.png',fullPage:true});results.push({character,form,state,ultimate,active});
   }
  }
  if(viewport.width===390){
   await page.goto(url);await page.locator('[data-action=form-trial]').tap();await page.locator('[data-character=coffee]').tap();await page.locator('[data-form=double_espresso]').tap();await page.locator('[data-action=trial-start]').tap();await page.waitForFunction(()=>window.__ARENA__?.engine?.phase==='playing');await page.locator('[data-action=trial-cooldown][aria-pressed=true]').click();
   await page.evaluate(()=>{const e=window.__ARENA__.engine;e.resetTutorial();e.phase='playing';e.countdownMs=0;e.timeMs=1000;const p=e.platforms.find(p=>p.id==='roof');e.fighters.forEach((f,i)=>Object.assign(f,{x:p.x+80+i*210,y:p.y,vx:0,vy:0,grounded:true,platformId:p.id,state:'idle',action:'none',spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,facing:1}));e.paused=false;});
   await page.locator('[data-touch-action=downSpecial]').tap();await page.waitForFunction(()=>window.__ARENA__.engine.fighters[0].formState?.down?.phase==='ready');
   await page.locator('[data-touch-action=superSpecial]').tap();await page.waitForFunction(()=>window.__ARENA__.engine.fighters[0].formState?.ultimate?.phase==='ready');
   const before=await page.evaluate(()=>structuredClone(window.__ARENA__.engine.fighters[0].formState));assert.equal(before.down.phase,'ready');assert.equal(before.ultimate.stage,0);
   await page.locator('[data-touch-action=downSpecial]').tap();await page.waitForFunction(()=>!window.__ARENA__.engine.fighters[0].formState?.down);
   assert.equal(await page.evaluate(()=>window.__ARENA__.engine.fighters[0].formState.ultimate.stage),0);
   await page.locator('[data-touch-action=superSpecial]').tap();await page.waitForFunction(()=>window.__ARENA__.engine.fighters[0].formState?.ultimate?.stage===1);
   await page.waitForTimeout(100);await page.screenshot({path:out+'/touch-independent-channels.png',fullPage:true});
   const canceled=await page.evaluate(()=>{const e=window.__ARENA__.engine;e.paused=true;e.resetTutorial();e.phase='playing';e.countdownMs=0;e.timeMs=1000;const f=e.fighters[0];Object.assign(f,{spawnMs:0,invulnerableMs:0,state:'idle',action:'none',grounded:true});const button=document.querySelector('[data-touch-action=downSpecial]');button.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:901,pointerType:'touch',button:0}));button.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:901,pointerType:'touch',button:0}));e.paused=false;return button.getAttribute('aria-pressed');});
   assert.equal(canceled,'false');await page.waitForTimeout(90);assert.equal(await page.evaluate(()=>window.__ARENA__.engine.fighters[0].downSpecialCooldownMs),0);results.push({touch:'independent down/ultimate continuation and canceled pulse verified'});
  }
  results.push({viewport,overflow:false});await context.close();
 }
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/result.json',JSON.stringify({url,results,errors},null,2));console.log(JSON.stringify({url,results,errors}));
}catch(error){console.error(JSON.stringify({errors,url:activePage?.url(),text:await activePage?.locator('body').innerText().catch(()=>'' )}));if(activePage)await activePage.screenshot({path:out+'/failure.png',fullPage:true}).catch(()=>{});throw error;}finally{await browser.close();}
