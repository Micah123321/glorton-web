import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
const origin='http://127.0.0.1:5173';
const output=path.resolve('docs/screenshots');await mkdir(output,{recursive:true});
// The showcase uses synthetic local matches in an ephemeral browser profile.
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1360,height:1000},deviceScaleFactor:1,storageState:{cookies:[],origins:[]}});
await context.route('**/*',route=>{const u=new URL(route.request().url());return u.origin===origin||u.protocol==='data:'?route.continue():route.abort();});
const page=await context.newPage(),errors=[],shots=[];
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
async function shot(name,selector){const file=path.join(output,name+'.png');await page.locator(selector).screenshot({path:file,animations:'disabled'});shots.push({name,file,url:page.url()});}
async function choose(){
 await page.goto(origin);await page.locator('[data-action="versus"]').click();
 await page.locator('[data-player="0"][data-character="strawberry"]').click();await page.locator('[data-player="1"][data-character="trash"]').click();
 for(const [id,character] of [[2,'coffee'],[3,'aubergine']]){await page.locator('[data-slot="'+id+'"][data-field="role"]').selectOption('human');await page.locator('[data-player="'+id+'"][data-character="'+character+'"]').click();}
}
try{
 await page.goto(origin);await page.evaluate(()=>document.fonts.ready);await shot('home','.home');
 await choose();await shot('fighters','.setup');await page.locator('[data-action="map"]').click();await shot('stages','.setup');
 for(const stage of ['rooftop','b52']){
  if(stage==='b52'){await choose();await page.locator('[data-action="map"]').click();}
  await page.locator('[data-stage="'+stage+'"]').click();await page.locator('#item-frequency').selectOption('3');await page.locator('[data-action="start"]').click();await page.waitForFunction(()=>window.__ARENA__?.engine?.timeMs>3300);
  await page.evaluate(stage=>{const api=window.__ARENA__,e=api.engine;api.input.reset();e.projectiles=[];e.effects=[];e.explosions=[];e.specialFields=[];const positions=stage==='rooftop'?[[450,152.65],[640,152.65],[530,254.05],[750,152.65]]:[[400,11.2],[580,-5],[490,11.2],[720,11.2]];
   e.fighters.forEach((f,i)=>Object.assign(f,{x:positions[i][0],y:positions[i][1],vx:0,vy:0,grounded:i!==1,platformId:stage==='rooftop'?(i===2?'roof':'upper'):'fixed1',facing:i===3?-1:1,invulnerableMs:2000,spawnMs:0,stunMs:0,hitstopMs:0,state:'attack',action:['downSpecial','upSpecial','special','downSpecial'][i],actionMs:0,actionFrame:0,fired:false,actionHit:[],damage:[38,72,24,56][i],downSpecialCooldownMs:i===0||i===3?6000:0}));
  },stage);
  await page.waitForFunction(()=>window.__ARENA__.engine.projectiles.some(p=>p.kind==='garbage'));await page.waitForTimeout(50);await page.evaluate(()=>window.__ARENA__.engine.paused=true);await shot('battle-'+stage,'.battle');
 }
 assert.deepEqual(errors,[]);await mkdir('artifacts/readme',{recursive:true});await writeFile('artifacts/readme/screenshots.json',JSON.stringify({origin,viewport:'1360x1000',errors,shots},null,2));console.log(JSON.stringify({output,errors,shots}));
}finally{await context.close();await browser.close();}
