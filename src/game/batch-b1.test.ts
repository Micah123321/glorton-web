import test from 'node:test';
import assert from 'node:assert/strict';
import {batchAI,batchBusyAI} from './batch-b-ai';
import {beaconPulse} from './batch-b1';
import {B1_TUNING as T} from './batch-b1-tuning';
import {ArenaEngine} from './engine';
import {idleInput,type CharacterId,type ControlInput,type Projectile} from './model';
import type {FormId} from './forms';
import type {FormHost,FormRuntime} from './skill-runtime';
import {hitMeta,type SkillChannel,type FormEntity} from './skill-definitions';

const q=():ControlInput=>({...idleInput(),special:true,specialPressed:true,downModifier:true,superDirection:0});
const r=(held=true):ControlInput=>({...idleInput(),special:true,specialPressed:true,superPressed:true,superHeld:held});
function arena(ch:CharacterId,form:FormId,duos=false,stepMs=25){
 const e=new ArenaEngine({mode:'versus',characters:duos?[ch,'coffee','peach','trash']:[ch,'coffee'],teams:duos?[0,1,0,1]:undefined,forms:[form,'classic'],stocks:5,seed:13,itemFrequency:0},stepMs);
 e.phase='playing';e.platforms=[{id:'floor',x:-500,y:250,width:2200,height:30,oneWay:false,dx:0,dy:0}];
 (e as unknown as {updatePlatforms():void}).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:400+i*400,y:250,vx:0,vy:0,facing:i?-1:1,grounded:true,platformId:'floor',action:'none',state:'idle',spawnMs:0,invulnerableMs:0,superSpecialCooldownMs:0}));
 const [f,v]=e.fighters,rt=(e as unknown as {formRuntime:FormRuntime}).formRuntime,h=(rt as unknown as {h:FormHost}).h;
 function tick(n=1){while(n--){e.timeMs+=e.stepMs;rt.tick();}}
 function cast(channel:SkillChannel){assert.equal(rt.input(f,channel,0),true);e.effects=[];const s=f.formState![channel]!;assert.ok(s);tick(Math.ceil(s.durationMs/e.stepMs));return s;}
 function clearStops(){for(const fighter of e.fighters)fighter.hitstopMs=fighter.stunMs=0;}
 function rocket(){const s=cast('ultimate');assert.equal(s.phase,'stance');rt.batchControl(f,idleInput(),false,false);return {s,rocket:e.formEntities.find(x=>x.kind==='rideRocket')!};}
 function place(){const s=cast('down'),beacon=e.formEntities.find(x=>x.kind==='beacon')!;assert.equal(beacon.phase,'flying');rt.input(f,'down',0);assert.equal(beacon.phase,'ready');return {s,beacon};}
 function frames(n:number,input:ControlInput=idleInput()){while(n--)e.step([input,idleInput()]);}
 return {e,f,v,rt,h,tick,cast,clearStops,rocket,place,frames};
}

test('B1 ronin stance and 300 thrust retain one hit and recovery',()=>{
 const {f,v,rt,tick}=arena('aubergine','shadow_ronin');v.x=f.x+170;rt.input(f,'down',0);tick();assert.equal(f.formState?.down?.phase,'windup');tick();
 assert.equal(f.formState?.down?.durationMs,900);rt.input(f,'down',0);assert.equal(v.damage,12);assert.equal(f.x,700);assert.equal(f.formState?.down?.durationMs,200);
});
for(const rate of [1000/60,25])for(const facing of [-1,1] as const){
 test('B1 extended iai stance still counters after old expiry / '+rate+'/'+facing,()=>{
  const {f,v,h,cast,tick}=arena('aubergine','shadow_ronin',false,rate);f.facing=facing;
  const s=cast('down');tick(Math.ceil(600/rate));assert.equal(s.phase,'stance');
  v.x=f.x+65*facing;v.facing=facing===1?-1:1;
  h.hit({attacker:v,victim:f,tag:'melee',meta:hitMeta('special'),damage:8,power:3,angle:45,origin:{x:v.x,y:v.y-20}});
  assert.equal(f.damage,0);assert.equal(v.damage,22);assert.equal(s.phase,'recover');
 });
 for(const wall of [false,true])test('B1 extended iai reaches new range and respects walls / '+rate+'/'+facing+'/'+wall,()=>{
  const {e,f,v,rt,cast,tick}=arena('aubergine','shadow_ronin',false,rate);f.x=600;f.facing=facing;v.x=f.x+280*facing;
  if(wall)e.platforms.push({id:'wall',x:facing===1?800:380,y:100,width:20,height:150,oneWay:false,dx:0,dy:0});
  const s=cast('down');rt.input(f,'down',0);
  assert.equal(v.damage,wall?0:12);assert.equal(f.x,wall?(facing===1?786:414):600+300*facing);
  assert.equal(s.phase,'recover');tick(4);assert.equal(v.damage,wall?0:12);
 });
 test('B1 extended iai automatically thrusts at 900ms / '+rate+'/'+facing,()=>{
  const {f,v,cast,tick}=arena('aubergine','shadow_ronin',false,rate);f.x=600;f.facing=facing;v.x=f.x+280*facing;
  const s=cast('down');tick(Math.ceil(900/rate)-1);assert.equal(s.phase,'stance');
  tick();assert.equal(s.phase,'recover');assert.equal(v.damage,12);assert.equal(f.x,600+300*facing);
 });
}
for(const tag of ['melee','projectile','beam','area','grab'] as const)test('B1 parry filters '+tag,()=>{
 const {f,v,h,e,cast}=arena('aubergine','shadow_ronin');v.x=f.x+65;cast('down');h.hit({attacker:v,victim:f,tag,meta:hitMeta('special'),damage:8,power:3,angle:-45,origin:{x:v.x,y:v.y-20}});
 const blocked=tag==='melee'||tag==='projectile';assert.equal(f.damage,blocked?0:8);if(tag==='melee'){assert.ok(f.x>v.x);assert.equal(v.damage,22);}
 if(tag==='projectile')assert.equal(e.formEntities.find(e=>e.kind==='waveSlash')?.range,300);
});
test('B1 counter uses the full 300 width',()=>{
 const {e,f,v,h,cast}=arena('aubergine','shadow_ronin',true);v.x=460;const other=e.fighters[3];other.x=v.x-255;cast('down');
 h.hit({attacker:v,victim:f,tag:'melee',meta:hitMeta('special'),damage:8,power:3,angle:-45,origin:{x:v.x,y:v.y-20}});
 assert.equal(other.damage,22);
});
for(const rate of [1000/60,25])for(const wall of [false,true])test('B1 reflected iai wave reaches beyond old range / '+rate+'/'+wall,()=>{
 const {e,f,v,h,cast,tick}=arena('aubergine','shadow_ronin',false,rate);v.x=f.x+280;
 if(wall)e.platforms.push({id:'wall',x:f.x+240,y:100,width:20,height:150,oneWay:false,dx:0,dy:0});
 cast('down');h.hit({attacker:v,victim:f,tag:'projectile',meta:hitMeta('special'),damage:8,power:3,angle:-45,origin:{x:v.x,y:v.y-20}});
 tick(Math.ceil(600/rate));assert.equal(f.damage,0);assert.equal(v.damage,wall?0:14);
});
for(const mode of ['miss','shield','hit'] as const)test('B1 moon chain opens each independent sweep after '+mode,()=>{
 const {f,v,e,rt,cast,clearStops}=arena('aubergine','shadow_ronin');v.x=f.x+(mode==='miss'?230:90);if(mode==='shield')v.state='shield';
 const s=cast('ultimate');assert.equal(s.phase,'ready');assert.equal(s.windowEndMs,e.timeMs+1800);assert.equal(s.remainingUses,2);assert.equal(f.x,600);
 assert.equal(v.damage,mode==='hit'?12:0);
 for(let i=0;i<2;i++){clearStops();Object.assign(v,{state:'idle',x:f.x-100});f.facing=-1;rt.input(f,'ultimate',-1);assert.equal(f.x,400-i*200);}
 assert.equal(s.phase,'recover');assert.equal(s.remainingUses,0);assert.equal(v.damage,(mode==='hit'?12:0)+36);
});
for(const wall of [false,true])test('B1 all three moon sweeps stop at terrain '+wall,()=>{
 const {e,f,v,cast,rt}=arena('aubergine','shadow_ronin');v.x=1300;v.y=100;
 if(wall)e.platforms.push({id:'wall',x:505,y:120,width:20,height:130,oneWay:false,dx:0,dy:0});
 const s=cast('ultimate');assert.equal(f.x,wall?491:600);assert.equal(s.remainingUses,2);
 rt.input(f,'ultimate',0);assert.equal(f.x,wall?491:800);rt.input(f,'ultimate',0);assert.equal(f.x,wall?491:1000);assert.equal(v.damage,0);
});
test('B1 sweep hits enemies along its segment, skips allies and keeps final visual tag',()=>{
 const {e,f,v,cast,rt,clearStops,tick,h}=arena('aubergine','shadow_ronin',true);v.x=480;const ally=e.fighters[2],other=e.fighters[3];ally.x=510;other.x=550;
 const s=cast('ultimate');assert.equal(v.damage,12);assert.equal(other.damage,12);assert.equal(ally.damage,0);
 clearStops();v.x=520;other.x=450;f.facing=-1;assert.equal(batchAI(h,f,v,false)?.superDirection,-1);rt.input(f,'ultimate',-1);assert.equal(f.x,400);
 clearStops();v.x=480;other.x=550;f.facing=1;rt.input(f,'ultimate',1);assert.equal(f.x,600);const damage=v.damage;
 tick(8);assert.equal(v.damage,damage);assert.ok(e.effects.filter(x=>x.effectTag==='moonSlash2').length>=3);assert.equal(s.remainingUses,0);
});
test('B1 moon chain expires at 1800ms even after an empty opener',()=>{
 const {e,f,cast,tick,rt}=arena('aubergine','shadow_ronin');const s=cast('ultimate');e.timeMs=s.windowEndMs!-25;tick();assert.equal(f.formState?.ultimate,undefined);
 const x=f.x;rt.input(f,'ultimate',0);assert.equal(f.x,x);
});
for(const rate of [1000/60,25])test('B1 each moon slash renews its own full continuation window / '+rate,()=>{
 const {e,f,v,cast,tick,rt}=arena('aubergine','shadow_ronin',false,rate);v.x=1100;v.y=0;
 const s=cast('ultimate'),firstDeadline=s.windowEndMs!;
 e.timeMs=firstDeadline-rate;rt.input(f,'ultimate',0);
 const secondDeadline=s.windowEndMs!;assert.equal(secondDeadline,e.timeMs+1800);assert.ok(secondDeadline>firstDeadline);
 e.timeMs=firstDeadline;tick();assert.equal(f.formState?.ultimate,s);assert.equal(s.remainingUses,1);
 e.timeMs=secondDeadline-rate;rt.input(f,'ultimate',0);
 assert.equal(s.remainingUses,0);assert.equal(s.phase,'recover');assert.equal(s.windowEndMs,e.timeMs+1800);
 tick(Math.ceil(T.shadow.endMs/rate));assert.equal(f.formState?.ultimate,undefined);
});
for(const rate of [1000/60,25])for(const dir of [-1,1] as const)test('B1 second moon slash hits the naturally knocked-back target / '+rate+'/'+dir,()=>{
 const {e,f,v,cast,frames,rt,h}=arena('aubergine','shadow_ronin',false,rate);f.x=600;f.facing=dir;v.x=f.x+100*dir;
 const s=cast('ultimate');assert.equal(v.damage,12);
 frames(Math.ceil(100/rate));const command=batchAI(h,f,v,false);
 assert.equal(command?.superPressed,true);assert.equal(command?.superDirection,-dir);
 f.facing=dir===1?-1:1;rt.input(f,'ultimate',f.facing);
 assert.equal(s.remainingUses,1);assert.equal(v.damage,22);assert.equal(v.state,'thrown');assert.ok(v.vx*dir<0);
 assert.equal(s.windowEndMs,e.timeMs+1800);
});
for(const rate of [1000/60,25])test('B1 third slash is rejected at the renewed deadline / '+rate,()=>{
 const {e,f,v,cast,rt,tick}=arena('aubergine','shadow_ronin',false,rate);v.y=0;
 const s=cast('ultimate');e.timeMs=s.windowEndMs!-rate;rt.input(f,'ultimate',0);
 e.timeMs=s.windowEndMs!-rate;const x=f.x;tick();rt.input(f,'ultimate',0);
 assert.equal(f.formState?.ultimate,undefined);assert.equal(f.x,x);
});
for(const rate of [1000/60,25])for(const dir of [-1,1] as const)for(const stage of [0,1])
 for(const point of [{dx:100,dy:0,hit:true},{dx:210,dy:-30,hit:true},{dx:100,dy:30,hit:true},{dx:215,dy:0,hit:false},{dx:100,dy:41,hit:false}])
 test('B1 early moon slash sweeps body and knocks back / '+[rate,dir,stage,point.dx,point.dy].join('/'),()=>{
  const {e,f,v,rt,cast,frames,h}=arena('aubergine','shadow_ronin',false,rate);e.platforms=[];
  v.x=1100;v.y=0;
  if(stage)cast('ultimate');
  f.x=600;f.y=250;f.facing=dir;f.grounded=false;
  Object.assign(v,{x:f.x+point.dx*dir,y:f.y+point.dy,vx:0,vy:0,grounded:false,state:'idle',stunMs:0,hitstopMs:0,combo:2});
  if(stage&&point.hit)assert.equal(batchAI(h,f,v,false)?.superDirection,dir);
  if(stage)rt.input(f,'ultimate',dir);else cast('ultimate');
  assert.equal(v.damage,point.hit?(stage?10:12):0);
  if(point.hit){
   assert.equal(v.state,'thrown');assert.ok(v.vx*dir>0);assert.ok(v.vy<0);assert.ok(v.stunMs>0);
   const x=v.x,y=v.y,damage=v.damage;frames(8);
   assert.ok((v.x-x)*dir>0);assert.ok(v.y<y);assert.equal(v.damage,damage,'one hit per target per slash');
  }else assert.equal(v.state,'idle');
 });
test('B1 engine routes the direction of each moon press',()=>{
 const {e,f,v,frames}=arena('aubergine','shadow_ronin');v.x=1200;e.step([r(false),idleInput()]);frames(60);assert.equal(f.x,600);
 e.step([{...r(false),left:true,superDirection:-1},idleInput()]);assert.equal(f.x,400);
 frames(1);e.step([{...r(false),right:true,superDirection:1},idleInput()]);assert.equal(f.x,600);
});
test('B1 recoil is multiframe, emits trails and spends one airborne lift',()=>{
 const {f,v,e,rt,cast,tick,clearStops}=arena('peach','rocket_rider');v.x=445;const s=cast('down');assert.equal(s.phase,'push');assert.deepEqual([f.x,f.y],[400,250]);assert.equal(v.damage,16);
 clearStops();tick();assert.ok(f.x<400&&f.x>290&&f.y<250&&f.y>175);tick(7);assert.deepEqual([f.x,f.y],[290,175]);assert.equal(f.formState?.rocketLiftSpent,true);
 assert.ok(e.effects.filter(x=>x.effectTag==='rocketRecoilTrail').length>=8);const up=f.upSpecialReady;tick(8);f.downSpecialCooldownMs=0;v.x=1200;rt.input(f,'down',0);tick(4);tick(8);
 assert.deepEqual([f.x,f.y],[180,175]);assert.equal(f.upSpecialReady,up);
});
test('B1 recoil advances through the actual engine over multiple frames',()=>{
 const {e,f,v,frames}=arena('peach','rocket_rider');v.x=1200;e.step([q(),idleInput()]);frames(4);const x=f.x;assert.ok(x<=400&&x>290);frames(2);assert.ok(f.x<x);frames(12);assert.ok(f.x<=290+1e-6);
});
for(const viaJump of [false,true])test('B1 rocket dismount preserves ballistic coast: jump='+viaJump,()=>{
 const {f,rt,rocket,tick}=arena('peach','rocket_rider');const {s,rocket:e}=rocket();rt.batchControl(f,idleInput(),viaJump,!viaJump);assert.equal(s.phase,'recover');assert.equal(e.phase,'flying');assert.equal(e.lifeMs-e.ageMs,700);
 const oldVy=e.vy;tick();assert.ok(e.vy>oldVy);assert.notEqual(e.x,f.x);
});
test('B1 rocket aim holds, adjusts W/S and release launches the selected angle once',()=>{
 const {f,rt,cast,e}=arena('peach','rocket_rider');const s=cast('ultimate');assert.equal(s.aimAngle,T.rocket.defaultAngle);const x=f.x;
 for(let i=0;i<8;i++)rt.batchControl(f,{...idleInput(),superHeld:true,aimUp:true},false,false);
 assert.equal(s.phase,'stance');assert.equal(f.x,x);const angle=s.aimAngle!;assert.ok(angle>T.rocket.defaultAngle);
 rt.batchControl(f,{...idleInput(),superHeld:false,aimDown:true},false,false);const rocket=e.formEntities.find(e=>e.kind==='rideRocket')!;
 assert.equal(s.phase,'hold');assert.equal(s.aimAngle,angle);assert.ok(Math.abs(rocket.vy/Math.abs(rocket.vx)+Math.tan(angle*Math.PI/180))<1e-9);
 rt.batchControl(f,{...idleInput(),superHeld:false},false,false);assert.equal(e.formEntities.filter(e=>e.kind==='rideRocket').length,1);
});
test('B1 rocket flight integrates stage gravity and ignores airborne steering',()=>{
 const {f,rt,rocket,tick,h}=arena('peach','rocket_rider');const {rocket:e}=rocket(),{x,y,vx,vy}=e;const dt=.025,g=h.gravity*1600;
 rt.batchControl(f,{...idleInput(),left:true,aimUp:true,aimDown:true},false,false);tick();
 assert.ok(Math.abs(e.x-x-vx*dt)<1e-8);assert.ok(Math.abs(e.y-y-vy*dt-g*dt*dt/2)<1e-8);assert.equal(e.vy,vy+g*dt);assert.equal(f.x,e.x);assert.equal(f.y,e.y+20);
});
for(const stepMs of [25,1000/60])test('B1 one-frame R tap launches through real engine at '+stepMs,()=>{
 const {e,f,frames}=arena('peach','rocket_rider',false,stepMs);e.fighters[1].x=1300;e.step([r(false),idleInput()]);frames(Math.ceil(1000/stepMs));
 assert.ok(f.x>400);assert.equal(f.formState?.ultimate?.aimAngle,T.rocket.defaultAngle);assert.ok(e.formEntities.some(e=>e.kind==='rideRocket'));
});
test('B1 release during cut-in stays latched even if R is held again afterward',()=>{
 const {e,f,frames}=arena('peach','rocket_rider');e.fighters[1].x=1300;e.step([r(),idleInput()]);assert.ok(e.effects.some(x=>x.kind==='superCast'));
 e.step([idleInput(),idleInput()]);frames(45,{...idleInput(),superHeld:true});assert.equal(f.formState?.ultimate?.phase,'hold');
});
test('B1 rider retains protection and explodes at swept wall contact',()=>{
 const {e,f,v,h,rocket,tick}=arena('peach','rocket_rider');const {s}=rocket();h.hit({attacker:v,victim:f,tag:'melee',damage:4,power:3,angle:-45,meta:hitMeta('basic')});
 assert.equal(f.damage,4);assert.equal(s.phase,'hold');assert.equal(f.stunMs,0);assert.equal(f.hitstopMs,0);
 e.platforms.push({id:'wall',x:500,y:-100,width:30,height:350,oneWay:false,dx:0,dy:0});v.x=465;v.y=180;tick(12);assert.equal(s.phase,'recover');assert.equal(v.damage,34);assert.ok(f.x<500);assert.ok(f.vx<0&&f.vy<0);
});
for(const stepMs of [1000/60,25])for(const coast of [false,true])test('B1 rocket detonates once on enemy deployable / '+stepMs+'/'+coast,()=>{
 const {e,f,v,rt,rocket,frames}=arena('peach','rocket_rider',false,stepMs);
 const {s,rocket:ride}=rocket();e.platforms=[];v.x=800;
 if(coast)rt.batchControl(f,idleInput(),true,false);
 Object.assign(ride,{x:400,y:100,vx:620,vy:0});f.x=400;f.y=120;
 const target={...structuredClone(ride),id:900,owner:v.id,kind:'turret',x:437,y:100,vx:0,vy:0,radius:12,hp:60,phase:'ready',lifeMs:10000,hitKeys:[]} as FormEntity;
 e.formEntities.push(target);e.effects=[];
 frames(5);
 assert.equal(ride.phase,'spent','The swept rocket must hit the deployed object');
 assert.equal(s.phase,'recover');assert.equal(target.hp,60-T.rocket.damage);
 const blasts=e.effects.filter(x=>x.effectTag==='rocketBlast');assert.equal(blasts.length,1);
 assert.ok(blasts[0].x<target.x,'Detonate at first contact, not the end of the flight step');
 frames(3);assert.equal(target.hp,60-T.rocket.damage,'Only one blast damages this target');
});
for(const obstruction of ['friendly','spent','no-hp','wall','wall-tie'] as const)test('B1 rocket respects deployable ownership and terrain / '+obstruction,()=>{
 const {e,f,v,rocket,frames}=arena('peach','rocket_rider');const {rocket:ride}=rocket();
 e.platforms=[];v.x=800;Object.assign(ride,{x:400,y:100,vx:620,vy:0});f.x=400;f.y=120;
 const target={...structuredClone(ride),id:900,owner:obstruction==='friendly'?f.id:v.id,kind:'turret',x:470,y:100,vx:0,vy:0,radius:12,hp:60,phase:obstruction==='spent'?'spent':'ready',lifeMs:10000,hitKeys:[]} as FormEntity;
 e.formEntities.push(target);e.effects=[];
 if(obstruction==='no-hp')target.hp=0;
 if(obstruction==='wall-tie')target.x=438;
 if(obstruction.startsWith('wall'))e.platforms=[{id:'wall',x:430,y:0,width:20,height:250,oneWay:false,dx:0,dy:0}];
 frames(8);assert.equal(target.hp,obstruction==='no-hp'?0:60);
 if(obstruction.startsWith('wall')){assert.equal(ride.phase,'spent');assert.equal(e.effects.filter(x=>x.effectTag==='rocketBlast').length,1);}
 else {assert.equal(ride.phase,'active');assert.ok(ride.x>target.x);assert.equal(e.effects.filter(x=>x.effectTag==='rocketBlast').length,0);}
});
for(const stepMs of [1000/60,25])test('B1 fast rocket hits a thin device on its expiry frame and replays exactly / '+stepMs,()=>{
 const {e,f,v,rocket,rt}=arena('peach','rocket_rider',false,stepMs);const {rocket:ride}=rocket();
 rt.batchControl(f,idleInput(),true,false);e.platforms=[];v.x=800;
 Object.assign(ride,{x:400,y:100,vx:6000,vy:0,ageMs:ride.lifeMs-stepMs});f.x=250;f.y=120;
 const target={...structuredClone(ride),id:900,owner:v.id,kind:'turret',x:450,y:100,vx:0,vy:0,radius:2,hp:60,phase:'ready',ageMs:0,lifeMs:10000,hitKeys:[]} as FormEntity;
 e.formEntities.push(target);e.effects=[];
 const state=JSON.parse(JSON.stringify(e.exportState()));
 e.step();const hash=e.stateHash();
 assert.equal(ride.phase,'spent');assert.equal(target.hp,60-T.rocket.damage);
 const blast=e.effects.find(x=>x.effectTag==='rocketBlast');assert.ok(blast);assert.equal(blast.x,438);
 e.importState(state);e.step();assert.equal(e.stateHash(),hash);
});
for(const limit of ['time','range'] as const)test('B1 automatic ride termination never coasts: '+limit,()=>{
 const {f,e:engine,rocket,tick}=arena('peach','rocket_rider');const {s,rocket:e}=rocket();engine.platforms=[];if(limit==='range')e.vx*=2;else e.vx/=2;
 for(let i=0;i<50&&s.phase==='hold';i++)tick();assert.equal(e.phase,'spent');assert.ok(f.vx<0&&f.vy<0);
 if(limit==='range'){assert.ok(Math.abs(e.distance!-560)<1e-6);assert.ok(e.ageMs<1100);}else assert.equal(e.ageMs,1100);
});
test('B1 beacon Q creates remote flight, Q places, third Q alone warps',()=>{
 const {e,f,rt,cast}=arena('default','storm_core');const s=cast('down'),b=e.formEntities.find(x=>x.kind==='beacon')!;const start={x:f.x,y:f.y};
 assert.equal(b.phase,'flying');assert.equal(b.beaconControlled,true);assert.equal(s.phase,'stance');rt.batchControl(f,idleInput(),false,false);
 for(let i=0;i<10;i++)assert.equal(rt.batchControl(f,{...idleInput(),right:true,aimUp:true},false,false),true);
 assert.deepEqual({x:f.x,y:f.y},start);assert.ok(b.x>428&&b.y<230);rt.batchControl(f,q(),false,false);assert.equal(b.phase,'ready');assert.deepEqual({x:f.x,y:f.y},start);
 rt.input(f,'down',0);assert.equal(f.x,b.x);assert.equal(f.y,b.y+20);assert.equal(b.phase,'spent');assert.equal(s.phase,'recover');
});
test('B1 actual engine consumes remote directions and Q confirmation',()=>{
 const {e,f,frames}=arena('default','storm_core');e.step([q(),idleInput()]);frames(6);const b=e.formEntities.find(x=>x.kind==='beacon')!,x=f.x;
 frames(10,{...idleInput(),right:true,aimUp:true});assert.equal(f.x,x);assert.ok(b.x>428&&b.y<230);e.step([q(),idleInput()]);assert.equal(f.x,x);assert.equal(b.phase,'ready');
 frames(1);e.step([q(),idleInput()]);assert.ok(f.x>x);assert.equal(b.phase,'spent');
});
test('B1 remote beacon respects solid walls, bounds and maximum range',()=>{
 const {e,f,rt,cast}=arena('default','storm_core');cast('down');const b=e.formEntities.find(x=>x.kind==='beacon')!;
 e.platforms.push({id:'wall',x:480,y:-300,width:20,height:550,oneWay:false,dx:0,dy:0});
 for(let i=0;i<80;i++)rt.batchControl(f,{...idleInput(),right:true},false,false);assert.equal(b.x,468);
 e.platforms.pop();for(let i=0;i<100;i++)rt.batchControl(f,{...idleInput(),right:true,aimUp:true},false,false);assert.ok(Math.hypot(b.x-f.x,b.y-f.y+20)<=T.storm.beaconRange+1e-6);
 Object.assign(b,{x:e.bounds.right-13,y:-100});f.x=e.bounds.right-30;f.y=-80;rt.batchControl(f,{...idleInput(),right:true},false,false);assert.ok(b.x<=e.bounds.right-12);
});
for(const cause of ['timeout','interrupt','root','death'] as const)test('B1 remote beacon exits cleanly on '+cause,()=>{
 const {e,f,rt,cast,tick}=arena('default','storm_core');cast('down');const b=e.formEntities.find(x=>x.kind==='beacon')!;
 if(cause==='timeout')tick(110);else if(cause==='interrupt'){rt.interrupt(f);tick();}else if(cause==='root'){f.formState!.root={untilMs:e.timeMs+1000,x:f.x,y:f.y,owner:1,castId:999};tick();}else{f.stocks=0;rt.clear(f);tick();}
 assert.equal(e.formEntities.some(x=>x.id===b.id),false);assert.equal(f.formState?.down,undefined);assert.equal(rt.batchControl(f,idleInput(),false,false),false);
});
test('B1 beacon warp sweeps the body to the near side of a wall',()=>{
 const {e,f,rt,place}=arena('default','storm_core');const {s,beacon:b}=place();b.x=540;f.x=100;e.platforms.push({id:'wall',x:300,y:100,width:25,height:150,oneWay:false,dx:0,dy:0});rt.input(f,'down',0);
 assert.equal(f.x,286);assert.equal(f.invulnerableMs,150);assert.equal(b.phase,'spent');assert.equal(s.phase,'recover');
});
test('B1 cloud locks locally 420ms early, shares warning geometry and misses escape',()=>{
 const {e,f,v,cast,place,tick,clearStops}=arena('default','storm_core');const {beacon:b}=place();v.x=b.x;cast('ultimate');const cloud=e.formEntities.find(x=>x.kind==='stormCloud')!;
 const until=(age:number)=>tick(Math.max(0,Math.ceil((age-cloud.ageMs)/e.stepMs)));
 until(200);assert.equal(cloud.lockX,b.x);assert.equal(cloud.echoX,undefined);assert.equal(cloud.triggerAtMs!-(e.timeMs-cloud.ageMs),600);
 const lock={x:cloud.lockX!,y:cloud.lockY!,r:cloud.radius};v.x=b.x+250;until(575);assert.equal(cloud.x,lock.x);assert.equal(cloud.y,lock.y-T.storm.cloudHeight);until(600);assert.equal(v.damage,0);
 const impact=e.effects.find(x=>x.effectTag==='stormStrike0')!;assert.deepEqual([impact.x,impact.y,impact.size],[lock.x,lock.y,lock.r]);v.x=b.x;until(1400);assert.equal(v.damage,12);
 clearStops();v.state='idle';until(1800);assert.equal(cloud.echoX,b.x);until(2200);assert.equal(v.damage,38);assert.equal(f.damage,0);until(3000);assert.equal(cloud.phase,'spent');
});
test('B1 cloud chases remote enemies without locking or hitting remotely',()=>{
 const {e,f,v,cast,tick}=arena('default','storm_core');v.x=1200;cast('ultimate');const cloud=e.formEntities.find(x=>x.kind==='stormCloud')!;
 tick(7);assert.ok(cloud.x>f.x);assert.ok(Math.abs(cloud.lockX!-cloud.x)<=T.storm.cloudLockRange);assert.ok(Math.abs(cloud.lockX!-v.x)>500);tick(90);assert.equal(v.damage,0);
});
test('B1 flying beacon neither pulses K nor supplies a final echo',()=>{
 const {e,f,v,rt,cast,tick}=arena('default','storm_core');cast('ultimate');tick(12);cast('down');const b=e.formEntities.find(x=>x.kind==='beacon')!,cloud=e.formEntities.find(x=>x.kind==='stormCloud')!;
 v.x=b.x+60;assert.equal(beaconPulse((rt as unknown as {b:Parameters<typeof beaconPulse>[0]}).b,f,b),false);assert.equal(v.damage,0);
 cloud.ageMs=1775;tick();assert.equal(cloud.echoBeaconId,undefined);
});
test('B1 flying beacon does not consume an own K projectile',()=>{
 const {e,f,rt,cast}=arena('default','storm_core');cast('down');const b=e.formEntities.find(x=>x.kind==='beacon')!;
 const p:Projectile={id:999,owner:f.id,kind:'energy',x:b.x-30,y:b.y,vx:35,vy:0,ageMs:0,lifeMs:300,meta:hitMeta('special')};
 assert.equal(rt.projectileContact(f,p,35,0,4),undefined);
});

test('B1 CPU imports remain compatible and mounted rider jumps before a wall',()=>{
 const {h,e,f,v,rocket}=arena('peach','rocket_rider');v.x=650;assert.equal(batchAI(h,f,v,true),null);assert.equal(batchAI(h,f,v,false)?.superPressed,true);
 f.superSpecialCooldownMs=1000;assert.equal(batchAI(h,f,v,false),null);f.superSpecialCooldownMs=0;rocket();
 e.platforms.push({id:'wall',x:f.x+55,y:120,width:15,height:130,oneWay:false,dx:0,dy:0});assert.equal(batchBusyAI(h,f,v)?.jumpPressed,true);
});
test('B1 own K pulses placed beacon at most once each second',()=>{
 const {e,f,v,rt,place,clearStops}=arena('default','storm_core');const {beacon:b}=place();v.x=b.x+75;
 function shoot(){const p:Projectile={id:Math.round(e.timeMs),owner:f.id,kind:'energy',x:b.x-30,y:b.y,vx:35,vy:0,ageMs:0,lifeMs:300,meta:hitMeta('special')};const contact=rt.projectileContact(f,p,35,0,4);if(contact)rt.consumeProjectile(contact,p,7);}
 shoot();assert.equal(v.damage,8);assert.equal(b.hp,35);e.timeMs+=999;shoot();assert.equal(v.damage,8);clearStops();e.timeMs++;shoot();assert.ok(v.damage>=16);assert.equal(b.hp,35);
});
test('B1 remote, aim and ballistic state survive engine snapshot import',()=>{
 for(const [ch,form] of [['default','storm_core'],['peach','rocket_rider']] as const){
  const first=arena(ch,form);first.cast(form==='storm_core'?'down':'ultimate');first.rt.batchControl(first.f,{...idleInput(),superHeld:true,aimUp:true,right:true},false,false);
  const second=arena(ch,form);second.e.importState(first.e.exportState());assert.equal(second.e.stateHash(),first.e.stateHash());
  first.e.step([idleInput(),idleInput()]);second.e.step([idleInput(),idleInput()]);assert.equal(second.e.stateHash(),first.e.stateHash());
 }
});
