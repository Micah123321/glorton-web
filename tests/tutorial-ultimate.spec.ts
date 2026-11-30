import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs';
const dir='artifacts/tutorial-ultimate';fs.mkdirSync(dir,{recursive:true});
const key=(p:Page,a:string)=>p.locator('[data-touch-action="'+a+'"]');
const lessons=['move','jump','double','punch','ranged','down','super','shield','dodge','recover','drop','item','backThrow','ko','complete'] as const;
async function lesson(p:Page,id:typeof lessons[number]){await expect(p.locator('#tutorial')).toHaveAttribute('data-lesson',id);await expect(p.locator('#tutorial')).toHaveAttribute('data-step',String(lessons.indexOf(id)));}
async function ready(p:Page){await p.waitForFunction(()=>{const a=(window as any).__ARENA__,f=a?.engine?.fighters[0];return a?.engine?.phase==='playing'&&f?.grounded&&f.action==='none'&&f.spawnMs===0&&f.stunMs===0&&f.hitstopMs===0&&!a.engine.effects.some((e:any)=>e.kind==='superCast');});}
async function start(p:Page,mode='tutorial'){
 await p.goto('/');await p.locator('[data-action="'+mode+'"]').click();if(mode!=='tutorial'){await p.locator('[data-player="0"][data-character="default"]').click();await p.locator('[data-edit-player="1"]').first().click();await p.locator('[data-player="1"][data-character="trash"]').click();await p.locator('[data-action="map"]').click();await p.locator('#item-frequency').selectOption('0');await p.locator('[data-action="start"]').click();}await ready(p);
}
async function stable(p:Page){await p.evaluate(()=>{const a=(window as any).__ARENA__,e=a.engine;a.input.reset();e.config.ai=e.fighters.map(()=>false);e.fighters.forEach((f:any,i:number)=>Object.assign(f,{x:440+i*220,y:254.05,vx:0,vy:0,grounded:true,platformId:'roof',state:'idle',action:'none',actionMs:0,actionFrame:0,spawnMs:0,invulnerableMs:i?120000:0,stunMs:0,hitstopMs:0,electricMs:0,voidMs:0,jumpCount:0}));});}
test.beforeEach(async({page})=>{await page.route('**/api/**',r=>r.fulfill({status:200,contentType:'application/json',body:'{"entries":[]}'}));await page.routeWebSocket(new RegExp('^ws:'),socket=>{const server=socket.connectToServer();server.onMessage(message=>{try{if(['update','full-reload'].includes(JSON.parse(String(message)).type))return;}catch{}socket.send(message);});});});
for(const mobile of [false,true])test.describe(mobile?'touch tutorial':'keyboard tutorial',()=>{
 test.use(mobile?{hasTouch:true,isMobile:true,viewport:{width:390,height:844}}:{viewport:{width:1440,height:1000}});
 test('fourteen lessons require real keyboard or touch actions and reject unavailable skills',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});await start(page);await lesson(page,'move');
  const codes:Record<string,string>={right:'KeyD',left:'KeyA',up:'KeyW',down:'KeyS',punch:'KeyJ',special:'KeyK',downSpecial:'KeyQ',upSpecial:'KeyE',superSpecial:'KeyR',shield:'ShiftLeft'};
  const cdp=mobile?await page.context().newCDPSession(page):null,held=new Map<string,{x:number;y:number;id:number}>();let nextId=1;
  const hold=async(action:string)=>{if(!cdp){await page.keyboard.down(codes[action]);return;}const r=(await key(page,action).boundingBox())!;held.set(action,{x:r.x+r.width/2,y:r.y+r.height/2,id:nextId++});await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[...held.values()]});};
  const release=async(action:string)=>{if(!cdp){await page.keyboard.up(codes[action]);return;}held.delete(action);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[...held.values()]});};
  const tap=async(action:string)=>{if(mobile)await key(page,action).tap();else await page.keyboard.press(codes[action]);};
  const unchanged=async(id:typeof lessons[number])=>{const t=await page.evaluate(()=>(window as any).__ARENA__.engine.timeMs);await page.waitForFunction(t=>(window as any).__ARENA__.engine.timeMs>t+150,t);await lesson(page,id);};
  await page.evaluate(()=>{const e=(window as any).__ARENA__.engine,w=window as any;w.__lessonEvidence=[];const original=e.step.bind(e);e.step=(...args:any[])=>{original(...args);const f=e.fighters[0];w.__lessonEvidence.push({lesson:document.querySelector('#tutorial')?.getAttribute('data-lesson'),events:e.events.map((v:any)=>({...v})),action:f.action,platform:f.platformId,grounded:f.grounded,heldItem:f.heldItem,otherState:e.fighters[1].state});};});
  await tap('punch');await unchanged('move');await ready(page);
  await hold('right');await lesson(page,'jump');await release('right');await tap('up');await lesson(page,'double');
  await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return !f.grounded&&f.jumpCount===1&&f.vy>=-2;});await tap('up');await lesson(page,'punch');await tap('punch');await lesson(page,'ranged');await ready(page);
  await tap('downSpecial');await page.waitForFunction(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs>0);await unchanged('ranged');await ready(page);
  await tap('special');await lesson(page,'down');await expect(page.locator('#tutorial .lesson-copy kbd')).toHaveText(['Q','S','K']);if(mobile)await expect(page.locator('#tutorial .lesson-touch-hint')).toContainText('触屏：下招');expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs)).toBe(0);await ready(page);
  await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs=5000);await tap('downSpecial');await unchanged('down');await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].downSpecialCooldownMs=0);
  await page.screenshot({path:dir+'/'+(mobile?'mobile':'desktop')+'-down-lesson.png',fullPage:true});await tap('downSpecial');await lesson(page,'super');await expect(page.locator('#tutorial .lesson-copy kbd')).toHaveText(['R','S','A','D','K']);if(mobile)await expect(page.locator('#tutorial .lesson-touch-hint')).toContainText('触屏：终极技');await ready(page);
  expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].superSpecialCooldownMs)).toBe(0);
  await tap('special');await unchanged('super');await ready(page);await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].superSpecialCooldownMs=5000);await tap('superSpecial');await unchanged('super');await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].superSpecialCooldownMs=0);
  await page.screenshot({path:dir+'/'+(mobile?'mobile':'desktop')+'-ultimate-lesson.png',fullPage:true});await tap('superSpecial');await lesson(page,'shield');await ready(page);
  await hold('shield');await lesson(page,'dodge');await hold('left');await lesson(page,'recover');await release('left');await release('shield');await ready(page);
  await expect(page.locator('#tutorial')).toHaveAttribute('data-part','1');await tap('upSpecial');await expect(page.locator('#tutorial')).toHaveAttribute('data-part','2');await hold('right');await lesson(page,'drop');await release('right');
  await tap('down');await lesson(page,'item');await tap('punch');await expect(page.locator('#tutorial')).toHaveAttribute('data-part','2');await unchanged('item');await ready(page);await tap('punch');await lesson(page,'backThrow');
  await tap('punch');await lesson(page,'ko');await tap('punch');await lesson(page,'complete');await expect(page.getByRole('dialog',{name:'教程完成'})).toContainText('14 项实战任务全部达成');
  const evidence=await page.evaluate(()=>(window as any).__lessonEvidence);for(const [id,event]of [['recover','upSpecial'],['item','pickup'],['item','throw'],['backThrow','hit']]){
   if(id==='recover')expect(evidence.some((v:any)=>v.lesson===id&&v.action===event)).toBe(true);
   else expect(evidence.some((v:any)=>v.lesson===id&&v.events.some((e:any)=>e.kind===event&&e.player===0))).toBe(true);
  }
  expect(evidence.some((v:any)=>v.lesson==='recover'&&v.platform==='roof'&&v.grounded)).toBe(true);expect(evidence.some((v:any)=>v.lesson==='backThrow'&&v.otherState==='thrown')).toBe(true);expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].kills)).toBe(1);
  await page.screenshot({path:dir+'/'+(mobile?'mobile':'desktop')+'-complete.png',fullPage:true});await page.locator('[data-action=home]').click();await expect(page.locator('[data-action=tutorial]')).toBeVisible();expect(errors).toEqual([]);
 });
});
async function changeKeys(page:Page,mode:'modern'|'classic',rebind:boolean){
 await page.locator('[data-action=pause]').click();await page.locator('[data-action=controls]').click();
 await page.locator('#input-mode').selectOption(mode);
 if(rebind)for(const [action,code] of Object.entries({downSpecial:'KeyX',superSpecial:'KeyZ',down:'KeyI',left:'KeyO',right:'KeyL',special:'Semicolon'})){
  await page.locator('[data-bind-player="0"][data-bind-action='+action+']').click();await page.keyboard.press(code);
 }
 await page.locator('[data-action=close-modal]').click();await page.locator('[data-action=resume]').click();
}
async function chord(page:Page,...keys:string[]){
 try{for(const code of keys)await page.keyboard.down(code);}
 finally{for(const code of [...keys].reverse())await page.keyboard.up(code);}
}
for(const mode of ['modern','classic'] as const)test(mode+' lessons and battle footer follow rebound shortcuts and chords',async({page})=>{
 await start(page);await page.keyboard.down('KeyD');await lesson(page,'jump');await page.keyboard.up('KeyD');
 await page.keyboard.press('KeyW');await lesson(page,'double');
 await page.waitForFunction(()=>{const f=(window as any).__ARENA__.engine.fighters[0];return !f.grounded&&f.jumpCount===1&&f.vy>=-2;});
 await page.keyboard.press('KeyW');await lesson(page,'punch');await page.keyboard.press('KeyJ');await lesson(page,'ranged');await ready(page);
 await page.keyboard.press('KeyK');await lesson(page,'down');await ready(page);
 const hint=page.locator('#tutorial .lesson-copy'),footer=page.locator('#battle-combos');
 await changeKeys(page,mode,false);await expect(hint).toContainText('Q 或 S + K');
 await expect(footer).toContainText('Q / S + K');await expect(footer).toContainText('R / S + (A / D) + K');
 await changeKeys(page,mode,true);await expect(hint).toContainText('X 或 I + ;');
 await expect(footer).toContainText('X / I + ;');await expect(footer).toContainText('Z / I + (O / L) + ;');
 await chord(page,'KeyI','Semicolon');await lesson(page,'super');await ready(page);
 await expect(hint).toContainText('Z 或 I + (O / L) + ;');
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.screenshot({path:dir+'/'+mode+'-rebound-narrow.png',fullPage:true});
 await chord(page,'KeyI','KeyL','Semicolon');await lesson(page,'shield');
});
test.describe('ultimate touch shortcut',()=>{
 test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
 for(const facing of [-1,1])test('one finger uses facing '+facing+' and cooldown prevents a second cast',async({page})=>{
  await start(page,'versus');expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].superSpecialCooldownMs)).toBeGreaterThan(0);await stable(page);await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].superSpecialCooldownMs=0);await page.evaluate(facing=>{const a=(window as any).__ARENA__;a.engine.fighters[0].facing=facing;(window as any).__casts=[];const original=a.engine.step.bind(a.engine);a.engine.step=(...args:any[])=>{original(...args);for(const e of a.engine.events)if(e.kind==='superCast')(window as any).__casts.push({direction:a.engine.fighters[0].facing,down:a.engine.fighters[0].downSpecialCooldownMs});};},facing);
  const before=await page.evaluate(()=>(window as any).__ARENA__.audio().superPlayed);await key(page,'superSpecial').tap();await expect.poll(()=>page.evaluate(()=>(window as any).__casts.length)).toBe(1);expect(await page.evaluate(()=>(window as any).__casts[0])).toEqual({direction:facing,down:0});await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.audio().superPlayed)).toBe(before+1);await ready(page);await key(page,'superSpecial').tap();await page.waitForTimeout(150);expect(await page.evaluate(()=>(window as any).__casts.length)).toBe(1);
 });
 test('ultimate remains reachable in portrait landscape and narrow screens',async({page})=>{
  await start(page);await page.locator('[data-action=fullscreen]').tap();await page.locator('[data-action=fullscreen]').tap();await expect(page.locator('[data-action=fullscreen]')).toHaveAttribute('data-display-mode','fullscreen');for(const viewport of [{width:390,height:844},{width:844,height:390},{width:320,height:740},{width:667,height:375}]){
   await page.setViewportSize(viewport);await expect(key(page,'superSpecial')).toBeVisible();const b=await key(page,'superSpecial').boundingBox();expect(b!.width).toBeGreaterThanOrEqual(44);expect(b!.height).toBeGreaterThanOrEqual(44);expect(b!.x).toBeGreaterThanOrEqual(0);expect(b!.x+b!.width).toBeLessThanOrEqual(viewport.width);expect(b!.y+b!.height).toBeLessThanOrEqual(viewport.height);expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);await page.screenshot({path:dir+'/controls-'+viewport.width+'x'+viewport.height+'.png',fullPage:true});
  }
 });
});
