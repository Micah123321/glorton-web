import {chromium} from '@playwright/test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const target='http://127.0.0.1:5173',dir='artifacts/super-skills/live';fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe'}),results=[];
const roster=['strawberry','peach','default','trash','coffee','aubergine'];
const cases=[...roster.map(character=>({character,width:1440,height:1000,direction:1,touch:false})),{character:'default',width:1440,height:1000,direction:-1,touch:false,four:true},...['strawberry','trash','coffee','aubergine'].map(character=>({character,width:390,height:844,direction:-1,touch:true}))];
try{for(const cfg of cases.filter(c=>!process.env.SUPER_CASE||c.character===process.env.SUPER_CASE)){
 const {character,width,height,direction,touch}=cfg,context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch}),page=await context.newPage(),errors=[];
 await page.routeWebSocket(/ws:\/\/127\.0\.0\.1:5173/,socket=>{const server=socket.connectToServer();server.onMessage(message=>{try{const event=JSON.parse(String(message));if(event.type==='update'||event.type==='full-reload')return;}catch{}socket.send(message);});});
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 await page.route('**/api/**',route=>route.fulfill({status:200,contentType:'application/json',body:'{"entries":[]}'}));
 try{
  await page.goto(target);await page.waitForFunction(()=>window.__ARENA__?.route==='home');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="'+character+'"]').click();await page.locator('[data-player="1"][data-character="trash"]').click();if(cfg.four){for(const seat of [2,3]){await page.locator('[data-field="role"][data-slot="'+seat+'"]').selectOption('human');await page.locator('[data-edit-player="'+seat+'"]').first().click();await page.locator('[data-player="'+seat+'"][data-character="'+(seat===2?'coffee':'aubergine')+'"]').click();}}await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();await page.waitForFunction(()=>window.__ARENA__?.engine?.timeMs>3200&&window.__ARENA__.assets().pending===0);
  await page.evaluate(({direction,character})=>{
   const a=window.__ARENA__,e=a.engine;a.input.reset();e.config.ai=e.fighters.map(()=>false);e.projectiles=[];e.effects=[];e.explosions=[];e.specialFields=[];e.superAttacks=[];
   e.fighters.forEach((f,i)=>Object.assign(f,{x:i>1?(i===2?240:940):(direction===1?440:750)+(i?180*direction:0),y:character==='coffee'?152.65:254.05,vx:0,vy:0,grounded:true,platformId:character==='coffee'?'upper':'roof',facing:direction,damage:0,combo:2,invulnerableMs:0,spawnMs:0,stunMs:0,hitstopMs:0,electricMs:0,voidMs:0,state:'idle',action:'none',actionMs:0,actionFrame:0,fired:false,actionHit:[],jumpCount:0,targetId:null,downSpecialCooldownMs:0,superSpecialCooldownMs:0}));
   window.__superTrace={kinds:[],maxSwords:0,voidPeak:0,started:0,initialX:e.fighters[0].x,lowestY:254.05,castCount:0,peakDamage:0};window.__superPhase='visual';
   const step=e.step.bind(e);e.step=(...args)=>{const before=e.fighters[0].superSpecialCooldownMs;step(...args);const f=e.fighters[0],t=window.__superTrace;if(f.superSpecialCooldownMs>before){t.castCount++;if(!t.started)t.started=e.timeMs;}
    t.peakDamage=Math.max(t.peakDamage,e.fighters[1].damage);t.voidPeak=Math.max(t.voidPeak,f.voidMs??0);t.lowestY=Math.min(t.lowestY,f.y);for(const s of e.superAttacks)if(!t.kinds.includes(s.kind))t.kinds.push(s.kind);t.maxSwords=Math.max(t.maxSwords,e.superAttacks.filter(s=>s.kind==='sword').length);
    const visual=character==='trash'?(f.voidMs>0&&e.timeMs-t.started>=220):e.superAttacks.some(s=>s.owner===0&&s.ageMs>=33);
    if(window.__superPhase==='visual'&&visual){e.paused=true;window.__superPhase='held-visual';}
    if(window.__superPhase==='secondary'&&e.superAttacks.some(s=>s.owner===0&&(['flame','electricBurst','coffeeBurst'].includes(s.kind)||s.exploded)&&s.ageMs>=16)){e.paused=true;window.__superPhase='held-secondary';}
    if(window.__superPhase==='resolve'&&e.timeMs-t.started>2200){e.paused=true;window.__superPhase='held-result';}
   };
  },{direction,character});
  let cdp;
  if(touch){
   cdp=await context.newCDPSession(page);const point=async(action,id)=>{const r=await page.locator('[data-touch-action="'+action+'"]').boundingBox();assert.ok(r);return {x:r.x+r.width/2,y:r.y+r.height/2,id};};
   const points=[await point('down',1),await point(direction===1?'right':'left',2)];await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points});points.push(await point('special',3));await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points});
  }else{await page.keyboard.down('KeyS');await page.keyboard.down(direction===1?'KeyD':'KeyA');await page.keyboard.press('KeyK');}
  await page.waitForFunction(()=>window.__superPhase==='held-visual',null,{timeout:7000});
  if(touch)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});else{await page.keyboard.up('KeyS');await page.keyboard.up(direction===1?'KeyD':'KeyA');}
  const visual=await page.evaluate(()=>{const e=window.__ARENA__.engine;return {fighter:{...e.fighters[0]},attacks:e.superAttacks.map(s=>({kind:s.kind,x:s.x,y:s.y,age:s.ageMs})),trace:window.__superTrace};});assert.equal(visual.fighter.action,'superSpecial');assert.equal(visual.fighter.downSpecialCooldownMs,0);assert.ok(visual.fighter.superSpecialCooldownMs>10000);assert.equal(visual.fighter.facing,direction);
  const prefix=dir+'/'+character+'-'+width+(cfg.four?'-four':'');await page.screenshot({path:prefix+'-cast.png',fullPage:true});
  if(['trash','default','peach','coffee'].includes(character)){
   await page.evaluate(()=>{window.__superPhase='secondary';window.__ARENA__.engine.paused=false;});await page.waitForFunction(()=>window.__superPhase==='held-secondary',null,{timeout:7000});await page.screenshot({path:prefix+'-impact.png',fullPage:true});
  }
  await page.evaluate(()=>{window.__superPhase='resolve';window.__ARENA__.engine.paused=false;});await page.waitForFunction(()=>window.__superPhase==='held-result',null,{timeout:7000});
  const result=await page.evaluate(()=>{const a=window.__ARENA__,e=a.engine;return {trace:window.__superTrace,self:{x:e.fighters[0].x,y:e.fighters[0].y,damage:e.fighters[0].damage,voidMs:e.fighters[0].voidMs,action:e.fighters[0].action,cd:e.fighters[0].superSpecialCooldownMs},victimDamage:window.__superTrace.peakDamage,assets:a.assets(),hud:document.querySelector('#super-special-0')?.textContent};});
  assert.equal(result.trace.castCount,1);assert.equal(result.self.damage,0);assert.ok(result.victimDamage>0,character+' missed arranged target: '+JSON.stringify(result));assert.ok(result.self.cd>10000);assert.equal(result.assets.misses,0);if(character==='aubergine')assert.equal(result.trace.maxSwords,5);if(character==='coffee')assert.ok(result.trace.lowestY<65);if(character==='trash'){assert.ok(result.trace.voidPeak>=950);assert.equal(result.self.voidMs,0);}
  await page.screenshot({path:prefix+'-result.png',fullPage:true});
  const repeat=await page.evaluate(()=>{const e=window.__ARENA__.engine,n=window.__superTrace.castCount;e.paused=false;e.step([{left:false,right:false,down:false,shield:false,jump:false,punch:false,special:false,upModifier:false}]);e.step([{left:false,right:true,down:true,shield:false,jump:false,punch:false,special:true,specialPressed:true,downModifier:true,superDirection:1,upModifier:false}]);e.paused=true;return {before:n,after:window.__superTrace.castCount,down:e.fighters[0].downSpecialCooldownMs};});assert.equal(repeat.after,repeat.before);assert.equal(repeat.down,0);
  const layout=await page.evaluate(()=>{const hud=document.querySelector('.battle-hud').getBoundingClientRect();return {overflow:document.documentElement.scrollWidth>innerWidth,hudVisible:hud.x>=0&&hud.right<=innerWidth+1&&hud.bottom<=innerHeight+1};});assert.equal(layout.overflow,false);assert.equal(layout.hudVisible,true);assert.deepEqual(errors,[]);
  results.push({...cfg,visual,result,errors,screenshots:[prefix+'-cast.png',prefix+'-result.png']});console.log(JSON.stringify({character,width,damage:result.victimDamage,trace:result.trace}));
 }catch(error){await page.screenshot({path:dir+'/failure-'+character+'-'+width+'.png',fullPage:true}).catch(()=>{});console.log(await page.evaluate(()=>({route:window.__ARENA__?.route,phase:window.__superPhase,trace:window.__superTrace,fighters:window.__ARENA__?.engine?.fighters,attacks:window.__ARENA__?.engine?.superAttacks})).catch(()=>null));throw error;}finally{await context.close();}
}fs.writeFileSync(dir+'/results.json',JSON.stringify({url:target,results},null,2));}finally{await browser.close();}
