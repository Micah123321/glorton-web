import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,STEP_MS,type CharacterId,type ControlInput,type Fighter,type Platform} from './model';
import type {FormId} from './forms';
import {hitMeta,type FormEntity} from './skill-definitions';
import {batchAI} from './batch-b-ai';
import type {FormHost,FormRuntime} from './skill-runtime';
import {finishCutscene} from './test-fixtures';
import {chillMoveScale} from './batch-b2';
import {B2_TUNING as T} from './batch-b2-tuning';

// Pure engine fixtures: no server, browser, database, filesystem or network imports.
const forms:[CharacterId,FormId][]=[['strawberry','aurora'],['coffee','cold_brew'],['trash','recycler']];
function arena(form:FormId,rate=25,count=2):ArenaEngine {
 const character=forms.find(p=>p[1]===form)![0];
 const e=new ArenaEngine({mode:'versus',characters:[character,...Array<CharacterId>(count-1).fill('peach')],forms:[form,...Array<FormId>(count-1).fill('classic')],stocks:9,seed:602,itemFrequency:0,rule:'time',timeLimitMs:0},rate);
 e.phase='playing';e.platforms=[{id:'fixture',x:100,y:250,width:900,height:30,oneWay:false,dx:0,dy:0}];
 (e as unknown as {updatePlatforms:()=>void}).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>reset(f,i===0?400:850+i*20));
 assert.equal(e.fighters[0].form,form,'the shared bridge must enable the B2 form');
 return e;
}
function reset(f:Fighter,x:number,y=250):void {Object.assign(f,{x,y,vx:0,vy:0,grounded:true,platformId:'fixture',state:'idle',action:'none',actionMs:0,actionFrame:0,stunMs:0,hitstopMs:0,spawnMs:0,invulnerableMs:0,superSpecialCooldownMs:0,facing:1,combo:2});}
function step(e:ArenaEngine,inputs:Partial<ControlInput>[]=[]):void {e.step(e.fighters.map((_,i)=>({...idleInput(),...inputs[i]})));}
function run(e:ArenaEngine,ms:number,inputs:Partial<ControlInput>[]=[]):void {for(let t=0;t<ms-1e-7;t+=e.stepMs)step(e,inputs);}
function press(e:ArenaEngine,channel:'down'|'ultimate'):void {
 step(e,[{special:true,specialPressed:true,downModifier:channel==='down',superPressed:channel==='ultimate',superDirection:0}]);
 if(channel==='ultimate')finishCutscene(e);
}
function until(e:ArenaEngine,predicate:()=>boolean,ms=1600):void {let elapsed=0;while(!predicate()&&elapsed<ms){step(e);elapsed+=e.stepMs;}assert.ok(predicate(),'condition was not reached within '+ms+'ms');}
const entity=(e:ArenaEngine,kind:FormEntity['kind'])=>e.formEntities.find(d=>d.kind===kind&&d.phase!=='spent');
const runtime=(e:ArenaEngine)=>(e as unknown as {formRuntime:FormRuntime}).formRuntime;
function castDown(e:ArenaEngine,kind:FormEntity['kind']):FormEntity {press(e,'down');until(e,()=>!!entity(e,kind));return entity(e,kind)!;}
function strike(e:ArenaEngine,a:Fighter,v:Fighter,damage=5,source:'basic'|'special'='basic',soft=true):void {
 (e as unknown as {hit:(h:unknown)=>void}).hit({attacker:a,victim:v,damage,power:1,angle:45,meta:hitMeta(source),tag:source==='basic'?'melee':'projectile',soft});
}
for(const rate of [25,STEP_MS])for(const [,form] of forms)test('B2 '+form+' uses both channels and JSON replays at '+rate,()=>{
 const e=arena(form,rate);press(e,'down');run(e,700);
 assert.equal(e.fighters[0].action,'none');assert.ok(e.formEntities.length>0);
 press(e,'ultimate');run(e,450);
 const copy=arena(form,rate);copy.importState(JSON.parse(JSON.stringify(e.exportState())));
 for(let i=0;i<100;i++){step(e);step(copy);assert.equal(copy.stateHash(),e.stateHash(),'frame '+i);}
 assert.equal(e.specialFields.length,0);assert.equal(e.superAttacks.length,0);
});
test('aurora mirror is 80 ahead, 40HP, lives 6s and shatters through multiple targets',()=>{
 const e=arena('aurora',25,3),mirror=castDown(e,'mirror'),f=e.fighters[0];
 assert.equal(mirror.x,f.x+80);assert.equal(mirror.hp,40);assert.equal(mirror.lifeMs,6000);assert.equal(f.action,'none');
 reset(e.fighters[1],mirror.x+50);reset(e.fighters[2],mirror.x+200);press(e,'down');
 assert.equal(mirror.phase,'spent');assert.deepEqual(e.fighters.slice(1).map(v=>v.damage),[16,16]);
 const ray=entity(e,'auroraRay')!;assert.equal(ray.range,320);assert.equal(ray.radius,T.aurora.shatterRadius);
 const expired=arena('aurora'),old=castDown(expired,'mirror');old.ageMs=old.lifeMs-expired.stepMs;step(expired);assert.equal(entity(expired,'mirror'),undefined);
});
test('ordinary aurora K relays once through the mirror toward the nearest enemy in its cone',()=>{
 const e=arena('aurora'),mirror=castDown(e,'mirror');reset(e.fighters[1],mirror.x+220);
 step(e,[{special:true,specialPressed:true}]);until(e,()=>e.formEntities.some(d=>d.kind==='auroraRay'&&d.b2Mode==='relay'));
 const ray=e.formEntities.find(d=>d.kind==='auroraRay'&&d.b2Mode==='relay')!;
 assert.equal(ray.range,340);assert.ok(Math.abs(ray.b2Angle!)<5);assert.equal(e.fighters[1].damage,T.aurora.relayDamage);
 run(e,250);assert.equal(e.fighters[1].damage,T.aurora.relayDamage);
});
test('aurora K without a cone target points forward and upward by 45 degrees',()=>{
 const e=arena('aurora');castDown(e,'mirror');reset(e.fighters[1],150);
 step(e,[{special:true,specialPressed:true}]);until(e,()=>e.formEntities.some(d=>d.b2Mode==='relay'));
 assert.equal(e.formEntities.find(d=>d.b2Mode==='relay')!.b2Angle,-45);
});
test('aurora fan alternates across its axis while converging toward the main beam',()=>{
 const e=arena('aurora');press(e,'ultimate');const seen=new Map<number,number>();
 until(e,()=>{for(const ray of e.formEntities)if(ray.b2Mode==='fan')seen.set(ray.id,ray.b2Angle!);return seen.size===6;});
 const angles=[...seen.values()];for(let i=1;i<angles.length;i++)assert.ok(angles[i]*angles[i-1]<0&&Math.abs(angles[i])<=Math.abs(angles[i-1]));
});
for(const [,form] of forms)test('B2 CPU places its own device and recalls it through Q: '+form,()=>{
 const e=arena(form),[f,v]=e.fighters,h=(runtime(e) as unknown as {h:FormHost}).h;reset(v,f.x+150);f.aiCooldownMs=0;
 assert.equal(batchAI(h,f,v,true),null);assert.equal(batchAI(h,f,v,false)?.downModifier,true);
 const kind=form==='aurora'?'mirror':form==='cold_brew'?'iceZone':'turret',anchor=castDown(e,kind);until(e,()=>anchor.phase==='ready');
 reset(v,anchor.x+(form==='cold_brew'?0:50));f.hitstopMs=f.aiCooldownMs=0;
 if(form==='aurora'){
  f.superSpecialCooldownMs=0;assert.equal(batchAI(h,f,v,false)?.superPressed,true);
  f.superSpecialCooldownMs=1000;
 }
 assert.equal(batchAI(h,f,v,false)?.downModifier,true);
});
test('aurora fan gives at most two soft hits per victim before the main ray',()=>{
 const e=arena('aurora');reset(e.fighters[1],440);press(e,'ultimate');until(e,()=>e.formEntities.some(d=>d.b2Mode==='main'));
 const cast=e.formCasts.find(c=>c.source==='ultimate')!;
 assert.equal(cast.b2FanHits?.[1],2);assert.equal(e.fighters[1].damage,2*T.aurora.fanDamage+T.aurora.mainDamage);
});
for(const linked of [false,true])test('aurora main crosses walls, with one damage budget for both rays: '+linked,()=>{
 const e=arena('aurora'),mirror=linked?castDown(e,'mirror'):undefined;reset(e.fighters[1],560);
 if(mirror)mirror.hp=23;
 e.platforms.push({id:'wall',x:520,y:100,width:20,height:150,oneWay:false,dx:0,dy:0});
 press(e,'ultimate');until(e,()=>e.formEntities.some(d=>d.b2Mode==='main'));
 const rays=e.formEntities.filter(d=>d.b2Mode==='main');assert.equal(rays.length,linked?2:1);assert.equal(rays[0].radius,14);assert.equal(e.fighters[1].damage,26);
 if(mirror){const reflected=rays[1];assert.deepEqual([reflected.b2MirrorId,reflected.x,reflected.y,reflected.b2Angle],[mirror.id,mirror.x,mirror.y,T.aurora.refractAngle]);
  assert.equal(reflected.range,420);assert.equal(mirror.hp,23);assert.ok(mirror.ageMs>500&&mirror.lifeMs===6000);assert.equal(e.fighters[0].formState?.down?.anchorId,mirror.id);
  until(e,()=>e.fighters[0].action==='none');press(e,'down');assert.equal(mirror.phase,'spent');assert.ok(e.formEntities.some(d=>d.b2Mode==='shatter'));}
});
test('overlapping main rays cannot hit a shield again after breaking it',()=>{
 const e=arena('aurora');castDown(e,'mirror');press(e,'ultimate');until(e,()=>e.fighters[0].formState?.ultimate?.stage===6);
 const v=e.fighters[1];reset(v,510);v.shield=25;for(let i=0;i<6&&!e.formEntities.some(d=>d.b2Mode==='main');i++)step(e,[{}, {shield:true}]);assert.ok(e.formEntities.some(d=>d.b2Mode==='main'));
 assert.equal(v.shield,0);assert.equal(v.damage,0);
});
test('breaking a mirror during release drops only its refracted ray',()=>{
 const e=arena('aurora'),mirror=castDown(e,'mirror');press(e,'ultimate');until(e,()=>e.fighters[0].formState?.ultimate?.stage===6);
 runtime(e).areaDevices(e.fighters[1],'break',mirror.x,mirror.y,30,40);reset(e.fighters[1],700);
 until(e,()=>e.formEntities.some(d=>d.b2Mode==='main'));assert.equal(e.formEntities.filter(d=>d.b2Mode==='main').length,1);assert.equal(e.fighters[1].damage,26);
});
test('a fighter off the primary axis takes damage from the rendered reflected segment',()=>{
 const e=arena('aurora');const m=castDown(e,'mirror');press(e,'ultimate');until(e,()=>e.fighters[0].formState?.ultimate?.stage===6);
 const v=e.fighters[1];reset(v,m.x+240,m.y-55);v.hitstopMs=200;until(e,()=>e.formEntities.some(d=>d.b2Mode==='main'));assert.equal(v.damage,26);
 runtime(e).areaDevices(v,'break',m.x,m.y,30,40);step(e);assert.equal(e.formEntities.filter(d=>d.b2Mode==='main').length,1);assert.ok(!e.formEntities.some(d=>d.b2MirrorId===m.id));
});
test('ice wave lands at 160 in a 150 wide zone; recall roots for 1400ms plus 800ms immunity',()=>{
 const e=arena('cold_brew'),zone=castDown(e,'iceZone');until(e,()=>zone.b2Mode==='zone');
 assert.equal(zone.x,560);assert.equal(zone.range,150);assert.equal(zone.lifeMs,3500);reset(e.fighters[1],560);step(e);
 assert.equal(chillMoveScale(e.fighters[1],e.timeMs),.7);const before=e.fighters[1].damage;press(e,'down');
 const v=e.fighters[1];assert.equal(v.damage-before,8);assert.equal(v.formState?.root?.untilMs,e.timeMs+1400);assert.equal(v.formState?.rootImmuneUntilMs,e.timeMs+2200);
 run(e,1400);assert.equal(v.formState?.root,undefined);assert.equal(v.formState?.rootImmuneUntilMs,e.timeMs+800);
});
test('ice wave without a supporting surface becomes drifting mist rather than vanishing',()=>{
 const e=arena('cold_brew');e.platforms=[];reset(e.fighters[0],400,-30);e.fighters[0].grounded=false;e.fighters[0].platformId=null;
 const zone=castDown(e,'iceZone');until(e,()=>zone.b2Mode==='mist');assert.equal(zone.platformId,null);assert.equal(zone.range,150);assert.equal(zone.lifeMs,3500);
});
test('two damaging J/K hits shatter only the marked victim even after it leaves the zone',()=>{
 const e=arena('cold_brew',25,3),zone=castDown(e,'iceZone');until(e,()=>zone.b2Mode==='zone');
 const [f,v,other]=e.fighters;reset(v,zone.x);reset(other,zone.x+10);step(e);reset(v,zone.x+200);reset(f,v.x-24);
 step(e,[{punch:true,punchPressed:true}]);until(e,()=>v.formState?.b2Chill?.[f.id]?.hits===1,400);
 assert.equal(zone.phase,'ready');reset(v,zone.x+210);reset(f,v.x-60);const before=v.damage;
 step(e,[{special:true,specialPressed:true}]);until(e,()=>!!v.formState?.root,750);
 assert.equal(zone.phase,'ready');assert.equal(other.damage,0);assert.equal(other.formState?.root,undefined);assert.ok(v.damage>=before+9);assert.ok(v.formState?.root);assert.ok(Number.isFinite(v.vx)&&Number.isFinite(v.vy));
});
test('frost slows only player horizontal movement and expires after 2500ms',()=>{
 const e=arena('cold_brew'),normal=arena('cold_brew');const v=e.fighters[1],control=normal.fighters[1];
 (v.formState??={}).b2Chill={0:{untilMs:2500,hits:0}};
 step(e,[{}, {right:true}]);step(normal,[{}, {right:true}]);
 assert.ok(Math.abs((v.x-870)/(control.x-870)-.7)<1e-6);
 reset(v,700);reset(control,700);step(e,[{}, {jump:true,jumpPressed:true}]);step(normal,[{}, {jump:true,jumpPressed:true}]);assert.equal(v.vy,control.vy);
 reset(v,700);reset(control,700);strike(e,e.fighters[0],v,4,'basic',false);strike(normal,normal.fighters[0],control,4,'basic',false);assert.equal(v.vx,control.vx);assert.equal(v.vy,control.vy);
 assert.equal(chillMoveScale(v,2500),1);
});
for(const frost of [false,true])test('iceberg has a 400ms warning and exactly one center/wing hit per target '+frost,()=>{
 const e=arena('cold_brew',25,3);reset(e.fighters[1],600);reset(e.fighters[2],700);
 if(frost)(e.fighters[1].formState??={}).b2Chill={0:{untilMs:5000,hits:0}};
 press(e,'ultimate');until(e,()=>!!entity(e,'iceberg'));const mountain=entity(e,'iceberg')!;
 assert.equal(mountain.x,600);assert.equal(mountain.range,260);assert.equal(mountain.phase,'warning');assert.equal(runtime(e).ultimateProtected(e.fighters[0]),true);
 strike(e,e.fighters[1],e.fighters[0],5,'basic',false);assert.equal(e.fighters[0].stunMs,0);assert.equal(e.fighters[0].damage,5);
 while(mountain.phaseMs+e.stepMs<400-1e-7)step(e);assert.equal(e.fighters[1].damage,0);step(e);
 assert.equal(runtime(e).ultimateProtected(e.fighters[0]),false);assert.equal(e.fighters[1].damage,30+(frost?6:0));assert.equal(e.fighters[2].damage,22);const damage=e.fighters[1].damage;run(e,200);assert.equal(e.fighters[1].damage,damage);
});
test('iceberg snapshots nearest own Q root, breaks equal distances by ID and survives startup thaw',()=>{
 const e=arena('cold_brew',25,4),[f,a,b,c]=e.fighters,zone=castDown(e,'iceZone');until(e,()=>zone.b2Mode==='zone');
 reset(a,540);reset(b,570);reset(c,570);press(e,'down');assert.ok(a.formState?.root&&b.formState?.root&&c.formState?.root);
 reset(f,610);run(e,1350);press(e,'ultimate');assert.equal(f.formState?.ultimate?.targetId,b.id);
 run(e,50);assert.equal(b.formState?.root,undefined);reset(b,750);until(e,()=>!!entity(e,'iceberg'));
 const mountain=entity(e,'iceberg')!;assert.deepEqual([mountain.x,mountain.y,mountain.phase],[570,250,'warning']);
});
for(const why of ['foreign','slow','expired','dead','differentRoot'])test('iceberg defaults forward for '+why,()=>{
 const e=arena('cold_brew'),[f,v]=e.fighters;reset(v,730);const st=v.formState??={};
 if(why==='slow')st.b2Chill={[f.id]:{hits:0,untilMs:5000}};
 else {st.b2IceRootCast=31;st.root={owner:why==='foreign'?2:f.id,castId:why==='differentRoot'?32:31,untilMs:why==='expired'?e.stepMs:5000,x:v.x,y:v.y,kind:'flower'};}
 if(why==='dead'){v.stocks=0;v.state='eliminated';}
 press(e,'ultimate');until(e,()=>!!entity(e,'iceberg'));assert.equal(entity(e,'iceberg')!.x,600);
});
test('turret lands with 35HP, faces its nearest target, fires every 750ms and recall overheats three shots',()=>{
 const e=arena('recycler'),turret=castDown(e,'turret');assert.equal(e.fighters[0].action,'none');until(e,()=>turret.phase==='ready');
 assert.equal(turret.hp,35);assert.equal(turret.lifeMs,10000);reset(e.fighters[1],turret.x-100);
 until(e,()=>!!entity(e,'scrapShot'),800);assert.equal(turret.facing,-1);assert.ok(entity(e,'scrapShot')!.vx<0);
 e.fighters[1].invulnerableMs=2000;const count=e.formEntities.filter(d=>d.kind==='scrapShot').length;press(e,'down');
 assert.equal(e.formEntities.filter(d=>d.kind==='scrapShot').length,count+3);assert.equal(turret.b2Overheated,true);run(e,1100);assert.equal(entity(e,'turret'),undefined);
});
test('turret splash hits adjacent foes but a demolished turret emits no shot',()=>{
 const e=arena('recycler',25,3),turret=castDown(e,'turret');until(e,()=>turret.phase==='ready');
 reset(e.fighters[1],turret.x+120);reset(e.fighters[2],turret.x+135);until(e,()=>e.fighters[1].damage>0,1400);assert.ok(e.fighters[2].damage>0);
 const dead=arena('recycler'),device=castDown(dead,'turret');until(dead,()=>device.phase==='ready');runtime(dead).areaDevices(dead.fighters[1],'destroy',device.x,device.y,20,35);run(dead,900);assert.equal(entity(dead,'scrapShot'),undefined);
});
test('mech moves at 130px/s over a gap; recall hammers once and does not lock the caster',()=>{
 const e=arena('recycler');press(e,'ultimate');until(e,()=>!!entity(e,'mech'));const mech=entity(e,'mech')!,x=mech.x,y=mech.y;
 assert.equal(mech.hp,100);assert.equal(e.fighters[0].action,'none');e.platforms=[];run(e,500);assert.ok(Math.abs(mech.x-x-65)<1e-6);assert.equal(mech.y,y);
 reset(e.fighters[1],mech.x+60,mech.y+20);press(e,'ultimate');assert.equal(mech.phase,'spent');assert.equal(e.fighters[1].damage,28);assert.equal(e.effects.filter(d=>d.effectTag==='mechHammer').length,1);
});
test('mech wall contact hammers on its near side; dismantling suppresses the hammer',()=>{
 const e=arena('recycler');press(e,'ultimate');until(e,()=>!!entity(e,'mech'));const mech=entity(e,'mech')!;
 e.platforms.push({id:'wall',x:550,y:100,width:20,height:150,oneWay:false,dx:0,dy:0});until(e,()=>mech.phase==='spent',1600);assert.ok(mech.x<=550-mech.radius+1e-6);assert.ok(e.effects.some(d=>d.effectTag==='mechHammer'));
 const dead=arena('recycler');press(dead,'ultimate');until(dead,()=>!!entity(dead,'mech'));const broken=entity(dead,'mech')!;runtime(dead).areaDevices(dead.fighters[1],'destroy',broken.x,broken.y,30,100);run(dead,400);assert.equal(entity(dead,'mech'),undefined);assert.equal(dead.effects.some(d=>d.effectTag==='mechHammer'),false);
});
test('shield blocks a mech shovel and jumping out ends displacement without a captive state',()=>{
 const e=arena('recycler');reset(e.fighters[1],475);press(e,'ultimate');finishCutscene(e);until(e,()=>!!entity(e,'mech'));
 run(e,250,[{}, {shield:true}]);assert.equal(e.fighters[1].damage,0);assert.notEqual(e.fighters[1].state,'grabbed');assert.equal(e.fighters[1].formState?.displacement,undefined);
 const escape=arena('recycler');reset(escape.fighters[1],475);press(escape,'ultimate');until(escape,()=>!!entity(escape,'mech'));until(escape,()=>escape.fighters[1].damage>0,600);run(escape,60);step(escape,[{}, {jump:true,jumpPressed:true}]);assert.ok(escape.fighters[1].vy<0);run(escape,350);assert.notEqual(escape.fighters[1].state,'grabbed');
});
for(const rate of [25,STEP_MS])test('shovel pulses independently per target and stops on escape at '+rate,()=>{
 const e=arena('recycler',rate,3),[,a,b]=e.fighters;press(e,'ultimate');until(e,()=>!!entity(e,'mech'));const m=entity(e,'mech')!;
 reset(a,m.x+20);const start=a.x;step(e);assert.equal(a.damage,10);assert.equal(a.x,start+T.recycler.shovelPush);assert.equal(e.effects.filter(d=>d.effectTag==='mechShovel').length,1);
 run(e,100);reset(b,m.x+15);step(e);assert.equal(a.damage,10);assert.equal(b.damage,10);
 until(e,()=>a.damage>10);assert.equal(a.damage,14);assert.equal(b.damage,10);assert.ok(e.timeMs-m.b2Shovel![b.id].at<T.recycler.shovelIntervalMs);
 reset(a,180);until(e,()=>b.damage>10);assert.equal(b.damage,14);run(e,400);assert.equal(a.damage,14);assert.equal(m.b2Shovel![a.id].count,2);
});
test('shovel push stops at body contact with a wall and armor blocks only the push',()=>{
 const e=arena('recycler',25,3),[,a,b]=e.fighters;press(e,'ultimate');until(e,()=>!!entity(e,'mech'));const m=entity(e,'mech')!;
 const wall=m.x+50;e.platforms.push({id:'wall',x:wall,y:100,width:20,height:150,oneWay:false,dx:0,dy:0});reset(a,wall-16);reset(b,m.x+18);
 b.action='superSpecial';b.hitstopMs=100;const bx=b.x;step(e);assert.equal(a.damage,10);assert.ok(a.x>=wall-16&&a.x<=wall-14+1e-6);assert.equal(b.damage,10);assert.equal(b.x,bx);
 until(e,()=>m.phase==='spent');assert.equal(e.effects.filter(d=>d.effectTag==='mechHammer').length,1);assert.equal(m.b2Shovel![a.id].count,1);
});
