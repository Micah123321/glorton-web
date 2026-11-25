import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const url=new URL(process.argv[2]??'http://127.0.0.1:5173/');
if(!['http://127.0.0.1:5173','https://glorton.mxmicah.workers.dev','https://crazyboy.app'].includes(url.origin))throw Error('Unexpected verification origin');
const output=path.resolve('artifacts/online-live',url.hostname==='127.0.0.1'?'local':'public');await mkdir(output,{recursive:true});
const proxyValue=url.protocol==='https:'?(process.env.HTTPS_PROXY??process.env.HTTP_PROXY):undefined;let proxy;if(proxyValue){const p=new URL(proxyValue);proxy={server:p.protocol+'//'+p.host,...(p.username?{username:decodeURIComponent(p.username),password:decodeURIComponent(p.password)}:{})};}
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER??'C:/Program Files/Google/Chrome/Application/chrome.exe',...(proxy?{proxy}:{})});
const errors=[],results=[],contexts=[];
const until=async(check,message,ms=45000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await check())return;await new Promise(r=>setTimeout(r,100));}throw Error(message);};
try{
 const pages=[],states=[];
 for(const options of [{viewport:{width:2560,height:1440}},{viewport:{width:390,height:844},hasTouch:true,isMobile:true}]){
  const context=await browser.newContext(options);contexts.push(context);await context.route('**/*',route=>{const target=new URL(route.request().url());if(target.hostname==='static.cloudflareinsights.com'&&route.request().method()==='GET')return route.continue();return target.origin===url.origin||target.protocol==='data:'?route.continue():route.fulfill({status:204,body:''});});const page=await context.newPage();pages.push(page);const state={room:null,start:null,frame:0,snapshot:null,pongs:0,protocolErrors:[]};states.push(state);
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
  page.on('websocket',socket=>{if(!socket.url().includes('/api/rooms/'))return;socket.on('framereceived',frame=>{const message=JSON.parse(String(frame.payload));if(message.type==='room')state.room=message.room;if(message.type==='start')state.start=message.match;if(message.type==='frame')state.frame=message.frame;if(message.type==='snapshot')state.snapshot=message;if(message.type==='pong')state.pongs++;if(message.type==='error')state.protocolErrors.push(message.message);});});
 }
 const [a,b]=pages;await a.goto(url.href);await a.locator('[data-action=online]').click();await a.locator('#online-name').fill('联机验收 A');await a.locator('[data-online-action=create]').click();await until(()=>states[0].room,'Create room');const code=states[0].room.code;
 await b.goto(new URL('/?room='+code,url).href);await b.locator('#online-name').fill('联机验收 B');await b.locator('[data-online-action=join]').click();await until(()=>states.every(s=>s.room?.members.length===2),'Join room');
 for(const page of pages)await page.evaluate(async()=>{await document.fonts.ready;await Promise.all(Array.from(document.querySelectorAll('svg image')).map(async node=>{const image=new Image();image.src=node.getAttribute('href');await image.decode();}));});
 await a.screenshot({path:path.join(output,'lobby-2k.png'),fullPage:true});await b.screenshot({path:path.join(output,'lobby-phone.png'),fullPage:true});
 for(const page of pages){await page.locator('[data-online-action=ready]').click();await until(()=>states.some(s=>s.room?.members.some(m=>m.ready)),'Ready');}
 await a.locator('[data-online-action=start]').click();await until(()=>states.every(s=>s.frame>180),'Match frames',60000);
 await a.keyboard.down('KeyD');const x=states[1].snapshot.state.fighters[0].x;await until(()=>states[1].snapshot.state.fighters[0].x>x+8,'Remote movement');await a.keyboard.up('KeyD');
 await a.locator('[data-action=fullscreen]').click();await b.locator('[data-touch-action=special]').tap();await a.screenshot({path:path.join(output,'battle-2k.png'),fullPage:true});await b.screenshot({path:path.join(output,'battle-phone.png'),fullPage:true});await b.setViewportSize({width:844,height:390});await b.screenshot({path:path.join(output,'battle-phone-landscape.png'),fullPage:true});
 const before=states[0].frame;await a.locator('[data-action=pause]').click();await until(()=>states[0].frame>before+20,'Menu must not pause');await a.locator('[data-action=resume]').click();
 const matchId=states[1].start.id;states[1].start=null;await b.reload();await until(()=>states[1].start?.id===matchId&&states[1].frame>before,'Reload reconnect');
 assert.deepEqual(errors,[]);assert.deepEqual(states.flatMap(s=>s.protocolErrors),[]);assert.equal(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 results.push({players:2,matchId,reconnected:true,frames:states.map(s=>s.frame),pongs:states.map(s=>s.pongs),screens:['2560x1440','390x844','844x390'],nativeFullscreen:await a.evaluate(()=>!!document.fullscreenElement)});
 for(const page of pages){await page.locator('[data-action=pause]').click();await page.locator('[data-action=home]').click();}
 await writeFile(path.join(output,'results.json'),JSON.stringify({url:url.href,errors,results},null,2));console.log(JSON.stringify({url:url.href,output,errors,results}));
}finally{for(const context of contexts)await context.close().catch(()=>{});await browser.close();}
