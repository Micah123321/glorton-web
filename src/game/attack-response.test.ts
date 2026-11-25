import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {InputBuffer} from '../input';
import {TouchInput,mergeControls} from '../touch-input';
import {CHARACTER,STEP_MS,idleInput,type Action,type CharacterId,type ControlInput} from './model';
function make(rate=STEP_MS,character:CharacterId='peach'){const e=new ArenaEngine({mode:'versus',characters:[character,'trash'],stocks:9,seed:11,itemFrequency:0},rate);e.phase='playing';e.fighters.forEach((f,i)=>Object.assign(f,{x:500+i*250,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',action:'none',spawnMs:0,invulnerableMs:0}));return e;}
const tick=(e:ArenaEngine,p:Partial<ControlInput>={})=>e.step([{...idleInput(),...p},idleInput()]);
for(const rate of [25,STEP_MS]){
 test('movie clip last frame releases control without extra cooldown at '+rate,()=>{
  for(const [action,frames]of [['punch',7],['runPunch',13],['special',12],['uppercut',8]] as const){const e=make(rate),f=e.fighters[0];(e as any).start(f,action);let n=0;while(f.action!=='none'&&n<100){tick(e);n++;}const expected=(frames-1)*1000/30/(action==='special'?1:1.25);assert.ok(n*rate+1e-7>=expected&&n*rate-expected<rate+1e-7);const x=f.x;tick(e,{right:true});assert.ok(f.x>x);}
 });
 test('hitstop freezes movement but authored attack animation keeps advancing at '+rate,()=>{
  const e=make(rate),f=e.fighters[0];Object.assign(f,{grounded:false,platformId:null,y:20,vx:4,vy:2});(e as any).start(f,'airPunch');f.hitstopMs=50;const x=f.x,y=f.y;for(let i=0;i<Math.round(50/rate);i++)tick(e);assert.equal(f.x,x);assert.equal(f.y,y);assert.ok(Math.abs(f.actionMs-50)<1e-7);
 });
 test('melee hit no longer extends the attackers full animation by its pause at '+rate,()=>{
  const e=make(rate);e.fighters[1].x=530;tick(e,{punch:true});while(e.fighters[0].action!=='none'&&e.timeMs<700)tick(e);assert.equal(e.fighters[1].damage,5);assert.ok(e.timeMs<=200+rate);assert.ok(e.fighters[0].hitstopMs===0);
 });
 test('late short jump survives recovery and old jump requests expire at '+rate,()=>{
  const e=make(rate);(e as any).start(e.fighters[0],'punch');while(e.timeMs<150)tick(e);tick(e,{jump:true});for(let i=0;i<Math.ceil(110/rate);i++)tick(e);assert.equal(e.events.filter(v=>v.kind==='jump').length,1);
  const old=make(rate);(old as any).start(old.fighters[0],'special');tick(old,{jump:true});for(let i=0;i<Math.ceil(600/rate);i++)tick(old);assert.equal(old.events.filter(v=>v.kind==='jump').length,0);
 });
 test('air attacks reverse and fast-fall; skills aim without changing committed movement at '+rate,()=>{
  for(const action of ['airPunch','special'] as const){const e=make(rate),f=e.fighters[0];Object.assign(f,{y:20,grounded:false,platformId:null,vx:4});(e as any).start(f,action);const x=f.x;tick(e,{left:true});assert.ok(f.x<x);assert.equal(f.facing,-1);assert.equal(f.action,action);tick(e,{down:true});assert.equal(f.vy,8);}
  for(const action of ['upSpecial','downSpecial','backThrow','dodge'] as const){const e=make(rate),f=e.fighters[0];Object.assign(f,{y:20,grounded:false,platformId:null,vx:4,facing:1});(e as any).start(f,action);tick(e,{left:true});assert.equal(f.facing,action==='upSpecial'||action==='downSpecial'?-1:1,action);}
 });
 test('last-frame special shots still fire exactly once for every fighter at '+rate,()=>{
  for(const character of Object.keys(CHARACTER) as CharacterId[]){const e=make(rate,character);tick(e,{special:true});for(let i=0;i<Math.ceil(900/rate);i++)tick(e,{special:true});assert.equal(e.events.filter(v=>v.kind==='shoot').length,1,character);assert.equal(e.fighters[0].action,'none');}
 });
 test('damage interrupts previously queued intent but a new recovery tap remains usable at '+rate,()=>{
  const e=make(rate),f=e.fighters[0];(e as any).start(f,'punch');while(e.timeMs<150)tick(e);tick(e,{punch:true});(e as any).hit({attacker:e.fighters[1],victim:f,damage:5,power:3,angle:-45});for(let i=0;i<Math.ceil(600/rate);i++)tick(e);assert.equal(e.events.filter(v=>v.kind==='punch').length,1);
 });
}
test('two real attack taps in adjacent fixed steps preserve the latest buffer expiry',()=>{
 const e=make(),b=new InputBuffer();(e as any).start(e.fighters[0],'punch');for(let i=0;i<5;i++)tick(e);
 b.feed('KeyJ',true,85);b.feed('KeyJ',false,86);e.step(b.sample(100));b.feed('KeyJ',true,105);b.feed('KeyJ',false,106);e.step(b.sample(116.67));while(e.timeMs<220)e.step(b.sample(e.timeMs+STEP_MS));assert.equal(e.events.filter(v=>v.kind==='punch').length,2);
});

for(const rate of [25,STEP_MS]){
 test('the last-frame energy shot is emitted even when its clock crosses the end during hitstop '+rate,()=>{
  const e=make(rate,'default'),f=e.fighters[0];(e as any).start(f,'special');Object.assign(f,{actionMs:250,actionFrame:8,hitstopMs:100});tick(e);assert.equal(e.events.filter(v=>v.kind==='shoot').length,1);assert.equal(e.projectiles[0]?.kind,'energy');assert.equal(f.action,'none');tick(e);assert.equal(e.events.filter(v=>v.kind==='shoot').length,1);
 });
 test('late entrants in an active melee window remain hittable during impact pause '+rate,()=>{
  const e=make(rate),f=e.fighters[0];(e as any).start(f,'punch');Object.assign(f,{actionMs:100,actionFrame:4,hitstopMs:50});e.fighters[1].x=530;tick(e);assert.equal(e.fighters[1].damage,5);tick(e);assert.equal(e.fighters[1].damage,5);
 });
 test('held jump keeps the original double-jump limit after a buffered short request '+rate,()=>{
  const e=make(rate);(e as any).start(e.fighters[0],'punch');while(e.timeMs<150)tick(e);for(let i=0;i<Math.ceil(700/rate);i++)tick(e,{jump:true});assert.equal(e.events.filter(v=>v.kind==='jump').length,2);
 });
}

test('keyboard and dedicated touch button edges survive input merging',()=>{
 const b=new InputBuffer(),touch=new TouchInput();b.feed('KeyJ',true,1);b.feed('KeyJ',false,2);touch.press(10,0,'upSpecial',3);touch.release(10,4);const merged=mergeControls(b.sample(16)[0],touch.sample(16)[0]);assert.equal(merged.punchPressed,true);assert.equal(merged.specialPressed,true);assert.equal(merged.upModifier,true);
});
