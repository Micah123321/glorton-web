import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,STEP_MS,type Fighter,type Platform,type ControlInput} from './model';
function setup(step=STEP_MS,human=false){
 const e=new ArenaEngine({mode:'versus',stage:'rooftop',characters:['default','peach'],stocks:3,seed:172,ai:[true,!human],aiLevels:[7,7],itemFrequency:0},step);
 e.phase='playing';const p:Platform={id:'training-deck',x:230,y:200,width:650,height:40,oneWay:false,dx:0,dy:0};
 const api=e as unknown as {think:(f:Fighter,b:Fighter)=>ControlInput;start:(f:Fighter,a:'uppercut')=>void;updatePlatforms:()=>void;safeStride:(f:Fighter,p:Platform,x:number)=>number;approachLanding:(f:Fighter,b:Fighter,p:Platform)=>number};
 e.platforms=[p];api.updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:500+i*20,y:p.y,vx:0,vy:0,grounded:true,platformId:p.id,spawnMs:0,stunMs:0,hitstopMs:0,invulnerableMs:0,state:'idle',action:'none',downSpecialCooldownMs:9000,superSpecialCooldownMs:9000,aiCooldownMs:0}));
 return {e,api,p,a:e.fighters[0],b:e.fighters[1]};
}
for(const step of [STEP_MS,25]){
 test('descending target is interceptable but a rising unconfirmed target is not: '+step,()=>{
  for(const [vy,expected] of [[4,true],[-6,false]] as const){const {api,a,b}=setup(step);Object.assign(b,{y:161,grounded:false,platformId:null,vy});const c=api.think(a,b);assert.equal(Boolean(c.upModifier&&c.punch),expected);}
 });
 test('two unsuccessful attempts produce a committed lateral step, not two mirror retreats: '+step,()=>{
  const {e,api,a,b,p}=setup(step);api.think(a,b);api.think(b,a);
  for(const x of [a,b])for(let i=0;i<2;i++){api.start(x,'uppercut');x.action='none';x.state='idle';x.aiCooldownMs=0;}
  e.step();const [m,n]=e.exportState().memory;assert.ok(m.bout?.stepX!==undefined);assert.equal(n.bout?.stepX,undefined);assert.ok(m.bout.stepX>=p.x+14&&m.bout.stepX<=p.x+p.width-14);
  const x=a.x;for(let i=0;i<5;i++)e.step();assert.ok(Math.abs(a.x-x)>6);assert.equal(a.stocks,3);
 });
 test('an observed basic hit clears unanswered strikes; a guard does not: '+step,()=>{
  for(const guarded of [false,true]){const {e,api,a,b}=setup(step);api.think(a,b);api.start(a,'uppercut');a.actionMs=64;a.actionFrame=2;
   Object.assign(b,{state:guarded?'shield':'idle',aiCooldownMs:1200});e.config.ai![1]=false;
   // The target holds still or raises its shield only after the CPU has committed its swing.
   e.config.ai![0]=false;for(let i=0;i<12;i++)e.step([idleInput(),{...idleInput(),shield:guarded}]);
   const bout=e.exportState().memory[0].bout!;assert.equal(b.damage>0,!guarded);assert.equal(bout.attempts,guarded?1:0);
  }
 });
}
test('predicted landing follows lateral motion within the safe floor and avoids walls',()=>{
 const {e,api,a,b,p}=setup();Object.assign(b,{x:515,y:132,vx:4,vy:2,grounded:false,platformId:null});assert.ok(api.approachLanding(a,b,p)>b.x+20);
 e.platforms.push({...p,id:'wall',x:540,y:110,width:20,height:110});assert.equal(api.safeStride(a,p,600),a.x);
 assert.ok(api.safeStride(a,p,p.x-200)>=p.x+14);
});
test('cup CPU rhythm survives snapshot round trip without sharing mutable fields',()=>{
 const {e,api,a,b}=setup();api.think(a,b);const saved=e.exportState();saved.memory[0].bout!.attempts=2;e.importState(saved);const copy=e.exportState();copy.memory[0].bout!.attempts=888;assert.equal(e.exportState().memory[0].bout!.attempts,2);
 const other=setup().e;other.importState(structuredClone(saved));for(let i=0;i<180;i++){e.step();other.step();}assert.deepEqual(e.exportState(),other.exportState());
});
test('a human opponent keeps the ordinary duel decision path',()=>{const {e,api,a,b}=setup(STEP_MS,true);api.think(a,b);assert.equal(e.exportState().memory[0].bout,undefined);});
