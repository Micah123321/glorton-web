import {chromium} from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const target='https://crazyboy.app',output='artifacts/cloudflare-deployment';await fs.mkdir(output,{recursive:true});
const proxyValue=process.env.HTTPS_PROXY??process.env.HTTP_PROXY;let proxy;if(proxyValue){const p=new URL(proxyValue);proxy={server:p.protocol+'//'+p.host,...(p.username?{username:decodeURIComponent(p.username),password:decodeURIComponent(p.password)}:{})};}
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',...(proxy?{proxy}:{})});
const results=[];
try{for(const mobile of [false,true]){
 const context=await browser.newContext({hasTouch:mobile,isMobile:mobile,viewport:mobile?{width:390,height:844}:{width:1440,height:1000},storageState:{cookies:[],origins:[]}});
 await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.hostname==='static.cloudflareinsights.com'&&r.request().method()==='GET')return r.continue();if(u.origin!==target&&u.protocol!=='data:')return r.fulfill({status:204,body:''});if(!['GET','HEAD'].includes(r.request().method()))return r.fulfill({status:204,body:''});return r.continue();});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto(target,{waitUntil:'networkidle'});await page.locator('[data-action=tutorial]').click();
 const step=n=>page.waitForFunction(n=>document.querySelector('#tutorial')?.dataset.step===String(n),n,{timeout:12000});
 await step(0);await page.waitForTimeout(1800);await page.keyboard.down('KeyD');await step(1);await page.keyboard.up('KeyD');await page.keyboard.press('KeyW');await step(2);await page.waitForTimeout(300);await page.keyboard.press('KeyW');await step(3);await page.keyboard.press('KeyJ');await step(4);await page.waitForTimeout(1600);await page.keyboard.press('KeyK');await step(5);await page.waitForTimeout(800);
 const prefix=mobile?'public-mobile':'public-desktop';await page.screenshot({path:output+'/'+prefix+'-down.png',fullPage:true});
 if(mobile)await page.locator('[data-touch-action=downSpecial]').tap();else{await page.keyboard.down('KeyS');await page.keyboard.press('KeyK');await page.keyboard.up('KeyS');}await step(6);await page.waitForTimeout(1200);await page.screenshot({path:output+'/'+prefix+'-ultimate.png',fullPage:true});
 if(mobile)await page.locator('[data-touch-action=superSpecial]').tap();else{await page.keyboard.down('KeyS');await page.keyboard.down('KeyD');await page.keyboard.press('KeyK');await page.keyboard.up('KeyD');await page.keyboard.up('KeyS');}await step(7);await page.screenshot({path:output+'/'+prefix+'-cast.png',fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);results.push({mobile,viewport:page.viewportSize(),tutorial:'down and ultimate real casts advance to step 8/10',errors});await context.close();
}await fs.writeFile(output+'/public-tutorial.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));}finally{await browser.close();}
