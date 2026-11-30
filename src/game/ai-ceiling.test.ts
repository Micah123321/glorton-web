import test, {mock} from 'node:test';
import assert from 'node:assert/strict';
import {Socket} from 'node:net';
import {ArenaEngine} from './engine';
import {cpuCeilingEscape, filterCpuCeilingInput, type CpuCeilingContext} from './ai-ceiling';
import {CHARACTER, STEP_MS, idleInput, type CharacterId, type ControlInput, type Fighter, type Platform, type StageId} from './model';
import {getStage} from './stage';
import type {FormId} from './forms';

// The focused acceptance suite must remain entirely offline.
mock.method(Socket.prototype,'connect',()=>{throw new Error('Network disabled in ceiling acceptance');});
mock.method(globalThis,'fetch',()=>{throw new Error('Network disabled in ceiling acceptance');});
const stages:StageId[]=['rooftop','mogadishu','b52','space'];
const rates=[25,STEP_MS];
function match(stage:StageId='rooftop',stepMs=25,character:CharacterId='coffee',form:FormId='classic'){
 const e=new ArenaEngine({mode:'versus',stage,characters:[character,'peach'],forms:[form,'classic'],ai:[false,false],aiLevels:[20,1],stocks:99,seed:11,itemFrequency:0},stepMs);
 e.phase='playing';
 e.fighters.forEach(f=>Object.assign(f,{x:500,y:100,vx:0,vy:0,grounded:false,jumpCount:1,state:'air',action:'none',actionMs:0,actionFrame:0,spawnMs:0,stunMs:0,hitstopMs:0,invulnerableMs:0,superSpecialCooldownMs:0,downSpecialCooldownMs:0}));
 return e;
}
function context(e:ArenaEngine):CpuCeilingContext{return {bounds:e.bounds,gravity:getStage(e.config.stage).gravity??.5,platforms:e.platforms,stepMs:e.stepMs,formEntities:e.formEntities};}
function platform(y:number,x=300,width=500,oneWay=true,id='safe'):Platform{return {id,x,y,width,height:12,oneWay,dx:0,dy:0};}
function fixedPlatforms(e:ArenaEngine,platforms:Platform[]){
 e.platforms=platforms;(e as unknown as {updatePlatforms():void}).updatePlatforms=()=>{};
}
function install(e:ArenaEngine){
 const p=e as unknown as {think(f:Fighter,t:Fighter):ControlInput;bufferedControl(f:Fighter,i:ControlInput):ControlInput};
 const think=p.think.bind(e),buffer=p.bufferedControl.bind(e);
 p.think=(f,t)=>filterCpuCeilingInput(f,cpuCeilingEscape(f,context(e))??think(f,t),context(e));
 p.bufferedControl=(f,i)=>{const value=buffer(f,i);return e.config.ai?.[f.id]?filterCpuCeilingInput(f,value,context(e)):value;};
}
function step(e:ArenaEngine,input:ControlInput){e.step([filterCpuCeilingInput(e.fighters[0],input,context(e)),idleInput()]);}

for(const stage of stages)for(const rate of rates)test(stage+' height decisions use actual bounds/gravity at '+rate,()=>{
 for(const character of Object.keys(CHARACTER) as CharacterId[]){
  const e=match(stage,rate,character),f=e.fighters[0],top=e.bounds.top;
  Object.assign(f,{x:500,y:top+35,vy:0});fixedPlatforms(e,[platform(top+180)]);
  const before=JSON.stringify(f);
  for(const input of [{...idleInput(),jump:true,jumpPressed:true},{...idleInput(),special:true,upModifier:true},{...idleInput(),punch:true,punchPressed:true}]){
   const result=filterCpuCeilingInput(f,input,context(e));
   assert.equal(result.jump,false,character+' jump');assert.equal(result.special,false,character+' upper');assert.equal(result.punch,false,character+' air punch');
  }
  assert.equal(JSON.stringify(f),before,'the policy only emits input');
  Object.assign(f,{grounded:true,platformId:'safe',y:top+35,jumpCount:0});fixedPlatforms(e,[platform(f.y)]);
  assert.equal(filterCpuCeilingInput(f,{...idleInput(),punch:true},context(e)).punch,true,'high sole platform still permits grounded attacks');
  assert.equal(filterCpuCeilingInput(f,{...idleInput(),special:true},context(e)).special,true,'ordinary safe skill survives');
  Object.assign(f,{y:top+350,grounded:false,platformId:null,jumpCount:1,vy:0});fixedPlatforms(e,[platform(top+440)]);
  assert.equal(filterCpuCeilingInput(f,{...idleInput(),special:true,upModifier:true},context(e)).special,true,'height regained permits upper again');
 }
});

for(const stage of stages)for(const rate of rates)test(stage+' pursuit/items cannot repeatedly climb past the ceiling at '+rate,()=>{
 const e=match(stage,rate),[f,t]=e.fighters,top=e.bounds.top;
 fixedPlatforms(e,[platform(top+55)]);Object.assign(f,{y:top+55,grounded:true,platformId:'safe',jumpCount:0});
 Object.assign(t,{x:650,y:top+5,spawnMs:100000,invulnerableMs:100000});
 e.items.push({id:99,kind:'star',x:530,y:top+4,vx:0,vy:0,owner:null,ageMs:0,armed:false,heldBy:null,state:'waiting'});
 e.config.ai![0]=true;install(e);
 for(let ms=0;ms<1800;ms+=rate){e.step();assert.ok(f.y>=top,'pursuit must not create a top ringout');assert.equal(f.deaths,0);}
});

test('remaining velocity and map gravity matter before permitting another upward impulse',()=>{
 const e=match(),f=e.fighters[0];fixedPlatforms(e,[]);f.y=e.bounds.top+120;f.vy=-14;
 assert.equal(filterCpuCeilingInput(f,{...idleInput(),jump:true},context(e)).jump,false);
 f.vy=0;f.y=e.bounds.top+130;
 assert.equal(filterCpuCeilingInput(f,{...idleInput(),jump:true},{...context(e),gravity:.5}).jump,true);
 assert.equal(filterCpuCeilingInput(f,{...idleInput(),jump:true},{...context(e),gravity:.2}).jump,false);
});

test('coffee R is fixed 100px lift, including legacy down plus horizontal direction',()=>{
 const e=match(),f=e.fighters[0];f.y=e.bounds.top+80;fixedPlatforms(e,[platform(f.y+150)]);
 for(const input of [{...idleInput(),special:true,superPressed:true},{...idleInput(),special:true,downModifier:true,superDirection:1 as const},{...idleInput(),special:true,down:true,right:true}]){
  assert.equal(filterCpuCeilingInput(f,input,context(e)).special,false);
 }
 f.y=e.bounds.top+160;
 assert.equal(filterCpuCeilingInput(f,{...idleInput(),special:true,superPressed:true},context(e)).special,true);
});

test('side gap requires lateral drift and rejects fastfall when only the normal arc can reach support',()=>{
 const e=match(),f=e.fighters[0],top=e.bounds.top;
 Object.assign(f,{x:150,y:top+80,vy:0});fixedPlatforms(e,[platform(top+180,240,170)]);
 const escape=cpuCeilingEscape(f,context(e));assert.ok(escape);assert.equal(escape.right,true);assert.equal(escape.down,false);
 const filtered=filterCpuCeilingInput(f,{...idleInput(),down:true,left:true,jump:true},context(e));
 assert.equal(filtered.right,true);assert.equal(filtered.down,false);assert.equal(filtered.jump,false);
});

test('no support means no blind fastfall, even during ongoing air attacks',()=>{
 const e=match(),f=e.fighters[0];f.y=e.bounds.top+25;fixedPlatforms(e,[]);
 for(const action of ['none','airPunch','special'] as const){f.action=action;assert.equal(filterCpuCeilingInput(f,{...idleInput(),down:true},context(e)).down,false);}
});

test('one-way sole landing is preserved; dropping requires a second platform beyond the full drop window',()=>{
 const e=match(),f=e.fighters[0],top=e.bounds.top;
 Object.assign(f,{y:top+30,grounded:true,jumpCount:0,platformId:'sole'});
 fixedPlatforms(e,[platform(f.y,300,500,true,'sole')]);
 assert.equal(cpuCeilingEscape(f,context(e)),null);
 assert.equal(filterCpuCeilingInput(f,{...idleInput(),down:true,punch:true},context(e)).down,false);
 fixedPlatforms(e,[platform(f.y,300,500,true,'sole'),platform(f.y+40,300,500,true,'lower')]);
 assert.equal(filterCpuCeilingInput(f,{...idleInput(),down:true},context(e)).down,false,'250ms suppression would skip the nearby one-way landing too');
 fixedPlatforms(e,[platform(f.y,300,500,true,'sole'),platform(f.y+130,300,500,false,'lower')]);
 assert.equal(cpuCeilingEscape(f,context(e))?.down,true);
});

test('solid high platform walks to a supported exit without dropping through the floor',()=>{
 const e=match(),f=e.fighters[0],top=e.bounds.top;
 Object.assign(f,{x:500,y:top+35,grounded:true,jumpCount:0,platformId:'high'});
 fixedPlatforms(e,[platform(f.y,450,100,false,'high'),platform(f.y+120,300,400,false,'low')]);
 const escape=cpuCeilingEscape(f,context(e));assert.ok(escape);assert.equal(escape.down,false);assert.equal(escape.left||escape.right,true);
 fixedPlatforms(e,[platform(f.y,450,100,false,'high')]);assert.equal(cpuCeilingEscape(f,context(e)),null);
});

for(const rate of rates)test('low offstage recovery retains jump and upward skill at '+rate,()=>{
 const e=match('rooftop',rate),f=e.fighters[0];Object.assign(f,{x:970,y:340,vy:4,jumpCount:1});
 assert.equal(filterCpuCeilingInput(f,{...idleInput(),left:true,jump:true},context(e)).jump,true);
 f.jumpCount=2;assert.equal(filterCpuCeilingInput(f,{...idleInput(),left:true,special:true,upModifier:true},context(e)).special,true);
});

test('hitstop/root/stun/knockback keep their existing inputs and state; passive top ringout still happens',()=>{
 for(const rate of rates){
  const a=match('rooftop',rate),b=match('rooftop',rate),input={...idleInput(),right:true,down:true,jump:true};
  for(const e of [a,b]){fixedPlatforms(e,[]);Object.assign(e.fighters[0],{y:e.bounds.top+40,vy:-30,vx:3,state:'thrown',stunMs:1000,damage:130});}
  const f=a.fighters[0],before=JSON.stringify(f);assert.equal(filterCpuCeilingInput(f,input,context(a)),input);assert.equal(JSON.stringify(f),before);
  for(let n=0;n<6;n++){step(a,input);b.step([input,idleInput()]);}
  assert.equal(a.stateHash(),b.stateHash());assert.equal(a.fighters[0].deaths,1);
 }
 const e=match(),f=e.fighters[0];f.y=e.bounds.top+10;
 for(const patch of [{hitstopMs:100},{stunMs:100},{formState:{root:{untilMs:1000,x:500,y:f.y,owner:1,castId:1}}}]){
  const value={...f,...patch};const input={...idleInput(),jump:true};assert.equal(filterCpuCeilingInput(value,input,context(e)),input);
 }
});

for(const rate of rates)test('actual jump/upper/coffee trajectories remain below ceiling when approved at '+rate,()=>{
 for(const character of Object.keys(CHARACTER) as CharacterId[])for(const ability of ['jump','upper','coffee'] as const){
  if(ability==='coffee'&&character!=='coffee')continue;
  const e=match('rooftop',rate,character),f=e.fighters[0];fixedPlatforms(e,[]);
  Object.assign(f,{x:400,y:e.bounds.top+(ability==='jump'?120:ability==='coffee'?150:320),vy:0,jumpCount:1});
  Object.assign(e.fighters[1],{x:900,y:300,spawnMs:10000});
  const input={...idleInput(),...(ability==='jump'?{jump:true}:ability==='upper'?{special:true,upModifier:true}:{special:true,superPressed:true})};
  const approved=filterCpuCeilingInput(f,input,context(e));assert.equal(ability==='jump'?approved.jump:approved.special,true,character+' '+ability);
  step(e,approved);
  for(let ms=0;ms<900;ms+=rate){step(e,idleInput());assert.ok(f.y>=e.bounds.top,character+' '+ability+' must stay in bounds');assert.equal(f.deaths,0);}
 }
});

test('rocket recoil/ride use authored lift; ongoing rider steers aim downward or takes a real mount exit',()=>{
 const e=match('rooftop',25,'peach','rocket_rider'),f=e.fighters[0];fixedPlatforms(e,[]);f.y=e.bounds.top+50;
 assert.equal(filterCpuCeilingInput(f,{...idleInput(),special:true,downModifier:true,superDirection:0},context(e)).special,false);
 f.formState??={};f.formState.rocketLiftSpent=true;
 assert.equal(filterCpuCeilingInput(f,{...idleInput(),special:true,downModifier:true,superDirection:0},context(e)).special,true);
 assert.equal(filterCpuCeilingInput(f,{...idleInput(),special:true,superPressed:true},context(e)).special,false);
 step(e,{...idleInput(),special:true,superPressed:true});assert.equal(f.action,'none');
 f.y=e.bounds.top+300;step(e,{...idleInput(),special:true,superPressed:true,superHeld:true});assert.equal(f.action,'superSpecial');
 const s=f.formState.ultimate!;s.phase='stance';s.aimAngle=70;f.y=e.bounds.top+70;
 const aim=filterCpuCeilingInput(f,idleInput(),context(e));assert.equal(aim.superHeld,true);assert.equal(aim.aimDown,true);
 s.phase='hold';s.anchorId=99;e.formEntities.push({id:99,kind:'rideRocket',owner:f.id,x:f.x,y:f.y-20,vx:400,vy:-400} as never);
 const exit=filterCpuCeilingInput(f,idleInput(),context(e));assert.equal(exit.jump,true);assert.equal(exit.jumpPressed,true);
});

test('ongoing locked upward actions are not cancelled or granted new movement',()=>{
 const e=match(),f=e.fighters[0];f.y=e.bounds.top+25;
 for(const action of ['upSpecial','superSpecial','downSpecial'] as const){Object.assign(f,{action,state:'attack'});const before=JSON.stringify(f);const input=idleInput();assert.deepEqual(filterCpuCeilingInput(f,input,context(e)),input);assert.equal(JSON.stringify(f),before);}
});

test('expired hit reaction restores ordinary height decisions, without touching launch state',()=>{
 const e=match(),f=e.fighters[0];fixedPlatforms(e,[]);Object.assign(f,{state:'thrown',stunMs:0,y:e.bounds.top+30,vy:0});
 const before=JSON.stringify(f);assert.equal(filterCpuCeilingInput(f,{...idleInput(),special:true,upModifier:true},context(e)).special,false);assert.equal(JSON.stringify(f),before);
});

for(const stage of stages)for(const rate of rates)test(stage+' approved upper arcs survive marginal headroom at '+rate,()=>{
 for(const character of Object.keys(CHARACTER) as CharacterId[])for(const clearance of [45,80,120,160,210,260]){
  const e=match(stage,rate,character),f=e.fighters[0];fixedPlatforms(e,[]);Object.assign(f,{x:500,y:e.bounds.top+clearance,vy:0});
  const approved=filterCpuCeilingInput(f,{...idleInput(),special:true,upModifier:true},context(e));
  if(!approved.special)continue;
  Object.assign(e.fighters[1],{x:900,y:e.bounds.top+400,spawnMs:10000});step(e,approved);
  for(let ms=0;ms<1300;ms+=rate){step(e,idleInput());assert.ok(f.y>=e.bounds.top,character+' clearance '+clearance);assert.equal(f.deaths,0);}
 }
});
