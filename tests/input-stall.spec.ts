import {test,expect} from '@playwright/test';
import fs from 'node:fs';
test('a 180ms stall does not leave input clock lagging and pause never rewinds render time',async({page})=>{
 await page.goto('/');await page.locator('[data-action="versus"]').click();await page.locator('[data-player="0"][data-character="default"]').click();await page.locator('[data-player="1"][data-character="peach"]').click();await page.locator('[data-action="map"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();await page.waitForFunction(()=>(window as any).__ARENA__?.engine?.timeMs>700);
 const values=[];
 for(const delay of [0,180,0]){
  await page.evaluate(delay=>{const api=(window as any).__ARENA__;api.input.reset();Object.assign(api.engine.fighters[0],{x:500,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',action:'none',spawnMs:0,stunMs:0,hitstopMs:0});const finish=performance.now()+delay;while(performance.now()<finish){}},delay);await page.waitForTimeout(80);
  const latency=await page.evaluate(async()=>{const api=(window as any).__ARENA__,start=performance.now(),x=api.engine.fighters[0].x;window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyD',bubbles:true}));while(api.engine.fighters[0].x<=x)await new Promise(requestAnimationFrame);window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyD',bubbles:true}));return performance.now()-start;});values.push({delay,latency});expect(latency).toBeLessThan(55);
 }
 await page.keyboard.down('KeyD');await page.waitForTimeout(150);await page.locator('[data-action="pause"]').click();await page.waitForTimeout(50);const paused=await page.evaluate(()=>(window as any).__ARENA__.performance().renderTime);await page.locator('[data-action="resume"]').click();const resumed=await page.evaluate(async()=>{const rows:number[]=[];for(let i=0;i<10;i++){await new Promise(requestAnimationFrame);rows.push((window as any).__ARENA__.performance().renderTime);}return rows;});expect(resumed.every(t=>t>=paused)).toBe(true);await page.keyboard.up('KeyD');fs.writeFileSync('artifacts/input-stall.json',JSON.stringify({values,paused,resumed},null,2));
});
