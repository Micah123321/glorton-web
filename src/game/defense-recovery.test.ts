import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,STEP_MS,type ControlInput,type Fighter,type MatchConfig,type ProjectileVolley,type SpecialField} from './model';
import {DEFENSE,UPPER_MOTION} from './combat-rules';
import {getStage} from './stage';

// Synthetic in-memory matches; no persistence, services or real account state.
function arena(rate:number,config:Partial<MatchConfig>={}) {
 const e=new ArenaEngine({mode:'versus',characters:['peach','peach'],stocks:9,seed:71,itemFrequency:0,ai:[false,false],rule:'time',timeLimitMs:0,...config},rate);
 e.phase='playing';
 e.platforms=[{id:'floor',x:100,y:200,width:800,height:20,oneWay:true,dx:0,dy:0}];
 (e as unknown as {updatePlatforms:()=>void}).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:350+i*200,y:200,vx:0,vy:0,grounded:true,platformId:'floor',state:'idle',action:'none',spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,superSpecialCooldownMs:999999,downSpecialCooldownMs:999999}));
 return e;
}
const tick=(e:ArenaEngine,input:Partial<ControlInput>={})=>e.step([idleInput(),{...idleInput(),...input}]);
const memory=(e:ArenaEngine)=>e.exportState().memory[1];
function hit(e:ArenaEngine,patch:Record<string,unknown>={}) {
 (e as unknown as {hit:(value:Record<string,unknown>)=>void}).hit({attacker:e.fighters[0],victim:e.fighters[1],damage:5,power:3,angle:45,...patch});
}
function bullet(e:ArenaEngine) {
 const f=e.fighters[1];
 e.projectiles.push({id:9000+e.events.length,kind:'bullet',owner:0,x:f.x,y:f.y-20,vx:0,vy:0,gravity:0,ageMs:0,lifeMs:1000,damage:5,power:3});
}
function bomb(e:ArenaEngine,owner=0):SpecialField {
 const f=e.fighters[1];
 const field:SpecialField={id:800,kind:'peachBomb',owner,x:f.x-20,y:f.y-8,vx:0,vy:0,facing:1,ageMs:0,lifeMs:1550,hitIds:[],platformId:null,offsetX:0,offsetY:0};
 e.specialFields.push(field);return field;
}
function think(e:ArenaEngine):ControlInput {
 return (e as unknown as {think:(f:Fighter,o:Fighter)=>ControlInput}).think(e.fighters[1],e.fighters[0]);
}
function pursue(e:ArenaEngine,kind:'projectile'|'melee') {
 if(kind==='projectile'){bullet(e);tick(e);return;}
 const [a,b]=e.fighters;Object.assign(a,{x:b.x-30,y:b.y,facing:1,hitstopMs:0});
 for(let i=0;i<Math.ceil(200/e.stepMs);i++)e.step([{...idleInput(),punch:i===0},idleInput()]);
}
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,
 String(a)+' != '+String(b));

for(const rate of [25,STEP_MS]) {
 test('later ordinary hit ends shield-break stun rather than inheriting it / '+rate,()=>{
  const e=arena(rate),f=e.fighters[1];f.state='shield';f.shield=5;
  bullet(e);tick(e,{shield:true});assert.equal(f.stunMs,DEFENSE.breakMs);
  bullet(e);tick(e);assert.ok(f.damage>0);assert.equal(memory(e).shieldBreakMs,0);
  assert.ok(f.stunMs<DEFENSE.breakMs-200);assert.equal(f.state,'thrown');
 });
 for(const pursuit of ['projectile','melee'] as const)test('broken-shield down accepts '+pursuit+', ordinary down stays protected / '+rate,()=>{
  const e=arena(rate),f=e.fighters[1];f.state='shield';f.shield=5;
  // Overflow belongs to the breaking contact, even when that contact launches downward.
  hit(e,{angle:270,volley:{maxHits:4,firstHitDamage:10,followupDamage:5,aggregateImpact:true,targets:[]},volleyHits:2});
  assert.equal(memory(e).shieldBreakMs,DEFENSE.breakMs);
  for(let i=0;i<20&&String(f.state)!=='down';i++)tick(e);
  assert.equal(f.state,'down');assert.ok((memory(e).shieldBreakMs??0)>0);
  const damage=f.damage;pursue(e,pursuit);assert.ok(f.damage>damage);assert.equal(memory(e).shieldBreakMs,0);
  const normal=arena(rate),n=normal.fighters[1];n.state='down';n.damage=100;pursue(normal,pursuit);
  assert.equal(n.damage,100);assert.equal(n.state,'down');
 });
 test('same-volley overflow preserves initial break but later contact clears it / '+rate,()=>{
  const e=arena(rate),f=e.fighters[1];f.state='shield';f.shield=5;
  const volley:ProjectileVolley={maxHits:4,firstHitDamage:10,followupDamage:5,aggregateImpact:true,targets:[]};
  hit(e,{volley,volleyHits:2});assert.equal(f.stunMs,1300);assert.equal(f.damage,10);
  tick(e);assert.ok((memory(e).shieldBreakMs??0)<1300);
  hit(e,{volley});assert.equal(memory(e).shieldBreakMs,0);assert.equal(f.damage,15);assert.equal(volley.targets[0].shieldContacts,1);
  assert.equal(volley.targets[0].hits,3);assert.ok(f.stunMs<1300);
 });
 test('exhausted volley does not cancel an unpunished shield break / '+rate,()=>{
  const e=arena(rate),f=e.fighters[1];f.state='shield';f.shield=5;
  const volley:ProjectileVolley={maxHits:1,targets:[]};hit(e,{volley});tick(e);
  const remaining=memory(e).shieldBreakMs;hit(e,{volley});assert.equal(memory(e).shieldBreakMs,remaining);assert.equal(f.damage,0);
 });
 test('real block pushes shield off platform without adding release lock / '+rate,()=>{
  const e=arena(rate),f=e.fighters[1],p=e.platforms[0];
  f.x=p.x+p.width+14-0.1;bullet(e);tick(e,{shield:true});
  assert.equal(f.state,'shield');assert.equal(f.damage,0);assert.ok(f.vx>0);
  while((memory(e).defenseLockMs??0)>rate+1e-7){
   const wasAir=!f.grounded,shield=f.shield;tick(e);
   if(!f.grounded){assert.equal(f.state,'air');if(wasAir)assert.ok(f.shield>=shield);}
  }
  assert.equal(f.grounded,false);assert.equal(f.state,'air');assert.ok((memory(e).defenseLockMs??0)>0);
  const shield=f.shield,lock=memory(e).defenseLockMs!;tick(e,{shield:true});
  assert.equal(f.state,'air');assert.ok(f.shield>=shield);close(memory(e).defenseLockMs??0,Math.max(0,lock-rate));
  tick(e,{left:true,special:true,upModifier:true});
  assert.equal(f.action,'upSpecial');assert.equal(memory(e).defenseLockMs,0);assert.ok(f.vx<0);
  let landed=false;for(let i=0;i<120;i++){tick(e,{left:f.x>880});if(f.grounded){landed=true;break;}}
  assert.ok(landed);assert.equal(f.deaths,0);
 });
 test('grounded voluntary shield release still has release lock / '+rate,()=>{
  const e=arena(rate),f=e.fighters[1];tick(e,{shield:true});tick(e,{left:true});
  assert.equal(memory(e).defenseLockMs,DEFENSE.releaseMs);assert.equal(f.vx,0);assert.equal(f.action,'none');
 });
 for(const level of [8,20])for(const danger of ['mine','bomb'] as const)test('airborne recovery outranks '+danger+' at AI '+level+' / '+rate,()=>{
  const e=arena(rate,{aiLevels:[1,level]}),f=e.fighters[1];
  Object.assign(f,{x:950,y:245,grounded:false,platformId:null,state:'air',jumpCount:2,vy:1,aiCooldownMs:500});
  if(danger==='mine'){const m=e.spawnItem('mine',930,245);Object.assign(m,{state:'attached',owner:0,armed:true});}else bomb(e).x=f.x+60; // Nearby danger, outside the new contact fuse.
  const input=think(e);assert.equal(input.left,true);assert.equal(input.right,false);assert.equal(input.jump,false);assert.equal(input.special,true);assert.equal(input.upModifier,true);
  tick(e,input);assert.equal(f.action,'upSpecial');assert.equal(f.facing,-1);
 });
 test('allied peach bomb does not override ground AI while enemy bomb does / '+rate,()=>{
  const e=arena(rate,{characters:['peach','peach','trash'],teams:[0,1,1],aiLevels:[1,20,1]}),f=e.fighters[1];
  f.aiCooldownMs=1000;bomb(e,2);const allied=think(e);assert.equal(allied.shield,false);assert.equal(allied.jump,false);assert.equal(allied.left,true);
  e.specialFields[0].owner=0;const enemy=think(e);assert.equal(enemy.shield,true);assert.equal(enemy.right,true);assert.equal(enemy.left,false);
 });
 test('high scoring forfeit is excluded from timed sudden death / '+rate,()=>{
  const e=arena(rate,{characters:['peach','peach','trash'],timeLimitMs:rate});
  e.fighters[0].score=e.fighters[1].score=3;Object.assign(e.fighters[2],{stocks:0,score:99,state:'eliminated'});tick(e);
  assert.equal(e.phase,'playing');assert.deepEqual(e.suddenDeath?.participants,[0,1]);assert.equal(e.fighters[2].stocks,0);
 });
 test('timed team scoring keeps online teammates and regular respawns / '+rate,()=>{
  const e=arena(rate,{characters:['peach','peach','trash','coffee'],teams:[0,0,1,1],timeLimitMs:rate*2});
  Object.assign(e.fighters[0],{stocks:0,score:99,state:'eliminated'});
  e.fighters[1].score=3;e.fighters[2].score=4;e.fighters[3].score=0;
  e.fighters[2].x=e.bounds.right+50;tick(e);assert.ok(e.fighters[2].stocks>0);assert.equal(e.fighters[2].score,3);
  tick(e);assert.deepEqual(e.suddenDeath?.participants,[1,2,3]);assert.equal(e.fighters[0].stocks,0);
 });
 for(const stage of ['rooftop','space'] as const) {
  test('peach bomb follows stage gravity with fractional travel / '+stage+' / '+rate,()=>{
   const e=arena(rate,{stage});const field=bomb(e);field.y=0;field.vy=-1.5;
   const gravity=getStage(stage).gravity??.5;
   for(let i=0;i<Math.round(100/rate);i++)tick(e);
   close(field.vy,-1.5+gravity*4);close(field.y,-1.5*4+gravity*.5*4*5);
  });
  for(const character of Object.keys(UPPER_MOTION) as (keyof typeof UPPER_MOTION)[])test('up-special damping follows stage gravity / '+stage+' / '+character+' / '+rate,()=>{
   const e=arena(rate,{stage,characters:['peach',character]}),f=e.fighters[1];
   Object.assign(f,{x:550,y:0,vy:-4,grounded:false,platformId:null,state:'air',jumpCount:2});
   tick(e,{special:true,upModifier:true});assert.equal(f.action,'upSpecial');
   const damping=UPPER_MOTION[character].damping,dt=rate/25,gravity=getStage(stage).gravity??.5;
   const fixed=gravity/(1-damping),decay=Math.pow(damping,dt);
   close(f.vy,fixed+(-4-fixed)*decay);
   close(f.y,damping*fixed*dt+damping*(-4-fixed)*(1-decay)/(1-damping));
  });
 }
}
