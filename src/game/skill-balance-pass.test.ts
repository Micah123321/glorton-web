import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,type CharacterId,type ControlInput} from './model';
import type {FormId} from './forms';

const forms={coffee:'double_espresso',aubergine:'sword_master',default:'magnetic_core'} as const;
function arena(character:keyof typeof forms,enemy:CharacterId='peach',enemyForm:FormId='classic'){
 const e=new ArenaEngine({mode:'versus',characters:[character,enemy],forms:[forms[character],enemyForm],stocks:9,seed:71,itemFrequency:0,rule:'stock'},25);
 e.phase='playing';e.platforms=[{id:'floor',x:0,y:250,width:1400,height:30,oneWay:false,dx:0,dy:0}];
 (e as unknown as {updatePlatforms:()=>void}).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:i?900:350,y:250,vx:0,vy:0,facing:1,grounded:true,platformId:'floor',state:'idle',action:'none',spawnMs:0,invulnerableMs:0,superSpecialCooldownMs:0}));
 return e;
}
function press(e:ArenaEngine,key:'Q'|'R'|'punch',seat=0){
 const inputs=[idleInput(),idleInput()];const edge:Partial<ControlInput>=key==='punch'?{punch:true,punchPressed:true}:{special:true,specialPressed:true,downModifier:key==='Q',superPressed:key==='R',superDirection:0};
 Object.assign(inputs[seat],edge);e.step(inputs);
}
function until(e:ArenaEngine,predicate:()=>boolean,label:string,maxFrames=400){
 for(let i=0;i<maxFrames&&!predicate();i++)e.step();assert.ok(predicate(),label);
}
function at(e:ArenaEngine,time:number){until(e,()=>e.timeMs>=time,'simulation clock reaches '+time);}
function bullet(e:ArenaEngine,id:number,power=3,angle=90){
 const f=e.fighters[0];e.projectiles.push({id,owner:1,kind:'bullet',x:f.x+65,y:f.y-20,vx:-100,vy:0,ageMs:0,lifeMs:300,damage:5,power,angle});
}
function coffeeQ(e:ArenaEngine){
 const f=e.fighters[0];press(e,'Q');until(e,()=>f.formState?.down?.windowEndMs!==undefined,'return window opens');
 const end=f.formState!.down!.windowEndMs!;assert.equal(end-e.timeMs,3200);
 const anchor=e.formEntities.find(d=>d.id===f.formState!.down!.anchorId)!;assert.ok(anchor);assert.notEqual(f.x,anchor.x);
 until(e,()=>f.formState?.down?.phase==='ready','return is available');return {anchor,end};
}
function coffeeR(e:ArenaEngine){
 const f=e.fighters[0];press(e,'R');until(e,()=>f.formState?.ultimate?.phase==='ready','first R finishes');
 const s=f.formState!.ultimate!;assert.equal(s.remainingUses,2);assert.ok(s.windowEndMs);return {s,end:s.windowEndMs};
}

for(const stage of [0,1])test('coffee R protects the dash but not the wait between stages, stage '+stage,()=>{
 const e=arena('coffee'),f=e.fighters[0],{s,end}=coffeeR(e);
 if(stage===1){press(e,'R');assert.equal(s.phase,'dash');}
 bullet(e,7100,8);e.step();assert.equal(f.damage,5);assert.equal(f.stunMs>0,stage===0);assert.equal(f.formState?.ultimate?.windowEndMs,end);
 assert.equal(f.formState?.ultimate?.stage,stage);assert.equal(f.formState?.ultimate?.remainingUses,2-stage);
 press(e,'R');assert.equal(f.formState?.ultimate?.stage,stage,'a busy fighter must not start another dash');
 until(e,()=>s.phase==='ready'&&!f.hitstopMs&&!f.stunMs&&f.state!=='down','next input window opens');
 press(e,'R');assert.equal(f.formState?.ultimate?.castId,s.castId);if(!stage)assert.equal(s.windowEndMs,end);
 assert.equal(f.formState?.ultimate?.stage,stage+1);assert.equal(f.formState?.ultimate?.remainingUses,1-stage);
});
test('coffee hit before R deadline does not reopen an expired chain',()=>{
 const e=arena('coffee'),f=e.fighters[0],{end}=coffeeR(e);at(e,end-75);bullet(e,7101,8);e.step();assert.equal(f.damage,5);
 at(e,end);assert.ok(f.hitstopMs>0||f.stunMs>0);press(e,'R');at(e,end+1200);press(e,'R');
 assert.equal(f.formState?.ultimate,undefined);assert.ok(f.superSpecialCooldownMs!>0);
});
test('coffee stock loss clears a continuation even after it survived a hit',()=>{
 const e=arena('coffee'),f=e.fighters[0],{end}=coffeeR(e);bullet(e,7102);e.step();assert.equal(f.formState?.ultimate?.windowEndMs,end);
 e.config.rule='stock';const stocks=f.stocks;f.x=-2000;e.step();assert.equal(f.stocks,stocks-1);assert.equal(f.formState?.ultimate,undefined);
});
test('coffee Q expires on the original 3200ms deadline without leaving a usable anchor',()=>{
 const e=arena('coffee'),f=e.fighters[0],{anchor,end}=coffeeQ(e);at(e,end-25);assert.ok(e.formEntities.includes(anchor));
 press(e,'Q');at(e,end+150);assert.notEqual(f.x,anchor.x);assert.ok(!e.formEntities.includes(anchor));assert.equal(f.formState?.down,undefined);
});
for(const control of ['root','stun','grab','down','root-wall'] as const)test('coffee late second Q while under '+control,()=>{
 const e=arena('coffee','default','magnetic_core'),[f,b]=e.fighters,{anchor,end}=coffeeQ(e);at(e,end-1200);
 if(control==='root'||control==='root-wall'){
  b.x=f.x+120;b.facing=-1;press(e,'Q',1);until(e,()=>!!f.formState?.root,'opposing Q roots coffee');
  until(e,()=>!f.hitstopMs,'root impact hitstop ends');assert.equal(f.formState?.root?.kind,'magnetic');
 }else if(control==='grab'){
  b.x=f.x+12;b.facing=1;press(e,'punch',1);until(e,()=>f.state==='grabbed','opposing punch establishes a back throw');assert.equal(b.targetId,f.id);
 }else{
  bullet(e,7200,8,control==='down'?0:90);e.step();assert.equal(f.damage,5);
  if(control==='down')until(e,()=>f.state==='down','victim lands knocked down');
  else{until(e,()=>!f.hitstopMs,'bullet hitstop ends');assert.ok(f.stunMs>150);}
 }
 if(control==='root-wall')e.platforms.push({id:'wall',x:anchor.x+60,y:100,width:15,height:150,oneWay:false,dx:0,dy:0});
 press(e,'Q');until(e,()=>!e.formEntities.includes(anchor),'return consumes the afterimage',7);
 if(control==='root-wall')assert.ok(f.x>anchor.x+75,'wall still separates fighter and anchor');
 else{assert.equal(f.x,anchor.x);assert.equal(f.y,anchor.y);assert.ok(!f.formState?.root);assert.notEqual(f.state,'grabbed');assert.notEqual(f.state,'down');}
 if(control==='grab'){assert.equal(b.targetId,null);at(e,e.timeMs+300);assert.equal(f.x,anchor.x);assert.equal(f.damage,0);}
});

for(const key of ['Q','R'] as const)test(key+' guard cuts simultaneous and consecutive bullets without spending a sword',()=>{
 const e=arena('aubergine'),f=e.fighters[0],channel=key==='Q'?'down':'ultimate',count=key==='Q'?2:6;press(e,key);
 until(e,()=>f.formState?.[channel]?.phase==='ready','swords ready');const guard=e.formEntities.find(d=>d.kind==='guardSword')!;
 assert.equal(guard.count,count);const cast=f.formState![channel]!;
 for(const ids of [[8000,8001,8002],[8003]]){for(const id of ids)bullet(e,id);e.step();assert.equal(e.projectiles.length,0);assert.equal(f.damage,0);assert.equal(guard.count,count);assert.equal(cast.remainingUses,count);}
 for(let remaining=count-1;remaining>=0;remaining--){
  press(e,'punch');assert.equal(f.action,'punch');assert.equal(guard.count,remaining);assert.equal(cast.remainingUses,remaining);
  if(remaining)until(e,()=>f.action==='none','punch recovery ends');
 }
 assert.equal(f.formState?.[channel],undefined);bullet(e,8004);e.step();assert.equal(f.damage,5,'an empty guard no longer intercepts');
});
test('six-sword R window lasts 6000ms and stays usable after the former deadline',()=>{
 const e=arena('aubergine'),f=e.fighters[0];press(e,'R');until(e,()=>!!f.formState?.ultimate?.windowEndMs,'guard deployed');
 const end=f.formState!.ultimate!.windowEndMs!;assert.equal(end-e.timeMs,6000);at(e,end-1000);press(e,'punch');assert.equal(f.formState?.ultimate?.remainingUses,5);
 at(e,end);assert.equal(f.formState?.ultimate,undefined);assert.ok(!e.formEntities.some(d=>d.kind==='guardSword'));bullet(e,8005);e.step();assert.equal(f.damage,5);
});

for(const [dx,height,expected] of [[250,80,true],[251,0,false],[100,81,false],[100,-80,true],[100,-81,false],[-20,0,false]] as const)test('magnetic Q contact at '+dx+' by '+height,()=>{
 const e=arena('default'),[f,b]=e.fighters;press(e,'Q');at(e,175);
 // Test in open air so the floor does not block line of sight at the lower edge.
 Object.assign(f,{y:125,grounded:false,platformId:null,vy:0});
 Object.assign(b,{x:f.x+dx,y:f.y-height,grounded:false,platformId:null,vy:0});e.step();
 assert.equal(b.damage,expected?6:0);assert.equal(!!b.formState?.root,expected);
 if(expected){const end=b.formState!.root!.untilMs;assert.equal(end-e.timeMs,1400);at(e,end-25);assert.ok(b.formState?.root);at(e,end);assert.equal(b.formState?.root,undefined);}
});
for(const [height,expected] of [[70,12],[71,0]] as const)test('magnetic R retains its original sweep half-height at '+height,()=>{
 const e=arena('default'),[f,b]=e.fighters;press(e,'R');until(e,()=>f.formState?.ultimate?.phase==='dash','charge starts');
 Object.assign(b,{x:f.x+25,y:f.y-height,vy:0,grounded:false,platformId:null});e.step();assert.equal(b.damage,expected);
});
