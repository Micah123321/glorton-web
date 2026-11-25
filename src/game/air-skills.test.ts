import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {STEP_MS,idleInput,type CharacterId,type ControlInput,type Fighter,type Platform,type StageId} from './model';
import {AIR_DOWN_SPECIAL,DOWN_SPECIALS} from './combat-rules';

const characters=Object.keys(DOWN_SPECIALS) as CharacterId[];
const cast={special:true,down:true,downModifier:true,superDirection:0} as const;
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
function arena(character:CharacterId,rate:number,stage:StageId='rooftop') {
 const e=new ArenaEngine({mode:'versus',characters:[character,'peach'],ai:[false,false],stocks:9,seed:87,itemFrequency:0,stage},rate);
 e.phase='playing';e.platforms=[];
 (e as unknown as {updatePlatforms():void}).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:400+i*500,y:0,vx:0,vy:0,grounded:false,platformId:null,state:'air',spawnMs:0,invulnerableMs:i?999999:0,stunMs:0,hitstopMs:0,jumpCount:2,upSpecialReady:false}));
 return e;
}
const tick=(e:ArenaEngine,input:Partial<ControlInput>={})=>e.step([{...idleInput(),...input},idleInput()]);
function until(e:ArenaEngine,ms:number) {while(e.timeMs+1e-7<ms)tick(e);}
function surface(id:string,x:number,y:number,width=100):Platform {return {id,x,y,width,height:4,oneWay:true,dx:0,dy:0};}
function restore(e:ArenaEngine) {const copy=arena(e.fighters[0].character,e.stepMs,e.config.stage);copy.importState(JSON.parse(JSON.stringify(e.exportState())));return copy;}
function emitted(e:ArenaEngine) {while(!e.fighters[0].fired&&e.timeMs<300)tick(e);assert.equal(e.specialFields.length,1);return e.specialFields[0];}

for(const rate of [25,STEP_MS]) {
 for(const character of characters) {
  const label=character+' / '+rate;
  test('air down skill caps displacement through recovery without refreshing resources / '+label,()=>{
   const e=arena(character,rate),f=e.fighters[0];f.vy=8;
   tick(e,cast);assert.equal(f.action,'downSpecial');assert.equal(f.downSpecialCooldownMs,DOWN_SPECIALS[character].cooldownMs);
   close(f.y,AIR_DOWN_SPECIAL.maxFallSpeed*rate/25);close(f.vy,1.2);
   while(f.action==='downSpecial') {const y=f.y;tick(e,{down:true});close(f.y-y,1.2*rate/25);assert.equal(f.jumpCount,2);assert.equal(f.upSpecialReady,false);}
   close(e.timeMs,DOWN_SPECIALS[character].frames*1000/30);
   assert.ok(e.timeMs>=500-1e-7&&e.timeMs<=800+1e-7);
   tick(e);assert.ok(f.vy>1.2,'normal gravity resumes immediately after the action');
   const y=f.y;tick(e);assert.ok(f.y-y>1.2*rate/25);
  });
  test('air down cooldown blocks repeat and becomes usable on the ready tick / '+label,()=>{
   const e=arena(character,rate),f=e.fighters[0];tick(e,cast);until(e,850);
   const before=f.downSpecialCooldownMs;tick(e,cast);assert.equal(f.action,'none');close(f.downSpecialCooldownMs,before-rate);assert.notEqual(f.vy,8);
   tick(e);f.downSpecialCooldownMs=rate;tick(e,cast);assert.equal(f.action,'downSpecial');assert.equal(f.downSpecialCooldownMs,DOWN_SPECIALS[character].cooldownMs);
  });
  test('downward hit interrupts windup and retains real launch movement and cooldown / '+label,()=>{
   const e=arena(character,rate),f=e.fighters[0];tick(e,cast);
   e.projectiles.push({id:9000,kind:'bullet',owner:1,x:f.x,y:f.y-20,vx:0,vy:0,gravity:0,ageMs:0,lifeMs:500,damage:10,power:8,angle:270});
   tick(e);assert.equal(f.action,'none');assert.equal(f.state,'thrown');assert.equal(f.damage,10);assert.ok(f.vy>1.2);assert.ok(f.downSpecialCooldownMs>0);
   while(f.hitstopMs>0)tick(e);const y=f.y;tick(e);assert.ok(f.y-y>1.2*rate/25);assert.equal(e.specialFields.length,0);assert.equal(e.superAttacks.length,0);
  });
  test('air windup and emitted state replay identically over JSON / '+label,()=>{
   const e=arena(character,rate);e.fighters[0].vy=-2;tick(e,cast);const copy=restore(e);
   for(let i=0;i<Math.ceil(900/rate);i++){tick(e);tick(copy);assert.equal(copy.stateHash(),e.stateHash());}
   assert.ok(e.events.some(event=>event.kind==='shoot'&&event.player===0));
  });
 }
 for(const character of ['trash','default'] as const)test('fields use body center in air and keep grounded platform offsets / '+character+' / '+rate,()=>{
  const e=arena(character,rate),owner=e.fighters[0];tick(e,cast);const field=emitted(e);
  close(field.x,owner.x);close(field.y,owner.y-20);assert.equal(field.platformId,null);
  const origin={x:field.x,y:field.y};tick(e);close(field.x,origin.x);close(field.y,origin.y);
  const ground=arena(character,rate),f=ground.fighters[0],p=surface('moving',350,100);ground.platforms=[p];
  Object.assign(f,{y:p.y,grounded:true,platformId:p.id,state:'idle',vy:0});tick(ground,cast);const anchored=emitted(ground);assert.equal(anchored.platformId,p.id);close(anchored.offsetY,-20);
  p.x+=20;p.y+=5;p.dx=20;p.dy=5;tick(ground);close(anchored.x,p.x+anchored.offsetX);close(anchored.y,p.y+anchored.offsetY);
 });
 test('strawberry selects the nearest surface below its feet, then follows moving offsets / '+rate,()=>{
  const e=arena('strawberry',rate),f=e.fighters[0];
  const near=surface('near',350,60);e.platforms=[surface('above',350,-10),surface('side',401,20),surface('far',350,250),surface('deeper',350,100),near];
  tick(e,cast);const field=emitted(e);assert.equal(field.platformId,'near');close(field.y,60);close(field.x,f.x);close(field.offsetY,0);
  const copy=restore(e);for(const engine of [e,copy]){const p=engine.platforms.find(p=>p.id==='near')!;p.x+=12;p.y+=7;p.dx=12;p.dy=7;tick(engine);const current=engine.specialFields[0];close(current.x,p.x+current.offsetX);close(current.y,p.y);}
  assert.equal(copy.stateHash(),e.stateHash());
 });
 test('strawberry 120px boundary ignores upper, side and distant platforms / '+rate,()=>{
  for(const gap of [0,120,120.001]) {
   const e=arena('strawberry',rate),f=e.fighters[0];tick(e,cast);Object.assign(f,{x:400,y:0,actionMs:DOWN_SPECIALS.strawberry.windupMs});
   e.platforms=[surface('above',350,-1),surface('side',400.01,10),surface('under',350,gap)];
   (e as unknown as {attack(f:Fighter,hits:unknown[]):void}).attack(f,[]);
   const field=e.specialFields[0];assert.equal(field.platformId,gap<=120?'under':null);close(field.y,gap<=120?gap:0);close(field.x,400);
  }
 });
 test('cached vertical motion never overrides the air down cap / '+rate,()=>{
  const e=arena('default',rate);tick(e,cast);const state=e.exportState();state.memory[0].travelY=90;state.memory[0].nextVy=99;e.importState(state);
  const owner=e.fighters[0];owner.vy=8;const y=owner.y;(e as unknown as {move(f:Fighter):void}).move(owner);close(owner.y-y,1.2*rate/25);close(owner.vy,1.2);
 });
 test('air down AI remains conservative and recovery takes priority / '+rate,()=>{
  for(const character of characters) {
   const e=arena(character,rate),[f,opponent]=e.fighters;e.platforms=[surface('floor',100,200,800)];Object.assign(f,{x:950,y:245,vy:1,jumpCount:2,upSpecialReady:true});Object.assign(opponent,{x:980,y:245,invulnerableMs:0});
   const ai=e as unknown as {downSpecialFacing(f:Fighter,o:Fighter):number|null;think(f:Fighter,o:Fighter):ControlInput};
   assert.equal(ai.downSpecialFacing(f,opponent),null);const input=ai.think(f,opponent);assert.equal(input.upModifier,true);assert.equal(input.special,true);assert.equal(input.left,true);tick(e,input);assert.equal(f.action,'upSpecial');assert.equal(f.downSpecialCooldownMs,0);
  }
 });
}

for(const character of characters)for(const stage of ['rooftop','space'] as const)test('25ms and 60Hz air down trajectories match across ascent and terminal transition / '+character+' / '+stage,()=>{
 for(const vy of [-9,-0.2,1,8]) {
  const engines=[arena(character,25,stage),arena(character,STEP_MS,stage)];for(const e of engines){e.fighters[0].vy=vy;tick(e,cast);}
  for(const time of [100,200,300,400]) {for(const e of engines)until(e,time);close(engines[0].fighters[0].y,engines[1].fighters[0].y);close(engines[0].fighters[0].vy,engines[1].fighters[0].vy);}
 }
});
