import {chromium} from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const output='artifacts/game-feel/live';await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});const results=[];
try{for(const mobile of [false,true]){
 const context=await browser.newContext({viewport:mobile?{width:844,height:390}:{width:1375,height:825},hasTouch:mobile,isMobile:mobile,storageState:{cookies:[],origins:[]}});await context.route('**/api/**',r=>r.fulfill({status:200,contentType:'application/json',body:'{"entries":[]}'}));const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});await page.goto('http://127.0.0.1:5173/');await page.locator('[data-action=tutorial]').click();await page.waitForFunction(()=>document.querySelector('#countdown')?.textContent==='');if(mobile)await page.locator('[data-action=fullscreen]').tap();
 const cdp=await context.newCDPSession(page);
 const clean=async character=>page.evaluate(character=>{const e=window.__ARENA__.engine;e.config.ai=[false,false];e.config.itemFrequency=0;e.phase='playing';e.paused=false;e.effects=[];e.superAttacks=[];e.projectiles=[];e.specialFields=[];e.fighters.forEach((f,i)=>Object.assign(f,{character:i?'peach':character,x:440+i*400,y:254.05,vx:0,vy:0,facing:1,state:'idle',action:'none',actionMs:0,actionFrame:0,grounded:true,platformId:'roof',spawnMs:0,invulnerableMs:i?99999:0,stunMs:0,hitstopMs:0,superSpecialCooldownMs:0,downSpecialCooldownMs:0,stocks:9}));},character);
 for(const character of ['strawberry','peach','trash','coffee','default','aubergine']){
 await clean(character);await page.keyboard.press('KeyK');await page.keyboard.down('KeyA');await page.waitForFunction(()=>window.__ARENA__.engine.fighters[0].facing===-1);await page.keyboard.up('KeyA');await page.waitForFunction(()=>window.__ARENA__.engine.fighters[0].action==='none');
 await clean(character);
 if(mobile)await page.locator('[data-touch-action=superSpecial]').tap();else{await page.keyboard.down('KeyS');await page.keyboard.down('KeyD');await page.keyboard.press('KeyK');await page.keyboard.up('KeyD');await page.keyboard.up('KeyS');}
 await page.waitForFunction(()=>window.__ARENA__.engine.effects.some(e=>e.kind==='superCast'));
 if(mobile){const b=await page.locator('[data-touch-action=left]').boundingBox();await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:7,x:b.x+b.width/2,y:b.y+b.height/2}]});}else await page.keyboard.down('KeyA');
 await page.waitForFunction(()=>window.__ARENA__.engine.fighters[0].facing===-1);
 const state=await page.evaluate(()=>{const e=window.__ARENA__.engine;return {facing:e.fighters[0].facing,action:e.fighters[0].action,attacks:e.superAttacks.map(a=>a.facing)};});assert.equal(state.action,'superSpecial');assert.ok(state.attacks.every(f=>f===-1));
 if(mobile)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});else await page.keyboard.up('KeyA');
 await page.waitForFunction(()=>!window.__ARENA__.engine.effects.some(e=>e.kind==='superCast'));if(character==='strawberry'||character==='coffee')await page.screenshot({path:output+'/'+(mobile?'mobile':'desktop')+'-'+character+'-turned.png',fullPage:true});await page.waitForTimeout(1800);results.push({mobile,character,...state});
 }
 assert.deepEqual(errors,[]);await context.close();
}await fs.writeFile(output+'/results.json',JSON.stringify({url:'http://127.0.0.1:5173/',results},null,2));console.log(JSON.stringify({cases:results.length,errors:[],results}));}finally{await browser.close();}
