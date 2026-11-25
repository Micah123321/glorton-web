import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {STEP_MS,CHARACTER,type CharacterId,type Fighter,idleInput} from './model';
import {DOWN_SPECIALS} from './combat-rules';
function match(character:CharacterId,rate=STEP_MS,seed=1,level=5){
 const e=new ArenaEngine({mode:'versus',characters:[character,'peach'],ai:[true,false],aiLevels:[level,1],stocks:99,seed,itemFrequency:0},rate);e.phase='playing';
 e.fighters.forEach((f,i)=>Object.assign(f,{x:580+i*75,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',spawnMs:0,invulnerableMs:0}));return e;
}
function run(e:ArenaEngine,ms:number){for(let i=0;i<Math.ceil(ms/e.stepMs);i++)e.step();}
for(const rate of [STEP_MS,25])for(const c of Object.keys(CHARACTER) as CharacterId[])test(c+' AI prioritizes ready down special and emits it at '+rate,()=>{
 for(const seed of [1,2,42,991]){const e=match(c,rate,seed),f=e.fighters[0];if(c==='aubergine')e.fighters[1].x=f.x+120;e.step();assert.equal(f.action,'downSpecial',c+' seed '+seed);assert.equal(f.facing,1);assert.equal(f.downSpecialCooldownMs,DOWN_SPECIALS[c].cooldownMs);assert.equal(f.platformId,'upper');run(e,250);assert.ok(e.events.some(v=>v.kind==='shoot'&&v.player===0));}
});
test('coffee dash and aubergine rain use their actual forward target ranges',()=>{
 for(const c of ['coffee','aubergine'] as const)for(const facing of [-1,1] as const){const e=match(c),f=e.fighters[0];f.x=c==='aubergine'?(facing===1?450:760):580;e.fighters[1].x=f.x+(c==='coffee'?145:120)*facing;if(c==='aubergine'){e.platforms=[];const planner=e as unknown as {downSpecialFacing(a:Fighter,b:Fighter):number|null};assert.equal(planner.downSpecialFacing(f,e.fighters[1]),facing);}else{e.step();assert.equal(f.action,'downSpecial',c+' '+facing);assert.equal(f.facing,facing);}}
});
test('busy attack, stun and hitstop never spend AI attack decisions or consume a ready skill',()=>{
 for(const kind of ['action','stun','hitstop','grabbed']){const e=match('peach'),f=e.fighters[0];
  if(kind==='action'){f.action='punch';f.actionMs=150;f.state='attack';}
  if(kind==='stun'){f.stunMs=100;f.state='hurt';}
  if(kind==='hitstop')f.hitstopMs=100;
  if(kind==='grabbed'){f.state='grabbed';Object.assign(e.fighters[1],{state:'attack',action:'backThrow',targetId:f.id,actionMs:0});}
  e.step();assert.equal(f.aiCooldownMs,0,kind);assert.equal(f.downSpecialCooldownMs,0,kind);
  Object.assign(f,{action:'none',actionMs:0,state:'idle',stunMs:0,hitstopMs:0});if(kind==='grabbed'){Object.assign(f,{x:580,y:152.65,grounded:true,platformId:'upper'});Object.assign(e.fighters[1],{x:655,y:152.65,state:'idle',action:'none',targetId:null});}e.step();assert.equal(f.action,'downSpecial',kind);
 }
});
test('skill starts on the first free decision even after the previous ordinary special held its input edge',()=>{
 const e=match('peach'),f=e.fighters[0];f.downSpecialCooldownMs=100;f.superSpecialCooldownMs=10000;e.fighters[1].x=800;e.config.ai![0]=false;e.step([{...idleInput(),special:true}]);e.config.ai![0]=true;assert.equal(f.action,'special');
 run(e,500);Object.assign(e.fighters[1],{x:f.x+75,y:152.65,grounded:true,platformId:'upper',state:'idle',invulnerableMs:0,stunMs:0,hitstopMs:0});
 for(let i=0;i<Math.ceil(1200/e.stepMs);i++){Object.assign(e.fighters[1],{x:f.x+75,y:f.y,vx:0,vy:0,state:'idle',action:'none',grounded:true,platformId:f.platformId,invulnerableMs:0,stunMs:0,hitstopMs:0});e.step();if(String(f.action)==='downSpecial')return;}assert.fail('ready skill was not used after the locked action');
});
test('AI respects actual cooldown and reuses down specials when ready without spamming',()=>{
 const e=match('strawberry'),f=e.fighters[0];e.step();const first=e.timeMs;
 // Keep a synthetic target in range between independent opportunities.
 for(let i=0;i<Math.ceil(7000/e.stepMs);i++){
  const b=e.fighters[1];Object.assign(b,{x:f.x+75,y:f.y,vx:0,vy:0,state:'idle',action:'none',grounded:true,platformId:f.platformId,invulnerableMs:0,stunMs:0,hitstopMs:0});
  const before=f.action;e.step();if(before!=='downSpecial'&&f.action==='downSpecial'){assert.ok(e.timeMs-first>=6000);return;}
 }
 assert.fail('AI did not reuse its ready skill');
});
test('AI keeps difficulty reaction delay, rather than starting skills every simulation tick',()=>{
 for(const level of [1,20]){const e=match('peach',STEP_MS,7,level),f=e.fighters[0];f.aiCooldownMs=180;run(e,150);assert.notEqual(f.action,'downSpecial');run(e,50);assert.equal(f.action,'downSpecial');}
});
test('immune targets, teammates, obstructed targets and distant actors do not waste the new skill',()=>{
 for(const kind of ['invulnerable','star','dodge','team','far','wall']){const e=match('default'),[a,b]=e.fighters;
  if(kind==='invulnerable')b.invulnerableMs=3000;
  if(kind==='star')b.starMs=3000;
  if(kind==='dodge'){b.state='dodge';b.action='dodge';b.actionMs=-1000;}
  if(kind==='team'){a.team=b.team=1;}
  if(kind==='far')b.x=1000;
  if(kind==='wall'){Object.assign(a,{x:850,y:254.05,platformId:'roof'});Object.assign(b,{x:940,y:254.05,platformId:'roof'});}
  e.step();assert.notEqual(a.action,'downSpecial',kind);assert.equal(a.downSpecialCooldownMs,0,kind);
 }
});
test('coffee avoids dashing off its platform and eggplant rejects a low ceiling',()=>{
 const edge=match('coffee');edge.fighters[0].x=760;edge.fighters[1].x=805;edge.step();assert.notEqual(edge.fighters[0].action,'downSpecial');
 const e=match('aubergine'),[a,b]=e.fighters;Object.assign(a,{x:500,y:230,grounded:true,platformId:'roof'});Object.assign(b,{x:650,y:230});
 const planner=e as unknown as {downSpecialFacing(a:Fighter,b:Fighter):number|null};
 e.platforms.push({id:'ceiling',x:450,y:185,width:400,height:10,oneWay:false,dx:0,dy:0});assert.equal(planner.downSpecialFacing(a,b),null);
});
test('return to stage and jump recovery keep priority over offensive down specials',()=>{
 const e=match('coffee'),[a,b]=e.fighters;Object.assign(a,{x:1000,y:270,grounded:false,platformId:null,jumpCount:2,vy:4});Object.assign(b,{x:980,y:270,grounded:false,platformId:null});e.step();assert.equal(a.action,'upSpecial');assert.ok(a.vx<0);assert.equal(a.downSpecialCooldownMs,0);
});
test('four-player AI can use an in-range enemy while its current target is far away',()=>{
 const e=new ArenaEngine({mode:'versus',characters:['default','peach','coffee','trash'],ai:[true,false,false,false],teams:[0,1,0,1],stocks:5,seed:4});e.phase='playing';
 e.fighters.forEach((f,i)=>Object.assign(f,{x:[580,850,590,650][i],y:152.65,vx:0,vy:0,state:'idle',grounded:true,platformId:'upper',invulnerableMs:0,spawnMs:0}));
 e.fighters[0].aiTargetId=1;e.fighters[0].aiCooldownMs=e.stepMs;e.step();assert.equal(e.fighters[0].action,'downSpecial');assert.equal(e.fighters[0].aiTargetId,3);run(e,350);assert.equal(e.fighters[2].damage,0);assert.ok(e.fighters[3].damage>0);
});
test('same inputs and seed preserve deterministic AI decision traces',()=>{
 const a=match('trash',STEP_MS,33),b=match('trash',STEP_MS,33);for(let i=0;i<1200;i++){a.step([idleInput(),idleInput()]);b.step([idleInput(),idleInput()]);}assert.deepEqual(a.fighters,b.fighters);assert.deepEqual(a.specialFields,b.specialFields);
});

test('ready short-range skills approach a same-platform target instead of stalling on ordinary shots',()=>{
 for(const c of ['strawberry','peach','trash','coffee','default'] as const){const e=match(c),a=e.fighters[0];a.superSpecialCooldownMs=10000;a.x=480;e.fighters[1].x=700;let used=false;for(let i=0;i<Math.ceil(2500/e.stepMs);i++){e.step();if(a.action==='downSpecial'){used=true;break;}}assert.equal(used,true,c);}
});

test('the first decision after an ordinary special ends has a fresh special edge',()=>{
 const e=match('peach'),f=e.fighters[0];f.downSpecialCooldownMs=100;f.superSpecialCooldownMs=10000;e.fighters[1].x=800;e.config.ai![0]=false;e.step([{...idleInput(),special:true}]);e.config.ai![0]=true;assert.equal(f.action,'special');
 Object.assign(f,{actionMs:400-e.stepMs,aiCooldownMs:0,downSpecialCooldownMs:0,fired:true});Object.assign(e.fighters[1],{x:f.x+75,vx:0,invulnerableMs:0});e.step();assert.equal(f.action,'none');e.step();assert.equal(f.action,'downSpecial');
});
