import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const url='http://127.0.0.1:5173/',output=path.resolve('artifacts/render-optimizations');
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const errors=[],results={url,viewports:['1440x1000','390x844','844x390']};
async function isolated(options={}){
 const context=await browser.newContext({viewport:{width:1440,height:1000},storageState:{cookies:[],origins:[]},...options});
 await context.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===new URL(url).origin&&!u.pathname.startsWith('/api/')&&r.request().method()==='GET'?r.continue():r.abort();});
 await context.routeWebSocket('**/api/**',socket=>socket.close());
 await context.addInitScript(()=>{
  window.__IMAGE_LOADS=[];const descriptor=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
  Object.defineProperty(HTMLImageElement.prototype,'src',{...descriptor,set(value){if(value)window.__IMAGE_LOADS.push(value);descriptor.set.call(this,value);}});
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 return {context,page};
}
async function start(page,stage='rooftop',four=false){
 await page.goto(url);await page.locator('[data-action="versus"]').click();
 const chars=['strawberry','peach','coffee','aubergine'];
 for(let id=0;id<(four?4:2);id++){if(id>=2)await page.locator('[data-slot="'+id+'"][data-field="role"]').selectOption('human');await page.locator('[data-player="'+id+'"][data-character="'+chars[id]+'"]').click();await page.locator('[data-player="'+id+'"][data-skin="'+['red','blue','green','orange'][id]+'"]').click();}
 await page.locator('[data-action="map"]').click();await page.locator('[data-stage="'+stage+'"]').click();await page.locator('#item-frequency').selectOption('0');await page.evaluate(()=>{window.__IMAGE_LOADS=[];});await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>window.__ARENA__?.engine?.timeMs>100,{timeout:45000});
}
async function shot(page,name){await page.screenshot({path:path.join(output,name+'.png'),fullPage:true});}
async function options(page){await page.locator('[data-action="pause"]').click();await page.locator('[data-action="options"]').click();}
async function resume(page){await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="resume"]').click();}
try{
 const {context,page}=await isolated();
 await start(page);
 results.rooftop=await page.evaluate(()=>({assets:window.__ARENA__.assets(),scene:window.__ARENA__.sceneAssets(),loads:window.__IMAGE_LOADS.slice()}));
 console.log(JSON.stringify({initial:results.rooftop,config:await page.evaluate(()=>window.__ARENA__.engine.config)}));
 assert.ok(!results.rooftop.loads.some(x=>x.includes('fighter-peach-red')));
 assert.equal(results.rooftop.scene.images,2);assert.ok(results.rooftop.scene.bakedPixels>2_000_000&&results.rooftop.scene.bakedPixels<2_100_000);
 await page.evaluate(()=>{window.__LAYOUT_READS=0;for(const el of [document.querySelector('#game-mount'),document.querySelector('canvas')])for(const key of ['clientWidth','clientHeight']){const get=Object.getOwnPropertyDescriptor(Element.prototype,key).get;Object.defineProperty(el,key,{configurable:true,get(){window.__LAYOUT_READS++;return get.call(this);}});}});
 await page.keyboard.down('KeyD');await page.waitForTimeout(400);await page.keyboard.up('KeyD');await page.waitForTimeout(200);
 results.layoutReads=await page.evaluate(()=>window.__LAYOUT_READS);assert.equal(results.layoutReads,0);
 await shot(page,'rooftop-desktop');
 const before=await page.evaluate(()=>({decodes:window.__ARENA__.assets().decodes,loads:window.__IMAGE_LOADS.length}));
 await page.evaluate(()=>{const e=window.__ARENA__.engine;e.phase='finished';e.winner=0;});await page.locator('[data-action="restart"]').click();await page.waitForFunction(()=>window.__ARENA__.engine.timeMs>100);
 const after=await page.evaluate(()=>({decodes:window.__ARENA__.assets().decodes,loads:window.__IMAGE_LOADS.length}));assert.deepEqual(after,before);results.restart={before,after};
 await options(page);await page.locator('#frame-limit').selectOption('30');await resume(page);await page.waitForTimeout(600);
 results.fps=await page.evaluate(async()=>{const api=window.__ARENA__,start=performance.now(),before=api.performance().paintedFrames;await new Promise(r=>setTimeout(r,1100));return {reported:api.fps,measured:(api.performance().paintedFrames-before)*1000/(performance.now()-start)};});assert.ok(Math.abs(results.fps.reported-30)<4);assert.ok(Math.abs(results.fps.measured-30)<4);
 await page.locator('[data-action="pause"]').click();await page.waitForTimeout(600);
 const paused=await page.evaluate(()=>window.__ARENA__.performance().paintedFrames);await page.waitForTimeout(600);assert.equal(await page.evaluate(()=>window.__ARENA__.performance().paintedFrames),paused);assert.equal(await page.evaluate(()=>window.__ARENA__.fps),0);
 await page.setViewportSize({width:800,height:700});await page.waitForTimeout(150);assert.ok(await page.evaluate(()=>window.__ARENA__.performance().paintedFrames)>paused);await shot(page,'paused-resize');
 await page.setViewportSize({width:1440,height:1000});
 for(const stage of ['mogadishu','b52','space']){await start(page,stage,true);await shot(page,stage+'-desktop');results[stage]=await page.evaluate(()=>window.__ARENA__.sceneAssets());}
 // Exercise the real resolution loader directly without changing user browser windows.
 results.spaceResizes=await page.evaluate(async()=>{const scene=await import('/src/game/original-scenes.ts');await scene.ensureOriginalSceneResolution('space',1.51);const before=window.__IMAGE_LOADS.length;for(const width of [907,908,909,910])await scene.ensureOriginalSceneResolution('space',width/600);return {before,after:window.__IMAGE_LOADS.length};});assert.equal(results.spaceResizes.before,results.spaceResizes.after);
 await page.goto(url);
 await page.evaluate(()=>{
  const api=window.__ARENA__,client=api.online.client;window.__SENT=[];client.send=m=>{window.__SENT.push(m);return true;};client.connected=true;client.ticket={memberId:'fixture-a',code:'ABCDEFGH',token:'fixture',version:'glorton-online-8'};
  const players=['strawberry','peach'].map((character,seat)=>({id:seat?'fixture-b':'fixture-a',name:'Player '+(seat+1),character,seat,team:seat,ready:true,connected:true}));
  const match={id:'render-fixture',config:{mode:'versus',stage:'space',characters:['strawberry','peach'],skins:['red','blue'],stocks:3,seed:1,itemFrequency:0,starItems:false},players,startAt:0};window.__MATCH=match;
  client.room={code:'ABCDEFGH',revision:1,hostId:'fixture-a',phase:'loading',members:players,rules:{capacity:2,stage:'space',rule:'stock',stocks:3,timeLimitMs:180000,itemFrequency:0,starItems:false,teams:false},match};
  client.onMessage({type:'start',match,serverTime:Date.now()});
 });
 await page.waitForFunction(()=>window.__SENT.some(m=>m.type==='loaded'),{timeout:45000});
 const preload=await page.evaluate(()=>window.__IMAGE_LOADS.filter(x=>x.endsWith('/226-0.webp')).length);
 await page.evaluate(()=>{window.__MATCH.startAt=Date.now();window.__ARENA__.online.client.onMessage({type:'start',match:window.__MATCH,serverTime:Date.now()});});
 await page.waitForFunction(()=>document.querySelector('canvas')&&window.__ARENA__.assets().decoded);await page.waitForTimeout(300);
 const mounted=await page.evaluate(()=>window.__IMAGE_LOADS.filter(x=>x.endsWith('/226-0.webp')).length);assert.equal(mounted,preload);results.onlinePreload={preload,mounted};
 await page.evaluate(()=>{const api=window.__ARENA__,state=api.engine.exportState();state.phase='finished';state.winner=0;state.winners=[0];api.online.client.onMessage({type:'snapshot',matchId:window.__MATCH.id,frame:api.online.session.frame,state,serverTime:Date.now(),finished:true});window.__FINAL=state;});
 await page.waitForTimeout(300);
 const terminal=await page.evaluate(()=>({painted:window.__ARENA__.performance().paintedFrames,frame:window.__ARENA__.online.session.frame,sent:window.__SENT.length,time:window.__ARENA__.engine.timeMs}));
 await page.evaluate(()=>{const client=window.__ARENA__.online.client;client.offset=10000;client.onMessage({type:'snapshot',matchId:window.__MATCH.id,frame:999,state:{...window.__FINAL,winner:1},serverTime:Date.now(),finished:true});client.onMessage({type:'frame',matchId:window.__MATCH.id,frame:999,inputs:[],serverTime:Date.now()});});
 await page.waitForTimeout(1100);
 const final=await page.evaluate(()=>({painted:window.__ARENA__.performance().paintedFrames,frame:window.__ARENA__.online.session.frame,sent:window.__SENT.length,time:window.__ARENA__.engine.timeMs}));assert.deepEqual(final,terminal);assert.equal(await page.evaluate(()=>window.__ARENA__.engine.winner),0);results.onlineFinished={terminal,final};await shot(page,'online-result');
 await page.locator('[data-action="online-lobby"]').click();assert.equal(await page.evaluate(()=>window.__ARENA__.route),'online');
 await context.close();
 const mobile=await isolated({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2});await start(mobile.page,'rooftop',true);await shot(mobile.page,'rooftop-mobile');await mobile.page.setViewportSize({width:844,height:390});await mobile.page.waitForTimeout(200);await shot(mobile.page,'rooftop-landscape');assert.equal(await mobile.page.evaluate(()=>document.documentElement.scrollWidth),844);await mobile.context.close();
 assert.deepEqual(errors,[]);await writeFile(path.join(output,'results.json'),JSON.stringify({...results,errors},null,2));console.log(JSON.stringify({...results,errors,output},null,2));
}finally{await browser.close();}
