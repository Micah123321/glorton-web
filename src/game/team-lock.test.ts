import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {STEP_MS,idleInput,type Mode} from './model';
function fixture(mode:Mode,count:number,stepMs:number){
 const e=new ArenaEngine({mode,characters:['peach','peach','peach','peach'].slice(0,count) as 'peach'[],stocks:3,seed:9,teams:[0,1,1,1].slice(0,count),ai:[false,true,true,true].slice(0,count)},stepMs);e.phase='playing';
 e.fighters.forEach((f,i)=>Object.assign(f,{x:i===0?1000:500+i*20,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',spawnMs:0,invulnerableMs:0,downSpecialCooldownMs:10000,superSpecialCooldownMs:10000}));return e;
}
for(const mode of ['endurance','solo'] as const)for(const count of [3,4])for(const stepMs of [25,STEP_MS]){
 test(mode+' '+count+' fighters discard allied cached locks and recover orphaned grab states at '+stepMs,()=>{
  const e=fixture(mode,count,stepMs),a=e.fighters[1],b=e.fighters[2];
  Object.assign(a,{state:'grabbed',action:'none',targetId:b.id,aiTargetId:b.id,aiCooldownMs:1000});Object.assign(b,{state:'grabbed',action:'none',targetId:a.id,aiTargetId:a.id,aiCooldownMs:1000});
  e.step();for(const f of [a,b]){assert.equal(f.targetId,null);assert.equal(f.aiTargetId,0);assert.notEqual(f.state,'grabbed');}
  const before=[a.x,b.x];for(let n=0;n<Math.ceil(300/stepMs);n++)e.step();assert.ok(a.x>before[0]+5);assert.ok(b.x>before[1]+5);
 });
 test(mode+' '+count+' fighters cancel an allied back throw immediately at '+stepMs,()=>{
  const e=fixture(mode,count,stepMs),a=e.fighters[1],b=e.fighters[2];Object.assign(a,{action:'backThrow',actionMs:0,actionFrame:1,state:'attack',targetId:b.id,aiCooldownMs:1000});Object.assign(b,{state:'grabbed',aiCooldownMs:1000});e.step();assert.equal(a.targetId,null);assert.notEqual(a.action,'backThrow');assert.notEqual(b.state,'grabbed');assert.equal(b.damage,0);
 });
}
test('endurance side remains authoritative after a stale fighter loses its team field',()=>{
 const e=fixture('endurance',3,STEP_MS),a=e.fighters[1],b=e.fighters[2];b.team=undefined;b.x=a.x+5;a.aiTargetId=b.id;a.aiCooldownMs=1000;assert.equal(e.selectTarget(a)?.id,0);
});
for(const mode of ['endurance','solo'] as const)for(const stepMs of [25,STEP_MS])test(mode+' allied CPUs descend a solid ledge instead of stopping underneath each other at '+stepMs,()=>{
 const e=new ArenaEngine({mode,stage:'mogadishu',characters:['peach','coffee','coffee'],stocks:99,seed:1,itemFrequency:0,teams:[0,1,1],ai:[false,true,true]},stepMs);e.phase='playing';
 e.fighters.forEach((f,i)=>Object.assign(f,{x:i===0?164:140,y:i===0?180.55:98,vx:0,vy:0,grounded:true,platformId:i===0?'fixed5':'fixed4',state:'idle',spawnMs:0,invulnerableMs:0}));
 const moved=new Set<number>();for(let n=0;n<Math.ceil(1500/stepMs);n++){e.step();for(const f of e.fighters.slice(1)){assert.equal(f.aiTargetId,0);assert.equal(f.targetId,null);if(f.y>130&&Math.abs(f.x-140)>25)moved.add(f.id);}}assert.equal(moved.size,2);
});
test('a legitimate enemy back throw still holds and releases its victim',()=>{
 const e=fixture('solo',3,STEP_MS),a=e.fighters[1],b=e.fighters[0];Object.assign(a,{action:'backThrow',actionMs:0,actionFrame:1,state:'attack',targetId:b.id,aiCooldownMs:1000});Object.assign(b,{state:'grabbed',x:a.x-10});e.fighters[2].aiCooldownMs=10000;
 e.step([idleInput()]);assert.equal(b.state,'grabbed');assert.equal(a.targetId,0);for(let i=0;i<30;i++)e.step();assert.equal(a.targetId,null);assert.notEqual(b.state,'grabbed');assert.ok(b.damage>=15);
});
