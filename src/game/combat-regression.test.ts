import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,STEP_MS} from './model';
import {platformsAt} from './stage';

for(const rate of [25,STEP_MS]) {
 test('B52 descending moving2 carries grounded support at 3500ms '+rate,()=>{
  const e=new ArenaEngine({mode:'versus',stage:'b52',characters:['peach','peach'],stocks:5,itemFrequency:0,seed:71},rate);
  e.phase='playing';e.timeMs=3500;e.platforms=platformsAt(e.timeMs,'b52');
  const p=e.platforms.find(p=>p.id==='moving2')!,a=e.fighters[0];assert.ok(p);
  Object.assign(a,{x:p.x+p.width/2,y:p.y,vx:0,vy:0,grounded:true,platformId:p.id,state:'idle',spawnMs:0,invulnerableMs:0});
  for(let i=0;i<5;i++){e.step();const support=e.platforms.find(p=>p.id==='moving2')!;assert.ok(support.dy>0);assert.equal(a.grounded,true);assert.equal(a.platformId,support.id);assert.equal(a.y,support.y);assert.equal(a.vy,0);assert.equal(a.jumpCount,0);}
  e.step([{...idleInput(),jump:true}]);assert.equal(a.grounded,false);assert.equal(a.platformId,null);assert.ok(a.vy<0);
 });
 for(const direction of [-1,0,1])test('released air defense waits for landing within its buffer '+rate+' '+direction,()=>{
  const e=new ArenaEngine({mode:'versus',characters:['peach','peach'],stocks:5,itemFrequency:0,seed:71},rate);
  e.phase='playing';e.platforms=[{id:'floor',x:0,y:200,width:1100,height:20,oneWay:true,dx:0,dy:0}];(e as any).updatePlatforms=()=>{};
  const a=e.fighters[0];Object.assign(a,{x:500,y:194,vy:3,vx:0,grounded:false,platformId:null,state:'air',spawnMs:0,invulnerableMs:0});
  e.step([{...idleInput(),shield:true,left:direction<0,right:direction>0}]);assert.equal(a.grounded,false);
  while(!a.grounded){e.step();assert.ok(e.timeMs<150);assert.ok(e.exportState().memory[0].buffered?.shield);assert.notEqual(a.action,'dodge');}
  e.step();assert.equal(a.state,direction?'dodge':'shield');if(direction)assert.equal(Math.sign(a.vx),direction);assert.equal(e.exportState().memory[0].buffered,undefined);
 });
 test('air defense expires before a distant landing '+rate,()=>{
  const e=new ArenaEngine({mode:'versus',characters:['peach','peach'],stocks:5,itemFrequency:0,seed:71},rate);e.phase='playing';
  const a=e.fighters[0];Object.assign(a,{x:500,y:-100,vy:0,grounded:false,state:'air',spawnMs:0,invulnerableMs:0});
  e.step([{...idleInput(),shield:true,right:true}]);for(let i=0;i<Math.ceil(200/rate);i++)e.step();assert.equal(e.exportState().memory[0].buffered,undefined);
  for(let i=0;i<100&&!a.grounded;i++)e.step();assert.ok(a.grounded);e.step();assert.notEqual(a.action,'dodge');assert.notEqual(a.state,'shield');
 });
}
