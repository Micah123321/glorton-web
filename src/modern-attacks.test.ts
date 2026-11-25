import test from 'node:test';
import assert from 'node:assert/strict';
import {InputBuffer,DEFAULT_BINDINGS} from './input';
import {TouchInput,mergeControls} from './touch-input';
import {ArenaEngine} from './game/engine';
import {idleInput,STEP_MS} from './game/model';

function arena(stepMs:number){
 const e=new ArenaEngine({mode:'versus',characters:['peach','peach'],stocks:5,itemFrequency:0,seed:71},stepMs);
 e.phase='playing';e.platforms=[{id:'floor',x:100,y:200,width:900,height:20,oneWay:true,dx:0,dy:0}];
 (e as any).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:400+i*200,y:200,vx:0,vy:0,grounded:true,platformId:'floor',state:'idle',action:'none',spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0}));
 return e;
}
for(const rate of [STEP_MS,25]){
 test('modern up-punch reaches uppercut and vertical item throws '+rate,()=>{
  for(const held of [null,'grenade','mine'] as const){
   const e=arena(rate),f=e.fighters[0],input=new InputBuffer(),b=DEFAULT_BINDINGS[0];
   const item=held?e.spawnItem(held,f.x,f.y):undefined;
   if(item){Object.assign(item,{state:'held',heldBy:0,owner:0});f.heldItem=held;}
   input.feed(b.up,true,0);input.feed(b.punch,true,1);
   e.step([mergeControls(input.sample(16,'modern')[0],idleInput()),idleInput()]);
   assert.equal(f.action,'uppercut');
   if(item){assert.equal(item.state,'flying');assert.ok(Math.abs(item.vx)<1e-6);assert.ok(item.vy<-13);assert.equal(f.heldItem,null);}
  }
 });
 test('touch upward movement plus punch retains the same uppercut intent '+rate,()=>{
  const e=arena(rate),touch=new TouchInput();touch.press(1,0,'up',0);touch.press(2,0,'punch',1);
  e.step([mergeControls(idleInput(),touch.sample(16)[0]),idleInput()]);assert.equal(e.fighters[0].action,'uppercut');
 });
}
