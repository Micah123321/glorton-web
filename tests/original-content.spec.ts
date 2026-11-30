import {test,expect} from '@playwright/test';
const roster=['strawberry','peach','trash','coffee','default','aubergine'];
test('visible item source frames contain actual pixels rather than transparent collision art',async({page})=>{
 await page.goto('/');const pixels=await page.evaluate(async()=>{
  const atlas=await fetch('/original/atlas.json').then(r=>r.json()),result:Record<string,boolean>={};
  for(const name of ['MineVisible','GrenadeVisible','ItemIndicator']){
   const f=atlas.sprites['red:'+atlas.exports[name]][0],image=new Image();image.src='/original/'+f.file;await image.decode();
   const canvas=document.createElement('canvas');canvas.width=f.w;canvas.height=f.h;const c=canvas.getContext('2d')!;c.drawImage(image,f.x,f.y,f.w,f.h,0,0,f.w,f.h);const rgba=c.getImageData(0,0,f.w,f.h).data;result[name]=rgba.some((v,i)=>i%4===3&&v>0);
  }return result;
 });expect(pixels).toEqual({MineVisible:true,GrenadeVisible:true,ItemIndicator:true});
});
test('optional invincibility star is selectable, persists and activates its real pickup effect',async({page})=>{
 await page.goto('/');await page.locator('[data-action="options"]').click();await page.locator('#star-items').check();await page.locator('[data-action="close-modal"]').click();await page.reload();await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="strawberry"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="peach"]').click();await page.locator('[data-action="map"]').click();await expect(page.locator('#star-items')).toBeChecked();await page.locator('#item-frequency').selectOption('5');await page.screenshot({path:'artifacts/full-star-option.png',fullPage:true});await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.phase==='playing'&&e.timeMs>3200;});
 expect(await page.evaluate(()=>(window as any).__ARENA__.engine.config.starItems)).toBe(true);
 await page.evaluate(()=>{const e=(window as any).__ARENA__.engine,f=e.fighters[0];e.spawnItem('star',f.x,f.y-20);});await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].starMs)).toBeGreaterThan(8000);
 await page.waitForTimeout(200);await page.screenshot({path:'artifacts/full-star-active.png',fullPage:true});
});
test('all four original stages and six fighters render their real assets with independent music',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 for(const [index,stage]of ['rooftop','mogadishu','b52','space'].entries()){
  await page.goto('/');await page.locator('[data-action="versus"]').click();
  await page.locator('[data-player="0"][data-character="'+roster[index]+'"]').click();
  await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="'+roster[index+2]+'"]').click();
  await page.locator('[data-action="map"]').click();await page.locator('[data-stage="'+stage+'"]').click();await page.locator('#item-frequency').selectOption('5');await page.locator('[data-action="start"]').click();
  await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.phase==='playing'&&e.timeMs>1100;});
  expect(await page.evaluate(()=>(window as any).__ARENA__.audio().track)).toBe(stage);
  await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.fighters.every((f:any)=>Number.isFinite(f.x)&&Number.isFinite(f.y));});
  await page.screenshot({path:'artifacts/original-stage-'+stage+'.png',fullPage:true});
  // Actual keyboard-triggered special animation and its projectile/effect complete the input-to-render path.
  await page.keyboard.press('KeyK');await page.waitForTimeout(160);await page.screenshot({path:'artifacts/original-special-'+stage+'.png',fullPage:true});
 }
 expect(errors).toEqual([]);
});

test('item pickup, held drawing, throw and explosion work through real keyboard controls',async({page})=>{
 await page.goto('/');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="peach"]').click();await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character="coffee"]').click();await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__.engine;return e.phase==='playing'&&e.timeMs>3200;});
 await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;for(const [i,f]of e.fighters.entries())Object.assign(f,{x:500+i*110,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',action:'none',stunMs:0,hitstopMs:0,invulnerableMs:0,spawnMs:0,facing:1});e.spawnItem('grenade',500,152.65);});
 await page.keyboard.press('KeyJ');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].heldItem)).toBe('grenade');
 await page.waitForTimeout(250);await page.waitForFunction(()=>(window as any).__ARENA__.assets().pending===0);await page.screenshot({path:'artifacts/full-item-held.png',fullPage:true});
 await page.keyboard.press('KeyJ');await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].heldItem)).toBeNull();
 await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters[1].damage),{timeout:7000}).toBeGreaterThan(0);
 await page.screenshot({path:'artifacts/full-item-exploded.png',fullPage:true});
});
