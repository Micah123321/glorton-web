import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {CHARACTER,STEP_MS,idleInput,type CharacterId,type ControlInput,type ProjectileVolley} from './model';
import {DEFENSE,HIT_REACTION,SUPER_SPECIALS,hitstunDuration} from './combat-rules';
import {cleanInput,predictInput} from '../online-protocol';
import {mergeControls} from '../touch-input';

function arena(rate=STEP_MS,character:CharacterId='peach') {
 const e=new ArenaEngine({mode:'versus',characters:[character,'peach'],stocks:5,seed:71,itemFrequency:0,ai:[false,false],rule:'time',timeLimitMs:0},rate);
 e.phase='playing';e.platforms=[{id:'floor',x:100,y:200,width:900,height:20,oneWay:true,dx:0,dy:0}];
 (e as any).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:400+i*200,y:200,vx:0,vy:0,facing:1,grounded:true,platformId:'floor',state:'idle',action:'none',spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0}));
 return e;
}
const tick=(e:ArenaEngine,a:Partial<ControlInput>={},b:Partial<ControlInput>={})=>e.step([{...idleInput(),...a},{...idleInput(),...b}]);
const hit=(e:ArenaEngine,patch:Record<string,unknown>={})=>(e as any).hit({attacker:e.fighters[0],victim:e.fighters[1],damage:5,power:3,angle:45,...patch});
const run=(e:ArenaEngine,ms:number,a:Partial<ControlInput>={},b:Partial<ControlInput>={})=>{for(let n=0;n<Math.ceil(ms/e.stepMs-1e-8);n++)tick(e,a,b);};

for(const rate of [STEP_MS,25]) {
 test('block push, lock, release and break punishment '+rate,()=>{
  const e=arena(rate),b=e.fighters[1];b.state='shield';hit(e);assert.equal(b.shield,94);assert.equal(b.damage,0);assert.ok(b.vx>0);
  const x=b.x;tick(e,{}, {punch:true});assert.equal(b.action,'none');assert.ok(b.x>x);
  run(e,120);assert.equal(b.action,'none');tick(e,{}, {punch:true,punchPressed:true});run(e,100);assert.equal(b.action,'punch');
  b.state='shield';b.action='none';b.shield=5;hit(e);assert.equal(b.shield,0);assert.equal(b.stunMs,1300);
  run(e,1000,{}, {punch:true,shield:true});assert.equal(b.state,'hurt');assert.equal(b.action,'none');assert.ok(b.stunMs>250);
 });
 test('holding full shield lasts five seconds and must be released after break '+rate,()=>{
  const e=arena(rate),a=e.fighters[0];run(e,5000,{shield:true});assert.equal(a.shield,0);assert.equal(a.state,'hurt');run(e,1500,{shield:true});assert.notEqual(a.state,'shield');
 });
 test('back throw captures a shielding opponent '+rate,()=>{
  const e=arena(rate),[a,b]=e.fighters;b.x=a.x-12;b.state='shield';tick(e,{punch:true},{shield:true});
  for(let n=0;n<15&&String(b.state)!=='grabbed';n++)tick(e,{}, {shield:true});assert.equal(b.state,'grabbed');assert.equal(a.action,'backThrow');
 });
 test('every fighter rolls faster than running and is vulnerable for last 100ms '+rate,()=>{
  for(const character of Object.keys(CHARACTER) as CharacterId[]){
   const e=arena(rate,character),a=e.fighters[0];tick(e,{shield:true,right:true});assert.ok(a.vx>8*CHARACTER[character].speed*1.2);
   Object.assign(e.fighters[1],{state:'dodge',action:'dodge',actionMs:299});hit(e);assert.equal(e.fighters[1].damage,0);
   e.fighters[1].actionMs=300;assert.equal((e as any).projectileTarget(a,e.fighters[1]),true);hit(e);assert.equal(e.fighters[1].damage,5);
  }
 });
 test('defense and dodge taps survive late recovery without stale direction '+rate,()=>{
  for(const dodge of [false,true]){const e=arena(rate),a=e.fighters[0];a.hitstopMs=50;tick(e,{shield:true,left:dodge});while(a.hitstopMs>0)tick(e);tick(e);assert.equal(a.state,dodge?'dodge':'shield');if(dodge)assert.ok(a.vx<0);}
 });
 test('buffer replay preserves current down while retaining captured special intent '+rate,()=>{
  const e=arena(rate),a=e.fighters[0];Object.assign(a,{y:20,grounded:false,platformId:null,hitstopMs:50});tick(e,{special:true,downModifier:false,superDirection:0});while(a.hitstopMs>0)tick(e);tick(e,{down:true});assert.equal(a.action,'special');assert.equal(a.vy,8);assert.equal(a.downSpecialCooldownMs,0);
 });
 test('air hitstun has damping, bounded DI and a soft cap '+rate,()=>{
  const samples:number[]=[];
  for(const dir of [-1,0,1]){const e=arena(rate);e.platforms=[];e.fighters[1].y=-50;hit(e,{damage:120,power:8,angle:0});const b=e.fighters[1],initial=b.vx;assert.ok(b.stunMs<=900);b.hitstopMs=0;run(e,200,{}, {left:dir<0,right:dir>0});samples.push(b.vx);if(!dir)assert.ok(b.vx<initial);assert.ok(Math.abs(b.vx-samples[0])<=4.01);}
  assert.ok(samples[0]<samples[1]&&samples[1]<samples[2]);assert.ok(hitstunDuration(100)<=900);
 });
 test('solid-wall knockback loses half horizontal speed '+rate,()=>{
  const e=arena(rate),b=e.fighters[1];e.platforms=[{id:'wall',x:650,y:0,width:20,height:300,oneWay:false,dx:0,dy:0}];Object.assign(b,{x:630,y:100,grounded:false,state:'thrown',stunMs:500,vx:20,vy:0});tick(e);assert.ok(b.vx<0&&Math.abs(b.vx)<10.01);
 });
 test('one-frame landing retains ringout credit; three seconds expires it '+rate,()=>{
  const e=arena(rate),[a,b]=e.fighters;b.lastAttacker=0;tick(e);assert.equal(b.lastAttacker,0);b.x=e.bounds.right+20;tick(e);assert.equal(a.kills,1);assert.equal(a.score,1);
  const old=arena(rate);old.fighters[1].lastAttacker=0;run(old,3000+rate);assert.equal(old.fighters[1].lastAttacker,null);old.fighters[1].x=old.bounds.right+20;tick(old);assert.equal(old.fighters[0].kills,0);
 });
 test('new attacker replaces credit and respawn clears reaction memory '+rate,()=>{
  const e=arena(rate);e.fighters[1].lastAttacker=1;tick(e);hit(e);assert.equal(e.fighters[1].lastAttacker,0);assert.equal(e.exportState().memory[1].creditExpiresMs,undefined);
  e.fighters[1].x=e.bounds.right+20;tick(e);const m=e.exportState().memory[1];assert.equal(e.fighters[1].lastAttacker,null);assert.equal(m.creditExpiresMs,undefined);assert.equal(m.diOffset,0);assert.equal(m.defenseLockMs,0);
 });
 test('opening half cooldown and effective ordinary damage reward both combatants '+rate,()=>{
  const e=arena(rate),[a,b]=e.fighters;assert.equal(a.superSpecialCooldownMs,8000);hit(e,{damage:20});assert.equal(a.superSpecialCooldownMs,7300);assert.equal(b.superSpecialCooldownMs,7700);
  const shield=arena(rate);shield.fighters[1].state='shield';hit(shield,{damage:20});assert.equal(shield.fighters[0].superSpecialCooldownMs,8000);
  const ultimate=arena(rate);hit(ultimate,{damage:40,superHit:true});assert.equal(ultimate.fighters[0].superSpecialCooldownMs,8000);assert.equal(ultimate.fighters[1].superSpecialCooldownMs,8000);
 });
 test('all ultimate openers remove at least half a shield '+rate,()=>{
  for(const character of Object.keys(SUPER_SPECIALS) as CharacterId[]){const e=arena(rate,character),b=e.fighters[1];b.state='shield';hit(e,{damage:SUPER_SPECIALS[character].damage,power:SUPER_SPECIALS[character].power,superHit:true});assert.ok(b.shield<=50,character);assert.equal(b.damage,0);}
 });
 test('sword shield opener is consumed once and overflow retains break stun '+rate,()=>{
  const e=arena(rate),b=e.fighters[1];b.state='shield';const volley:ProjectileVolley={maxHits:15,firstHitDamage:41.4,followupDamage:16.1,aggregateImpact:true,targets:[]};
  hit(e,{damage:41.4,power:4,superHit:true,volley});assert.ok(Math.abs(b.shield-37.9)<1e-7);
  hit(e,{damage:41.4,power:4,superHit:true,volley});assert.ok(Math.abs(b.shield-13.75)<1e-7);assert.equal(b.damage,0);
  hit(e,{damage:41.4,power:4,superHit:true,volley,volleyHits:2});assert.equal(b.shield,0);assert.ok(b.damage>0);assert.equal(b.stunMs,1300);assert.equal(volley.targets[0].shieldContacts,3);
 });
 test('single-key ultimate, chain cut-ins and snapshot replay '+rate,()=>{
  const e=arena(rate);e.fighters.forEach(f=>f.superSpecialCooldownMs=0);tick(e,{special:true,specialPressed:true,superPressed:true});assert.equal(e.effects.find(f=>f.kind==='superCast')?.lifeMs,500);run(e,500);
  tick(e,{}, {special:true,specialPressed:true,superPressed:true});assert.equal(e.effects.find(f=>f.kind==='superCast')?.lifeMs,100);
  const restored=arena(rate);restored.importState(JSON.parse(JSON.stringify(e.exportState())));for(let n=0;n<45;n++){tick(e);tick(restored);assert.equal(e.stateHash(),restored.stateHash());}
 });
 test('shield-break sword overflow cannot be escaped by landing and getup '+rate,()=>{
  const e=arena(rate),b=e.fighters[1];b.state='shield';b.shield=10;
  hit(e,{damage:41.4,power:4,superHit:true,volley:{maxHits:15,firstHitDamage:41.4,followupDamage:16.1,aggregateImpact:true,targets:[]},volleyHits:2});
  assert.equal(b.stunMs,1300);Object.assign(b,{state:'down',grounded:true,vy:0,vx:0,stunMs:120,hitstopMs:0});
  run(e,1200,{}, {punch:true});assert.equal(b.action,'none');assert.equal(b.state,'down');
  run(e,250,{}, {punch:true,punchPressed:true});assert.equal(b.action,'getup');
 });
 test('self damage does not renew landed opponent credit '+rate,()=>{
  const e=arena(rate),[a,b]=e.fighters;b.lastAttacker=0;tick(e);run(e,2900);const expiry=e.exportState().memory[1].creditExpiresMs;
  hit(e,{attacker:b,damage:20,power:2});assert.equal(e.exportState().memory[1].creditExpiresMs,expiry);run(e,200);b.x=e.bounds.right+20;tick(e);assert.equal(a.kills,0);
 });
 test('landing-frame defense tap buffers a dodge with its original direction '+rate,()=>{
  const e=arena(rate),a=e.fighters[0];Object.assign(a,{grounded:false,platformId:null,state:'air',y:199,vy:3});tick(e,{shield:true,right:true});assert.equal(a.grounded,true);tick(e);assert.equal(a.action,'dodge');assert.ok(a.vx>0);
 });
 test('simultaneous ultimates share one full cut-in and both lock starting direction '+rate,()=>{
  const e=arena(rate);e.fighters.forEach(f=>f.superSpecialCooldownMs=0);const fire={special:true,specialPressed:true,superPressed:true};tick(e,fire,fire);assert.deepEqual(e.effects.filter(f=>f.kind==='superCast').map(f=>f.lifeMs),[500,500]);run(e,150);tick(e,{left:true},{left:true});assert.ok(e.effects.filter(f=>f.kind==='superCast').every(f=>f.facing===1));assert.ok(e.fighters.every(f=>f.facing===1));assert.equal(e.timeMs,rate);
 });
 test('single-key ultimate preserves its captured direction through recovery '+rate,()=>{
  const e=arena(rate),a=e.fighters[0];a.superSpecialCooldownMs=0;a.hitstopMs=50;tick(e,{special:true,specialPressed:true,superPressed:true,superDirection:-1});while(a.hitstopMs>0)tick(e,{right:true});tick(e,{right:true});assert.equal(a.action,'superSpecial');assert.equal(a.facing,-1);assert.equal(e.events.filter(v=>v.kind==='superCast').length,1);
 });
 test('super pencil projectile never refunds its caster '+rate,()=>{
  const e=arena(rate,'aubergine'),a=e.fighters[0];e.projectiles.push({id:99,kind:'pencil',owner:0,x:580,y:180,vx:50,vy:0,ageMs:0,lifeMs:500,damage:41.4,power:4,gravity:0,rainSuper:true});tick(e);assert.ok(e.fighters[1].damage>0);assert.ok(Math.abs(a.superSpecialCooldownMs!-(7000-rate))<1e-7);
 });
}
test('single-key ultimate survives touch merge, transport and prediction drops its edge',()=>{
 const c={...idleInput(),special:true,specialPressed:true,superPressed:true};assert.equal(mergeControls(c,idleInput()).superPressed,true);const wire=cleanInput(c)!;assert.equal(wire.superPressed,true);assert.equal(predictInput(wire).superPressed,false);assert.equal(cleanInput({...c,superPressed:1}),null);
});
