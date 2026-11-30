import {test,expect,type Page,type Browser,type BrowserContext} from '@playwright/test';
import {ONLINE_VERSION} from '../src/online-protocol';
const codeOf=(page:Page)=>page.evaluate(()=>(window as any).__ARENA__.online.client.ticket.code as string);
async function create(page:Page,name='Alpha'){await page.goto('/');await page.locator('[data-action=online]').click();await page.locator('#online-name').fill(name);await page.locator('[data-online-action=create]').click();await page.waitForFunction(()=>(window as any).__ARENA__?.online.client.connected);return codeOf(page);}
async function join(page:Page,code:string,name='Bravo'){await page.goto('/?room='+code);await page.locator('#online-name').fill(name);await page.locator('[data-online-action=join]').click();await page.waitForFunction(()=>(window as any).__ARENA__?.online.client.connected);}
async function ready(page:Page){await page.locator('[data-online-action=ready]').click();await page.waitForFunction(()=>{const c=(window as any).__ARENA__.online.client;return c.room.members.find((m:any)=>m.id===c.ticket.memberId)?.ready;});}
async function start(pages:Page[]){for(const page of pages)await ready(page);await pages[0].locator('[data-online-action=start]').click();await Promise.all(pages.map(p=>p.waitForFunction(()=>(window as any).__ARENA__?.engine?.phase==='playing',null,{timeout:60000})));}
async function openPeers(browser:Browser,count:number){const contexts:BrowserContext[]=[],pages:Page[]=[],errors:string[]=[];for(let i=0;i<count;i++){const c=await browser.newContext({viewport:{width:1440,height:1000}});contexts.push(c);const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));pages.push(p);}return {contexts,pages,errors};}
test('two independent browsers create, join, play, open menus and reconnect',async({browser})=>{
 test.setTimeout(120000);const {contexts,pages,errors}=await openPeers(browser,2);const [a,b]=pages;
 try{const code=await create(a);await join(b,code);await expect.poll(()=>a.evaluate(()=>(window as any).__ARENA__.online.client.room.members.length)).toBe(2);
 await a.screenshot({path:'artifacts/online-lobby-desktop.png',fullPage:true});
 await a.locator('[data-online-rule=itemFrequency]').selectOption('0');await start(pages);
 const before=await b.evaluate(()=>(window as any).__ARENA__.engine.fighters[1].x);await b.keyboard.down('KeyD');await expect.poll(()=>b.evaluate(()=>(window as any).__ARENA__.engine.fighters[1].x)).toBeGreaterThan(before+8);await b.keyboard.up('KeyD');
 await expect.poll(()=>a.evaluate(()=>(window as any).__ARENA__.engine.fighters[1].x)).toBeGreaterThan(before+8);
 await b.keyboard.press('KeyK');await expect.poll(()=>a.evaluate(()=>(window as any).__ARENA__.online.session.confirmedFrame)).toBeGreaterThan(200);
 const frame=await a.evaluate(()=>(window as any).__ARENA__.online.session.confirmedFrame);await a.locator('[data-action=pause]').click();await expect(a.getByRole('heading',{name:'对战仍在继续'})).toBeVisible();await expect.poll(()=>a.evaluate(()=>(window as any).__ARENA__.online.session.confirmedFrame)).toBeGreaterThan(frame+10);expect(await a.evaluate(()=>(window as any).__ARENA__.engine.paused)).toBe(false);await a.locator('[data-action=resume]').click();
 await a.screenshot({path:'artifacts/online-battle-desktop.png',fullPage:true});
 const member=await b.evaluate(()=>(window as any).__ARENA__.online.client.ticket.memberId);await b.reload();await b.waitForFunction(()=>(window as any).__ARENA__?.online.session?.confirmedFrame>200);expect(await b.evaluate(()=>(window as any).__ARENA__.online.client.ticket.memberId)).toBe(member);
 expect(errors).toEqual([]);
 }finally{for(const c of contexts)await c.close();}
});
test('four players freeze rules, share a match and rematch after departure',async({browser})=>{
 test.setTimeout(120000);const {contexts,pages,errors}=await openPeers(browser,4);
 try{const code=await create(pages[0]);for(let i=1;i<4;i++)await join(pages[i],code,'Player '+i);await pages[0].locator('[data-online-rule=stocks]').selectOption('1');await start(pages);
 const ids=await Promise.all(pages.map(p=>p.evaluate(()=>(window as any).__ARENA__.online.match.id)));expect(new Set(ids).size).toBe(1);
 for(const p of pages.slice(1)){await p.locator('[data-action=pause]').click();await p.locator('[data-action=home]').click();}
 await expect(pages[0].getByRole('dialog',{name:'对局结果'})).toBeVisible({timeout:25000});await pages[0].locator('[data-action=online-lobby]').click();await expect(pages[0].locator('[data-online-action=ready]')).toBeVisible();expect(errors).toEqual([]);
 }finally{for(const c of contexts)await c.close();}
});
test('phone joins desktop room with own virtual pad and responsive lobby',async({browser})=>{
 test.setTimeout(120000);const desktop=await browser.newContext({viewport:{width:1440,height:1000}}),mobile=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});const a=await desktop.newPage(),b=await mobile.newPage();const errors:string[]=[];for(const p of [a,b])p.on('pageerror',e=>errors.push(e.message));
 try{const code=await create(a);await join(b,code,'手机玩家');expect(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await b.screenshot({path:'artifacts/online-lobby-phone.png',fullPage:true});await start([a,b]);await expect(b.locator('[data-touch-action=punch]')).toBeVisible();await b.locator('[data-touch-action=special]').tap();await b.screenshot({path:'artifacts/online-battle-phone.png',fullPage:true});await b.setViewportSize({width:844,height:390});await b.screenshot({path:'artifacts/online-battle-phone-landscape.png',fullPage:true});expect(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);expect(errors).toEqual([]);
 }finally{await desktop.close();await mobile.close();}
});
test('invalid room code and version return explicit errors',async({page,request})=>{await page.goto('/');await page.locator('[data-action=online]').click();await page.locator('#online-name').fill('Test');await page.locator('#online-code').fill('ZZZZZZZZ');await page.locator('[data-online-action=join]').click();await expect(page.getByText(/房间.*(不存在|过期)/)).toBeVisible();const response=await request.post('/api/rooms',{data:{name:'Test',version:'old'}});expect(response.status()).toBeGreaterThanOrEqual(400);});

test('latency and jitter preserve authoritative snapshots across browser and worker',async({browser})=>{
 test.setTimeout(120000);const {contexts,pages,errors}=await openPeers(browser,2);const [a,b]=pages;
 try{
  await contexts[1].routeWebSocket('**/api/rooms/*/socket',socket=>{const server=socket.connectToServer();let sendAt=0,receiveAt=0,index=0;socket.onMessage(message=>{sendAt=Math.max(Date.now()+35+(index++%3)*5,sendAt+1);setTimeout(()=>server.send(message),sendAt-Date.now());});server.onMessage(message=>{receiveAt=Math.max(Date.now()+35+(index++%3)*5,receiveAt+1);setTimeout(()=>socket.send(message),receiveAt-Date.now());});});
  const code=await create(a);await join(b,code);
  await b.evaluate(async()=>{
   const {ArenaEngine}=await import('/src/game/engine.ts' as string);let replica:any=null,frame=0;const inputs=new Map<number,any>(),history=new Map<number,any>(),snapshots=new Map<number,any>();
   const c=(window as any).__ARENA__.online.client,original=c.onMessage,report=(window as any).__verification={checked:0,mismatch:[],earlySnapshots:0};
   const check=()=>{for(const [at,state]of snapshots){const actual=history.get(at);if(!actual)continue;const expected=new ArenaEngine(state.config);expected.importState(state);const replay=new ArenaEngine(actual.config);replay.importState(actual);if(replay.stateHash()!==expected.stateHash()){const differences:any[]=[];const compare=(a:any,b:any,path:string)=>{if(JSON.stringify(a)===JSON.stringify(b))return;if(a&&b&&typeof a==='object'&&typeof b==='object'){for(const key of new Set([...Object.keys(a),...Object.keys(b)]))compare(a[key],b[key],path+'.'+key);}else differences.push({path,actual:a,expected:b});};compare(actual,expected.exportState(),'state');report.mismatch.push({frame:at,differences:differences.slice(0,20)});}report.checked++;snapshots.delete(at);for(const old of history.keys())if(old<at-120)history.delete(old);}};
   c.onMessage=(m:any)=>{if(m.type==='start'){replica=new ArenaEngine(m.match.config);frame=0;history.set(0,replica.exportState());}if(m.type==='frame'&&replica){inputs.set(m.frame,m.inputs);while(inputs.has(frame+1)){replica.step(inputs.get(++frame));replica.events.length=0;history.set(frame,replica.exportState());inputs.delete(frame);}}if(m.type==='snapshot'&&replica){if(m.frame>frame)report.earlySnapshots++;snapshots.set(m.frame,m.state);}check();original(m);};
  });
  await start(pages);await b.keyboard.down('KeyD');await expect.poll(()=>b.evaluate(()=>(window as any).__verification.checked)).toBeGreaterThan(40);await b.keyboard.up('KeyD');await b.keyboard.press('KeyK');
  expect(await b.evaluate(()=>(window as any).__verification.mismatch)).toEqual([]);expect(await b.evaluate(()=>(window as any).__ARENA__.online.client.rtt)).toBeGreaterThan(50);expect(errors).toEqual([]);
 }finally{for(const c of contexts)await c.close();}
});

test('lost loading acknowledgement is resent after reconnect and replaced seat returns to entry',async({browser})=>{
 test.setTimeout(120000);const {contexts,pages,errors}=await openPeers(browser,2);const [a,b]=pages;
 try{const code=await create(a);await join(b,code);await b.evaluate(()=>{const c=(window as any).__ARENA__.online.client,send=c.send.bind(c);let dropped=false;c.send=(m:any)=>{if(m.type==='loaded'&&!dropped){dropped=true;const ticket=c.ticket;c.close(false);setTimeout(()=>c.resume(ticket),350);return false;}return send(m);};});await start(pages);
 const ticket=await b.evaluate(()=>(window as any).__ARENA__.online.client.ticket);const replacement=await contexts[1].newPage();await replacement.goto('/');await replacement.evaluate(ticket=>(window as any).__ARENA__.online.client.resume(ticket),ticket);await replacement.waitForFunction(()=>(window as any).__ARENA__.online.session?.confirmedFrame>100);await expect(b.locator('#online-status')).toContainText('另一个页面');await expect(b.locator('[data-online-action=join]')).toBeVisible();expect(errors).toEqual([]);
 }finally{for(const c of contexts)await c.close();}
});
test('catchup keeps a fresh attack on the current input frame',async({browser})=>{
 test.setTimeout(120000);const {contexts,pages}=await openPeers(browser,2);const [a,b]=pages;
 try{const code=await create(a);await join(b,code);await start(pages);
 const result=await b.evaluate(async()=>{const api=(window as any).__ARENA__,c=api.online.client;await new Promise<void>(resolve=>{const original=c.onMessage;c.onMessage=(m:any)=>{original(m);if(m.type==='snapshot'&&m.frame>190){c.onMessage=original;api.online.session.frame=m.frame;api.online.session.applySnapshot(m.frame,m.state);resolve();}};});const session=api.online.session;const old=session.frame;const lag=Math.floor((c.serverNow()-api.online.match.startAt)/(1000/60))-old;const held=c.send.bind(c),sent:any[]=[];c.send=(m:any)=>{if(m.type==='input')sent.push(...m.frames);return held(m);};api.input.feed('KeyK',true,performance.now());await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));api.input.feed('KeyK',false,performance.now());c.send=held;return {old,lag,attack:sent.find(f=>f.input.specialPressed)?.frame};});expect(result.lag).toBeGreaterThanOrEqual(4);expect(result.attack).toBeDefined();expect(result.attack!).toBeGreaterThan(result.old+Math.max(1,result.lag-2));
 }finally{for(const c of contexts)await c.close();}
});

test('both peers at 60ms RTT keep stable snapshots and interpolated controls',async({browser})=>{
 test.setTimeout(120000);const {contexts,pages,errors}=await openPeers(browser,2);const [a,b]=pages;
 try{
  for(const context of contexts)await context.routeWebSocket('**/api/rooms/*/socket',socket=>{const server=socket.connectToServer();let sent=0,received=0,n=0;socket.onMessage(message=>{sent=Math.max(Date.now()+28+(n++%3)*2,sent+1);setTimeout(()=>server.send(message),sent-Date.now());});server.onMessage(message=>{received=Math.max(Date.now()+28+(n++%3)*2,received+1);setTimeout(()=>socket.send(message),received-Date.now());});});
  const code=await create(a);await join(b,code);await a.locator('[data-online-rule=itemFrequency]').selectOption('0');await start(pages);
  await Promise.all(pages.map(p=>p.waitForFunction(()=>(window as any).__ARENA__.online.session.frame>220)));
  const collect=(page:Page)=>page.evaluate(async()=>{
   const api=(window as any).__ARENA__,s=api.online.session,start={rollbacks:s.rollbackCount,corrections:s.snapshotCorrections,matched:s.snapshotsMatched},blends:number[]=[];let frozen=0;
   for(let i=0;i<120;i++){await new Promise(requestAnimationFrame);blends.push(api.performance().blend);if(s.frame-s.confirmedFrame>=s.predictionLimit)frozen++;}
   return {rtt:api.online.client.rtt,rollbacks:s.rollbackCount-start.rollbacks,corrections:s.snapshotCorrections-start.corrections,matched:s.snapshotsMatched-start.matched,interpolated:blends.filter(v=>v>0&&v<1).length,frozen};
  });
  const samples=await Promise.all(pages.map(collect));for(const sample of samples){expect(sample.rtt).toBeGreaterThanOrEqual(50);expect(sample.matched).toBeGreaterThan(5);expect(sample.corrections).toBeLessThanOrEqual(1);expect(sample.rollbacks).toBeLessThanOrEqual(1);expect(sample.interpolated).toBeGreaterThan(50);expect(sample.frozen).toBeLessThan(10);}
  const latency=await b.evaluate(async()=>{const api=(window as any).__ARENA__,seat=api.online.session.localSeat,x=api.engine.fighters[seat].x,at=performance.now();api.input.feed('KeyD',true,at);while(api.engine.fighters[seat].x<=x){await new Promise(requestAnimationFrame);if(performance.now()-at>500)break;}api.input.feed('KeyD',false,performance.now());return performance.now()-at;});expect(latency).toBeLessThan(100);
  await a.screenshot({path:'artifacts/online-smooth-60ms-desktop.png',fullPage:true});await b.setViewportSize({width:390,height:844});await b.screenshot({path:'artifacts/online-smooth-60ms-mobile.png',fullPage:true});expect(await b.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await test.info().attach('network-smoothness',{body:JSON.stringify({samples,localInputMs:latency}),contentType:'application/json'});console.log('ONLINE_SMOOTH',JSON.stringify({samples,localInputMs:latency}));expect(errors).toEqual([]);
 }finally{for(const c of contexts)await c.close();}
});

test('mobile guest repeated taps under CPU pressure do not stall prediction',async({browser})=>{
 test.setTimeout(180000);const desktop=await browser.newContext({viewport:{width:1440,height:1000}}),mobile=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:3});const a=await desktop.newPage(),b=await mobile.newPage();const errors:string[]=[];for(const page of [a,b])page.on('pageerror',e=>errors.push(e.message));
 try{
  await mobile.routeWebSocket('**/api/rooms/*/socket',socket=>{const server=socket.connectToServer();let up=0,down=0;socket.onMessage(message=>{up=Math.max(Date.now()+30,up+1);setTimeout(()=>server.send(message),up-Date.now());});server.onMessage(message=>{down=Math.max(Date.now()+30,down+1);setTimeout(()=>socket.send(message),down-Date.now());});});
  const code=await create(a);await join(b,code,'触控测试');await a.locator('[data-online-rule=itemFrequency]').selectOption('0');await start([a,b]);await b.waitForFunction(()=>(window as any).__ARENA__.online.session.frame>220);
  const cdp=await mobile.newCDPSession(b);await cdp.send('Emulation.setCPUThrottlingRate',{rate:6});
  await b.evaluate(()=>{const api=(window as any).__ARENA__,s=api.online.session,stats=(window as any).__touchStats={samples:0,waiting:0,maxGap:0,maxTask:0,rollbacks:s.rollbackCount,corrections:s.snapshotCorrections,missed:0,inputFrames:0,accepted:0,tap:0,tapAccepted:{},pending:0,maxSendAge:0,missedDetails:[],lastReceived:performance.now(),maxReceiveGap:0};const sent=new Map<number,any>(),send=api.online.client.send.bind(api.online.client);api.online.client.send=(m:any)=>{if(m.type==='input')for(const f of m.frames){const i=f.input;if(i.left||i.right||i.jump||i.punch||i.special||i.shield){sent.set(f.frame,{input:i,tap:stats.tap});stats.pending=sent.size;stats.inputFrames++;stats.maxSendAge=Math.max(stats.maxSendAge,api.online.client.serverNow()-api.online.match.startAt-f.frame*(1000/60));}}return send(m);};const original=api.online.client.onMessage;api.online.client.onMessage=(m:any)=>{if(m.type==='frame'){const entry=sent.get(m.frame),i=entry?.input;if(i){const actual=m.inputs[s.localSeat];if(['left','right','down','jump','punch','special','shield','punchPressed','specialPressed','jumpPressed','upModifier','downModifier','superDirection'].every(k=>(i[k]??false)===(actual[k]??false))){stats.accepted++;stats.tapAccepted[entry.tap]=true;}else {stats.missed++;stats.missedDetails.push({frame:m.frame,input:i,actual});}sent.delete(m.frame);stats.pending=sent.size;}stats.maxReceiveGap=Math.max(stats.maxReceiveGap,performance.now()-stats.lastReceived);stats.lastReceived=performance.now();}original(m);};const observe=()=>{stats.samples++;const gap=s.frame-s.confirmedFrame;stats.maxGap=Math.max(stats.maxGap,gap);if(document.querySelector('#online-network')?.textContent?.includes('同步中'))stats.waiting++;stats.maxTask=Math.max(stats.maxTask,api.performance().paintMax);stats.timer=requestAnimationFrame(observe);};observe();});
  // Keep a tap's attribution stable until its authoritative frame arrives under CPU throttling.
  for(const action of ['right','punch','left','special','up','shield','right','downSpecial','left','punch','right','special']){const tap=await b.evaluate(()=>++(window as any).__touchStats.tap);await b.locator('[data-touch-action='+action+']').tap();await expect.poll(()=>b.evaluate(tap=>!!(window as any).__touchStats.tapAccepted[tap],tap),{message:'Authoritative acknowledgement for touch '+tap+' ('+action+')',timeout:5000}).toBe(true);await b.waitForTimeout(200);}
  await expect.poll(()=>b.evaluate(()=>(window as any).__touchStats.pending)).toBe(0);
  const stats=await b.evaluate(()=>{const api=(window as any).__ARENA__,s=api.online.session,t=(window as any).__touchStats;cancelAnimationFrame(t.timer);return {...t,rollbacks:s.rollbackCount-t.rollbacks,corrections:s.snapshotCorrections-t.corrections,rtt:api.online.client.rtt,receiveDelayMs:api.online.client.receiveDelayMs,predictionLimit:s.predictionLimit,frame:s.frame,confirmed:s.confirmedFrame};});console.log('MOBILE_TAPS',JSON.stringify(stats));await test.info().attach('mobile-taps',{body:JSON.stringify(stats),contentType:'application/json'});
  await b.screenshot({path:'artifacts/online-mobile-taps.png',fullPage:true});await a.screenshot({path:'artifacts/online-mobile-host.png',fullPage:true});expect(stats.waiting/Math.max(1,stats.samples)).toBeLessThan(.1);expect(stats.accepted).toBeGreaterThan(8);expect(Object.keys(stats.tapAccepted)).toHaveLength(12);expect(stats.pending).toBe(0);expect(errors).toEqual([]);await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
 }finally{await desktop.close();await mobile.close();}
});

test('remote alternating directions remain smooth at 60ms RTT',async({browser})=>{
 test.setTimeout(120000);const {contexts,pages,errors}=await openPeers(browser,2);const [a,b]=pages;
 try{
  for(const context of contexts)await context.routeWebSocket('**/api/rooms/*/socket',socket=>{const server=socket.connectToServer();let up=0,down=0,n=0;const delay=()=>[25,30,35][n++%3];socket.onMessage(m=>{up=Math.max(Date.now()+delay(),up+1);setTimeout(()=>server.send(m),Math.max(0,up-Date.now()));});server.onMessage(m=>{down=Math.max(Date.now()+delay(),down+1);setTimeout(()=>socket.send(m),Math.max(0,down-Date.now()));});});
  const code=await create(a);await join(b,code);await a.locator('[data-online-rule=itemFrequency]').selectOption('0');await start(pages);await a.waitForFunction(()=>(window as any).__ARENA__.online.session.frame>240);
  await a.evaluate(()=>{const w=window as any;w.__remoteSamples=[];const collect=()=>{const api=w.__ARENA__,p=api.performance(),f=p.presented.find((f:any)=>f.id===1);w.__remoteSamples.push({t:performance.now(),x:f.x,y:f.y,remote:p.remote??null,frame:api.online.session.frame});w.__remoteRaf=requestAnimationFrame(collect);};collect();});
  for(let turn=0;turn<16;turn++){const key=turn%2?'KeyD':'KeyA';await b.keyboard.down(key);await b.waitForTimeout(150);await b.keyboard.up(key);}
  await a.waitForTimeout(700);
  const stats=await a.evaluate(()=>{const w=window as any;cancelAnimationFrame(w.__remoteRaf);const samples=w.__remoteSamples,steps=samples.slice(1).map((s:any,i:number)=>({dx:s.x-samples[i].x,dt:s.t-samples[i].t})).filter((s:any)=>s.dt>5&&s.dt<35),speeds=steps.map((s:any)=>Math.abs(s.dx)*16.667/s.dt);return {maxStep:Math.max(...steps.map((s:any)=>Math.abs(s.dx))),maxSpeed:Math.max(...speeds),spikes:speeds.filter((s:number)=>s>7).length,samples:samples.length,rtt:w.__ARENA__.online.client.rtt,remote:w.__ARENA__.performance().remote??null,trace:samples};});
  console.log('REMOTE_TURNS',JSON.stringify({...stats,trace:undefined}));await test.info().attach('remote-turns',{body:JSON.stringify(stats),contentType:'application/json'});
  await a.screenshot({path:'artifacts/online-remote-turns-desktop.png',fullPage:true});await a.setViewportSize({width:390,height:844});await a.screenshot({path:'artifacts/online-remote-turns-narrow.png',fullPage:true});
  expect(stats.spikes).toBe(0);expect(stats.maxSpeed).toBeLessThan(7);
  await a.setViewportSize({width:1440,height:1000});
  await a.evaluate(()=>{const w=window as any;w.__punchFrames=[];const sample=()=>{const f=w.__ARENA__.performance().presented.find((f:any)=>f.id===1);if(f.action==='punch')w.__punchFrames.push({t:performance.now(),epoch:Date.now(),ms:f.actionMs});w.__punchRaf=requestAnimationFrame(sample);};sample();});
  await b.evaluate(()=>{const c=(window as any).__ARENA__.online.client,send=c.send.bind(c);c.send=(m:any)=>{if(m.type==='input'&&m.frames.some((f:any)=>f.input.punch))(window as any).__punchSent=Date.now();return send(m);};});
  await b.keyboard.press('KeyJ');await a.waitForFunction(()=>(window as any).__ARENA__.performance().presented.some((f:any)=>f.id===1&&f.action==='punch'&&f.actionMs<100));await a.screenshot({path:'artifacts/online-remote-punch-start.png'});await a.waitForTimeout(700);
  const punch=await a.evaluate(()=>{const w=window as any;cancelAnimationFrame(w.__punchRaf);const frames=w.__punchFrames;return {firstEpoch:frames[0]?.epoch,frames:frames.length,first:Math.min(...frames.map((f:any)=>f.ms)),last:Math.max(...frames.map((f:any)=>f.ms)),duration:frames.length?frames.at(-1).t-frames[0].t:0};});const remoteLatencyMs=punch.firstEpoch-await b.evaluate(()=>(window as any).__punchSent);const measuredRtt=await a.evaluate(()=>(window as any).__ARENA__.online.client.rtt);console.log('REMOTE_PUNCH',JSON.stringify({...punch,remoteLatencyMs,measuredRtt}));expect(remoteLatencyMs).toBeLessThan(Math.min(180,measuredRtt+80));expect(punch.frames).toBeGreaterThanOrEqual(8);expect(punch.first).toBeLessThan(35);expect(punch.last).toBeGreaterThan(130);expect(punch.duration).toBeGreaterThan(110);expect(errors).toEqual([]);
 }finally{for(const c of contexts)await c.close();}
});

for(const action of ['create','join'] as const)test('navigation cancels pending '+action+' before a room ticket exists',async({page})=>{
 const errors:string[]=[],sockets:string[]=[];page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});page.on('websocket',socket=>{if(new URL(socket.url()).pathname.startsWith('/api/rooms/'))sockets.push(socket.url());});
 if(action==='join')await page.setViewportSize({width:390,height:844});
 let release!:()=>void,seen!:()=>void,handled!:()=>void;
 const response=new Promise<void>(resolve=>release=resolve),requested=new Promise<void>(resolve=>seen=resolve),finished=new Promise<void>(resolve=>handled=resolve);
 await page.route('**/api/rooms'+(action==='join'?'/ABCDEFG2/join':''),async route=>{
  seen();await response;
  try{await route.fulfill({status:201,json:{code:'ABCDEFG2',memberId:'fixture-seat',token:'fixture-token',version:ONLINE_VERSION}});}finally{handled();}
 });
 await page.goto('/');await page.locator('[data-action=online]').click();await page.locator('#online-name').fill('Cancel');
 if(action==='join')await page.locator('#online-code').fill('ABCDEFG2');
 await page.locator('[data-online-action='+action+']').click();await requested;
 expect(await page.evaluate(()=>(window as any).__ARENA__.online.client.ticket)).toBeNull();
 await page.locator('[data-online-action=home]').click();await expect(page.locator('.main-menu')).toBeVisible();release();await finished;
 await page.locator('[data-action=online]').click();await expect(page.locator('[data-online-action=create]')).toBeEnabled();
 expect(await page.evaluate(()=>{const client=(window as any).__ARENA__.online.client;return {ticket:client.ticket,saved:client.saved(),connected:client.connected};})).toEqual({ticket:null,saved:null,connected:false});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await page.screenshot({path:'artifacts/network-navigation-'+action+'.png',fullPage:true});expect(sockets).toEqual([]);expect(errors).toEqual([]);
});
test('navigation to the initial home preserves a saved seat for later resume',async({page})=>{
 await page.addInitScript(version=>sessionStorage.setItem('glorton-online-seat-v1',JSON.stringify({code:'ABCDEFG2',memberId:'fixture-seat',token:'fixture-token',version})),ONLINE_VERSION);
 await page.goto('/');await expect(page.locator('.main-menu')).toBeVisible();
 expect(await page.evaluate(()=>(window as any).__ARENA__.online.client.saved()?.code)).toBe('ABCDEFG2');
});
test('navigation isolates an obsolete entry catch from a newer pending request',async({page})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await page.goto('/');
 // Hold only the transport boundary so the UI's own catch/finally ownership is exercised.
 await page.evaluate(()=>{const pending:((error:Error)=>void)[]=[];(window as any).__entryFailures=pending;(window as any).__ARENA__.online.client.enter=()=>new Promise((_resolve,reject)=>pending.push(reject));});
 await page.locator('[data-action=online]').click();await page.locator('#online-name').fill('First');await page.locator('[data-online-action=create]').click();
 await page.locator('[data-online-action=home]').click();await page.locator('[data-action=online]').click();await expect(page.locator('[data-online-action=create]')).toBeEnabled();
 await page.locator('[data-online-action=create]').click();await page.evaluate(()=>(window as any).__entryFailures[0](Error('obsolete entry error')));
 await expect(page.locator('#online-status')).toContainText('正在进入房间…');await expect(page.locator('#online-status')).not.toContainText('obsolete entry error');await expect(page.locator('[data-online-action=create]')).toBeDisabled();
 await page.evaluate(()=>(window as any).__entryFailures[1](Error('current entry error')));await expect(page.locator('#online-status')).toContainText('current entry error');await expect(page.locator('[data-online-action=create]')).toBeEnabled();
 await page.screenshot({path:'artifacts/network-navigation-stale-catch.png',fullPage:true});expect(errors).toEqual([]);
});
