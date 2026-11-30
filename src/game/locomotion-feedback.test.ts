import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {originalFighterAnimation} from './original-assets';
import {ArenaPresentation} from './presentation';
import {CHARACTER,STEP_MS,idleInput,type CharacterId} from './model';
const characters=Object.keys(CHARACTER) as CharacterId[];
function match(character:CharacterId='peach',rate=STEP_MS){
 const e=new ArenaEngine({mode:'versus',characters:['peach',character],stocks:9,seed:11,itemFrequency:0},rate);e.phase='playing';
 e.fighters.forEach((f,i)=>Object.assign(f,{x:500+i*30,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',action:'none',spawnMs:0,invulnerableMs:0}));return e;
}
test('coffee runs 25 percent faster than the ball in both forms',()=>{
 const distance=(character:'coffee'|'default',form:'classic'|'double_espresso')=>{
  const e=match(character,25),f=e.fighters[1];Object.assign(f,{form,x:400,y:254.05,platformId:'roof'});e.fighters[0].x=900;
  for(let i=0;i<20;i++)e.step([idleInput(),{...idleInput(),right:true}]);return f.x-400;
 };
 const ball=distance('default','classic');assert.ok(ball>0);
 for(const form of ['classic','double_espresso'] as const)assert.ok(Math.abs(distance('coffee',form)-ball*1.25)<1e-6);
});
for(const rate of [25,STEP_MS]){
 for(const character of characters)test(character+' uses twenty percent faster run speed, immediate reversal and stop at '+rate,()=>{
  const e=match(character,rate),f=e.fighters[1];Object.assign(f,{x:400,y:254.05,platformId:'roof'});e.fighters[0].x=900;
  for(let i=0;i<Math.round(1000/rate);i++)e.step([idleInput(),{...idleInput(),right:true}]);
  assert.ok(Math.abs(f.x-400-384*CHARACTER[character].speed)<1e-6);assert.equal(f.state,'run');
  const end=f.x;e.step([idleInput(),{...idleInput(),left:true}]);assert.ok(f.x<end);assert.equal(f.facing,-1);
  const reversed=f.x;e.step();assert.equal(f.x,reversed);assert.equal(f.vx,0);
 });
 for(const character of characters)for(const airborne of [false,true])test(character+' shows impact then launch from '+(airborne?'air':'ground')+' at '+rate,()=>{
  const e=match(character,rate),[a,f]=e.fighters;
  if(airborne)e.fighters.forEach(v=>Object.assign(v,{y:20,grounded:false,platformId:null}));
  e.step([{...idleInput(),punch:true},idleInput()]);
  while(f.damage===0&&e.timeMs<250)e.step();
  assert.ok(f.damage>0);assert.equal(f.hitAtMs,e.timeMs);assert.equal(f.state,'thrown');assert.ok(f.hitstopMs>0);
  const pose=originalFighterAnimation(f,e.timeMs);assert.equal(pose.state,'takingHit');assert.equal(pose.facing,-1);
  const x=f.x,y=f.y,damage=f.damage;while(f.hitstopMs>0){e.step();assert.equal(f.x,x);assert.equal(f.y,y);}
  assert.equal(originalFighterAnimation(f,e.timeMs).state,'thrown');e.step();assert.ok(f.x>x);assert.equal(f.damage,damage);
 });
}
test('repeated impacts restart reaction frames, including stable presentation copies',()=>{
 const e=match(),f=e.fighters[1],p=new ArenaPresentation();
 const hit=()=> (e as any).hit({attacker:e.fighters[0],victim:f,damage:5,power:3,angle:45});
 e.timeMs=100;hit();p.capture(e);let copy=p.frame(e,1).fighters[1];assert.equal(originalFighterAnimation(copy,100).frame,0);
 assert.ok(originalFighterAnimation(copy,140).frame>1);e.timeMs=150;hit();copy=p.frame(e,1).fighters[1];assert.equal(originalFighterAnimation(copy,150).frame,0);
 assert.equal(originalFighterAnimation(copy,160).frame,.3);
});
test('fractional simulation timestamps do not hold the neutral frame through an entire short impact',()=>{
 const e=match(),f=e.fighters[1];Object.assign(f,{state:'thrown',hitstopMs:7,hitAtMs:3266.6666666666665});
 assert.equal(originalFighterAnimation(f,3300).frame,1);
 assert.equal(Math.floor(originalFighterAnimation(f,3300-1e-4).frame),0);
});
test('leftward launch mirrors the reaction, vertical launch preserves facing, simulation stays unchanged',()=>{
 const e=match(),f=e.fighters[1];Object.assign(f,{state:'thrown',hitstopMs:40,vx:-5,facing:-1,hitAtMs:0});
 assert.equal(originalFighterAnimation(f,0).facing,1);assert.equal(f.facing,-1);
 f.vx=1e-15;assert.equal(originalFighterAnimation(f,0).facing,-1);
 f.hitstopMs=0;f.vx=-5;assert.equal(originalFighterAnimation(f,50).facing,1);
});
test('attacker impact pause preserves attack animation and shield blocks do not start a reaction',()=>{
 const e=match(),[a,f]=e.fighters;Object.assign(a,{action:'punch',actionMs:100,hitstopMs:30});
 assert.equal(originalFighterAnimation(a,100).state,'punchGround');assert.ok(Math.abs(originalFighterAnimation(a,100).frame-3.75)<1e-7);
 f.state='shield';(e as any).hit({attacker:a,victim:f,damage:5,power:3,angle:45});assert.equal(f.hitAtMs,undefined);assert.equal(originalFighterAnimation(f,100).state,'stil');
 f.invulnerableMs=100;f.state='idle';(e as any).hit({attacker:a,victim:f,damage:5,power:3,angle:45});assert.equal(f.hitAtMs,undefined);
});
test('electric and broken-shield reactions use impact time, then return to ordinary poses',()=>{
 const e=match(),f=e.fighters[1];Object.assign(f,{electricMs:200,hitAtMs:50,state:'thrown',hitstopMs:200,action:'special',actionMs:300});
 assert.equal(originalFighterAnimation(f,100).state,'electrocuted');assert.equal(originalFighterAnimation(f,100).frame,1.5);
 Object.assign(f,{electricMs:0,action:'none',state:'hurt',hitstopMs:0,hitAtMs:150});assert.equal(originalFighterAnimation(f,150).state,'takingHit');assert.equal(originalFighterAnimation(f,150).frame,0);
 Object.assign(f,{state:'idle'});assert.equal(originalFighterAnimation(f,200).state,'stil');
});
