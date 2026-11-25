import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,STEP_MS,type CharacterId,type Effect,type Fighter,type SuperAttack} from './model';
import {activeSuperCinematics,hasActiveSuperCinematics,drawSuperCinematics,releaseSuperCinematics,SUPER_THEMES} from './super-cinematic';
import {drawSuperAttack} from './super-art';
import {SWORD_RAIN} from './combat-rules';
const roster:CharacterId[]=['strawberry','peach','default','trash','coffee','aubergine'];
function match(character:CharacterId,rate:number){const e=new ArenaEngine({mode:'versus',characters:[character,'trash'],stocks:3,itemFrequency:0,seed:21,ai:[false,false]},rate);e.phase='playing';e.fighters.forEach((f,i)=>Object.assign(f,{x:440+i*220,y:254.05,grounded:true,platformId:'roof',spawnMs:0,superSpecialCooldownMs:0,invulnerableMs:0,state:'idle'}));return e;}
for(const character of roster)for(const rate of [25,STEP_MS])test(character+' success has one 500ms cut-in and dedicated audio event at '+rate,()=>{
 const e=match(character,rate),input={...idleInput(),special:true,downModifier:true,superDirection:-1 as const};e.step([input]);
 const cast=e.effects.find(f=>f.kind==='superCast')!;assert.ok(cast);assert.equal(cast.lifeMs,500);assert.equal(cast.ageMs,0);assert.equal(cast.character,character);assert.equal(cast.facing,-1);
 assert.equal(e.events.filter(v=>v.kind==='superCast').length,1);assert.equal(e.events.find(v=>v.kind==='superCast')?.character,character);assert.equal(e.events.filter(v=>v.kind==='shoot').length,0);
 const frozen=structuredClone(e.exportState());
 const restored=match(character,rate);restored.importState(JSON.parse(JSON.stringify(e.exportState())));assert.deepEqual(restored.effects,e.effects);
 e.paused=true;e.step();assert.equal(cast.ageMs,0);e.paused=false;
 for(let elapsed=rate;elapsed<500-1e-7;elapsed+=rate){e.step([input]);restored.step([input]);assert.equal(e.stateHash(),restored.stateHash());assert.ok(e.effects.some(f=>f.kind==='superCast'));assert.equal(e.timeMs,frozen.timeMs);const state=e.exportState();assert.deepEqual(state.fighters,frozen.fighters);assert.deepEqual(state.platforms,frozen.platforms);assert.deepEqual(state.projectiles,frozen.projectiles);assert.deepEqual(state.superAttacks,frozen.superAttacks);assert.equal(state.remainingMs,frozen.remainingMs);}
 e.step([input]);assert.equal(e.timeMs,frozen.timeMs);assert.equal(e.effects.filter(f=>f.kind==='superCast').length,0);assert.equal(e.events.filter(v=>v.kind==='superCast').length,1);e.step();assert.ok(e.timeMs>frozen.timeMs);
});
test('last-frame timed cast completes its cut-in before time expires',()=>{const e=match('peach',STEP_MS);e.config.rule='time';e.config.timeLimitMs=1000;e.fighters[0].score=1;e.remainingMs=STEP_MS;e.step([{...idleInput(),special:true,downModifier:true,superDirection:1}]);assert.equal(e.phase,'playing');for(let i=0;i<30;i++){e.step();assert.equal(e.phase,'playing');assert.equal(e.remainingMs,STEP_MS);}e.step();assert.equal(e.phase,'finished');});
test('blocked casts and ordinary specials never create a super cut-in',()=>{for(const cooldown of [0,8000]){const e=match('peach',STEP_MS);e.fighters[0].superSpecialCooldownMs=cooldown;e.step([{...idleInput(),special:true,downModifier:cooldown>0,superDirection:cooldown?1:0}]);assert.equal(e.effects.filter(f=>f.kind==='superCast').length,0);assert.equal(e.events.filter(v=>v.kind==='superCast').length,0);}});
test('simultaneous casts preserve both distinct owners and characters',()=>{const e=match('peach',STEP_MS);e.step([1,-1].map(superDirection=>({...idleInput(),special:true,downModifier:true,superDirection:superDirection as 1|-1})));assert.deepEqual(e.effects.filter(f=>f.kind==='superCast').map(f=>[f.owner,f.character]),[[0,'peach'],[1,'trash']]);assert.equal(e.events.filter(v=>v.kind==='superCast').length,2);});

function cast(id:number,character:CharacterId='default',ageMs=0):Effect{return {id,kind:'superCast',x:0,y:0,ageMs,lifeMs:500,color:0,owner:0,character,facing:1};}
function canvasProbe(){
 const images:unknown[]=[],texts:string[]=[],strokes:{arcs:number;moves:number;width:number}[]=[];
 let arcs=0,moves=0;
 const noop=()=>{};
 const target={globalAlpha:1,lineWidth:1,getTransform:()=>({a:1,b:0,c:0,d:1}),drawImage:(image:unknown)=>images.push(image),fillText:(text:string)=>texts.push(text),beginPath:()=>{arcs=0;moves=0;},moveTo:()=>{moves++;},arc:()=>{arcs++;},stroke:()=>strokes.push({arcs,moves,width:target.lineWidth})};
 const c=new Proxy(target,{get:(object,key)=>key in object?Reflect.get(object,key):noop}) as unknown as CanvasRenderingContext2D;
 return {c,images,texts,strokes};
}
test('active query preserves public selection semantics without allocating a result',()=>{
 const effects=[cast(1),cast(2,'coffee',499.99),cast(3,'peach',500),{...cast(4),character:undefined},{...cast(5),kind:'hit' as const}];
 assert.deepEqual(activeSuperCinematics(effects),effects.slice(0,2));assert.equal(hasActiveSuperCinematics(effects),true);
 assert.equal(hasActiveSuperCinematics(effects.slice(2)),false);assert.equal(hasActiveSuperCinematics([]),false);
 const result=activeSuperCinematics(effects);result.length=0;assert.equal(effects.length,5);
});
test('cut-in caches local backgrounds and actors until release, and draws the last four in order',t=>{
 releaseSuperCinematics();
 let gradients=0;const scales:number[][]=[];
 class MemoryCanvas {
  constructor(public width:number,public height:number){}
  getContext(){return {scale:(x:number,y:number)=>scales.push([x,y]),createLinearGradient:()=>{gradients++;return {addColorStop:()=>{}};},fillRect:()=>{},fillStyle:''};}
 }
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas');
 Object.defineProperty(globalThis,'OffscreenCanvas',{configurable:true,writable:true,value:MemoryCanvas});
 t.after(()=>{releaseSuperCinematics();if(descriptor)Object.defineProperty(globalThis,'OffscreenCanvas',descriptor);else Reflect.deleteProperty(globalThis,'OffscreenCanvas');});
 const actorKeys:Fighter[]=[];const get=WeakMap.prototype.get;
 t.mock.method(WeakMap.prototype,'get',function(this:WeakMap<object,unknown>,key:object){
  const f=key as Fighter|undefined;if(f?.state==='attack'&&f.actionMs===85)actorKeys.push(f);return get.call(this,key);
 });
 const e=match('default',STEP_MS),fx=cast(1),probe=canvasProbe();
 drawSuperCinematics(probe.c,[fx],e.fighters,960,600,0);const actor=actorKeys[0];assert.ok(actor);
 fx.ageMs=100;drawSuperCinematics(probe.c,[fx],e.fighters,960,600,100);
 assert.equal(gradients,1);assert.equal(probe.images[0],probe.images[1]);assert.ok(actorKeys.every(key=>key===actor));
 assert.deepEqual(scales,[[1,1]]);assert.equal(e.fighters[0].state,'idle');
 releaseSuperCinematics();actorKeys.length=0;drawSuperCinematics(probe.c,[fx],e.fighters,960,600,100);
 assert.equal(gradients,2);assert.notEqual(probe.images[2],probe.images[1]);assert.notEqual(actorKeys[0],actor);
 drawSuperCinematics(probe.c,[fx],e.fighters,720,400,100);assert.equal(gradients,3);
 const effects=roster.map((character,index)=>cast(index,character));probe.texts.length=0;
 drawSuperCinematics(probe.c,effects,e.fighters,960,600,100);
 assert.deepEqual(probe.texts.filter((_,index)=>index%2===0),roster.slice(-4).map(character=>SUPER_THEMES[character].label));
 const count=probe.images.length;drawSuperCinematics(probe.c,[cast(8,'coffee',500)],e.fighters,960,600,500);assert.equal(probe.images.length,count);
});
test('sword markers and separated shock spokes batch without connecting independent paths',()=>{
 const attack:SuperAttack={id:1,kind:'swordRain',owner:0,character:'aubergine',x:0,y:0,vx:0,vy:0,facing:1,ageMs:100,lifeMs:500,radius:200,range:200,hitIds:[]};
 const sword=canvasProbe();drawSuperAttack(sword.c,attack,false);
 assert.deepEqual(sword.strokes,[{arcs:SWORD_RAIN.count,moves:SWORD_RAIN.count,width:2},{arcs:SWORD_RAIN.count,moves:SWORD_RAIN.count,width:1}]);
 const shock=canvasProbe();drawSuperAttack(shock.c,{...attack,kind:'electricBurst',character:'default'},true);
 assert.equal(shock.strokes.length,3);assert.deepEqual(shock.strokes.slice(1).map(s=>s.moves),[9,9]);
 const small=canvasProbe();drawSuperAttack(small.c,{...attack,kind:'electricBurst',character:'default',radius:20},true);
 assert.equal(small.strokes.length,19);
});
