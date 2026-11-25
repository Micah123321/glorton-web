import {test,expect,type Page} from '@playwright/test';
async function start(page:Page,n:number){
 await page.route('**/api/endurance/start',r=>r.fulfill({json:{runToken:'test-only'}}));
 await page.goto('/');await page.locator('[data-action=endurance]').click();await page.locator('[data-opponents="'+n+'"]').click();await page.locator('[data-character=peach]').click();await page.locator('[data-action=map]').click();await page.locator('[data-stage=mogadishu]').click();await expect(page.locator('#item-frequency')).toHaveCount(0);await page.locator('[data-action=start]').click();
 await page.waitForFunction(()=>(window as any).__ARENA__?.engine?.phase==='playing'&&(window as any).__ARENA__.assets().pending===0);
}
for(const n of [2,3])test('1v'+n+' CPUs descend to the player and clear allied stale locks',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await start(page,n);
 await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.config.itemFrequency=0;e.items=[];e.projectiles=[];e.specialFields=[];e.fighters.forEach((f:any,i:number)=>Object.assign(f,{character:i===0?'peach':'coffee',x:i===0?164:140,y:i===0?180.55:98,vx:0,vy:0,grounded:true,platformId:i===0?'fixed5':'fixed4',state:'idle',action:'none',spawnMs:0,invulnerableMs:i===0?10000:0,aiCooldownMs:0,aiTargetId:i===0?null:i===1?2:1,downSpecialCooldownMs:10000}));});
 await page.waitForFunction(()=>{const w=window as any,seen:Set<number>=w.__teamDescent??=new Set<number>();for(const f of w.__ARENA__.engine.fighters.slice(1))if(f.y>130&&f.x>165)seen.add(f.id);return seen.size===w.__ARENA__.engine.fighters.length-1;});
 const positions=await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.paused=true;return e.fighters.map((f:any)=>({id:f.id,x:f.x,y:f.y,aiTargetId:f.aiTargetId,targetId:f.targetId}));});for(const f of positions.slice(1)){expect(f.aiTargetId).toBe(0);expect(f.targetId).toBeNull();}
 await page.screenshot({path:'artifacts/team-lock-1v'+n+'.png',fullPage:true});
 await page.evaluate(()=>{const e=(window as any).__ARENA__.engine;e.fighters[0].x=500;e.fighters[0].y=98;for(const [i,f] of e.fighters.slice(1).entries())Object.assign(f,{x:40+i*5,y:98,vx:0,vy:0,grounded:true,platformId:'fixed4',state:'grabbed',action:'none',targetId:i===0?2:1,aiTargetId:i===0?2:1,downSpecialCooldownMs:10000});e.paused=false;});
 await expect.poll(()=>page.evaluate(()=>(window as any).__ARENA__.engine.fighters.slice(1).every((f:any)=>f.state!=='grabbed'&&f.targetId===null&&f.aiTargetId===0))).toBe(true);expect(errors).toEqual([]);
});
