import test from 'node:test';
import assert from 'node:assert/strict';
import {InputBuffer,DEFAULT_BINDINGS} from './input';
import {TouchInput,mergeControls} from './touch-input';
import {ArenaEngine} from './game/engine';
import {idleInput,STEP_MS} from './game/model';
import {DOWN_SPECIALS,SUPER_SPECIALS} from './game/combat-rules';
import type {BindingAction} from './input';

function arena(stepMs:number){
 const e=new ArenaEngine({mode:'versus',characters:['peach','peach'],stocks:5,itemFrequency:0,seed:71},stepMs);
 e.phase='playing';e.platforms=[{id:'floor',x:100,y:200,width:900,height:20,oneWay:true,dx:0,dy:0}];
 (e as any).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:400+i*200,y:200,vx:0,vy:0,grounded:true,platformId:'floor',state:'idle',action:'none',spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0}));
 return e;
}
for(const rate of [STEP_MS,25]){
 test('modern up-punch reaches uppercut and vertical item throws '+rate,()=>{
  for(const held of [null,'grenade','mine'] as const){
   const e=arena(rate),f=e.fighters[0],input=new InputBuffer(),b=DEFAULT_BINDINGS[0];
   const item=held?e.spawnItem(held,f.x,f.y):undefined;
   if(item){Object.assign(item,{state:'held',heldBy:0,owner:0});f.heldItem=held;}
   input.feed(b.up,true,0);input.feed(b.punch,true,1);
   e.step([mergeControls(input.sample(16,'modern')[0],idleInput()),idleInput()]);
   assert.equal(f.action,'uppercut');
   if(item){assert.equal(item.state,'flying');assert.ok(Math.abs(item.vx)<1e-6);assert.ok(item.vy<-13);assert.equal(f.heldItem,null);}
  }
 });
 test('touch upward movement plus punch retains the same uppercut intent '+rate,()=>{
  const e=arena(rate),touch=new TouchInput();touch.press(1,0,'up',0);touch.press(2,0,'punch',1);
  e.step([mergeControls(idleInput(),touch.sample(16)[0]),idleInput()]);assert.equal(e.fighters[0].action,'uppercut');
 });
}

const skills=[
 {keys:['up','special'],action:'upSpecial',direction:0},
 {keys:['down','special'],action:'downSpecial',direction:0},
 {keys:['down','left','special'],action:'superSpecial',direction:-1},
 {keys:['down','right','special'],action:'superSpecial',direction:1},
 {keys:['up','down','special'],action:'downSpecial',direction:0},
 {keys:['up','down','right','special'],action:'superSpecial',direction:1},
 {keys:['down','left','right','special'],action:'downSpecial',direction:0},
 {keys:['upSpecial'],action:'upSpecial',direction:0},
 {keys:['downSpecial'],action:'downSpecial',direction:0},
 {keys:['superSpecial'],action:'superSpecial',direction:0},
] as const;
for(const rate of [STEP_MS,25])for(const source of ['keyboard','touch'] as const){
 test(source+' modern combos and shortcuts consume readiness and respect cooldowns '+rate,()=>{
  for(const skill of skills)for(const ready of [true,false]){
   const e=arena(rate),f=e.fighters[0],keyboard=new InputBuffer(),touch=new TouchInput();
   Object.assign(f,{upSpecialReady:ready,downSpecialCooldownMs:ready?0:1000,superSpecialCooldownMs:ready?0:1000});
   const press=(action:BindingAction,i:number)=>source==='keyboard'?keyboard.feed(DEFAULT_BINDINGS[0][action],true,i):touch.press(i+1,0,action,i);
   skill.keys.forEach(press);
   const sample=(time:number)=>mergeControls(keyboard.sample(time,'modern')[0],touch.sample(time)[0]);
   const c=sample(16);e.step([c,idleInput()]);
   assert.equal(f.action,ready?skill.action:'none',source+' '+skill.keys.join('+')+' ready='+ready);
   if(ready){
    if(skill.action==='upSpecial'){assert.equal(f.upSpecialReady,false);assert.equal(e.effects.some(effect=>effect.kind==='jump'),false);assert.equal(c.jump,false);assert.ok(!c.jumpPressed);}
    if(skill.action==='downSpecial'){assert.equal(f.downSpecialCooldownMs,DOWN_SPECIALS.peach.cooldownMs);assert.equal(f.dropMs,0);}
    if(skill.action==='superSpecial'){assert.equal(f.superSpecialCooldownMs,SUPER_SPECIALS.peach.cooldownMs);assert.equal(e.superAttacks.length,1);if(skill.direction)assert.equal(e.superAttacks[0].facing,skill.direction);}
   }else if(skill.action!=='upSpecial')assert.equal(skill.action==='downSpecial'?f.downSpecialCooldownMs:f.superSpecialCooldownMs,1000-rate);
   assert.equal(sample(32).special,false);
   skill.keys.forEach((action,i)=>{if(source==='keyboard')keyboard.feed(DEFAULT_BINDINGS[0][action],false,33+i);else touch.release(i+1,33+i);});
   const released=sample(48);assert.equal(released.special,false);assert.equal(released.jump,false);assert.equal(released.down,false);
   e.step([released,idleInput()]);assert.equal(e.superAttacks.length,ready&&skill.action==='superSpecial'?1:0);
  }
 });
 test(source+' held up still selects up special after an immediate jump '+rate,()=>{
  const e=arena(rate),f=e.fighters[0],keyboard=new InputBuffer(),touch=new TouchInput();
  const sample=(time:number)=>mergeControls(keyboard.sample(time,'modern')[0],touch.sample(time)[0]);
  if(source==='keyboard')keyboard.feed(DEFAULT_BINDINGS[0].up,true,0);else touch.press(1,0,'up',0);
  e.step([sample(0),idleInput()]);assert.equal(f.grounded,false);assert.equal(f.jumpCount,1);
  if(source==='keyboard')keyboard.feed(DEFAULT_BINDINGS[0].special,true,120);else touch.press(2,0,'special',120);
  e.step([sample(120),idleInput()]);assert.equal(f.action,'upSpecial');assert.equal(f.upSpecialReady,false);assert.equal(f.jumpCount,1);
 });
}
