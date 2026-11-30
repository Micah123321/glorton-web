import test from 'node:test';import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';import {idleInput,STEP_MS} from './model';import {hitMeta} from './skill-definitions';import type {FormRuntime} from './skill-runtime';
function fixture(rate:number){const e=new ArenaEngine({mode:'versus',characters:['trash','peach','coffee'],forms:['scrap_fortress','classic','classic'],teams:[0,1,1],stocks:5,seed:3,itemFrequency:0,rule:'time',timeLimitMs:0},rate);e.phase='playing';e.platforms=[{id:'floor',x:0,y:250,width:1100,height:10,oneWay:true,dx:0,dy:0}];(e as any).updatePlatforms=()=>{};e.fighters.forEach((f,i)=>Object.assign(f,{x:400+i*200,y:250,grounded:true,platformId:'floor',state:'idle',action:'none',spawnMs:0,invulnerableMs:0,superSpecialCooldownMs:0}));return e;}
const runtime=(e:ArenaEngine)=>(e as unknown as {formRuntime:FormRuntime}).formRuntime;
for(const rate of [25,STEP_MS]){
 for(const channel of ['down','ultimate'] as const)for(const phase of channel==='down'?['windup','stance','push']:['windup','grab','hold'])test('fortress armor '+channel+' '+phase+' '+rate,()=>{
  const e=fixture(rate),f=e.fighters[0];runtime(e).input(f,channel,1);const s=f.formState![channel]!;s.phase=phase as any;
  (e as any).hit({attacker:e.fighters[1],victim:f,damage:10,power:4,angle:-45,electricMs:300,meta:hitMeta('special'),tag:'projectile',origin:{x:f.x-100,y:f.y-20}});
  assert.equal(f.damage,10);assert.equal(f.formState![channel],s);assert.equal(f.action,channel==='down'?'downSpecial':'superSpecial');assert.equal(f.stunMs,0);assert.equal(f.hitstopMs,0);assert.equal(f.vx,0);
 });
 test('fortress pulls front enemies only, grabs farther and walls block suction '+rate,()=>{
  const e=fixture(rate),[f,front,back]=e.fighters;front.x=600;back.x=200;runtime(e).input(f,'ultimate',1);e.effects=[];for(let i=0;i<Math.ceil(250/rate);i++)e.step();assert.ok(front.x<600);assert.equal(back.x,200);while(f.formState?.ultimate?.phase!=='hold')e.step();assert.equal(f.targetId,front.id);assert.equal(front.state,'grabbed');
  const copy=fixture(rate);copy.importState(JSON.parse(JSON.stringify(e.exportState())));for(let i=0;i<60;i++){e.step();copy.step();assert.equal(copy.stateHash(),e.stateHash());}assert.ok(front.damage>0);
  const blocked=fixture(rate);blocked.platforms.push({id:'wall',x:450,y:100,width:20,height:150,oneWay:false,dx:0,dy:0});runtime(blocked).input(blocked.fighters[0],'ultimate',1);blocked.effects=[];for(let i=0;i<Math.ceil(700/rate);i++)blocked.step();assert.equal(blocked.fighters[1].x,600);assert.notEqual(blocked.fighters[1].state,'grabbed');
 });
 test('fortress recovery remains punishable '+rate,()=>{const e=fixture(rate),f=e.fighters[0];runtime(e).input(f,'down',1);f.formState!.down!.phase='recover';(e as any).hit({attacker:e.fighters[1],victim:f,damage:10,power:4,angle:45});assert.equal(f.formState?.down,undefined);assert.ok(f.stunMs>0);});
}
for(const facing of [-1,1] as const)for(const phase of ['windup','grab'] as const)test('suction respects locked facing '+facing+' '+phase,()=>{
 const e=fixture(25),[f,front,back]=e.fighters;front.x=f.x+200*facing;back.x=f.x-200*facing;runtime(e).input(f,'ultimate',facing);e.effects=[];f.formState!.ultimate!.phase=phase;
 const frontX=front.x,backX=back.x;for(let i=0;i<5;i++)e.step();assert.ok((frontX-front.x)*facing>0);assert.equal(back.x,backX);
});
