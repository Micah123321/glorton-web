import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const url=process.env.CUP_URL||'http://127.0.0.1:5173/';
if(new URL(url).hostname!=='127.0.0.1')throw Error('Local verification only');
const output=process.env.CUP_OUT||'artifacts/tournament';
await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
const errors=[];
async function pageFor(viewport,hasTouch=false){
 const ctx=await browser.newContext({viewport,hasTouch,serviceWorkers:'block'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==new URL(url).origin||u.pathname.startsWith('/api/'))return r.abort();return r.continue();});
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await p.goto(url);await p.locator('[data-action=tournament]').click();return p;
}
const act=(p,name,value)=>p.locator('[data-cup="'+name+'"]'+(value===undefined?'':'[data-value="'+value+'"]')).first().click();
const state=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('glorton-form-cup-v1')));
async function photo(p,name){assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await p.screenshot({path:path.join(output,name+'.png'),fullPage:true});}
async function live(p){await p.waitForFunction(()=>!!window.__ARENA__?.engine);return p.evaluate(()=>structuredClone(window.__ARENA__.engine.config));}
async function finish(p,loser){await p.evaluate(i=>{const e=window.__ARENA__.engine;e.phase='playing';e.fighters[i].stocks=1;e.fighters[i].x=-10000;},loser);await p.locator('[data-cup=next]').waitFor();}
try{
 const p=await pageFor({width:1366,height:900});assert.equal(await p.locator('.cup-entry').count(),12);await photo(p,'setup-desktop');await act(p,'level',13);await act(p,'draw');await photo(p,'bracket-desktop');
 await act(p,'match',0);const conf=await live(p);assert.deepEqual(conf.ai,[true,true]);assert.deepEqual(conf.skins,['red','blue']);assert.equal(conf.itemFrequency,0);assert.equal(conf.stocks,3);await p.locator('[data-action=pause]').click();await act(p,'board');
 await act(p,'auto');const auto=await live(p);await finish(p,1);await p.waitForFunction(seed=>!!window.__ARENA__.engine&&window.__ARENA__.engine.config.seed!==seed,auto.seed,{timeout:6000});await p.locator('[data-action=pause]').click();await act(p,'board');assert.equal((await state(p)).games.filter(x=>x.length).length,1);
 await act(p,'final');const final=await live(p);assert.equal((await state(p)).games.filter(x=>x.length).length,10);await p.waitForFunction(()=>window.__ARENA__.engine.timeMs>400);await photo(p,'final-live');
 assert.ok(await p.locator('canvas').evaluate(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;const bins=new Set();for(let i=0;i<d.length;i+=400)bins.add(d[i]>>2);return bins.size>8;}));
 await p.locator('[data-action=pause]').click();await act(p,'board');await act(p,'quick',10);await p.waitForFunction(()=>JSON.parse(localStorage.getItem('glorton-form-cup-v1')).games[10].length===1);const before=await state(p);await p.reload();await p.locator('[data-action=tournament]').click();assert.deepEqual(await state(p),before);
 await act(p,'quick',10);await p.waitForFunction(()=>JSON.parse(localStorage.getItem('glorton-form-cup-v1')).games[10].length>=2);if(!(await p.locator('.cup-podium').count()))await act(p,'quick',10);await p.locator('.cup-podium').waitFor();assert.match(await p.locator('.cup-podium').innerText(),/本届最强人机/);assert.equal(await p.locator('.cup-route li').count(),4);await photo(p,'champion-desktop');
 const mobile=await pageFor({width:390,height:844},true);await act(mobile,'join');
 // Select a reproducible draw where the chosen entrant occupies the right seat.
 const fixture=await mobile.evaluate(async()=>{const {createCup,ENTRANTS}=await import('/src/tournament.ts');const c=createCup(42,20,null);return {id:c.matches[0].seats[1],seed:42};});
 await mobile.evaluate(seed=>{const original=crypto.getRandomValues.bind(crypto);crypto.getRandomValues=(a)=>{if(a instanceof Uint32Array&&a.length===1){a[0]=seed;return a;}return original(a);};},fixture.seed);
 await act(mobile,'level',20);await act(mobile,'pick',fixture.id);await photo(mobile,'setup-mobile');await act(mobile,'draw');await photo(mobile,'bracket-mobile');await act(mobile,'round',2);assert.equal(await mobile.locator('.cup-round:visible h3').innerText().then(s=>s.includes('半决赛')),true);
 await act(mobile,'mine');const mc=await live(mobile);assert.deepEqual(mc.ai,[true,false]);assert.deepEqual(mc.aiLevels,[20,20]);await mobile.waitForFunction(()=>window.__ARENA__.engine.timeMs>1200);
 const start=await mobile.evaluate(()=>window.__ARENA__.engine.fighters[1].x);await mobile.keyboard.down('KeyD');await mobile.waitForFunction(x=>window.__ARENA__.engine.fighters[1].x>x+8,start,{timeout:3000});await mobile.keyboard.up('KeyD');
 await finish(mobile,1);await act(mobile,'next');assert.match(await mobile.locator('.cup-overview').innerText(),/已淘汰/);await act(mobile,'home');await mobile.locator('[data-action=solo]').click();assert.ok(await mobile.locator('.fighter-card').count()>0);
 assert.deepEqual(errors,[]);console.log(JSON.stringify({url,desktop:'1366x900',mobile:'390x844',seed:before.seed,finalStage:final.stage,finalGames:(await state(p)).games[10].length,errors}));
}finally{await browser.close();}
