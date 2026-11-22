import {chromium} from '@playwright/test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const target='http://127.0.0.1:5173';
const output='artifacts/balance-live';fs.mkdirSync(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
let context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();
const errors=[],results=[];
const observe=()=>{page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});};observe();
const cases=[['strawberry','special',200,6],['default','special',160,7],['trash','special',200,8],['trash','upSpecial',10,18],['aubergine','downSpecial',10,24],['coffee','special',120,24],['peach','upSpecial',240,0]];
try{
 const module=await page.request.get(target+'/src/game/combat-rules.ts');assert.equal(module.status(),200);assert.match(await module.text(),/STRAWBERRY_BEAM/);
 for(const [index,[character,action,dx,expected]]of [...cases,['strawberry','special',200,6]].entries()){
  for(let attempt=0;;attempt++){try{
  await context.close();context=await browser.newContext({viewport:index===cases.length?{width:390,height:844}:{width:1440,height:1000}});page=await context.newPage();observe();
  await page.goto(target);await page.waitForFunction(()=>window.__ARENA__?.route==='home');
  for(let attempt=0;attempt<3;attempt++){if(await page.evaluate(()=>window.__ARENA__?.route)==='select')break;await page.locator('[data-action="versus"]').click();try{await page.waitForFunction(()=>window.__ARENA__?.route==='select',null,{timeout:2500});break;}catch(error){if(attempt===2)throw error;}}
  await page.locator('[data-player="0"][data-character="'+character+'"]').click();await page.locator('[data-player="1"][data-character="strawberry"]').click();await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
  await page.waitForFunction(()=>{const a=window.__ARENA__;return a.engine?.phase==='playing'&&a.engine.timeMs>3100&&a.assets().pending===0;});
  await page.evaluate(dx=>{const a=window.__ARENA__,e=a.engine;a.input.reset();e.projectiles=[];e.specialFields=[];e.effects=[];e.explosions=[];e.fighters.forEach((f,i)=>Object.assign(f,{x:500+(i?dx:0),y:152.65,vx:0,vy:0,facing:i?-1:1,state:'idle',action:'none',actionMs:0,actionFrame:0,actionHit:[],fired:false,grounded:true,platformId:'upper',jumpCount:0,spawnMs:0,invulnerableMs:0,hitstopMs:0,stunMs:0,damage:0,combo:2,downSpecialCooldownMs:0,upSpecialReady:true}));},dx);
  if(action==='upSpecial')await page.keyboard.down('KeyW');if(action==='downSpecial'){await page.keyboard.down('KeyS');await page.waitForTimeout(60);}await page.keyboard.press('KeyK');await page.keyboard.up('KeyW');await page.keyboard.up('KeyS');
  if(character==='peach')await page.waitForFunction(()=>{const e=window.__ARENA__.engine,f=e.fighters[0];if(f.action==='upSpecial'&&f.actionMs>=350&&f.actionMs<450){e.paused=true;return true;}return false;});
  else await page.waitForFunction(expected=>{const e=window.__ARENA__.engine;if(e.fighters[1].damage===expected&&document.querySelector('#damage-1')?.textContent===expected+'%'){e.paused=true;return true;}return false;},expected);
  await page.waitForTimeout(80);const status=await page.evaluate(()=>({damage:window.__ARENA__.engine.fighters[1].damage,y:window.__ARENA__.engine.fighters[0].y,width:innerWidth,scroll:document.documentElement.scrollWidth}));
  assert.equal(status.damage,expected);if(character==='peach')assert.ok(status.y<125);assert.ok(status.scroll<=status.width);
  const file=output+'/'+character+'-'+action+'-'+status.width+'.png';await page.screenshot({path:file,fullPage:true});results.push({character,action,...status,file});console.log(character+' '+action+' '+status.width+'px passed');break;
  }catch(error){const route=await page.evaluate(()=>window.__ARENA__?.route).catch(()=>null);if(attempt<2&&route==='home'){console.log('Development page reset to home; replay '+character);continue;}throw error;}}
 }
 assert.deepEqual(errors,[]);fs.writeFileSync(output+'/results.json',JSON.stringify({url:target,results,errors},null,2));
}catch(error){fs.writeFileSync(output+'/failure.json',JSON.stringify({message:String(error),errors,url:page.url(),state:await page.evaluate(()=>({snapshot:window.__ARENA__?.snapshot(),assets:window.__ARENA__?.assets(),body:document.body.innerText.slice(0,1200)})).catch(()=>null)},null,2));await page.screenshot({path:output+'/failure.png',fullPage:true}).catch(()=>{});throw error;}finally{await browser.close();}
