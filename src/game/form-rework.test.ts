import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,STEP_MS,type Fighter,type CharacterId,type Platform} from './model';
import type {FormId} from './forms';
import {FORM_TUNING,hitMeta,type FormEntity} from './skill-definitions';
import type {FormRuntime,FormHost,FormHit} from './skill-runtime';
import {platformInterval} from './deployables';

// Synthetic simulation only. The parent runs this file from its isolated source snapshot.
function arena(character:CharacterId,form:FormId,stepMs=25){
 const e=new ArenaEngine({mode:'versus',characters:[character,'peach'],forms:[form,'classic'],stocks:9,seed:71,itemFrequency:0,rule:'time',timeLimitMs:0},stepMs);
 e.phase='playing';e.platforms=[{id:'floor',x:0,y:250,width:1400,height:30,oneWay:false,dx:0,dy:0}];
 (e as unknown as {updatePlatforms:()=>void}).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:400+i*500,y:250,vx:0,vy:0,grounded:true,platformId:'floor',state:'idle',action:'none',spawnMs:0,invulnerableMs:0,superSpecialCooldownMs:6000,facing:1}));
 return e;
}
const runtime=(e:ArenaEngine)=>(e as unknown as {formRuntime:FormRuntime}).formRuntime;
const host=(e:ArenaEngine)=>(runtime(e) as unknown as {h:FormHost}).h;
const run=(e:ArenaEngine,ms:number)=>{for(let i=0;i<Math.ceil(ms/e.stepMs);i++)e.step();};
function ready(f:Fighter,x=f.x,y=f.y){Object.assign(f,{x,y,vx:0,vy:0,stunMs:0,hitstopMs:0,state:'idle',action:'none',grounded:y===250,platformId:y===250?'floor':null});}
function start(e:ArenaEngine,channel:'down'|'ultimate'){
 const f=e.fighters[0];f.superSpecialCooldownMs=0;runtime(e).input(f,channel,0);e.effects=[];return f.formState![channel]!;
}
function entity(e:ArenaEngine,kind:FormEntity['kind'],source:'downSpecial'|'ultimate',extra:Partial<FormEntity>={}):FormEntity {
 const id=host(e).nextId();e.formCasts.push({id,owner:0,source,volley:{maxHits:32,targets:[]},parts:{},damageHits:{}});
 const d:FormEntity={id,castId:id,owner:0,form:e.fighters[0].form!,meta:hitMeta(source,id),kind,x:500,y:250,vx:0,vy:0,facing:1,ageMs:0,lifeMs:10000,radius:65,range:280,hp:0,phase:'ready',phaseMs:0,platformId:null,offsetX:0,offsetY:0,hitKeys:[],stage:0,...extra};e.formEntities.push(d);return d;
}
function record(e:ArenaEngine){const hits:FormHit[]=[],h=host(e),original=h.hit;h.hit=hit=>{hits.push(hit);return original(hit);};return hits;}
const wall=(x:number):Platform=>({id:'wall',x,y:100,width:30,height:150,oneWay:false,dx:0,dy:0});

for(const rate of [25,STEP_MS])test('demolition three stages deal 12/12/24 without either recharge at '+rate,()=>{
 const e=arena('peach','demolition',rate),[a,b]=e.fighters,hits=record(e);ready(b,500);a.superSpecialCooldownMs=b.superSpecialCooldownMs=6000;
 const first=entity(e,'blastPoint','ultimate',{phase:'warning',triggerAtMs:0});
 for(let stage=1;stage<3;stage++)e.formEntities.push({...first,id:host(e).nextId(),stage,triggerAtMs:stage*250,hitKeys:[]});
 for(let stage=0;stage<3;stage++){ready(b,500);e.timeMs=stage*250;runtime(e).tick();}
 assert.equal(b.damage,48);assert.deepEqual(hits.map(h=>h.damage),[12,12,24]);assert.deepEqual(hits.map(h=>h.meta.shieldProfile),['normal','normal','super']);
 assert.equal(a.superSpecialCooldownMs,6000);assert.equal(b.superSpecialCooldownMs,6000);assert.equal(e.formEntities.length,0);
});
test('air demolition emits three indexed blasts without waiting for terrain',()=>{
 const e=arena('peach','demolition');ready(e.fighters[0],400,20);const s=start(e,'ultimate');
 for(let stage=0;stage<3;stage++){s.phaseElapsedMs=s.durationMs-e.stepMs;runtime(e).tick();}
 const bombs=e.formEntities.filter(d=>d.kind==='blastPoint');assert.equal(bombs.length,3);assert.deepEqual(bombs.map(d=>d.stage),[0,1,2]);
});
test('wall-overlapping garden keeps full width and finisher covers the outer edge',()=>{
 const e=arena('strawberry','thorn_queen');e.platforms.push(wall(500));const interval=platformInterval(e.platforms,e.platforms[0],520,400,65);assert.deepEqual(interval,{left:0,right:500});
 const s=start(e,'ultimate');s.phaseElapsedMs=s.durationMs-e.stepMs;runtime(e).tick();const garden=e.formEntities.find(d=>d.kind==='garden')!;
 assert.ok(garden);assert.equal(garden.range,280);assert.equal(garden.x,520);assert.equal(garden.platformId,null);
 ready(e.fighters[1],garden.x-garden.range/2+1);garden.stage=2;garden.phaseMs=650;runtime(e).tick();assert.equal(e.fighters[1].damage,24);
});
test('garden wings share one budget and full-width finisher penetrates solid walls',()=>{
 const e=arena('strawberry','thorn_queen'),b=e.fighters[1],garden=entity(e,'garden','ultimate',{phase:'active'});ready(b,430);runtime(e).tick();assert.equal(b.damage,10);
 ready(b,570);garden.phaseMs=300;runtime(e).tick();assert.equal(b.damage,10);
 ready(b,630);e.platforms.push(wall(600));garden.phaseMs=650;runtime(e).tick();assert.equal(b.damage,34);
});
for(const kind of ['flower','magnetic'] as const)test(kind+' root freezes airborne movement and jump, breaks on hit and shares immunity',()=>{
 const e=arena(kind==='flower'?'strawberry':'default',kind==='flower'?'thorn_queen':'magnetic_core'),[a,b]=e.fighters;ready(b,500,220);
 if(kind==='flower')entity(e,'flower','downSpecial',{phase:'warning',phaseMs:150,targetId:b.id});
 else{const s=start(e,'down');s.phaseElapsedMs=s.durationMs-e.stepMs;}
 runtime(e).tick();const root=b.formState?.root;assert.ok(root);assert.equal(root.kind,kind);assert.equal(root.untilMs-e.timeMs,kind==='flower'?700:1400);assert.equal(b.damage,kind==='flower'?10:6);
 const pos=[b.x,b.y];for(let i=0;i<8;i++)e.step([idleInput(),{...idleInput(),right:true,jump:true,jumpPressed:true,special:true,specialPressed:true,upModifier:true}]);
 assert.deepEqual([b.x,b.y],pos);assert.equal(b.action,'none');assert.equal(b.vx,0);assert.equal(b.vy,0);
 host(e).hit({attacker:a,victim:b,damage:1,power:2,angle:45,meta:hitMeta('special'),soft:true});assert.equal(b.formState?.root,undefined);assert.equal(b.formState?.rootImmuneUntilMs,e.timeMs+800);
 entity(e,'flower','downSpecial',{x:b.x,y:b.y,phase:'warning',phaseMs:150,targetId:b.id});runtime(e).tick();assert.equal(b.formState?.root,undefined);
});
test('natural root expiration grants immunity and resumes airborne gravity',()=>{
 const e=arena('default','magnetic_core'),b=e.fighters[1];ready(b,500,180);b.formState={root:{x:500,y:180,untilMs:50,owner:0,castId:999,kind:'magnetic'}};run(e,75);assert.equal(b.formState.root,undefined);assert.equal(b.formState.rootImmuneUntilMs,850);assert.ok(b.vy>0);
});
for(const blocked of [false,true])test('coffee returns beyond 240 only across reachable terrain; blocked='+blocked,()=>{
 const e=arena('coffee','double_espresso'),a=e.fighters[0];start(e,'down');run(e,500);const s=a.formState!.down!,anchor=e.formEntities.find(d=>d.id===s.anchorId)!;ready(a,anchor.x+450);a.damage=90;ready(e.fighters[1],a.x+40);
 if(blocked)e.platforms.push(wall(anchor.x+200));else assert.equal(runtime(e).ai(a,e.fighters[1],7)?.downModifier,true);
 runtime(e).input(a,'down',0);s.phaseElapsedMs=s.durationMs-e.stepMs;runtime(e).tick();assert.equal(a.x,anchor.x+(blocked?450:0));assert.equal(e.formEntities.some(d=>d.id===anchor.id),false);
});
for(const rate of [25,STEP_MS])for(const height of [0,60])test('magnetic dash sweeps to wall and bursts once outward after binding at '+rate+' height '+height,()=>{
 const e=arena('default','magnetic_core',rate),[a,b]=e.fighters,hits=record(e);ready(b,530,250-height);start(e,'down');run(e,425);assert.ok(b.formState?.root);ready(a);e.platforms.push(wall(650));
 const s=start(e,'ultimate');run(e,900);assert.equal(e.formEntities.some(d=>d.kind==='pole'),false);assert.ok(a.x<=636);assert.equal(s.phase,'recover');
 assert.equal(hits.filter(h=>h.meta.source==='ultimate'&&h.damage===12).length,1);assert.equal(hits.filter(h=>h.meta.source==='ultimate'&&h.damage===24).length,1);assert.equal(b.formState?.root,undefined);assert.equal(hits.find(h=>h.meta.source==='ultimate'&&h.damage===24)?.meta.shieldProfile,'super');
});
test('damage during magnetic charge leaves the finishing explosion intact',()=>{
 const e=arena('default','magnetic_core'),[a,b]=e.fighters;start(e,'ultimate');run(e,300);assert.equal(a.formState?.ultimate?.phase,'dash');host(e).hit({attacker:b,victim:a,damage:4,power:3,angle:-45,meta:hitMeta('special')});assert.ok(a.damage>0);assert.equal(a.stunMs,0);run(e,300);assert.equal(a.formState?.ultimate?.phase,'recover');assert.ok(e.effects.some(x=>x.effectTag==='magnetBurst'));
});
for(const source of ['downSpecial','ultimate'] as const)test('sword orbit has independent 400ms and three-hit cap; '+source,()=>{
 const e=arena('aubergine','sword_master'),[a,b]=e.fighters;ready(b,430);const guard=entity(e,'guardSword',source,{x:a.x,y:a.y-20,radius:48,count:6,lifeMs:3000});
 for(const time of [0,399,400,799,800,1200,1600]){e.timeMs=time;ready(b,430);runtime(e).tick();}
 assert.equal(b.damage,12);assert.equal(guard.orbitHits?.[b.id].hits,3);assert.equal(guard.count,6);assert.equal(e.formCasts[0].damageHits[b.id],undefined);
 if(source==='ultimate'){assert.equal(a.superSpecialCooldownMs,6000);assert.equal(b.superSpecialCooldownMs,6000);}
 guard.count=0;e.timeMs=2000;runtime(e).tick();assert.equal(b.damage,12);
});
test('lid covers diagonal front and counter reaches 150 by 110 with hard stagger',()=>{
 const e=arena('trash','scrap_fortress'),[a,b]=e.fighters,s=start(e,'down');s.phaseElapsedMs=s.durationMs-e.stepMs;runtime(e).tick();assert.equal(s.durationMs,FORM_TUNING.lid.stanceMs);
 assert.equal(runtime(e).lidCovers(a,{x:a.x+4,y:a.y-65}),true);assert.equal(runtime(e).lidCovers(a,{x:a.x-30,y:a.y-20}),false);
 ready(b,a.x+145,a.y-50);s.phase='push';s.durationMs=e.stepMs;s.phaseElapsedMs=0;runtime(e).tick();assert.equal(b.damage,10);assert.ok(b.stunMs>0);assert.ok(b.vx>0);
});
for(const side of [-1,1])test('magnetic finishing burst launches radially side '+side,()=>{
 const e=arena('default','magnetic_core'),[a,b]=e.fighters;ready(a,600);ready(b,600+side*60);const s=start(e,'ultimate'),hits=record(e);s.phase='dash';s.durationMs=e.stepMs;s.phaseElapsedMs=0;s.x=a.x;s.y=a.y;runtime(e).tick();
 const burst=hits.find(h=>h.damage===24);assert.ok(burst);assert.equal(burst.angle,45*side);assert.equal(Math.sign(b.vx),side);
});
for(const kind of ['seed','rootSeed'] as const)for(const side of [-1,1])test(kind+' slides down wall without vanishing or crossing, side '+side,()=>{
 const e=arena('strawberry','thorn_queen');e.platforms.push(wall(500));const startX=side===1?480:550;
 const seed=entity(e,kind,kind==='seed'?'downSpecial':'ultimate',{x:startX,y:170,vx:side*12,vy:0,phase:'flying',lifeMs:2000});
 run(e,500);assert.ok(e.formEntities.includes(seed));assert.equal(seed.kind,kind==='seed'?'flower':'garden');assert.equal(seed.y,250);assert.ok(side===1?seed.x<500:seed.x>530);assert.notEqual(seed.phase,'spent');
});
for(const rate of [25,STEP_MS])test('ground demolition naturally carries a victim into all three explosions at '+rate,()=>{
 const e=arena('peach','demolition',rate),[a,b]=e.fighters;ready(b,a.x+60);const hits=record(e);start(e,'ultimate');run(e,1600);
 assert.deepEqual(hits.filter(h=>h.meta.source==='ultimate').map(h=>h.damage),[12,12,24]);assert.equal(b.damage,48);
});
