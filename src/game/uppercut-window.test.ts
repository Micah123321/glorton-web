import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {STEP_MS,idleInput} from './model';
import {UPPERCUT_JUMP_WINDOW_MS} from './combat-rules';
import {InputBuffer,DEFAULT_BINDINGS} from '../input';

const keys=DEFAULT_BINDINGS[0];
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
function arena(rate:number) {
 const e=new ArenaEngine({mode:'versus',characters:['peach','peach'],stocks:9,seed:91,itemFrequency:0,ai:[false,false]},rate);
 e.phase='playing';e.platforms=[{id:'floor',x:100,y:200,width:800,height:20,oneWay:true,dx:0,dy:0}];
 (e as unknown as {updatePlatforms():void}).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:400+i*400,y:200,vx:0,vy:0,grounded:true,platformId:'floor',state:'idle',spawnMs:0,invulnerableMs:i?999999:0,stunMs:0,hitstopMs:0}));
 return e;
}
function step(e:ArenaEngine,input:InputBuffer) {e.step(input.sample(e.timeMs,'modern'));}
function jump(e:ArenaEngine,input:InputBuffer) {input.feed(keys.up,true,e.timeMs);step(e,input);}
function punch(e:ArenaEngine,input:InputBuffer) {input.feed(keys.punch,true,e.timeMs);step(e,input);}
function restored(e:ArenaEngine) {const copy=arena(e.stepMs);copy.importState(JSON.parse(JSON.stringify(e.exportState())));return copy;}

for(const rate of [25,STEP_MS]) {
 test('modern W then J one frame later uppercuts without postponing jump or moving back to ground / '+rate,()=>{
  for(const held of [null,'mine','grenade'] as const) {
   const e=arena(rate),input=new InputBuffer(),f=e.fighters[0];
   const item=held?e.spawnItem(held,f.x,f.y):undefined;if(item){Object.assign(item,{owner:0,heldBy:0,state:'held'});f.heldItem=held;}
   jump(e,input);assert.equal(f.grounded,false);assert.equal(f.action,'none');assert.equal(f.jumpCount,1);close(f.vy,-9+.5*rate/25);
   assert.ok(f.y<200);close(e.exportState().memory[0].groundJumpAtMs!,rate);const y=f.y;
   punch(e,input);assert.equal(f.action,'uppercut');assert.equal(f.grounded,false);assert.equal(f.platformId,null);assert.ok(f.y<y);assert.equal(f.jumpCount,1);
   assert.equal(e.events.filter(event=>event.kind==='jump'&&event.player===0).length,1);assert.equal(e.exportState().memory[0].groundJumpAtMs,undefined);
   if(item){assert.equal(item.state,'flying');assert.ok(Math.abs(item.vx)<1e-7);assert.ok(item.vy<-13);assert.equal(f.heldItem,null);}
  }
 });
 test('actual sampled attacks honor the 80ms ground-jump boundary / '+rate,()=>{
  for(const deltaSteps of [Math.floor(UPPERCUT_JUMP_WINDOW_MS/rate),Math.floor(UPPERCUT_JUMP_WINDOW_MS/rate)+1]) {
   const e=arena(rate),input=new InputBuffer(),f=e.fighters[0];jump(e,input);const at=e.exportState().memory[0].groundJumpAtMs!;
   for(let i=1;i<deltaSteps;i++)step(e,input);punch(e,input);
   close(e.timeMs-at,deltaSteps*rate);assert.equal(f.action,deltaSteps*rate<=80?'uppercut':'airPunch');assert.equal(f.grounded,false);
  }
 });
 test('jump window requires the up modifier on the actual attack / '+rate,()=>{
  const e=arena(rate),input=new InputBuffer();jump(e,input);input.feed(keys.up,false,e.timeMs);punch(e,input);assert.equal(e.fighters[0].action,'airPunch');
 });
 test('walking off a ledge never creates a ground-jump window / '+rate,()=>{
  const e=arena(rate),input=new InputBuffer(),f=e.fighters[0];f.x=913.9;input.feed(keys.right,true,0);step(e,input);
  assert.equal(f.grounded,false);assert.equal(e.exportState().memory[0].groundJumpAtMs,undefined);
  input.feed(keys.up,true,e.timeMs);punch(e,input);assert.equal(f.action,'airPunch');
 });
 test('a real second jump consumes the original ground-jump window / '+rate,()=>{
  const e=arena(rate),input=new InputBuffer(),f=e.fighters[0];jump(e,input);f.vy=-2;step(e,input);
  assert.equal(f.jumpCount,2);assert.equal(e.exportState().memory[0].groundJumpAtMs,undefined);punch(e,input);assert.equal(f.action,'airPunch');
  assert.equal(e.events.filter(event=>event.kind==='jump'&&event.player===0).length,2);
 });
 test('hit launch clears the window before a follow-up attack / '+rate,()=>{
  const e=arena(rate),input=new InputBuffer(),f=e.fighters[0];jump(e,input);
  e.projectiles.push({id:9000,kind:'bullet',owner:1,x:f.x,y:f.y-20,vx:0,vy:0,gravity:0,ageMs:0,lifeMs:500,damage:5,power:3,angle:45});
  step(e,input);assert.equal(f.state,'thrown');assert.ok(f.damage>0);assert.equal(e.exportState().memory[0].groundJumpAtMs,undefined);
  f.hitstopMs=f.stunMs=0;punch(e,input);assert.equal(f.action,'airPunch');
 });
 test('blocked jump intent is not recorded as an actual jump / '+rate,()=>{
  const e=arena(rate),input=new InputBuffer();e.fighters[0].stunMs=100;jump(e,input);assert.equal(e.fighters[0].grounded,true);assert.equal(e.exportState().memory[0].groundJumpAtMs,undefined);
 });
 test('ground-jump memory survives JSON replay and produces the same uppercut / '+rate,()=>{
  const e=arena(rate),input=new InputBuffer();jump(e,input);const copy=restored(e);close(copy.exportState().memory[0].groundJumpAtMs!,e.timeMs);
  input.feed(keys.punch,true,e.timeMs);const controls=input.sample(e.timeMs,'modern');e.step(controls);copy.step(controls);
  assert.equal(copy.fighters[0].action,'uppercut');assert.equal(copy.stateHash(),e.stateHash());
  for(let i=0;i<20;i++){e.step([idleInput(),idleInput()]);copy.step([idleInput(),idleInput()]);assert.equal(copy.stateHash(),e.stateHash());}
 });
 test('respawn and landing clear ground-jump memory / '+rate,()=>{
  const e=arena(rate),input=new InputBuffer(),f=e.fighters[0];jump(e,input);f.x=e.bounds.right+50;step(e,input);
  assert.equal(f.deaths,1);assert.equal(e.exportState().memory[0].groundJumpAtMs,undefined);
  const land=arena(rate),held=new InputBuffer();jump(land,held);held.feed(keys.up,false,land.timeMs);
  for(let i=0;i<100&&!land.fighters[0].grounded;i++)step(land,held);assert.equal(land.fighters[0].grounded,true);assert.equal(land.exportState().memory[0].groundJumpAtMs,undefined);
 });
}
