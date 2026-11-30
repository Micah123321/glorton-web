import {expect,test,type Page} from '@playwright/test';

const fields={strawberry:'thorns',trash:'vortex',default:'electric'} as const;
type Character=keyof typeof fields;

async function start(page:Page,character:Character){
 await page.goto('/');await page.locator('[data-action=versus]').click();
 await page.locator('[data-player="0"][data-character='+character+']').click();
 await page.locator('[data-edit-player="1"]').first().click();await page.locator('[data-player="1"][data-character=peach]').click();
 await page.locator('[data-action=map]').click();await page.locator('#item-frequency').selectOption('0');
 await page.locator('[data-action=start]').click();
 await page.waitForFunction(()=>{const e=(window as any).__ARENA__?.engine;return e?.phase==='playing'&&e.fighters[0].spawnMs===0;});
}

async function stageAir(page:Page,withLedges:boolean){
 await page.evaluate(withLedges=>{
  const w=window as any,e=w.__ARENA__.engine,f=e.fighters[0],step=e.step.bind(e);
  const platform=(id:string,x:number,y:number,width:number)=>({id,x,y,width,height:8,oneWay:true,dx:0,dy:0});
  // At cast start both ledges are >120px below. Both enter range during windup, farther one first in the array.
  e.platforms=[platform('floor',100,255,850),platform('above',450,38,100),platform('beside',570,100,80),
   ...(withLedges?[platform('far',450,186,100),platform('near',450,184,100)]:[])];
  e.updatePlatforms=()=>{};
  Object.assign(e.fighters[1],{x:850,y:255,grounded:true,platformId:'floor'});
  Object.assign(f,{x:500,y:60,vx:0,vy:4,grounded:false,platformId:null,state:'air',jumpCount:1,upSpecialReady:true,downSpecialCooldownMs:900});
  const proof=w.__airSkill={cast:null,field:null,maxVy:0};
  e.step=(...args:any[])=>{
   // Hold only the airborne starting position until real input starts the move; leave the entire cast to the engine.
   if(!proof.cast){f.y=60;f.vy=4;}
   step(...args);
   if(f.action!=='downSpecial')return;
   if(!proof.cast)proof.cast={grounded:f.grounded,cooldown:f.downSpecialCooldownMs,jumps:f.jumpCount,up:f.upSpecialReady};
   proof.maxVy=Math.max(proof.maxVy,f.vy);
   const field=e.specialFields.find((v:any)=>v.owner===f.id);
   if(field&&!proof.field)proof.field={kind:field.kind,x:field.x,y:field.y,platform:field.platformId,footX:f.x,footY:f.y,grounded:f.grounded};
  };
 },withLedges);
 const hud=page.locator('#down-special-0');
 await expect(hud).toHaveAttribute('data-ready','false');
 await expect(hud).toHaveAttribute('data-ready','true');await expect(hud.locator('span')).toHaveText('就绪');
 expect(await page.evaluate(()=>(window as any).__ARENA__.engine.fighters[0].grounded)).toBe(false);
}

async function touchDownSkill(page:Page){
 const cdp=await page.context().newCDPSession(page);
 try{
  const points=[];
  for(const [i,key] of ['down','special'].entries()){
   const button=page.locator('[data-touch-action='+key+']');await button.scrollIntoViewIfNeeded();
   const r=(await button.boundingBox())!;points.push({x:r.x+r.width/2,y:r.y+r.height/2,id:i+1});
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points.slice(0,1)});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points});
 }finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();}
 await expect(page.locator('[data-touch-action].pressed')).toHaveCount(0);
}

test.beforeEach(async({page})=>{await page.route('**/api/**',r=>r.fulfill({status:200,json:{entries:[]}}));});
for(const mobile of [false,true])test.describe(mobile?'airborne touch chord':'airborne keyboard shortcut',()=>{
 test.use(mobile?{hasTouch:true,isMobile:true,viewport:{width:390,height:844}}:{viewport:{width:1440,height:1000}});
 for(const character of Object.keys(fields) as Character[])test(character+' casts while airborne',async({page},info)=>{
  const errors:string[]=[];page.on('pageerror',err=>errors.push(err.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await start(page,character);await stageAir(page,!mobile);
  if(mobile)await touchDownSkill(page);else await page.keyboard.press('KeyQ');
  await expect(page.locator('#down-special-0')).toHaveAttribute('data-ready','false');
  await page.waitForFunction(()=>(window as any).__airSkill.field!==null);
  const {cast,field,maxVy}=await page.evaluate(()=>(window as any).__airSkill);
  expect(cast).toMatchObject({grounded:false,jumps:1,up:true});expect(cast.cooldown).toBeGreaterThan(0);expect(maxVy).toBeLessThanOrEqual(1.200001);
  expect(field).toMatchObject({kind:fields[character],grounded:false});expect(field.x).toBeCloseTo(field.footX);
  if(character==='strawberry'){
   if(mobile){expect(field.platform).toBeNull();expect(field.y).toBeCloseTo(field.footY);}
   else{expect(field.platform).toBe('near');expect(field.y).toBe(184);expect(186-field.footY).toBeLessThanOrEqual(120);}
  }
  await info.attach('airborne-cast',{body:JSON.stringify({character,cast,field,maxVy}),contentType:'application/json'});
  expect(errors).toEqual([]);
 });
});
