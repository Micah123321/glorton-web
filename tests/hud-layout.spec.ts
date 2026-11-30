import {expect,test,type Page} from '@playwright/test';

type Box={x:number;y:number;width:number;height:number};
const overlaps=(a:Box,b:Box)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height;
const box=(el:Element)=>el.getBoundingClientRect().toJSON();
async function openBattle(page:Page,mode:string){
 await page.goto('/');await page.locator('[data-action='+(mode==='tutorial'?'tutorial':'versus')+']').tap();
 if(mode!=='tutorial'){
  const roster=['default','peach','trash','coffee'];
  for(let seat=1;seat<4;seat++)await page.locator('select[data-field=role][data-slot="'+seat+'"]').selectOption('cpu');
  for(let seat=0;seat<4;seat++){
   await page.locator('.slot-fighter[data-edit-player="'+seat+'"]').tap();
   await page.locator('[data-player="'+seat+'"][data-character='+roster[seat]+']').tap();
   if(mode==='2v2')await page.locator('select[data-field=team][data-slot="'+seat+'"]').selectOption(String(seat%2));
  }
  await page.locator('[data-action=map]').tap();await page.locator('#item-frequency').selectOption('0');
  if(mode==='2v2')await page.locator('[data-rule=time]').tap();await page.locator('[data-action=start]').tap();
 }
 const fullscreen=page.locator('[data-action=fullscreen]');await fullscreen.tap();await fullscreen.tap();await expect(fullscreen).toHaveAttribute('data-display-mode','fullscreen');
 await page.waitForFunction(()=>{const api=(window as any).__ARENA__;return api?.engine?.phase==='playing'&&api.assets().pending===0&&api.engine.timeMs>700;});
}
// Sample one actual paint, including the backing-store transform; DOM bounds alone miss canvas overlap.
async function sampleHud(page:Page){return page.evaluate(async()=>{
 const canvas=document.querySelector<HTMLCanvasElement>('#game-mount canvas')!,c=canvas.getContext('2d')!;
 const cards:Box[]=[],notices:Box[]=[],captions:{text:string;color:string;align:string;x:number;width:number}[]=[];
 const rect=c.fillRect,text=c.fillText,frame=canvas.getBoundingClientRect();
 c.fillRect=function(x,y,w,h){
  const ink=String(this.fillStyle).replaceAll(' ','');
  if(ink==='rgba(19,28,35,0.82)'||ink==='rgba(19,28,35,0.85)'){
   const m=this.getTransform(),sx=frame.width/canvas.width,sy=frame.height/canvas.height;
   (ink.endsWith('0.82)')?cards:notices).push({x:frame.left+(x*m.a+m.e)*sx,y:frame.top+(y*m.d+m.f)*sy,width:w*m.a*sx,height:h*m.d*sy});
  }
  return rect.call(this,x,y,w,h);
 };
 c.fillText=function(label,x,y,...rest){captions.push({text:label,color:String(this.fillStyle),align:this.textAlign,x,width:this.measureText(label).width});return text.call(this,label,x,y,...rest);};
 try{for(let i=0;i<30&&!cards.length;i++)await new Promise(requestAnimationFrame);}finally{c.fillRect=rect;c.fillText=text;}
 return {cards,notices,captions};
});}
for(const [width,height] of [[844,390],[932,430]])test.describe(width+'x'+height+' landscape fullscreen',()=>{
 test.use({viewport:{width,height},hasTouch:true,isMobile:true});
 for(const mode of ['four-player','2v2','tutorial'])test(mode+' separates both HUDs and exposes all touch targets',async({page},info)=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await openBattle(page,mode);
  if(mode==='2v2')await page.evaluate(()=>{(window as any).__ARENA__.engine.remainingMs=9500;});
  const {cards,notices,captions}=await sampleHud(page),hud=await page.locator('.battle-hud').evaluate(box);
  expect(cards).toHaveLength(mode==='tutorial'?2:4);if(mode==='2v2')expect(notices).toHaveLength(1);
  const buttons=await page.locator('[data-touch-action]').evaluateAll(els=>els.map(el=>{
   const r=el.getBoundingClientRect();return {rect:r.toJSON(),reachable:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),action:el.getAttribute('data-touch-action')};
  }));expect(buttons).toHaveLength(10);
  for(const r of [...cards,...notices])expect(r.y+r.height).toBeLessThan(hud.y);
  for(const [i,b] of buttons.entries()){
   expect(b.reachable,b.action!).toBe(true);expect(b.rect.width).toBeGreaterThanOrEqual(44);expect(b.rect.height).toBeGreaterThanOrEqual(44);
   expect(b.rect.x).toBeGreaterThanOrEqual(0);expect(b.rect.y).toBeGreaterThanOrEqual(0);expect(b.rect.right).toBeLessThanOrEqual(width);expect(b.rect.bottom).toBeLessThanOrEqual(height);
   for(const r of [...cards,...notices,hud,...buttons.slice(0,i).map(k=>k.rect)])expect(overlaps(b.rect,r),b.action!).toBe(false);
  }
  const roster=(await page.locator('.fighter-hud:not(.vacant) .hud-name').allTextContents()).map(caption=>caption.split(' · ')[0]);
  expect(captions.filter(v=>v.align==='left'&&roster.includes(v.text)).map(v=>v.text)).toEqual(roster);
  const combos=captions.filter(v=>v.text.includes('×'));
  for(const [i,name] of roster.entries()){
   const label=captions.find(v=>v.align==='left'&&v.text===name)!;expect(label.x+label.width).toBeLessThan(combos[i].x-combos[i].width);
  }
  if(mode==='2v2'){
   expect(await page.locator('.fighter-hud').evaluateAll(els=>els.map(el=>el.getAttribute('data-team')))).toEqual(['0','1','0','1']);
   for(const [i,name] of roster.entries())expect(captions.find(v=>v.align==='center'&&v.text===name)?.color).toBe(i%2?'#245eff':'#ed2222');
  }
  if(mode==='tutorial'){
   const lesson=page.locator('#tutorial');await expect(lesson).toBeVisible();const r=await lesson.evaluate(box);expect(r.bottom).toBeLessThanOrEqual(height);expect(r.y).toBeGreaterThanOrEqual(hud.bottom);
   for(const b of buttons)expect(overlaps(b.rect,r)).toBe(false);
   const cdp=await page.context().newCDPSession(page),right=buttons.find(b=>b.action==='right')!.rect;
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:right.x+right.width/2,y:right.y+right.height/2,id:1}]});
   try{await expect(lesson).toHaveAttribute('data-lesson','jump');}finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
  }
  await page.screenshot({path:'artifacts/hud-'+width+'x'+height+'-'+mode+'.png'});
  await page.locator('[data-action=pause]').tap();await expect(page.getByRole('dialog',{name:'游戏暂停'})).toBeVisible();await page.locator('[data-action=resume]').tap();
  expect(errors).toEqual([]);await info.attach('layout',{body:JSON.stringify({url:page.url(),width,height,mode,cards,notices,hud,buttons,errors}),contentType:'application/json'});
 });
});
