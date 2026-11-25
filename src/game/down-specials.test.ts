import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaEngine } from './engine';
import { DOWN_SPECIALS } from './combat-rules';
import { STEP_MS, idleInput, type CharacterId, type ControlInput, type Fighter } from './model';
import { InputBuffer, DEFAULT_BINDINGS } from '../input';

const characters=Object.keys(DOWN_SPECIALS) as CharacterId[];
function match(character:CharacterId,stepMs=STEP_MS,others:CharacterId[]=['peach']) {
 const e=new ArenaEngine({mode:'versus',characters:[character,...others],stocks:5,seed:71,itemFrequency:0},stepMs);
 e.phase='playing';
 e.fighters.forEach((f,i)=>Object.assign(f,{x:500+i*180,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',spawnMs:0,invulnerableMs:0}));
 return e;
}
function step(e:ArenaEngine,ms:number,a:Partial<ControlInput>={},b:Partial<ControlInput>={}) {
 for(let i=0;i<Math.ceil(ms/e.stepMs);i++)e.step([{...idleInput(),...a},{...idleInput(),...b}]);
}
function cast(e:ArenaEngine){step(e,e.stepMs,{down:true,special:true});}
function resetTarget(f:Fighter,x=560){Object.assign(f,{x,y:152.65,vx:0,vy:0,combo:2,grounded:true,platformId:'upper',state:'idle',action:'none',stunMs:0,hitstopMs:0,invulnerableMs:0,spawnMs:0});}

for(const rate of [STEP_MS,25]) {
 for(const character of characters)test(character+' down special has unique output, startup and cooldown at '+rate,()=>{
  const e=match(character,rate),a=e.fighters[0];if(character==='aubergine')a.x=620;cast(e);
  assert.equal(a.action,'downSpecial');assert.equal(a.grounded,true);assert.equal(a.platformId,'upper');assert.equal(a.y,152.65);
  assert.equal(a.downSpecialCooldownMs,DOWN_SPECIALS[character].cooldownMs);assert.equal(a.upSpecialReady,true);
  assert.equal(e.specialFields.length,0);assert.equal(e.projectiles.length,0);
  step(e,230);
  if(character==='coffee'){assert.ok(a.x>535);assert.ok(e.effects.some(f=>f.kind==='coffeeDash'));}
  else if(character==='aubergine'){assert.equal(e.projectiles.filter(p=>p.downSpecial).length,5);assert.ok(e.projectiles.every(p=>p.vx===0&&p.vy>0));}
  else assert.equal(e.specialFields[0]?.kind,({strawberry:'thorns',peach:'peachBomb',trash:'vortex',default:'electric'} as Record<string,string>)[character]);
  assert.equal(a.damage,0);
 });
 test('strawberry thorns expand to both sides and hit each opponent once at '+rate,()=>{
  const e=match('strawberry',rate,['peach','coffee']);e.fighters[1].x=440;e.fighters[2].x=580;cast(e);step(e,550);
  assert.equal(e.fighters[1].damage,24);assert.equal(e.fighters[2].damage,24);assert.equal(e.fighters[0].damage,0);
  resetTarget(e.fighters[1],440);resetTarget(e.fighters[2],580);step(e,200);
  assert.equal(e.fighters[1].damage,24);assert.equal(e.fighters[2].damage,24);
 });
 test('peach bomb warns, settles, detonates once and never hits the owner at '+rate,()=>{
  const e=match('peach',rate),[a,b]=e.fighters;b.x=560;cast(e);step(e,1100);
  assert.equal(b.damage,0);assert.equal(e.events.filter(v=>v.kind==='explosion').length,0);assert.equal(e.specialFields[0]?.platformId,'upper');
  step(e,320);assert.equal(b.damage,30);assert.equal(a.damage,0);assert.equal(e.events.filter(v=>v.kind==='explosion').length,1);
  resetTarget(b,550);step(e,280);assert.equal(b.damage,30);assert.equal(a.damage,0);
 });
 test('trash vortex pulls before releasing a single outward hit at '+rate,()=>{
  const e=match('trash',rate),b=e.fighters[1];b.x=585;cast(e);step(e,500);assert.ok(b.x<565);assert.equal(b.damage,0);
  step(e,500);assert.equal(b.damage,14);assert.ok(b.vx>0);assert.equal(e.fighters[0].damage,0);
 });
 test('coffee dash hits once and stops at solid terrain at '+rate,()=>{
  const e=match('coffee',rate),[a,b]=e.fighters;b.x=575;cast(e);step(e,430);assert.equal(b.damage,30);assert.equal(a.damage,0);
  const w=match('coffee',rate);Object.assign(w.fighters[0],{x:850,y:254.05,grounded:true,platformId:'roof'});Object.assign(w.fighters[1],{x:940,y:254.05,platformId:'roof'});
  cast(w);step(w,450);const wall=w.platforms.find(p=>p.id==='right-block')!;assert.ok(w.fighters[0].x<=wall.x-14+.01);assert.equal(w.fighters[1].damage,0);
 });
 test('ball electric field stuns once and can hit a later entrant at '+rate,()=>{
  const e=match('default',rate),b=e.fighters[1];b.x=560;cast(e);step(e,250);assert.equal(b.damage,20);assert.ok((b.electricMs??0)>0);
  resetTarget(b,560);step(e,400);assert.equal(b.damage,20);
  const late=match('default',rate);cast(late);step(late,500);assert.equal(late.fighters[1].damage,0);resetTarget(late.fighters[1],580);step(late,rate);assert.equal(late.fighters[1].damage,20);
 });
 test('sword rain mirrors summon position and collides with platforms while falling at '+rate,()=>{
  for(const facing of [1,-1] as const){const e=match('aubergine',rate);e.fighters[0].facing=facing;e.fighters[1].x=850;cast(e);step(e,220);
   assert.equal(e.projectiles.length,5);assert.ok(e.projectiles.every(p=>p.vx===0&&p.vy>0&&(p.x-e.fighters[0].x)*facing>=64));
   const p=e.projectiles[0];Object.assign(p,{x:600,y:140,vx:0,vy:30});step(e,rate);assert.ok(!e.projectiles.includes(p));
   step(e,2500);assert.equal(e.projectiles.length,0);assert.equal(e.fighters[0].damage,0);
  }
 });
}

test('directional cooldown is independent of up special, landing, hitstop, pause and hit reset',()=>{
 const e=match('peach'),a=e.fighters[0];cast(e);step(e,650);const before=a.downSpecialCooldownMs;e.paused=true;step(e,400);assert.equal(a.downSpecialCooldownMs,before);
 e.paused=false;a.hitstopMs=100;step(e,100);assert.ok(a.downSpecialCooldownMs<before-80);
 step(e,200);step(e,STEP_MS,{special:true,upModifier:true});assert.equal(a.action,'upSpecial');assert.ok(a.downSpecialCooldownMs>0);assert.equal(a.upSpecialReady,false);
});
test('repress during cooldown does not fall through a platform or fire ordinary special',()=>{
 const e=match('peach'),a=e.fighters[0];cast(e);step(e,650);step(e,STEP_MS,{down:true,special:true});
 assert.equal(a.action,'none');assert.equal(a.grounded,true);assert.equal(a.y,152.65);assert.equal(e.projectiles.length,0);
});
test('holding special never auto recasts after cooldown; a new press works',()=>{
 const e=match('strawberry'),a=e.fighters[0];cast(e);step(e,6500,{special:true});assert.equal(a.action,'none');assert.equal(a.downSpecialCooldownMs,0);
 step(e,STEP_MS);cast(e);assert.equal(a.action,'downSpecial');
});
test('all six skills preserve air jumps and never restore up-special availability',()=>{
 for(const c of characters){const e=match(c),a=e.fighters[0];Object.assign(a,{y:20,grounded:false,platformId:null,jumpCount:2,upSpecialReady:false});cast(e);assert.equal(a.action,'downSpecial');assert.equal(a.downSpecialCooldownMs,DOWN_SPECIALS[c].cooldownMs);assert.equal(a.upSpecialReady,false);assert.equal(a.jumpCount,2);}
});
test('windup can be interrupted without releasing a skill or refunding cooldown',()=>{
 const e=match('peach');e.fighters[1].x=530;e.fighters[1].facing=-1;step(e,STEP_MS,{down:true,special:true},{punch:true});step(e,240,{},{});
 assert.equal(e.specialFields.length,0);assert.notEqual(e.fighters[0].action,'downSpecial');assert.ok(e.fighters[0].downSpecialCooldownMs>0);
});
test('shield, team, dodge, invulnerability and star protect against every area skill',()=>{
 for(const c of ['strawberry','peach','trash','default'] as const)for(const protection of ['shield','team','dodge','invulnerability','star']){
  const e=match(c),[a,b]=e.fighters;b.x=540;
  if(protection==='team'){a.team=b.team=0;e.config.rule='time';e.config.timeLimitMs=0;}
  if(protection==='invulnerability')b.invulnerableMs=4000;
  if(protection==='star')b.starMs=4000;
  if(protection==='dodge'){b.state='dodge';b.action='dodge';b.actionMs=-2000;}
  cast(e);step(e,1700,{},protection==='shield'?{shield:true}:{});assert.equal(b.damage,0,c+' '+protection);assert.equal(a.damage,0);
 }
});
test('vortex does not pull shielded or allied fighters and fields cannot hit through solid walls',()=>{
 for(const protection of ['shield','team']){const e=match('trash'),[a,b]=e.fighters;b.x=580;if(protection==='team'){a.team=b.team=0;e.config.rule='time';e.config.timeLimitMs=0;}cast(e);step(e,500,{},protection==='shield'?{shield:true}:{});assert.equal(b.x,580);}
 const e=match('default');Object.assign(e.fighters[0],{x:850,y:254.05,grounded:true,platformId:'roof'});Object.assign(e.fighters[1],{x:940,y:254.05,grounded:true,platformId:'roof'});cast(e);step(e,900);assert.equal(e.fighters[1].damage,0);
});
test('respawn preserves cooldown while tutorial reset and match end clean fields',()=>{
 const e=match('peach');cast(e);step(e,250);assert.equal(e.specialFields.length,1);const cooldown=e.fighters[0].downSpecialCooldownMs;e.fighters[0].y=e.bounds.bottom+1;step(e,STEP_MS);assert.equal(e.specialFields.length,0);assert.ok(Math.abs(e.fighters[0].downSpecialCooldownMs-(cooldown-STEP_MS))<1e-6);
 const t=match('default');t.config.mode='tutorial';cast(t);step(t,250);t.resetTutorial();assert.equal(t.specialFields.length,0);assert.ok(t.fighters.every(f=>f.downSpecialCooldownMs===0));
 const end=match('default');end.config.rule='time';end.config.timeLimitMs=1;end.remainingMs=500;end.fighters[0].score=1;cast(end);step(end,600);assert.equal(end.phase,'finished');assert.equal(end.specialFields.length,0);
});
test('event-time down modifier survives a quick release and works for all four custom seats',()=>{
 const bindings=structuredClone(DEFAULT_BINDINGS);bindings[0].down='KeyX';const buffer=new InputBuffer(bindings);
 bindings.forEach(b=>{buffer.feed(b.down,true,10);buffer.feed(b.special,true,15);buffer.feed(b.down,false,20);buffer.feed(b.special,false,21);});
 const sampled=buffer.sample(40);assert.ok(sampled.every(s=>s.special&&s.downModifier&&!s.down));
 const e=new ArenaEngine({mode:'versus',characters:['strawberry','peach','trash','coffee'],stocks:3,seed:9});e.phase='playing';e.fighters.forEach((f,i)=>Object.assign(f,{x:430+i*65,y:152.65,state:'idle',spawnMs:0,invulnerableMs:0,grounded:true,platformId:'upper'}));e.step(sampled);assert.ok(e.fighters.every(f=>f.action==='downSpecial'));
});

test('down chord spans input samples without dropping through; down alone still drops after its window',()=>{
 const e=match('peach'),b=new InputBuffer();b.feed('KeyS',true,0);e.step(b.sample(20));assert.equal(e.fighters[0].grounded,true);
 e.step(b.sample(60));b.feed('KeyK',true,65);e.step(b.sample(80));assert.equal(e.fighters[0].action,'downSpecial');assert.equal(e.fighters[0].grounded,true);
 const drop=match('peach'),keys=new InputBuffer();keys.feed('KeyS',true,0);drop.step(keys.sample(50));assert.equal(drop.fighters[0].grounded,true);drop.step(keys.sample(110));assert.equal(drop.fighters[0].grounded,false);assert.ok(drop.fighters[0].y>152.65);
});
test('coffee dash detects an opponent crossing the whole fighter between frames',()=>{
 for(const rate of [STEP_MS,25]){const e=match('coffee',rate),[a,b]=e.fighters;Object.assign(a,{y:100,grounded:false,platformId:null});cast(e);step(e,100);
 Object.assign(b,{x:620,y:a.y,grounded:false,platformId:null,state:'hurt',stunMs:1000,vx:-240,vy:0});step(e,rate);assert.equal(b.damage,30);assert.equal(a.damage,0);}
});
