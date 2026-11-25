import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const target=new URL(process.argv[2]??'http://127.0.0.1:5173/'),remote=target.protocol==='https:';
const output=path.resolve('artifacts/mobile-viewport/'+(remote?'public':'local'));
await mkdir(output,{recursive:true});
const proxyUrl=remote?(process.env.HTTPS_PROXY??process.env.HTTP_PROXY):undefined;
let proxy;
if(proxyUrl){const u=new URL(proxyUrl);proxy={server:u.protocol+'//'+u.host,...(u.username?{username:decodeURIComponent(u.username),password:decodeURIComponent(u.password)}:{})};}
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe',...(proxy?{proxy}:{})});
const errors=[],results=[];
async function game(page){
 await page.goto(target.href);
 await page.locator('[data-action=versus]').click();
 await page.locator('[data-player="0"][data-character=default]').click();
 await page.locator('[data-player="1"][data-character=coffee]').click();
 await page.locator('[data-action=map]').click();
 await page.locator('#item-frequency').selectOption('0');
 await page.locator('[data-action=start]').click();
 await page.waitForFunction(()=>document.querySelector('#countdown')?.textContent==='GO!');
 await page.waitForFunction(()=>document.querySelector('#countdown')?.textContent==='');
}
async function context(options){
 const c=await browser.newContext({...options,storageState:{cookies:[],origins:[]}});
 await c.route('**/*',r=>{const u=new URL(r.request().url());return (u.origin===target.origin||u.protocol==='data:')&&r.request().method()==='GET'?r.continue():r.abort();});
 const page=await c.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 return {c,page};
}
async function fills(page){
 await page.waitForFunction(()=>{const frame=document.querySelector('.arena-frame').getBoundingClientRect(),canvas=document.querySelector('#game-mount canvas').getBoundingClientRect();return Math.abs(frame.width-canvas.width)+Math.abs(frame.height-canvas.height)<3;});
}
async function toggleFull(page){
 const before=await page.locator('[data-action=fullscreen]').getAttribute('aria-pressed');
 await page.locator('[data-action=fullscreen]').click();
 await page.waitForFunction(value=>document.querySelector('[data-action=fullscreen]')?.getAttribute('aria-pressed')!==value,before);
 await fills(page);
}
try{
 const {c,page}=await context({hasTouch:true,isMobile:true,viewport:{width:390,height:844},userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'});
 await game(page);
 assert.equal(await page.locator('[data-touch-action]:visible').count(),9);
 const cdp=await c.newCDPSession(page),points=[];
 for(const [i,action]of ['right','punch'].entries()){const r=await page.locator('[data-touch-action='+action+']').boundingBox();points.push({x:r.x+r.width/2,y:r.y+r.height/2,id:i+1});}
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points});
 assert.equal(await page.locator('[data-touch-action=right]').getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('[data-touch-action=punch]').getAttribute('aria-pressed'),'true');
 await page.waitForTimeout(100);
 await page.screenshot({path:path.join(output,'multitouch-390.png'),fullPage:true});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 assert.equal(await page.locator('[data-touch-action].pressed').count(),0);
 for(const viewport of [{width:390,height:844},{width:844,height:390},{width:320,height:740},{width:667,height:375},{width:1024,height:768}]){
  await page.setViewportSize(viewport);await fills(page);
  const geometry=await page.evaluate(()=>{
   const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
   const canvas=document.querySelector('#game-mount canvas');
   return {width:document.documentElement.scrollWidth,viewport:innerWidth,arena:rect(document.querySelector('.arena-frame')),canvas:{...rect(canvas),pixelWidth:canvas.width,pixelHeight:canvas.height},buttons:[...document.querySelectorAll('[data-touch-action]')].map(el=>({action:el.dataset.touchAction,...rect(el)}))};
  });
  assert.equal(geometry.width,viewport.width);
  assert.ok(geometry.arena.width>=viewport.width-4);
  assert.ok(geometry.arena.height>viewport.height*(viewport.width>viewport.height?.8:.58));
  assert.ok(Math.abs(geometry.canvas.width/geometry.canvas.height-geometry.canvas.pixelWidth/geometry.canvas.pixelHeight)<.01);
  assert.ok(geometry.buttons.every(r=>r.width>=44&&r.height>=44&&r.x>=0&&r.x+r.width<=viewport.width+1&&r.y+r.height<=viewport.height+1));
  const screenshot=path.join(output,'phone-'+viewport.width+'x'+viewport.height+'.png');
  await page.screenshot({path:screenshot,fullPage:true});results.push({size:viewport,screenshot,...geometry});
 }
 await toggleFull(page);
 await page.screenshot({path:path.join(output,'fullscreen-phone.png'),fullPage:true});
 await toggleFull(page);
 await page.locator('[data-action=pause]').click();
 assert.equal(await page.getByRole('dialog',{name:'游戏暂停'}).count(),1);
 assert.equal(await page.locator('[data-touch-action].pressed').count(),0);
 await c.close();
 const desktop=await context({hasTouch:false,viewport:{width:1440,height:1000}});
 await game(desktop.page);
 assert.equal(await desktop.page.locator('[data-touch-action]:visible').count(),0);
 await desktop.page.keyboard.press('KeyD');
 await toggleFull(desktop.page);
 assert.equal(await desktop.page.evaluate(()=>document.fullscreenElement===null),true);
 await desktop.page.screenshot({path:path.join(output,'fullscreen-desktop.png'),fullPage:true});
 await toggleFull(desktop.page);
 await desktop.page.screenshot({path:path.join(output,'desktop-keyboard.png'),fullPage:true});
 await desktop.c.close();
 assert.deepEqual(errors,[]);
 await writeFile(path.join(output,'results.json'),JSON.stringify({url:target.href,browser:'Chromium mobile emulation, trusted CDP touch events; fresh contexts, GET only',errors,results,fullscreen:'phone and desktop entered/exited'},null,2));
 console.log(JSON.stringify({url:target.href,output,errors,viewports:results.map(r=>r.size),fullscreen:'passed'}));
}finally{await browser.close();}
