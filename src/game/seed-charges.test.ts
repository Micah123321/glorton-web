import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,STEP_MS,type CharacterId} from './model';
import {activeFormSkill} from '../forms-ui';
import {castReadySuper} from './test-fixtures';
import {SUPER_KNOCKBACK_SCALE} from './combat-rules';
function arena(character:CharacterId='strawberry',rate=25){
 const e=new ArenaEngine({mode:'versus',characters:[character,'peach'],forms:[character==='strawberry'?'thorn_queen':'classic','classic'],stocks:5,seed:71,itemFrequency:0,rule:'time',timeLimitMs:0},rate);e.phase='playing';
 e.platforms=[{id:'floor',x:0,y:250,width:1100,height:10,oneWay:true,dx:0,dy:0}];(e as any).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:350+i*650,y:250,grounded:true,platformId:'floor',state:'idle',action:'none',spawnMs:0,invulnerableMs:0,superSpecialCooldownMs:0,facing:1}));return e;
}
const run=(e:ArenaEngine,ms:number)=>{for(let t=0;t<ms-1e-6;t+=e.stepMs)e.step();};
const q=(e:ArenaEngine)=>e.step([{...idleInput(),special:true,specialPressed:true,downModifier:true},idleInput()]);
for(const rate of [25,STEP_MS]){
 test('seed charges recharge independently, survive respawn and replay '+rate,()=>{
  const e=arena('strawberry',rate),f=e.fighters[0];q(e);const first=f.formState!.seedRechargeAtMs![0];assert.equal(f.downSpecialCooldownMs,0);run(e,1000);q(e);const due=[...f.formState!.seedRechargeAtMs!];assert.equal(due.length,2);assert.ok(due[1]>first+900);run(e,500);q(e);assert.deepEqual(f.formState!.seedRechargeAtMs,due);assert.equal(f.downSpecialCooldownMs,first-e.timeMs);
  (e as any).respawn(f);assert.deepEqual(f.formState!.seedRechargeAtMs,due);assert.equal(e.formEntities.length,0);
  const copy=arena('strawberry',rate);copy.importState(JSON.parse(JSON.stringify(e.exportState())));while(e.timeMs<due[1]+rate){e.step();copy.step();assert.equal(copy.stateHash(),e.stateHash());if(e.timeMs>=first&&e.timeMs<due[1]){assert.equal(f.formState!.seedRechargeAtMs!.length,1);assert.equal(f.downSpecialCooldownMs,0);assert.match(activeFormSkill(f,'down',e.formEntities,e.timeMs)!.label,/种子 1\/2.*s/);}}
  assert.equal(f.formState!.seedRechargeAtMs!.length,0);assert.equal(activeFormSkill(f,'down',e.formEntities,e.timeMs)!.label,'种子 2/2');
 });
 test('seed and flower shared cap replaces oldest at three '+rate,()=>{
  const e=arena('strawberry',rate),f=e.fighters[0];let oldest=0;
  for(let i=0;i<4;i++){if(f.formState)f.formState.seedRechargeAtMs=[];q(e);run(e,450);const entities=e.formEntities.filter(x=>x.owner===0&&(x.kind==='seed'||x.kind==='flower'));assert.equal(entities.length,Math.min(i+1,3));if(!i)oldest=entities[0].id;if(i===3)assert.ok(!entities.some(x=>x.id===oldest));}
 });
 for(const offset of [-115,-90,90,115])test('void flame vertical body boundary '+offset+' '+rate,()=>{
  const e=arena('trash',rate),[a,b]=e.fighters;castReadySuper(e);while(!e.superAttacks.some(x=>x.kind==='flame'))e.step();const flame=e.superAttacks.find(x=>x.kind==='flame')!;assert.equal(flame.radius,85);assert.equal(flame.range,260);
  const y=flame.y+offset+20;e.platforms.push({id:'target',x:500,y,width:150,height:5,oneWay:true,dx:0,dy:0});Object.assign(b,{x:550,y,vx:0,vy:0,platformId:'target',grounded:true});e.step();assert.equal(b.damage,Math.abs(offset)<100?34:0);assert.equal(a.damage,0);
 });
 test('overload remains damaging after old expiry then expires at 1500ms '+rate,()=>{
  const e=arena('default',rate),b=e.fighters[1];q(e);while(!e.specialFields.length)e.step();run(e,1000);const field=e.specialFields[0];assert.ok(field);assert.equal(field.lifeMs,1500);Object.assign(b,{x:field.x+50,y:250});e.step();assert.equal(b.damage,20);run(e,600);assert.equal(e.specialFields.length,0);
 });
 test('thunder dash and burst apply exactly 15 percent extra launch '+rate,()=>{
  const e=arena('default',rate),[a,b]=e.fighters;const hits:any[]=[];const attack={id:800,owner:0,character:'default',kind:'electricDash',hitIds:[],facing:1};(e as any).superHit(attack,b,hits);assert.equal(hits[0].knockbackScale,SUPER_KNOCKBACK_SCALE*1.15);
  const base=arena('default',rate);(base as any).hit({...hits[0],attacker:base.fighters[0],victim:base.fighters[1],knockbackScale:SUPER_KNOCKBACK_SCALE});(e as any).hit(hits[0]);assert.equal(b.damage,base.fighters[1].damage);assert.ok(Math.abs(b.vx/base.fighters[1].vx-1.15)<1e-10);assert.ok(Math.abs(b.vy/base.fighters[1].vy-1.15)<1e-10);
 });
}
for(const rate of [25,STEP_MS]){
 test('peach bomb detonates immediately on enemy body contact only '+rate,()=>{
  const e=arena('peach',rate),[a,b]=e.fighters;a.team=0;b.team=1;q(e);while(!e.specialFields.length)e.step();const bomb=e.specialFields[0];assert.ok(bomb.ageMs<1200);const initialDamage=b.damage;
  Object.assign(b,{x:bomb.x,y:250,team:a.team});run(e,100);assert.ok(bomb.ageMs<1200);assert.equal(b.damage,initialDamage);b.team=1;e.step();assert.equal(bomb.ageMs,1200);assert.equal(b.damage,30);assert.equal(a.damage,0);assert.equal(e.events.filter(x=>x.kind==='explosion').length,1);run(e,400);assert.equal(e.specialFields.length,0);assert.equal(e.events.filter(x=>x.kind==='explosion').length,1);
 });
 test('peach bomb still detonates on its timer without enemies '+rate,()=>{
  const e=arena('peach',rate);q(e);while(!e.specialFields.length)e.step();run(e,1250);assert.equal(e.events.filter(x=>x.kind==='explosion').length,1);
 });
 for(const sign of [-1,1])test('classic thorns gains 25 percent horizontal reach '+sign+' '+rate,()=>{
  const e=arena('strawberry',rate);e.fighters[0].form='classic';e.config.forms=['classic','classic'];e.fighters[1].x=e.fighters[0].x+sign*130;q(e);run(e,550);assert.equal(e.fighters[1].damage,24);
 });
}
