import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const output=path.resolve('artifacts/endurance-live');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000},storageState:{cookies:[],origins:[]}});
await context.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:5173'?r.continue():r.abort());
const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
try{await page.goto('http://127.0.0.1:5173/');await page.locator('[data-action=leaderboard]').click();await page.waitForFunction(()=>document.querySelector('#board-results')?.dataset.state==='empty');await page.screenshot({path:path.join(output,'persistent-board-desktop.png'),fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(output,'persistent-board-mobile.png'),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);assert.deepEqual(errors,[]);await writeFile(path.join(output,'persistent-check.json'),JSON.stringify({url:page.url(),errors,state:'empty',database:'.local/state',readOnly:true,viewports:['1440x1000','390x844']},null,2));console.log(JSON.stringify({url:page.url(),errors,state:'empty',readOnly:true}));}finally{await context.close();await browser.close();}
