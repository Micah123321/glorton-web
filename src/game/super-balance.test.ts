import {readySupers,finishCutscene,castReadySuper} from './test-fixtures';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaEngine } from './engine';
import { SUPER_SPECIALS } from './combat-rules';
import { STEP_MS, idleInput, type CharacterId, type ControlInput, type Fighter, type Platform } from './model';

// Synthetic state only. Execute through the parent's isolated runner.
function arena(character:CharacterId,rate=STEP_MS,others:CharacterId[]=['peach']) {
 const e=new ArenaEngine({mode:'versus',characters:[character,...others],stocks:99,seed:37,itemFrequency:0,rule:'time',timeLimitMs:0},rate);
 e.phase='playing';readySupers(e);
 e.platforms=[{id:'floor',x:0,y:200,width:1100,height:10,oneWay:true,dx:0,dy:0}];
 (e as unknown as {updatePlatforms:()=>void}).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:500+i*200,y:200,vx:0,vy:0,grounded:true,platformId:'floor',state:'idle',spawnMs:0,invulnerableMs:0}));
 return e;
}
function pin(f:Fighter,x:number,y=200) {
 Object.assign(f,{x,y,vx:0,vy:0,stunMs:0,hitstopMs:0,state:'idle',action:'none',actionMs:0,actionFrame:0});
}
function tick(e:ArenaEngine,input:Partial<ControlInput>={},victim:Partial<ControlInput>={}) {
 e.step([{...idleInput(),...input},{...idleInput(),...victim}]);
}
function cast(e:ArenaEngine,direction:1|-1=1) {
 castReadySuper(e,direction);
}
function wall(oneWay=false):Platform {
 return {id:'barrier',x:550,y:0,width:8,height:200,oneWay,dx:0,dy:0};
}
for(const rate of [25,STEP_MS])for(const direction of [-1,1] as const) {
 test('beam hits front, diagonal and overhead in sweep order '+rate+' '+direction,()=>{
  const e=arena('strawberry',rate,['peach','peach','peach']);
  const positions=[[500+220*direction,200],[500+200*direction,-20],[500,-100]];
  positions.forEach(([x,y],i)=>pin(e.fighters[i+1],x,y));
  cast(e,direction);
  assert.equal(e.fighters[1].damage,34);
  assert.equal(e.fighters[2].damage,0);
  assert.equal(e.fighters[3].damage,0);
  const hitTimes=[e.timeMs,0,0];
  while(e.timeMs<500+rate-1e-7){
   positions.forEach(([x,y],i)=>pin(e.fighters[i+1],x,y));
   tick(e);
   for(let i=1;i<3;i++)if(!hitTimes[i]&&e.fighters[i+1].damage)hitTimes[i]=e.timeMs;
   if(e.timeMs<500+rate-1e-7)assert.equal(e.fighters[0].action,'superSpecial');
  }
  assert.ok(hitTimes[1]>=200&&hitTimes[1]<=275,'45-degree body is swept near the midpoint: '+hitTimes[1]);
  assert.ok(hitTimes[2]>=450&&hitTimes[2]<=500,'overhead is swept near the endpoint: '+hitTimes[2]);
  assert.deepEqual(e.fighters.slice(1).map(f=>f.damage),[34,34,34]);
  assert.equal(e.events.filter(event=>event.kind==='hit').length,3);
  assert.equal(e.fighters[0].action,'none');
 });
 test('a late entrant cannot be hit by an already swept angle '+rate+' '+direction,()=>{
  const e=arena('strawberry',rate),b=e.fighters[1];
  pin(b,500-200*direction);cast(e,direction);
  while(e.timeMs<250-1e-7)tick(e);
  pin(b,500+220*direction);tick(e);
  assert.equal(b.damage,0);
  while(e.timeMs<500+rate-1e-7){pin(b,500+220*direction);tick(e);}
  assert.equal(b.damage,0);
 });
 test('beam still reaches overhead on the 500ms endpoint '+rate+' '+direction,()=>{
  const e=arena('strawberry',rate),b=e.fighters[1];
  pin(b,500-200*direction);
  cast(e,direction);
  while(e.timeMs<500-1e-7)tick(e);
  assert.equal(b.damage,0);
  assert.equal(e.fighters[0].action,'superSpecial');
  pin(b,500,-100);tick(e);
  assert.equal(e.timeMs,500+rate);
  assert.equal(b.damage,34);
  assert.equal(e.fighters[0].action,'none');
 });
 test('beam range ends at 320 and transmits only one-way geometry '+rate+' '+direction,()=>{
  for(const kind of ['range','wall','one-way'] as const){
   const e=arena('strawberry',rate),b=e.fighters[1];
   pin(b,500+(kind==='range'?350:130)*direction);
   if(kind!=='range')e.platforms.push({...wall(kind==='one-way'),x:direction===1?550:442});
   cast(e,direction);
   while(e.timeMs<500+rate-1e-7)tick(e);
   assert.equal(b.damage,kind==='one-way'?34:0,kind);
  }
 });
}

// Shared sword budgets, split frames and rollback are covered by sword-rain and rain-duration.

const aiDistance:Record<CharacterId,number>={strawberry:220,peach:300,trash:180,coffee:140,default:240,aubergine:300};
for(const character of Object.keys(aiDistance) as CharacterId[])for(const rate of [25,STEP_MS])for(const level of [1,20])for(const direction of [-1,1] as const) {
 test('CPU actually casts and respects super cooldown '+character+' '+rate+' '+level+' '+direction,()=>{
  const e=arena(character,rate),[a,b]=e.fighters;
  e.config.ai=[true,false];e.config.aiLevels=[level,1];
  a.downSpecialCooldownMs=10000;
  pin(b,500+aiDistance[character]*direction);
  tick(e);
  assert.equal(a.action,'superSpecial');
  assert.equal(a.facing,direction);
  assert.equal(a.superSpecialCooldownMs,SUPER_SPECIALS[character].cooldownMs);
  const restored=arena(character,rate);restored.importState(JSON.parse(JSON.stringify(e.exportState())));
  for(let i=0;i<Math.ceil(1600/rate);i++){
   for(const match of [e,restored]){
    pin(match.fighters[1],500+aiDistance[character]*direction);
    match.fighters[0].x=500;
    const cooldown=match.fighters[0].superSpecialCooldownMs??0;
    tick(match);
    assert.ok((match.fighters[0].superSpecialCooldownMs??0)<=cooldown,'cooldown freezes in cut-in and otherwise counts down');
    assert.notEqual(match.fighters[0].action,'downSpecial');
   }
   assert.equal(restored.stateHash(),e.stateHash());
  }
  assert.ok(e.fighters[1].damage>0,'the CPU cast must reach a real target');
 });
}

test('CPU rejects immune, friendly, occluded, unreachable and cooling super choices',()=>{
 for(const condition of ['invulnerable','star','dodge','team','wall','far','height','cooldown'] as const){
  const e=arena('peach'),[a,b]=e.fighters;
  e.config.ai=[true,false];a.downSpecialCooldownMs=10000;pin(b,750);
  if(condition==='invulnerable')b.invulnerableMs=1000;
  if(condition==='star')b.starMs=1000;
  if(condition==='dodge'){b.state='dodge';b.action='dodge';b.actionMs=-1000;}
  if(condition==='team')a.team=b.team=1;
  if(condition==='wall')e.platforms.push(wall());
  if(condition==='far')b.x=1400;
  if(condition==='height')b.y=50;
  if(condition==='cooldown')a.superSpecialCooldownMs=1000;
  tick(e);
  assert.notEqual(a.action,'superSpecial',condition);
  assert.notEqual(a.action,'downSpecial',condition);
 }
});
test('CPU can transmit beams through one-way geometry but rejects coffee bombs intercepted too early',()=>{
 const beam=arena('strawberry');beam.config.ai=[true,false];beam.fighters[0].downSpecialCooldownMs=10000;
 pin(beam.fighters[1],720);beam.platforms.push(wall(true));tick(beam);
 assert.equal(beam.fighters[0].action,'superSpecial');finishCutscene(beam);tick(beam);assert.equal(beam.fighters[1].damage,34);
 const coffee=arena('coffee');coffee.config.ai=[true,false];coffee.fighters[0].downSpecialCooldownMs=10000;
 pin(coffee.fighters[1],640);
 coffee.platforms.push({id:'ledge',x:490,y:100,width:100,height:8,oneWay:true,dx:0,dy:0});tick(coffee);
 assert.notEqual(coffee.fighters[0].action,'superSpecial');
});
for(const direction of [-1,1] as const)test('CPU avoids dash with no landing behind target '+direction,()=>{
 const e=arena('default');e.config.ai=[true,false];e.fighters[0].downSpecialCooldownMs=10000;pin(e.fighters[1],500+180*direction);e.platforms[0]={...e.platforms[0],x:direction===1?400:280,width:320};tick(e);assert.notEqual(e.fighters[0].action,'superSpecial');
});
test('CPU strawberry selects overhead sweep while eggplant selects actual forward swords',()=>{
 const e=arena('strawberry');e.config.ai=[true,false];e.fighters[0].downSpecialCooldownMs=10000;pin(e.fighters[1],500,0);tick(e);assert.equal(e.fighters[0].action,'superSpecial');
 const swords=arena('aubergine');swords.config.ai=[true,false];pin(swords.fighters[1],700);tick(swords);assert.notEqual(swords.fighters[0].action,'downSpecial');swords.fighters[0].downSpecialCooldownMs=10000;swords.fighters[0].aiCooldownMs=0;tick(swords);assert.equal(swords.fighters[0].action,'superSpecial');
});
test('CPU recovery remains ahead of an available super',()=>{
 const e=arena('coffee'),[a,b]=e.fighters;
 e.config.ai=[true,false];a.downSpecialCooldownMs=10000;
 Object.assign(a,{x:1120,y:280,grounded:false,platformId:null,jumpCount:2,vy:4});
 pin(b,1000,300);tick(e);
 assert.equal(a.action,'upSpecial');assert.equal(a.superSpecialCooldownMs,0);
});
