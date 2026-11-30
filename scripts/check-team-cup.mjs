import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const url='http://127.0.0.1:5173/',out='artifacts/team-cup',errors=[];
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.ARENA_BROWSER||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
async function page(viewport,touch=false){
 const ctx=await browser.newContext({viewport,hasTouch:touch,serviceWorkers:'block'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===new URL(url).origin&&!u.pathname.startsWith('/api/')?r.continue():r.abort();});
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await p.goto(url);await p.locator('[data-action=tournament]').click();await click(p,'format','duos');return p;
}
const cmd=(p,name,value)=>p.locator('[data-cup="'+name+'"]'+(value===undefined?'':'[data-value="'+value+'"]')+':visible').first();
const click=(p,name,value)=>cmd(p,name,value).click();
const saved=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('glorton-form-cup-v1')));
async function shot(p,name){await p.evaluate(()=>document.fonts.ready);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await p.screenshot({path:path.join(out,name+'.png'),fullPage:true});}
async function live(p){await p.waitForFunction(()=>window.__ARENA__?.engine?.phase==='playing');return p.evaluate(()=>structuredClone(window.__ARENA__.engine.config));}
async function fixture(p){return p.evaluate(async()=>{
 const seed=92;const original=crypto.getRandomValues.bind(crypto);crypto.getRandomValues=a=>{if(a instanceof Uint32Array&&a.length===1){a[0]=seed;return a;}return original(a);};
 const {createCup,cupMembers}=await import('/src/tournament.ts');const c=createCup(seed,7,null,'duos');return {last:cupMembers(c,c.matches[0].seats[1])[1].id,teams:c.teams};
});}
async function knockout(p,i){await p.evaluate(i=>{const e=window.__ARENA__.engine,f=e.fighters[i];Object.assign(f,{x:-10000,stocks:1});},i);await p.waitForFunction(i=>window.__ARENA__.engine?.fighters[i].stocks===0,i);}
try{
 const p=await page({width:1366,height:900});await fixture(p);await click(p,'draw');assert.equal(await p.locator('.cup-match').count(),5);await shot(p,'bracket-desktop');
 await click(p,'auto');const config=await live(p);assert.deepEqual(config.teams,[0,0,1,1]);assert.deepEqual(config.ai,[true,true,true,true]);assert.equal(await p.locator('.fighter-hud:not(.vacant)').count(),4);
 await p.waitForFunction(()=>window.__ARENA__.engine.timeMs>1000);await shot(p,'battle-desktop');assert.ok(await p.locator('canvas').evaluate(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;const bins=new Set();for(let i=0;i<d.length;i+=400)bins.add(d[i]>>2);return bins.size>8;}));
 await knockout(p,2);assert.equal(await p.locator('[data-cup=next]').count(),0);await knockout(p,3);await p.waitForFunction(seed=>!!window.__ARENA__.engine&&window.__ARENA__.engine.config.seed!==seed,config.seed);await p.locator('[data-action=pause]').click();await click(p,'board');
 await click(p,'final');await live(p);assert.equal((await saved(p)).games.filter(x=>x.length).length,4);await p.locator('[data-action=pause]').click();await click(p,'board');await click(p,'quick',4);await p.waitForFunction(()=>JSON.parse(localStorage.getItem('glorton-form-cup-v1')).games[4].length===1);const progress=await saved(p);
 await p.reload();await p.locator('[data-action=tournament]').click();assert.deepEqual(await saved(p),progress);await click(p,'quick',4);await p.waitForFunction(()=>JSON.parse(localStorage.getItem('glorton-form-cup-v1')).games[4].length===2);if(!await p.locator('.cup-podium').count())await click(p,'quick',4);await p.locator('.cup-podium').waitFor();await shot(p,'champions');
 const m=await page({width:390,height:844},true);const {last}=await fixture(m);await click(m,'join');await click(m,'pick',last);await click(m,'draw');await shot(m,'bracket-mobile');assert.equal(await m.locator('.cup-tabs [data-cup=round]').count(),3);await click(m,'round',2);await click(m,'mine');const mc=await live(m);assert.deepEqual(mc.ai,[true,true,true,false]);assert.deepEqual(mc.teams,[0,0,1,1]);
 await m.waitForFunction(()=>window.__ARENA__.engine.timeMs>400);const start=await m.evaluate(()=>window.__ARENA__.engine.fighters[3].x);await m.keyboard.down('KeyA');try{await m.waitForFunction(x=>window.__ARENA__.engine.fighters[3].x<x-6,start,{timeout:2500});}finally{await m.keyboard.up('KeyA');}
 await shot(m,'battle-mobile');await knockout(m,3);assert.equal(await m.locator('[data-cup=next]').count(),0);await knockout(m,0);await knockout(m,1);await m.locator('[data-cup=next]').waitFor();await click(m,'next');assert.ok(await cmd(m,'mine').isVisible());await click(m,'mine');const next=await live(m);assert.equal(next.ai.filter(v=>!v).length,1);
 assert.deepEqual(errors,[]);console.log(JSON.stringify({teams:6,fixtures:5,desktop:'1366x900',mobile:'390x844',humanSeat:4,teamSurvivedPlayerKnockout:true,errors}));
}finally{await browser.close();}
