import {chromium} from '@playwright/test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dir='.verification/render-stress',origin='http://127.0.0.1:5173';fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.pathname.startsWith('/api/'))return route.fulfill({status:200,contentType:'application/json',body:'{"entries":[]}'});if(u.origin!==origin)return route.abort();return route.continue();});
await page.routeWebSocket('**/*',socket=>{if(new URL(socket.url()).pathname.startsWith('/api/'))return socket.close();const server=socket.connectToServer();server.onMessage(message=>{try{if(['update','full-reload'].includes(JSON.parse(String(message)).type))return;}catch{}socket.send(message);});});
try{
 await page.goto(origin);await page.locator('[data-action=versus]').click();await page.locator('[data-player="0"][data-character="strawberry"]').click();await page.locator('[data-player="1"][data-character="peach"]').click();await page.locator('[data-action=map]').click();await page.locator('[data-action=start]').click();await page.waitForFunction(()=>window.__ARENA__?.engine?.timeMs>1000);
 await page.evaluate(()=>{const e=window.__ARENA__.engine;e.paused=true;e.config.ai=e.fighters.map(()=>false);});
 const gallery=await page.evaluate(async()=>{
  const assets=await import('/src/game/original-assets.ts'),art=await import('/src/game/art.ts'),{ArenaEngine}=await import('/src/game/engine.ts');
  const chars=['strawberry','peach','trash','coffee','default','aubergine'],skins=['red','blue','green','orange'];
  const roster=skins.flatMap(skin=>chars.map(character=>({character,skin})));await assets.loadOriginalAssets(roster,true,true);
  const canvas=document.createElement('canvas');canvas.id='render-gallery';canvas.width=1440;canvas.height=1120;Object.assign(canvas.style,{position:'absolute',left:'0',top:'0',zIndex:'1000',width:'1440px',height:'1120px'});document.body.append(canvas);
  const c=canvas.getContext('2d');c.fillStyle='#17212a';c.fillRect(0,0,canvas.width,canvas.height);const labels=['idle','run','punch','up','star','shield'];
  for(let row=0;row<4;row++)for(let col=0;col<6;col++){
   const e=new ArenaEngine({mode:'tutorial',characters:[chars[col],'default'],skins:[skins[row],'red'],stocks:3}),f=e.fighters[0];
   f.state='idle';f.spawnMs=0;f.invulnerableMs=0;f.x=col*240+120;f.y=row*280+190;f.facing=1;
   if(row===1){f.state='attack';f.action='upSpecial';f.actionMs=100;f.fired=chars[col]==='peach';}if(row===2){f.starMs=3000;f.heldItem='mine';}if(row===3){f.state='shield';f.shield=85;}
   c.save();c.translate(f.x,f.y);c.scale(2,2);f.x=f.y=0;if(!assets.drawOriginalFighter(c,f,200))throw Error('Missing fighter '+chars[col]+'/'+skins[row]);c.restore();
   c.fillStyle='#fff';c.textAlign='center';c.font='18px sans-serif';c.fillText(chars[col]+' / '+skins[row],col*240+120,row*280+235);
  }
  return {assets:assets.originalAssetStatus(),frames:Object.fromEntries(['Rocket','EnergyBall','Poop','Pencil','Star'].map(name=>[name,assets.originalFrameCount(assets.assetId(name))]))};
 });
 await page.locator('#render-gallery').screenshot({path:dir+'/characters-all-skins.png'});assert.equal(gallery.assets.misses,0);assert.equal(gallery.frames.EnergyBall,28);assert.equal(gallery.frames.Poop,28);assert.equal(gallery.frames.Rocket,2);
 await page.evaluate(()=>{document.getElementById('render-gallery').remove();const e=window.__ARENA__.engine;const now=e.timeMs;for(let i=0;i<e.fighters.length;i++){const f=e.fighters[i];f.state='idle';f.spawnMs=0;f.starMs=0;f.character=i?'peach':'strawberry';f.x=500+i*100;f.y=152.65;}e.effects=e.fighters.map((f,i)=>({id:9000+i,kind:'superCast',x:f.x,y:f.y,ageMs:180,lifeMs:500,castAtMs:now-180,character:f.character,owner:f.id,skin:f.skin,facing:1}));window.dispatchEvent(new Event('resize'));});
 await page.setViewportSize({width:800,height:1000});await page.waitForTimeout(100);await page.setViewportSize({width:1440,height:1000});await page.waitForTimeout(100);await page.waitForFunction(()=>window.__ARENA__.performance().superCinematics.length===2);await page.screenshot({path:dir+'/super-cinematics-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100);await page.screenshot({path:dir+'/super-cinematics-phone.png',fullPage:true});
 await page.evaluate(()=>{const e=window.__ARENA__.engine;e.effects=[];e.paused=false;});
 await page.locator('[data-action=pause]').click();await page.locator('[data-action=home]').click();
 let delayed=0;await page.route('**/original/*.webp',async route=>{delayed++;await new Promise(resolve=>setTimeout(resolve,500));await route.continue().catch(()=>{});});
 const start=async(stage,character)=>{await page.locator('[data-action=versus]').click();await page.locator('[data-player="0"][data-character="'+character+'"]').click();await page.locator('[data-player="1"][data-character="peach"]').click();await page.locator('[data-action=map]').click();await page.locator('[data-stage="'+stage+'"]').click();await page.locator('[data-action=start]').click();};
 await start('space','coffee');await page.waitForTimeout(80);assert.ok(delayed>0);await page.locator('[data-action=pause]').click();await page.locator('[data-action=home]').click();await start('b52','trash');
 await page.waitForFunction(()=>window.__ARENA__.engine?.timeMs>500&&window.__ARENA__.assets().pending===0);await page.waitForTimeout(600);
 assert.equal(await page.evaluate(()=>window.__ARENA__.assets().misses),0);await page.locator('[data-action=pause]').click();await page.locator('[data-action=home]').click();
 const released=await page.evaluate(()=>({assets:window.__ARENA__.assets(),scenes:window.__ARENA__.sceneAssets()}));assert.equal(released.assets.textures,0);assert.equal(released.assets.pending,0);assert.equal(released.scenes.images,0);assert.equal(released.scenes.imageLoads,0);
 const cacheComparison=await page.evaluate(async()=>{
  const scenes=await import('/src/game/original-scenes.ts');await scenes.loadOriginalScenes('rooftop',1.5);
  const view={x:236.975,y:-76.6666666667,width:640,height:426.6666666667},scale=1.40625;
  const render=backing=>{const c=document.createElement('canvas');c.width=900;c.height=600;const x=c.getContext('2d');x.imageSmoothingQuality='high';x.setTransform(scale,0,0,scale,-view.x*scale,-view.y*scale);scenes.drawOriginalScene(x,'rooftop',5000,view,backing);return x.getImageData(0,0,900,600).data;};
  const direct=render(0);render(scale);const cached=render(scale);let max=0,total=0,changed=0;for(let i=0;i<direct.length;i++){const d=Math.abs(direct[i]-cached[i]);max=Math.max(max,d);total+=d;if(d)changed++;}
  const result={max,mean:total/direct.length,changed,bakes:scenes.originalSceneCacheStats().bakes};scenes.releaseOriginalScenes();return result;
 });assert.equal(cacheComparison.bakes,1);assert.ok(cacheComparison.mean<1,JSON.stringify(cacheComparison));
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false);assert.deepEqual(errors,[]);
 fs.writeFileSync(dir+'/results.json',JSON.stringify({gallery,errors,overflow,released,delayed,cacheComparison},null,2));console.log(JSON.stringify({gallery,errors,overflow,released,delayed,cacheComparison}));
}finally{await browser.close();}
