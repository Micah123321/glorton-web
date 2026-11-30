import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,STEP_MS,type Fighter} from './model';
import {SUPER_SPECIALS} from './combat-rules';

// Synthetic in-memory matches: no storage, services or external credentials.
function fixture(stepMs:number,facing:1|-1,wall=false){
 const e=new ArenaEngine({mode:'versus',characters:['default','coffee'],forms:['classic','classic'],
  ai:[true,false],aiLevels:[20,20],stocks:3,seed:42,itemFrequency:0,starItems:false},stepMs);
 e.phase='playing';
 (e as unknown as {updatePlatforms():void}).updatePlatforms=()=>{};
 e.platforms=[{id:'floor',x:100,y:250,width:900,height:30,oneWay:false,dx:0,dy:0}];
 if(wall){
  Object.assign(e.platforms[0],{x:facing===1?100:600,width:400});
  e.platforms.push({id:'wall',x:facing===1?500:580,y:0,width:20,height:250,oneWay:false,dx:0,dy:0});
 }
 const [f,v]=e.fighters;
 for(const [i,x] of [facing===1?300:800,facing===1?400:700].entries())Object.assign(e.fighters[i],{
  x,y:250,vx:0,vy:0,grounded:true,platformId:'floor',state:'idle',action:'none',actionMs:0,actionFrame:0,
  stunMs:0,hitstopMs:0,spawnMs:0,invulnerableMs:0,aiCooldownMs:0,superSpecialCooldownMs:0,downSpecialCooldownMs:60000});
 f.facing=facing;
 return {e,f,v,face:()=> (e as unknown as {superSpecialFacing(f:Fighter,v:Fighter):1|-1|null}).superSpecialFacing(f,v)};
}
for(const rate of [STEP_MS,25])for(const dir of [-1,1] as const){
 test('CPU thunder dash accepts a joined floor seam / '+rate+'/'+dir,()=>{
  const {e,face}=fixture(rate,dir);
  e.platforms=[{id:'a',x:100,y:250,width:450,height:30,oneWay:false,dx:0,dy:0},
   {id:'b',x:550.01,y:250,width:449.99,height:30,oneWay:false,dx:0,dy:0}];
  assert.equal(face(),dir);
 });
 for(const close of [true,false])test('CPU thunder dash is accepted and hits / '+rate+'/'+dir+'/'+close,()=>{
  const {e,f,v,face}=fixture(rate,dir,!close);
  if(close)v.x=f.x+dir*30;
  assert.equal(face(),dir);
  e.step();assert.equal(f.action,'superSpecial');assert.equal(f.superSpecialCooldownMs,SUPER_SPECIALS.default.cooldownMs);
  for(let i=0;i<150&&v.damage===0;i++)e.step();
  assert.ok(v.damage>0,'The accepted input must produce real damage');assert.equal(f.stocks,3);
 });
 test('missed thunder dash stops safely at wall / '+rate+'/'+dir,()=>{
  const {e,f,v,face}=fixture(rate,dir,true);assert.equal(face(),dir);e.step();
  v.x=dir===1?850:150;e.config.ai![0]=false;
  for(let i=0;i<150;i++)e.step([idleInput(),idleInput()]);
  assert.equal(v.damage,0);assert.equal(f.stocks,3);assert.ok(f.grounded);
  assert.ok(dir===1?f.x<=486+1e-6:f.x>=614-1e-6);
 });
 for(const kind of ['cliff','one-way-wall','behind-wall','air','cooling','gap'] as const)test('CPU retains thunder dash restrictions / '+rate+'/'+dir+'/'+kind,()=>{
  const {e,f,v,face}=fixture(rate,dir,kind!=='gap');
  if(kind==='cliff')e.platforms.pop();
  if(kind==='one-way-wall')e.platforms[1].oneWay=true;
  if(kind==='behind-wall')v.x=dir===1?560:540;
  if(kind==='air'){f.grounded=false;f.platformId=null;}
  if(kind==='cooling')f.superSpecialCooldownMs=1000;
  if(kind==='gap')e.platforms=[{id:'a',x:100,y:250,width:250,height:30,oneWay:false,dx:0,dy:0},{id:'b',x:500,y:250,width:500,height:30,oneWay:false,dx:0,dy:0}];
  assert.equal(face(),null);
 });
}
