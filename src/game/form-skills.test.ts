import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,STEP_MS,type CharacterId,type ControlInput,type Fighter,type Platform} from './model';
import type {FormId} from './forms';
import {hitMeta,type FormEntity} from './skill-definitions';
import type {FormRuntime} from './skill-runtime';
import {visible} from './deployables';
import type {SkillRuntime} from './skill-definitions';

// All imports are pure simulation/data modules. No server, persistence or browser is started.
const pairs:[CharacterId,FormId][]=[['strawberry','thorn_queen'],['peach','demolition'],['trash','scrap_fortress'],['coffee','double_espresso'],['default','magnetic_core'],['aubergine','sword_master']];
function arena(character:CharacterId='coffee',form:FormId='double_espresso',rate=25,count=2){
 const e=new ArenaEngine({mode:'versus',characters:[character,...Array<CharacterId>(count-1).fill('peach')],forms:[form,...Array<FormId>(count-1).fill('classic')],stocks:9,seed:71,itemFrequency:0,rule:'time',timeLimitMs:0},rate);
 e.phase='playing';
 const platforms:Platform[]=[{id:'fixture',x:100,y:250,width:900,height:30,oneWay:false,dx:0,dy:0}];
 e.platforms=platforms;
 (e as unknown as {updatePlatforms:()=>void}).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:400+i*300,y:250,grounded:true,platformId:'fixture',state:'idle',spawnMs:0,invulnerableMs:0,superSpecialCooldownMs:0,facing:1}));
 return e;
}
const run=(e:ArenaEngine,ms:number,input:Partial<ControlInput>={})=>{for(let i=0;i<Math.ceil(ms/e.stepMs);i++)e.step([{...idleInput(),...input},idleInput()]);};
const press=(e:ArenaEngine,channel:'down'|'ultimate')=>e.step([{...idleInput(),special:true,specialPressed:true,downModifier:channel==='down',superPressed:channel==='ultimate',superDirection:0},idleInput()]);
const runtime=(e:ArenaEngine)=>(e as unknown as {formRuntime:FormRuntime}).formRuntime;
function hit(e:ArenaEngine,damage:number,extra:Record<string,unknown>={}){
 (e as unknown as {hit:(h:unknown)=>void}).hit({attacker:e.fighters[1],victim:e.fighters[0],damage,power:3,angle:-45,meta:hitMeta('special'),tag:'projectile',origin:{x:e.fighters[0].x+80,y:e.fighters[0].y-20},...extra});
}
function reset(f:Fighter,x:number,y=250){Object.assign(f,{x,y,vx:0,vy:0,grounded:true,platformId:'fixture',state:'idle',action:'none',stunMs:0,hitstopMs:0,spawnMs:0,invulnerableMs:0});}
for(const rate of [25,STEP_MS])for(const [character,form] of pairs)test(form+' two skills start, remain isolated and serialize at '+rate,()=>{
 const e=arena(character,form,rate);press(e,'down');assert.equal(e.fighters[0].formState?.down?.skillId,form);assert.equal(e.fighters[0].downSpecialCooldownMs,character==='peach'?8000:character==='strawberry'?0:7000);
 run(e,1000);reset(e.fighters[0],400);press(e,'ultimate');assert.equal(e.fighters[0].formState?.ultimate?.skillId,form);
 const state=JSON.parse(JSON.stringify(e.exportState())),copy=arena(character,form,rate);copy.importState(state);
 for(let i=0;i<150;i++){e.step();copy.step();assert.equal(copy.stateHash(),e.stateHash(),'frame '+i);}
 assert.equal(e.specialFields.length,0);assert.equal(e.superAttacks.length,0);
});
for(const [character,form] of pairs)test(form+' keeps the cast direction until control returns',()=>{
 for(const channel of ['down','ultimate'] as const)for(const facing of [-1,1] as const){
  const e=arena(character,form),f=e.fighters[0];f.facing=facing;press(e,channel);
  const action=channel==='down'?'downSpecial':'superSpecial';assert.equal(f.action,action);
  const reverse={left:facing===1,right:facing===-1};
  for(let frame=0;frame<200&&f.action===action;frame++){
   assert.equal(f.facing,facing);assert.equal(f.formState?.[channel]?.lockedFacing,facing);
   run(e,e.stepMs,reverse);
  }
  assert.equal(f.action,'none');run(e,e.stepMs,reverse);assert.equal(f.facing,-facing);
 }
});
test('magnetic bind waits 200ms and repeat input cannot switch polarity or shorten windup',()=>{
 const e=arena('default','magnetic_core');e.fighters[1].x=500;press(e,'down');run(e,50);press(e,'down');run(e,75);assert.equal(e.fighters[1].damage,0);run(e,25);assert.equal(e.fighters[1].damage,6);assert.equal(e.fighters[1].formState?.root?.kind,'magnetic');assert.equal(e.fighters[1].formState?.displacement,undefined);
});
test('bucket lid absorbs 55 and automatically counters with armor at capacity',()=>{
 const e=arena('trash','scrap_fortress');press(e,'down');run(e,75);const f=e.fighters[0];assert.equal(f.formState?.down?.phase,'stance');
 hit(e,20);assert.equal(f.damage,5);assert.equal(f.formState?.down?.absorbedDamage,15);assert.equal(f.stunMs,0);assert.equal(f.shield,100);
 hit(e,20);assert.equal(f.formState?.down?.absorbedDamage,30);assert.equal(f.stunMs,0);assert.equal(f.formState?.down?.reflectedCount,2);
 hit(e,20);assert.equal(f.formState?.down?.absorbedDamage,45);hit(e,20);assert.equal(f.formState?.down?.phase,'push');assert.notEqual(f.state,'thrown');assert.equal(f.stunMs,0);assert.equal(e.formEntities.filter(x=>x.kind==='scrap').length,2);
});
test('ultimate source never recharges either fighter, even normal-profile detached damage',()=>{
 const e=arena();const [a,b]=e.fighters;a.superSpecialCooldownMs=5000;b.superSpecialCooldownMs=6000;
 hit(e,8,{meta:{...hitMeta('ultimate',99),attackerRecharge:true,victimRecharge:true}});
 assert.equal(a.superSpecialCooldownMs,5000);assert.equal(b.superSpecialCooldownMs,6000);
});
test('coffee down return and ultimate continuation use independent channels',()=>{
 const e=arena();press(e,'down');run(e,500);const a=e.fighters[0],down=a.formState!.down!;assert.equal(down.phase,'ready');const anchorId=down.anchorId;
 press(e,'ultimate');run(e,1000);assert.equal(a.formState?.ultimate?.phase,'ready');const stage=a.formState!.ultimate!.stage;
 press(e,'down');assert.equal(a.formState?.down?.phase,'return');assert.equal(a.formState?.ultimate?.stage,stage);run(e,325);assert.equal(a.formState?.down,undefined);assert.ok(!e.formEntities.some(x=>x.id===anchorId));
 press(e,'ultimate');assert.equal(a.formState?.ultimate?.stage,stage+1);
});
test('coffee continuation deadline never extends and is shortened after distant whiff',()=>{
 const e=arena();e.fighters[1].x=1000;press(e,'ultimate');run(e,1000);const s=e.fighters[0].formState!.ultimate!;assert.equal(s.phase,'ready');const end=s.windowEndMs!;
 press(e,'ultimate');run(e,350);assert.ok(e.fighters[0].formState!.ultimate!.windowEndMs!<=end);const finalEnd=e.fighters[0].formState!.ultimate!.windowEndMs!;run(e,1500);assert.ok(e.timeMs>=finalEnd);assert.equal(e.fighters[0].formState?.ultimate,undefined);
});
test('mine only arms on terrain; confirmation is interruptible; destroyed mine cannot explode',()=>{
 const e=arena('peach','demolition');press(e,'down');run(e,1000);const f=e.fighters[0],mine=e.formEntities.find(x=>x.kind==='mine')!;assert.equal(mine.phase,'ready');
 press(e,'down');hit(e,5);assert.equal(mine.phase,'ready');assert.equal(f.formState?.down?.phase,'ready');reset(f,400);press(e,'down');run(e,75);assert.equal(mine.phase,'warning');
 runtime(e).areaDevices(e.fighters[1],'test-hit',mine.x,mine.y,20,15);e.fighters[1].x=mine.x;run(e,200);assert.equal(e.fighters[1].damage,0);assert.equal(e.formEntities.some(x=>x.kind==='mine'),false);
});
test('sword guard blocks ordinary bullets without spending the final pair',()=>{
 const e=arena('aubergine','sword_master');press(e,'ultimate');run(e,1250);const f=e.fighters[0],s=f.formState!.ultimate!,guard=e.formEntities.find(x=>x.kind==='guardSword')!;assert.equal(guard.count,6);
 const bullet={id:999,kind:'bullet' as const,owner:1,x:f.x-60,y:f.y-20,vx:50,vy:0,ageMs:0,lifeMs:300};e.projectiles.push(bullet);e.step();assert.equal(e.projectiles.length,0);assert.equal(guard.count,6);assert.equal(f.damage,0);
 press(e,'ultimate');run(e,250);assert.equal(s.remainingUses,4);run(e,50);press(e,'ultimate');run(e,250);assert.equal(s.remainingUses,2);run(e,50);press(e,'ultimate');run(e,125);const last=e.formEntities.filter(x=>x.kind==='flyingSword'&&x.final);assert.equal(last.length,2);assert.ok(last.every(x=>x.damage===24&&x.meta.shieldProfile==='super'));
});
test('death and sudden death clear all form runtime but preserve selected form and cooldown',()=>{
 const e=arena('aubergine','sword_master');press(e,'ultimate');run(e,1000);const f=e.fighters[0],cd=f.superSpecialCooldownMs!;
 f.x=-1000;e.step();assert.equal(f.form,'sword_master');assert.equal(f.formState,undefined);assert.equal(e.formEntities.length,0);assert.ok(f.superSpecialCooldownMs!<=cd&&f.superSpecialCooldownMs!>0);
 const t=arena('peach','demolition');press(t,'down');run(t,1000);t.config.timeLimitMs=1;t.remainingMs=t.stepMs;t.step();assert.ok(t.suddenDeath);assert.equal(t.formEntities.length,0);assert.ok(t.fighters.every(x=>!x.formState));assert.ok(t.fighters.every(x=>x.damage===150));
});
test('air garden unfolds independently without landing or a platform',()=>{
 const e=arena('strawberry','thorn_queen');reset(e.fighters[0],400,20);e.fighters[0].grounded=false;e.fighters[0].platformId=null;press(e,'ultimate');e.effects=[];run(e,500);const garden=e.formEntities.find(x=>x.kind==='garden')!;assert.ok(garden);assert.equal(garden.y,20);assert.equal(garden.platformId,null);assert.equal(garden.range,280);hit(e,5);assert.ok(e.formEntities.includes(garden));
});
test('return path blocked by a solid wall fails and clears afterimage without teleport',()=>{
 const e=arena();press(e,'down');run(e,500);const f=e.fighters[0],before=f.x;e.platforms.push({id:'wall',x:470,y:150,width:20,height:100,oneWay:false,dx:0,dy:0});press(e,'down');run(e,100);assert.equal(f.x,before);assert.equal(e.formEntities.some(x=>x.kind==='afterimage'),false);
});

test('compressor grabs a front-facing shield and armor preserves its hold under hits',()=>{
 const e=arena('trash','scrap_fortress');e.fighters[1].x=450;press(e,'ultimate');
 for(let i=0;i<35;i++)e.step([idleInput(),{...idleInput(),shield:true}]);
 assert.equal(e.fighters[0].formState?.ultimate?.phase,'hold');assert.equal(e.fighters[1].state,'grabbed');
 hit(e,10);assert.equal(e.fighters[1].state,'grabbed');assert.equal(e.fighters[0].targetId,1);assert.equal(e.fighters[0].damage,10);
});
test('magnetic ultimate uses a bounded charge without pole entities',()=>{
 const e=arena('default','magnetic_core');e.fighters[1].x=950;press(e,'ultimate');run(e,1400);assert.equal(e.formEntities.some(x=>x.kind==='pole'),false);assert.equal(e.fighters[0].x,640);assert.equal(e.fighters[1].damage,0);
});
test('paused skill, resource and cooldown clocks remain frozen',()=>{
 const e=arena('aubergine','sword_master');press(e,'down');run(e,200);const before=e.stateHash();e.paused=true;const paused=e.stateHash();run(e,500);assert.equal(e.stateHash(),paused);e.paused=false;assert.equal(e.stateHash(),before);
});

function device(e:ArenaEngine,owner:number,kind:FormEntity['kind'],extra:Partial<FormEntity>={}):FormEntity {
 const id=10000+e.formEntities.length,castId=id;
 const entity:FormEntity={id,castId,owner,kind,form:e.fighters[owner].form??'classic',meta:hitMeta('downSpecial',castId),x:450,y:230,vx:0,vy:0,facing:1,ageMs:0,lifeMs:8000,radius:8,range:0,hp:15,phase:'ready',phaseMs:0,platformId:null,offsetX:0,offsetY:0,hitKeys:[],stage:0,...extra};
 e.formEntities.push(entity);e.formCasts.push({id:entity.castId,owner,source:'downSpecial',volley:{maxHits:32,targets:[]},parts:{},damageHits:{}});return entity;
}
for(const seat of [0,1])for(const reverse of [false,true])test('demolished due mine cannot damage another device, seat '+seat+' reverse '+reverse,()=>{
 const e=arena('trash','scrap_fortress'),pusher=e.fighters[seat];pusher.character='trash';pusher.form='scrap_fortress';reset(pusher,400);reset(e.fighters[1-seat],800);
 runtime(e).input(pusher,'down',0);Object.assign(pusher.formState!.down!,{phase:'push',durationMs:25,absorbedDamage:12.5});
 const mine=device(e,1-seat,'mine',{x:450,phase:'warning',triggerAtMs:0});
 const flower=device(e,seat,'flower',{x:550,hp:12,phase:'growing'});if(reverse)e.formEntities.reverse();
 e.step();assert.equal(mine.phase,'spent');assert.equal(flower.hp,12);assert.ok(e.formEntities.includes(flower));assert.equal(pusher.damage,0);
});
test('surface endpoint permits landed flower demolition but intervening solid walls still block',()=>{
 const e=arena(),flower=device(e,1,'flower',{x:450,y:250,hp:12,phase:'growing',radius:70});
 assert.equal(visible(e.platforms,400,230,450,250),true);assert.equal(visible(e.platforms,450,250,400,230),true);
 e.platforms.push({id:'wall',x:420,y:180,width:10,height:70,oneWay:false,dx:0,dy:0});
 runtime(e).areaDevices(e.fighters[0],'blocked',400,230,60,12);assert.equal(flower.hp,12);
 e.platforms.pop();runtime(e).areaDevices(e.fighters[0],'clear',400,230,60,12);assert.equal(flower.phase,'spent');
 const dash=arena(),landed=device(dash,1,'flower',{x:450,y:250,hp:12,phase:'growing',radius:70});press(dash,'down');run(dash,150);assert.equal(landed.phase,'spent');
});
for(const facing of [-1,1] as const)for(const nearest of ['mine','guard','fighter'] as const)test('muzzle has one nearest '+nearest+' contact facing '+facing,()=>{
 const e=arena('peach','classic',25,3),[shooter,victim,swordsman]=e.fighters;shooter.facing=facing;
 reset(victim,400+(nearest==='fighter'?5:40)*facing);reset(swordsman,400+(nearest==='guard'?45:85)*facing);
 const mine=device(e,1,'mine',{x:400+(nearest==='mine'?12:25)*facing,y:226,phase:'flying'});
 const guard=device(e,2,'guardSword',{x:swordsman.x,y:230,radius:45,hp:0,count:3,meta:hitMeta('ultimate'),orbitHits:{0:{lastMs:0,hits:3},1:{lastMs:0,hits:3}}});
 // Isolate barrel contact from the guard's independent device-damage pulse.
 mine.hitKeys.push('cast:'+guard.castId+':orbit');
 (e as unknown as {shoot:(f:Fighter,kind:'bullet')=>void}).shoot(shooter,'bullet');e.step();
 assert.equal(e.projectiles.length,0);assert.equal(mine.hp<15,nearest==='mine');assert.equal(guard.count,3);assert.equal(e.effects.some(x=>x.effectTag==='parrySlash'),nearest==='guard');assert.equal(victim.damage>0,nearest==='fighter');assert.equal(swordsman.damage,0);
});
for(const classic of [false,true])for(const protectedVictim of [false,true])test('third party punch rescues only a hittable fortress captive '+classic+' '+protectedVictim,()=>{
 const e=arena('trash','scrap_fortress',25,3),[captor,victim,rescuer]=e.fighters;reset(captor,400);reset(victim,450);reset(rescuer,480);rescuer.facing=-1;
 if(classic){captor.action='backThrow';captor.actionMs=0;captor.actionFrame=0;}
 else{runtime(e).input(captor,'ultimate',0);e.effects=[];Object.assign(captor.formState!.ultimate!,{phase:'hold',durationMs:450,targetId:1});}
 captor.targetId=1;victim.state='grabbed';victim.grounded=false;victim.invulnerableMs=protectedVictim?1000:0;
 Object.assign(rescuer,{action:'punch',actionMs:100,actionFrame:3});e.step();
 if(!classic&&!protectedVictim){assert.equal(victim.damage,5);assert.notEqual(victim.state,'grabbed');assert.equal(captor.targetId,null);assert.equal(captor.formState?.ultimate,undefined);}
 else{assert.equal(victim.damage,0);assert.equal(victim.state,'grabbed');assert.equal(captor.targetId,1);}
});
function returnReady(e:ArenaEngine):SkillRuntime {
 press(e,'down');run(e,500);press(e,'down');const s=e.fighters[0].formState!.down!;s.phaseElapsedMs=s.durationMs-e.stepMs;return s;
}
for(const rate of [25,STEP_MS])test('due mine interrupts coffee return before teleport at '+rate,()=>{
 const e=arena('coffee','double_espresso',rate),s=returnReady(e),f=e.fighters[0],x=f.x;
 device(e,1,'mine',{x,y:f.y-20,phase:'warning',triggerAtMs:e.timeMs+rate});e.step();
 assert.equal(f.damage,28);assert.equal(f.x,x);assert.equal(s.phase,'ready');assert.ok(e.formEntities.some(d=>d.id===s.anchorId));
});
test('uninterrupted coffee return keeps its landing damage and wall check',()=>{
 const e=arena(),s=returnReady(e),anchor=e.formEntities.find(d=>d.id===s.anchorId)!;reset(e.fighters[1],anchor.x+25);e.step();assert.equal(e.fighters[0].x,anchor.x);assert.equal(e.fighters[1].damage,8);assert.equal(s.phase,'recover');
 const blocked=arena(),b=returnReady(blocked),x=blocked.fighters[0].x;blocked.platforms.push({id:'wall',x:470,y:150,width:20,height:100,oneWay:false,dx:0,dy:0});blocked.step();assert.equal(blocked.fighters[0].x,x);assert.equal(b.phase,'recover');assert.equal(blocked.formEntities.some(d=>d.id===b.anchorId),false);
});
test('JSON restore does not introduce absent formState or hit metadata keys',()=>{
 const e=arena('peach','classic');e.projectiles.push({id:9000,kind:'bullet',owner:0,x:100,y:100,vx:1,vy:0,ageMs:0,lifeMs:1000});
 const state=JSON.parse(JSON.stringify(e.exportState())),copy=arena('peach','classic');copy.importState(state);
 assert.deepEqual(copy.fighters,state.fighters);assert.equal(Object.hasOwn(copy.projectiles[0],'meta'),false);assert.equal(copy.stateHash(),e.stateHash());
});

test('CPU guards visible ranged pressure and keeps a sword available while shots approach',()=>{
 for(const [character,form] of [['trash','scrap_fortress'],['aubergine','sword_master']] as [CharacterId,FormId][]){const e=arena(character,form),f=e.fighters[0],target=e.fighters[1];e.projectiles.push({id:8000,kind:'bullet',owner:1,x:f.x+120,y:f.y-20,vx:-8,vy:0,ageMs:0,lifeMs:1000});assert.equal(runtime(e).ai(f,target,7)?.downModifier,true);if(form==='sword_master'){e.projectiles=[];press(e,'down');run(e,350);e.projectiles.push({id:8001,kind:'bullet',owner:1,x:f.x+120,y:f.y-20,vx:-8,vy:0,ageMs:0,lifeMs:1000});target.x=f.x+150;f.aiCooldownMs=0;f.superSpecialCooldownMs=5000;assert.equal(runtime(e).ai(f,target,7),null);}}
});
test('CPU avoids planting over a gap and does not repeat magnetic windup',()=>{
 const e=arena('strawberry','thorn_queen'),f=e.fighters[0],target=e.fighters[1];f.x=970;target.x=995;f.superSpecialCooldownMs=1000;assert.equal(runtime(e).ai(f,target,7),null);
 const magnet=arena('default','magnetic_core'),m=magnet.fighters[0],v=magnet.fighters[1];v.x=550;press(magnet,'down');run(magnet,125);assert.equal(runtime(magnet).ai(m,v,7),null);m.x=120;v.x=240;assert.equal(runtime(magnet).ai(m,v,7),null);
});
