import {readySupers,finishCutscene,castReadySuper} from './test-fixtures';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaEngine } from './engine';
import { SUPER_SPECIALS } from './combat-rules';
import { STEP_MS, idleInput, type CharacterId, type ControlInput, type Fighter, type Platform } from './model';

// Synthetic geometry only; the parent runner owns the isolated process/filesystem.
function arena(character:CharacterId,rate=STEP_MS,others:CharacterId[]=['peach']) {
 const e=new ArenaEngine({mode:'versus',characters:[character,...others],stocks:5,seed:31,itemFrequency:0,rule:'time',timeLimitMs:0},rate);
 e.phase='playing';readySupers(e);
 e.platforms=[{id:'floor',x:0,y:200,width:1100,height:10,oneWay:true,dx:0,dy:0}];
 (e as unknown as {updatePlatforms:()=>void}).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>place(f,500+i*200));
 return e;
}
function place(f:Fighter,x:number,y=200) {
 Object.assign(f,{x,y,vx:0,vy:0,grounded:true,platformId:'floor',state:'idle',action:'none',actionMs:0,actionFrame:0,spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,combo:2});
}
function tick(e:ArenaEngine,a:Partial<ControlInput>={},b:Partial<ControlInput>={}) { e.step([{...idleInput(),...a},{...idleInput(),...b}]); }
function run(e:ArenaEngine,ms:number,a:Partial<ControlInput>={},b:Partial<ControlInput>={}) {
 for(let i=0;i<Math.ceil(ms/e.stepMs-1e-8);i++)tick(e,a,b);
}
function cast(e:ArenaEngine,facing:1|-1=1,b:Partial<ControlInput>={}) {
 castReadySuper(e,facing,b);
}
function wall(x:number):Platform {return {id:'wall',x,y:0,width:8,height:200,oneWay:false,dx:0,dy:0};}
const characters=Object.keys(SUPER_SPECIALS) as CharacterId[];

for(const rate of [25,STEP_MS])for(const facing of [-1,1] as const){
 for(const character of characters)test(character+' super base damage, no self hit and direction '+facing+' at '+rate,()=>{
  const e=arena(character,rate),[a,b]=e.fighters;
  place(b,a.x+facing*(character==='coffee'?100:80));
  cast(e,facing);
  assert.equal(a.superSpecialCooldownMs,SUPER_SPECIALS[character].cooldownMs-rate);
  assert.equal(a.downSpecialCooldownMs,0);
  run(e,character==='trash'?1150:character==='coffee'?700:250);
  assert.equal(b.damage,Math.floor(SUPER_SPECIALS[character].damage+(character==='aubergine'?SUPER_SPECIALS.aubergine.followupDamage!:0)));
  assert.equal(a.damage,0);
  assert.equal(b.combo,3);
 });
 test('beam starts forward and sweeps upward during its half-second lock '+facing+' '+rate,()=>{
  const e=arena('strawberry',rate,['peach','peach','peach']);
  place(e.fighters[1],500+200*facing,0);
  place(e.fighters[2],500,-100);
  place(e.fighters[3],500-100*facing,180);
  cast(e,facing);
  assert.equal(e.fighters[1].damage,0);assert.equal(e.fighters[2].damage,0);assert.equal(e.fighters[3].damage,0);
  const beam=e.superAttacks[0];assert.equal(beam.kind,'beam');assert.equal(beam.lifeMs,500);
  for(let t=rate;t<500-1e-7;t+=rate){
   for(const [id,x,y] of [[1,500+200*facing,0],[2,500,-100],[3,500-100*facing,180]])Object.assign(e.fighters[id],{x,y,vx:0,vy:0,hitstopMs:0,stunMs:0,state:'idle',action:'none'});
   tick(e);
  }
  assert.equal(e.fighters[1].damage,34);assert.equal(e.fighters[2].damage,34);assert.equal(e.fighters[3].damage,0);
  assert.equal(e.fighters[0].action,'none');
 });
 test('dash reaches 420 and stops at walls without crossing '+facing+' '+rate,()=>{
  const e=arena('default',rate);place(e.fighters[1],500-200*facing);cast(e,facing);run(e,300-rate);
  assert.ok(Math.abs(e.fighters[0].x-(500+420*facing))<1e-6);
  const w=arena('default',rate);w.platforms.push(wall(facing===1?560:432));place(w.fighters[1],500+130*facing);cast(w,facing);run(w,300);
  assert.equal(w.fighters[1].damage,0);
  assert.ok(facing===1?w.fighters[0].x<=546:w.fighters[0].x>=454);
 });
 test('electric swept contact bursts once per opponent '+facing+' '+rate,()=>{
  const e=arena('default',rate,['peach','peach']);place(e.fighters[1],500+45*facing);place(e.fighters[2],500+100*facing);
  cast(e,facing);assert.equal(e.fighters[1].damage,34);assert.equal(e.fighters[2].damage,34);
  assert.equal(e.fighters[1].electricMs,300);assert.equal(e.fighters[2].electricMs,300);
  place(e.fighters[1],500+45*facing);place(e.fighters[2],500+100*facing);run(e,200);
  assert.equal(e.fighters[1].damage,34);assert.equal(e.fighters[2].damage,34);
 });
 test('two colliding horizontal swords retain the initial combo multiplier '+facing+' '+rate,()=>{
  const e=arena('aubergine',rate);place(e.fighters[1],500+60*facing);e.fighters[1].combo=4;e.fighters[1].grounded=false;e.fighters[1].y=200;
  // Keep the target airborne so landing does not reset the pre-existing combo.
  e.platforms=[];cast(e,facing);run(e,100);
  assert.equal(e.fighters[1].damage,115);assert.equal(e.fighters[1].combo,5);
 });
 test('coffee rises, launches diagonally and lands on one-way ground '+facing+' '+rate,()=>{
  const e=arena('coffee',rate);place(e.fighters[1],500-300*facing);cast(e,facing);run(e,250-rate);
  assert.ok(Math.abs(e.fighters[0].y-100)<1e-6);
  const bomb=e.superAttacks.find(a=>a.kind==='coffeeBomb')!;assert.ok(bomb);assert.equal(bomb.charging,false);assert.ok(bomb.vx*facing>0&&bomb.vy>0);
  run(e,500);assert.ok(e.events.some(event=>event.kind==='explosion'));
 });
}

for(const rate of [25,STEP_MS]){
 test('void anchors for exactly one second and flames hit only once '+rate,()=>{
  const e=arena('trash',rate),[a,b]=e.fighters;place(b,580);cast(e);
  assert.ok(Math.abs((a.voidMs??0)-(1000-rate))<1e-6);
  run(e,1000-2*rate);assert.ok((a.voidMs??0)>0);assert.equal(b.damage,0);assert.equal(a.x,500);assert.equal(a.y,200);
  tick(e);assert.equal(a.voidMs,0);assert.equal(b.damage,34);
  place(b,580);run(e,400);assert.equal(b.damage,34);
 });
 test('void resists grabs, forced explosion and offstage movement '+rate,()=>{
  const e=arena('trash',rate),[a,b]=e.fighters;place(b,515);b.facing=1;cast(e,1,{punch:true});
  e.explosions.push({id:999,owner:1,x:a.x,y:a.y,size:10,ageMs:0,activeMs:900,lifeMs:1000,hitIds:[],environmental:true});
  run(e,300,{}, {punch:true});assert.equal(a.damage,0);assert.notEqual(a.state,'grabbed');
  a.x=e.bounds.right+100;a.y=e.bounds.bottom+100;tick(e);assert.equal(a.x,500);assert.equal(a.y,200);assert.equal(a.deaths,0);
  const falling=arena('trash',rate);Object.assign(falling.fighters[0],{y:falling.bounds.bottom+20,grounded:false,platformId:null});cast(falling);run(falling,1000-2*rate);
  assert.equal(falling.fighters[0].deaths,0);tick(falling);assert.equal(falling.fighters[0].deaths,1);assert.equal(falling.fighters[0].voidMs,0);
 });
 test('coffee ceiling contact still releases its bomb '+rate,()=>{
  const e=arena('coffee',rate);e.platforms.push({id:'ceiling',x:450,y:120,width:100,height:10,oneWay:false,dx:0,dy:0});cast(e);run(e,300);
  assert.ok(e.superAttacks.some(a=>a.kind==='coffeeBomb'&&!a.charging)||e.events.some(v=>v.kind==='explosion'));
  assert.ok(e.fighters[0].y>=170-1e-6);
 });
 test('solid walls block beam, flame, rocket and sword '+rate,()=>{
  for(const character of ['strawberry','trash','peach','aubergine'] as const){
   const e=arena(character,rate);e.platforms.push(wall(550));place(e.fighters[1],590);cast(e);run(e,1300);assert.equal(e.fighters[1].damage,0,character);
   if(character==='peach')assert.ok(e.events.some(v=>v.kind==='explosion'));
  }
 });
 test('rocket flies without gravity and uses swept body contact '+rate,()=>{
  const e=arena('peach',rate);place(e.fighters[1],300);cast(e);const rocket=e.superAttacks[0],y=rocket.y;run(e,100);assert.equal(rocket.y,y);assert.equal(rocket.vy,0);
  place(e.fighters[1],rocket.x+50);rocket.vx=300;tick(e);assert.equal(e.fighters[1].damage,40);assert.equal(rocket.radius,115);assert.equal(rocket.exploded,true);
 });
}

for(const character of characters)for(const protection of ['team','shield','invulnerability','star','dodge'] as const)test(character+' respects '+protection,()=>{
 const e=arena(character),[a,b]=e.fighters;place(b,character==='coffee'?600:580);
 if(protection==='team')a.team=b.team=0;
 if(protection==='invulnerability')b.invulnerableMs=4000;
 if(protection==='star')b.starMs=4000;
 if(protection==='dodge'){b.state='dodge';b.action='dodge';b.actionMs=-3000;}
 const input=protection==='shield'?{shield:true}:{};cast(e,1,input);run(e,1400,{},input);if(character==='aubergine'&&protection==='shield'){assert.ok(b.damage>0);assert.ok(e.events.some(v=>v.kind==='shield'));assert.ok(b.stunMs>0);}else assert.equal(b.damage,0);assert.equal(a.damage,0);
});

test('cooldown rejects without down special/drop, freezes on pause and ticks in hitstop',()=>{
 const e=arena('peach'),a=e.fighters[0];a.superSpecialCooldownMs=500;tick(e,{special:true,downModifier:true,superDirection:1});assert.equal(a.action,'none');assert.equal(a.dropMs,0);assert.equal(a.downSpecialCooldownMs,0);assert.equal(a.y,200);
 const before=a.superSpecialCooldownMs;e.paused=true;run(e,200);assert.equal(a.superSpecialCooldownMs,before);e.paused=false;a.hitstopMs=100;run(e,100);assert.ok((a.superSpecialCooldownMs??0)<(before??0)-90);
});
test('held special never refires after cooldown',()=>{
 const e=arena('strawberry');place(e.fighters[1],300);cast(e);run(e,15000,{special:true,superDirection:1,downModifier:true});
 assert.equal(e.fighters[0].superSpecialCooldownMs,0);assert.equal(e.events.filter(v=>v.kind==='superCast').length,1);
 tick(e);cast(e);assert.equal(e.events.filter(v=>v.kind==='superCast').length,2);
});
test('explicit zero and both horizontal keys preserve down special; up takes priority',()=>{
 for(const input of [{left:true,right:true},{right:true,superDirection:0 as const}]){
  const e=arena('strawberry');tick(e,{...input,special:true,downModifier:true});assert.equal(e.fighters[0].action,'downSpecial');assert.equal(e.fighters[0].superSpecialCooldownMs,0);
 }
 const e=arena('strawberry');tick(e,{right:true,downModifier:true,upModifier:true,special:true});assert.equal(e.fighters[0].action,'upSpecial');
});
test('buffered super preserves direction while buffered down special records zero',()=>{
 for(const direction of [0,-1,1] as const){
  const e=arena('peach'),a=e.fighters[0];a.hitstopMs=2*STEP_MS;
  tick(e,{special:true,downModifier:true,left:direction===-1,right:direction===1});
  tick(e,{right:direction!==1,left:direction===1});tick(e,{right:direction!==1,left:direction===1});
  assert.equal(a.action,direction===0?'downSpecial':'superSpecial');if(direction)assert.equal(a.facing,direction);
 }
});
test('void follows its support but never follows a wrapping platform teleport',()=>{
 const e=arena('trash'),a=e.fighters[0];cast(e);
 const floor=e.platforms[0];floor.x+=8;floor.y-=3;floor.dx=8;floor.dy=-3;tick(e);
 assert.equal(a.x,508);assert.equal(a.y,197);
 floor.x+=1000;floor.dx=1000;floor.dy=0;tick(e);
 assert.equal(a.x,508);assert.equal(a.y,197);assert.equal(a.platformId,null);
});
test('wall contact wins over an enemy just behind the wall during a wide dash',()=>{
 const e=arena('default');e.platforms.push(wall(550));place(e.fighters[1],572);cast(e);run(e,150);
 assert.equal(e.fighters[1].damage,0);assert.equal(e.fighters[0].x,536);
});
test('four players have independent cooldowns and death/reset/finish clear owned attacks',()=>{
 const e=arena('strawberry',STEP_MS,['peach','trash','aubergine']);e.fighters.forEach((f,i)=>{place(f,200+i*200);f.invulnerableMs=2000;});
 e.step(e.fighters.map(()=>({...idleInput(),special:true,downModifier:true,right:true})));
 for(const f of e.fighters)assert.equal(f.superSpecialCooldownMs,SUPER_SPECIALS[f.character].cooldownMs);
 finishCutscene(e);e.fighters[1].x=e.bounds.right+1;tick(e);assert.equal(e.fighters[1].superSpecialCooldownMs,SUPER_SPECIALS.peach.cooldownMs-STEP_MS);assert.ok(e.superAttacks.every(a=>a.owner!==1));
 e.config.mode='tutorial';e.resetTutorial();assert.equal(e.superAttacks.length,0);assert.ok(e.fighters.every(f=>f.voidMs===0&&f.superSpecialCooldownMs===0));
 const finish=arena('trash');cast(finish);finish.config.timeLimitMs=1;finish.remainingMs=STEP_MS;finish.fighters[0].score=1;tick(finish);assert.equal(finish.phase,'finished');assert.equal(finish.superAttacks.length,0);assert.equal(finish.fighters[0].voidMs,0);
});
for(const rate of [25,STEP_MS]){
 test('both void windows expire before either flame hits at '+rate,()=>{
  const e=arena('trash',rate,['trash']);place(e.fighters[1],580);
  tick(e,{downModifier:true,special:true,right:true},{downModifier:true,special:true,left:true});finishCutscene(e);tick(e);
  run(e,1000-2*rate);assert.equal(e.fighters[0].damage,0);assert.equal(e.fighters[1].damage,0);tick(e);
  assert.equal(e.fighters[0].damage,34);assert.equal(e.fighters[1].damage,34);
 });
 for(const direction of [-1,1] as const)test('back against a wall permits an outward dash '+direction+' '+rate,()=>{
  const e=arena('default',rate);place(e.fighters[1],500-200*direction);e.platforms.push(wall(direction===1?478:514));cast(e,direction);run(e,300-rate);
  assert.ok(Math.abs(e.fighters[0].x-(500+420*direction))<1e-6);
 });
 test('dash leaving a short ledge clears support before recovery at '+rate,()=>{
  const e=arena('default',rate);e.platforms[0].width=530;place(e.fighters[1],300);cast(e);run(e,300-rate);
  const a=e.fighters[0];assert.equal(a.grounded,false);assert.equal(a.platformId,null);assert.ok(a.jumpCount>=1);const y=a.y;tick(e);assert.ok(a.vy>0);tick(e);assert.ok(a.y>y);
 });
}
test('late down input cannot upgrade a snapshotted ordinary special, including hitstop buffering',()=>{
 for(const busy of [false,true]){const e=arena('peach'),a=e.fighters[0];if(busy)a.hitstopMs=2*STEP_MS;
 tick(e,{special:true,specialPressed:true,down:true,downModifier:false,right:true,superDirection:1});if(busy){tick(e);tick(e);}
 assert.equal(a.action,'special');assert.equal(a.superSpecialCooldownMs,0);assert.equal(a.downSpecialCooldownMs,0);}
});
test('match end clears the super pose and cooldown together with virtual immunity',()=>{
 const e=arena('trash');cast(e);e.config.rule='time';e.config.timeLimitMs=1;e.remainingMs=STEP_MS;e.fighters[0].score=1;tick(e);assert.equal(e.phase,'finished');assert.equal(e.fighters[0].action,'none');assert.equal(e.fighters[0].superSpecialCooldownMs,0);assert.equal(e.fighters[0].voidMs,0);
});
