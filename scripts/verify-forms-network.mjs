import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import WebSocket from 'ws';
import assert from 'node:assert/strict';
const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=fs.mkdtempSync(path.join(os.tmpdir(),'glorton-forms-network-'));
for(const item of ['src','worker','package.json'])fs.cpSync(path.join(source,item),path.join(root,item),{recursive:true});
fs.symlinkSync(path.join(source,'node_modules'),path.join(root,'node_modules'),process.platform==='win32'?'junction':'dir');
fs.writeFileSync(path.join(root,'wrangler.json'),JSON.stringify({name:'forms-isolated',main:'worker/index.ts',compatibility_date:'2026-11-22',durable_objects:{bindings:[{name:'ROOMS',class_name:'GameRoom'}]},migrations:[{tag:'v1',new_sqlite_classes:['GameRoom']}],dev:{ip:'127.0.0.1',port:8796,inspector_port:9246}}));
const env={PATH:process.env.PATH||'',SystemRoot:process.env.SystemRoot||'',TEMP:root,TMP:root,USERPROFILE:root,APPDATA:root,LOCALAPPDATA:root,XDG_CONFIG_HOME:root,CI:'1',WRANGLER_SEND_METRICS:'false',NO_PROXY:'*'};
const output=path.join(source,'artifacts/forms/network');fs.mkdirSync(output,{recursive:true});const log=fs.openSync(path.join(output,'worker.log'),'w');
const child=spawn(process.execPath,[path.join(source,'node_modules/wrangler/bin/wrangler.js'),'dev','--local','--config',path.join(root,'wrangler.json'),'--persist-to',path.join(root,'state'),'--port','8796'],{cwd:root,env,stdio:['ignore',log,log]});
const api='http://127.0.0.1:8796',url='http://127.0.0.1:5173/';let browser;const errors=[],sockets=new Set(),checks=[];let activePage;
try{
 for(let n=0;;n++){try{await fetch(api+'/api/rooms');break;}catch{if(n>80)throw Error('isolated Worker startup timeout');await new Promise(r=>setTimeout(r,250));}}
 browser=await chromium.launch({headless:true});
 async function page(name){const context=await browser.newContext({viewport:{width:1375,height:900},storageState:{cookies:[],origins:[]}});
 await context.route('**/api/**',async route=>{const request=route.request();if(!new URL(request.url()).pathname.startsWith('/api/rooms'))return route.fulfill({status:200,contentType:'application/json',body:'{"entries":[]}'});const response=await route.fetch({url:api+new URL(request.url()).pathname,headers:{...request.headers(),origin:api,'sec-fetch-site':'same-origin',host:'127.0.0.1:8796'}});await route.fulfill({response});});
 await context.routeWebSocket('**/api/rooms/*/socket',route=>{const server=new WebSocket('ws://127.0.0.1:8796'+new URL(route.url()).pathname,{origin:api});sockets.add(server);const queue=[];server.on('open',()=>{for(const data of queue)server.send(data);});route.onMessage(data=>{if(server.readyState===WebSocket.OPEN)server.send(data);else queue.push(data);});server.on('message',(data,binary)=>route.send(binary?data:data.toString()));server.on('error',e=>errors.push(e.message));route.onClose(()=>{server.close();sockets.delete(server);});});
 const p=await context.newPage();activePage=p;p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});await p.goto(url);await p.locator('[data-action=online]').click();await p.locator('#online-name').fill(name);return p;}
 const a=await page('Forms A');await a.locator('[data-online-action=create]').click();await a.waitForFunction(()=>window.__ARENA__.online.client.connected);const code=await a.evaluate(()=>window.__ARENA__.online.client.ticket.code);
 const b=await page('Forms B');await b.locator('#online-code').fill(code);await b.locator('[data-online-action=join]').click();await b.waitForFunction(()=>window.__ARENA__.online.client.connected);
 await a.locator('[data-online-field=character]').selectOption('peach');await a.locator('[data-online-seat-form=demolition]').click();await a.waitForFunction(()=>window.__ARENA__.online.client.room.members[0].form==='demolition');
 await b.locator('[data-online-field=character]').selectOption('aubergine');await b.locator('[data-online-seat-form=sword_master]').click();await b.waitForFunction(()=>window.__ARENA__.online.client.room.members[1].form==='sword_master');
 await a.locator('[data-online-cpu-action=add][data-online-cpu-seat="2"]').click();await a.locator('[data-online-cpu-field=character][data-online-cpu-seat="2"]').selectOption('coffee');await a.locator('[data-online-seat-form=double_espresso]').click();await a.waitForFunction(()=>window.__ARENA__.online.client.room.members.find(m=>m.seat===2)?.form==='double_espresso');
 await a.screenshot({path:output+'/lobby-desktop.png',fullPage:true});await b.setViewportSize({width:390,height:844});await b.screenshot({path:output+'/lobby-mobile.png',fullPage:true});assert.ok(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
 await a.locator('[data-online-action=ready]').click();await b.locator('[data-online-action=ready]').click();await a.locator('[data-online-seat-form=classic][data-player="0"]').click();await a.waitForFunction(()=>!window.__ARENA__.online.client.room.members[0].ready);checks.push('changing form invalidates readiness');await a.locator('[data-online-seat-form=demolition]').click();
 await b.reload();await b.locator('[data-action=online]').click();await b.waitForFunction(()=>window.__ARENA__.online.client.connected);assert.equal(await b.evaluate(()=>window.__ARENA__.online.client.room.members[1].form),'sword_master');checks.push('reconnect preserves member form');
 for(const p of [a,b]){if(!(await p.evaluate(()=>{const c=window.__ARENA__.online.client;return c.room.members.find(m=>m.id===c.ticket.memberId).ready;})))await p.locator('[data-online-action=ready]').click();}
 await a.locator('[data-online-action=start]').click();await Promise.all([a,b].map(p=>p.waitForFunction(()=>window.__ARENA__.engine?.phase==='playing',{},{timeout:30000})));
 for(const p of [a,b])assert.deepEqual(await p.evaluate(()=>window.__ARENA__.engine.fighters.map(f=>f.form)),['demolition','sword_master','double_espresso']);
 await a.waitForFunction(()=>{const f=window.__ARENA__.engine.fighters[0];return f.spawnMs<=0&&f.action==='none'&&f.stunMs<=0;});await a.keyboard.down('KeyQ');await a.waitForTimeout(90);await a.keyboard.up('KeyQ');await a.waitForFunction(()=>window.__ARENA__.engine.fighters[0].downSpecialCooldownMs>0);await b.waitForFunction(()=>window.__ARENA__.engine.fighters[0].downSpecialCooldownMs>0);checks.push('down special travels through real isolated Worker to both clients');
 await b.reload();await b.locator('[data-action=online]').click();await b.waitForFunction(()=>window.__ARENA__.engine?.phase==='playing'&&window.__ARENA__.online.session?.confirmedFrame>0);
 const baseline=await b.evaluate(()=>window.__ARENA__.online.session.confirmedFrame);await Promise.all([a,b].map(p=>p.waitForFunction(frame=>window.__ARENA__.online.session.confirmedFrame>=frame+24,baseline)));
 const histories=await Promise.all([a,b].map(p=>p.evaluate(()=>{const s=window.__ARENA__.online.session;return Array.from({length:30},(_,i)=>s.confirmedFrame-i).map(frame=>({frame,state:s.visualState(frame)})).filter(x=>x.state);})));
 const shared=histories[0].find(x=>histories[1].some(y=>y.frame===x.frame));assert.ok(shared,'overlapping confirmed history after reconnect');const peer=histories[1].find(x=>x.frame===shared.frame);assert.deepEqual(JSON.parse(JSON.stringify(shared.state)),JSON.parse(JSON.stringify(peer.state)));checks.push('in-match reconnect restores equal authoritative snapshot at frame '+shared.frame);
 await a.screenshot({path:output+'/match-host.png',fullPage:true});await b.screenshot({path:output+'/match-guest-mobile.png',fullPage:true});
 const diagnostics=await Promise.all([a,b].map(p=>p.evaluate(()=>({forms:window.__ARENA__.engine.fighters.map(f=>f.form),version:window.__ARENA__.engine.exportState().version,frame:window.__ARENA__.online.session.frame,entities:window.__ARENA__.engine.formEntities.length}))));
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({url,isolatedWorker:api,root,checks,diagnostics,errors},null,2));console.log(JSON.stringify({checks,diagnostics,errors}));
}catch(error){if(activePage){console.error(await activePage.locator('body').innerText().catch(()=>''));await activePage.screenshot({path:output+'/failure.png',fullPage:true}).catch(()=>{});}console.error(errors);throw error;}
finally{for(const s of sockets)s.close();await browser?.close();if(process.platform==='win32')spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore'});else child.kill();fs.closeSync(log);}
