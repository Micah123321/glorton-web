import {test,expect} from '@playwright/test';
import fs from 'node:fs';
const cases=[
 {name:'mogadishu-seam',stage:'mogadishu',from:'fixed4',x:0,to:'fixed3',targetX:-160,cpu:'strawberry',endurance:true},
 {name:'mogadishu-gap',stage:'mogadishu',from:'fixed4',x:146,to:'fixed6',targetX:390,via:'fixed5'},
 {name:'mogadishu-left',stage:'mogadishu',from:'fixed4',x:40,to:'fixed3',targetX:-120},
 {name:'rooftop-drop',stage:'rooftop',from:'upper',x:600,to:'roof',targetX:600},
 {name:'b52-moving',stage:'b52',from:'fixed2',x:305,to:'moving1',targetX:120},
 {name:'space-drop',stage:'space',from:'moving1',x:-520,to:'fixed5',targetX:-500},
];
for(const scenario of cases)test('CPU follows platforms downward: '+scenario.name,async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('/');await page.locator('[data-action="solo"]').click();await page.locator('[data-player="0"][data-character="peach"]').click();await page.locator('[data-player="1"][data-character="'+(scenario.cpu??'trash')+'"]').click();await page.locator('[data-action="map"]').click();await page.locator('[data-stage="'+scenario.stage+'"]').click();await page.locator('#item-frequency').selectOption('0');await page.locator('[data-action="start"]').click();
 await page.waitForFunction(()=>{const a=(window as any).__ARENA__;return a?.engine?.phase==='playing'&&a.engine.timeMs>3100&&a.assets().pending===0;});
 await page.evaluate(s=>{const api=(window as any).__ARENA__,e=api.engine;e.paused=true;api.input.reset();e.projectiles=[];e.specialFields=[];e.explosions=[];e.effects=[];e.timeMs=0;e.updatePlatforms();
  e.config.aiLevels[1]=1;for(const [i,f]of e.fighters.entries()){e.respawn(f);const p=e.platforms.find((p:any)=>p.id===(i===1?s.from:s.to));Object.assign(f,{x:i===1?s.x:s.targetX,y:p.y,vx:0,vy:0,grounded:true,platformId:p.id,facing:1,state:'idle',action:'none',actionMs:0,actionFrame:0,spawnMs:0,invulnerableMs:0,hitstopMs:0,stunMs:0,aiCooldownMs:0,damage:0,downSpecialCooldownMs:0,stocks:99});if(s.endurance){e.config.mode='endurance';e.config.teams=[0,1];f.team=i;f.damage=i===1?85:52;}}
  const trace=(window as any).__NAV_TRACE__={landings:[s.from],transitions:[s.from],started:e.timeMs,done:false,previousDirection:0,lastTurn:-1e9,rapidTurns:0,turns:0,stock:99};const original=e.step.bind(e);e.step=(inputs:any)=>{const before=e.fighters[1].platformId;original(inputs);const f=e.fighters[1],direction=Math.sign(f.vx);if(direction&&trace.previousDirection&&direction!==trace.previousDirection){trace.turns++;if(e.timeMs-trace.lastTurn<200)trace.rapidTurns++;trace.lastTurn=e.timeMs;}if(direction)trace.previousDirection=direction;if(f.platformId!==before)trace.transitions.push(f.platformId);if(f.platformId&&trace.landings.at(-1)!==f.platformId)trace.landings.push(f.platformId);if(f.platformId===s.to){trace.done=true;trace.arrivalMs=e.timeMs-trace.started;e.paused=true;}};
 },scenario);
 await page.waitForTimeout(80);await page.screenshot({path:'artifacts/navigation-'+scenario.name+'-before.png',fullPage:true});await page.evaluate(()=>(window as any).__ARENA__.engine.paused=false);
 await page.waitForFunction(()=>(window as any).__NAV_TRACE__.done,{},{timeout:12000});
 const result=await page.evaluate(()=>{const api=(window as any).__ARENA__,e=api.engine;return {trace:(window as any).__NAV_TRACE__,fighter:{...e.fighters[1]},assets:api.assets(),performance:api.performance()};});
 expect(result.trace.rapidTurns).toBe(0);expect(result.fighter.platformId).toBe(scenario.to);expect(result.fighter.stocks).toBe(99);expect(result.trace.arrivalMs).toBeLessThan(7000);if(scenario.via)expect(result.trace.landings).toContain(scenario.via);expect(result.trace.transitions).toContain(null);
 await page.waitForTimeout(50);await page.screenshot({path:'artifacts/navigation-'+scenario.name+'-after.png',fullPage:true});fs.writeFileSync('artifacts/navigation-'+scenario.name+'.json',JSON.stringify(result,null,2));expect(errors).toEqual([]);
});
