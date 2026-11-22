import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const target=new URL(process.argv[2]??'http://127.0.0.1:5173/'),remote=target.protocol==='https:';
const output=path.resolve('artifacts/board-alignment/'+(remote?'public':'local'));await mkdir(output,{recursive:true});
const proxyUrl=remote?(process.env.HTTPS_PROXY??process.env.HTTP_PROXY):undefined;let proxy;if(proxyUrl){const u=new URL(proxyUrl);proxy={server:u.protocol+'//'+u.host,...(u.username?{username:decodeURIComponent(u.username),password:decodeURIComponent(u.password)}:{})};}
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',...(proxy?{proxy}:{})});
const context=await browser.newContext({viewport:{width:1440,height:1000},storageState:{cookies:[],origins:[]}});
await context.addInitScript(()=>localStorage.setItem('glorton-rooftop-v1',JSON.stringify({enduranceRecords:{'endurance-v2:1:mogadishu:3:5:0':4}})));
await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==target.origin&&u.protocol!=='data:')return r.abort();if(r.request().method()!=='GET')return r.abort();if(!remote&&u.pathname==='/api/leaderboard')return r.fulfill({json:{entries:[{id:'fixture',name:'作者',character:'aubergine',kills:4,durationMs:65383,createdAt:1795355871832}]}});return r.continue();});
const page=await context.newPage(),errors=[],results=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
try{
 await page.goto(target.href);await page.locator('[data-action=leaderboard]').click();await page.waitForFunction(()=>document.querySelector('#board-results')?.dataset.state==='ready');assert.equal(await page.locator('[data-filter=stage]').inputValue(),'mogadishu');assert.equal(await page.locator('[data-filter=itemFrequency]').inputValue(),'5');assert.ok((await page.locator('.board-table').textContent()).includes('作者'));
 for(const width of [1440,390]){await page.setViewportSize({width,height:width===1440?1000:844});const alignment=await page.locator('.board-table').evaluate(table=>{const h=table.querySelector('thead tr').children[1].getBoundingClientRect();return {header:h.x+h.width/2,centers:Array.from(table.querySelectorAll('tbody td:nth-child(2) b,tbody td:nth-child(2) small')).map(el=>{const range=document.createRange();range.selectNodeContents(el);const r=range.getBoundingClientRect();return r.x+r.width/2;})};});assert.ok(alignment.centers.every(c=>Math.abs(c-alignment.header)<1));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);const screenshot=path.join(output,'centered-'+width+'.png');await page.screenshot({path:screenshot,fullPage:true});results.push({width,alignment,screenshot});}
 await page.reload();await page.locator('[data-action=leaderboard]').click();await page.waitForFunction(()=>document.querySelector('#board-results')?.dataset.state==='ready');assert.equal(await page.locator('[data-filter=stage]').inputValue(),'mogadishu');assert.deepEqual(errors,[]);await writeFile(path.join(output,'results.json'),JSON.stringify({url:target.href,readOnly:true,errors,results},null,2));console.log(JSON.stringify({url:target.href,errors,results}));
}finally{await context.close();await browser.close();}
