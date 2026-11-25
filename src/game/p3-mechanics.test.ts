import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,STEP_MS,type MatchConfig,type Fighter,type ControlInput} from './model';

// All fixtures are synthetic in-memory matches; no service or storage imports.
function match(config:Partial<MatchConfig>={},rate=25){
 const e=new ArenaEngine({mode:'versus',characters:['strawberry','peach'],stocks:9,seed:41,ai:[false,false],itemFrequency:0,...config},rate);
 e.phase='playing';const p=e.platforms.find(p=>p.id==='roof')!;
 e.fighters.forEach((f,i)=>Object.assign(f,{x:350+i*150,y:p.y,platformId:p.id,grounded:true,state:'idle',action:'none',spawnMs:0,invulnerableMs:0,superSpecialCooldownMs:999999,downSpecialCooldownMs:999999}));return e;
}
function out(e:ArenaEngine,id:number){Object.assign(e.fighters[id],{x:e.bounds.right+50,voidMs:0,lastAttacker:0});}
function think(e:ArenaEngine){return e as unknown as {think:(f:Fighter,o:Fighter)=>ControlInput;memory:{aiShieldUntilMs?:number}[]};}
for(const rate of [STEP_MS,25])for(const [frequency,interval] of [[1,20000],[2,15000],[3,11000],[4,8000],[5,5000]])test('explicit item interval '+frequency+' at '+rate,()=>{
 const e=match({itemFrequency:frequency},rate);for(let i=0;i<Math.round(interval/rate)-1;i++)e.step();assert.equal(e.events.filter(x=>x.kind==='itemSpawn').length,0);e.step();assert.equal(e.events.filter(x=>x.kind==='itemSpawn').length,1);
 for(let i=0;i<Math.round(interval/rate);i++)e.step();assert.equal(e.events.filter(x=>x.kind==='itemSpawn').length,2);
});
for(const action of ['runPunch','airPunch'] as const)test(action+' picks up waiting items during its active frames',()=>{
 const e=match(),f=e.fighters[0];Object.assign(f,{action,state:'attack',actionMs:100,actionFrame:4,grounded:action!=='airPunch'});const item=e.spawnItem('mine',f.x,f.y-15);e.step();assert.equal(f.heldItem,'mine');assert.equal(item.heldBy,0);
});
test('deployed mine expires at 18 seconds independently of pickup age',()=>{
 const e=match(),item=e.spawnItem('mine',950,e.fighters[0].y);Object.assign(item,{state:'attached',owner:0,activeMs:17950,ageMs:90000,armed:true});e.step();assert.ok(e.items.includes(item));e.step();assert.ok(!e.items.includes(item));assert.equal(e.explosions.length,0);
});
test('every fifth endurance defeat awards a single small heal and stage notice',()=>{
 const e=match({mode:'endurance'});e.fighters[0].damage=37;
 for(let k=1;k<=10;k++){out(e,1);e.step();assert.equal(e.enduranceKills,k);assert.equal(e.enduranceStage,Math.floor(k/5)+1);}
 assert.equal(e.fighters[0].damage,17);assert.equal(e.enduranceStageHeal,10);assert.equal(e.enduranceStageNoticeMs,3000);assert.equal(e.events.filter(x=>x.kind==='enduranceStage').length,2);
 const state=JSON.parse(JSON.stringify(e.exportState())),restored=match();restored.importState(state);assert.equal(restored.stateHash(),e.stateHash());
});
for(const rate of [STEP_MS,25])test('timed tie restricts sudden death and roundtrips deterministically at '+rate,()=>{
 const e=match({characters:['strawberry','peach','trash'],rule:'time',timeLimitMs:rate},rate);e.fighters[0].score=e.fighters[1].score=3;e.fighters[2].score=-1;e.step();
 assert.equal(e.phase,'playing');assert.deepEqual(e.suddenDeath?.participants,[0,1]);assert.equal(e.remainingMs,30000);assert.equal(e.suddenDeath?.remainingMs,30000);assert.deepEqual(e.fighters.map(f=>f.stocks),[1,1,0]);assert.equal(e.fighters[0].damage,150);assert.equal(e.fighters[1].damage,150);
 const restored=match({},rate);restored.importState(JSON.parse(JSON.stringify(e.exportState())));for(let i=0;i<90;i++){e.step();restored.step();assert.equal(restored.stateHash(),e.stateHash());}
 out(e,1);out(restored,1);e.step();restored.step();assert.equal(restored.stateHash(),e.stateHash());assert.equal(e.phase,'finished');assert.deepEqual(e.winners,[0]);
});
test('team ties admit every member only of leading teams',()=>{
 const e=match({characters:['strawberry','peach','trash','coffee'],teams:[0,0,1,2],rule:'time',timeLimitMs:25});[2,1,3,0].forEach((score,i)=>e.fighters[i].score=score);e.step();assert.deepEqual(e.suddenDeath?.participants,[0,1,2]);out(e,2);e.step();assert.deepEqual(e.winners,[0,1]);assert.equal(e.winningTeam,0);
});
test('sudden death times out as a draw and simultaneous final deaths draw',()=>{
 for(const timeout of [true,false]){const e=match({rule:'time',timeLimitMs:25});e.step();if(timeout){e.remainingMs=e.stepMs;e.step();assert.equal(e.remainingMs,0);}else{out(e,0);out(e,1);e.step();}assert.equal(e.phase,'finished');assert.deepEqual(e.winners,[]);}
});
test('untied timed matches finish without sudden death',()=>{const e=match({rule:'time',timeLimitMs:25});e.fighters[0].score=1;e.step();assert.equal(e.phase,'finished');assert.equal(e.suddenDeath,null);assert.deepEqual(e.winners,[0]);});
test('AI reaction delay and random spread continue converging from level 10 to 20',()=>{
 const delays=(level:number)=>{const e=match({aiLevels:[level,level]});const f=e.fighters[1],o=e.fighters[0];o.x=200;const values:number[]=[];for(let i=0;i<80;i++){f.aiCooldownMs=0;think(e).think(f,o);values.push(f.aiCooldownMs);}return values;};
 const ten=delays(10),twenty=delays(20);assert.ok(twenty.every((v,i)=>v<ten[i]));assert.ok(Math.max(...twenty)-Math.min(...twenty)<Math.max(...ten)-Math.min(...ten));
});
test('high AI holds shield across frames and block hitstop',()=>{
 const e=match({ai:[false,true],aiLevels:[1,20]}),f=e.fighters[1];e.projectiles.push({id:900,kind:'bullet',owner:0,x:f.x-100,y:f.y-20,vx:1,vy:0,ageMs:0,lifeMs:2000});e.step();assert.equal(f.state,'shield');
 f.hitstopMs=75;for(let i=0;i<4;i++){e.step();assert.equal(f.state,'shield');assert.ok(think(e).memory[1].aiShieldUntilMs!>e.timeMs);}
});
test('shield hold and item clock resume identically from JSON',()=>{
 const e=match({ai:[false,true],aiLevels:[1,20],itemFrequency:5}),f=e.fighters[1];
 e.projectiles.push({id:900,kind:'bullet',owner:0,x:f.x-100,y:f.y-20,vx:1,vy:0,ageMs:0,lifeMs:2000});e.step();
 const restored=match();restored.importState(JSON.parse(JSON.stringify(e.exportState())));
 for(let i=0;i<240;i++){e.step();restored.step();assert.equal(restored.stateHash(),e.stateHash());}
});

test('high AI pursues a reachable star instead of its opponent',()=>{
 const e=match({ai:[false,true],aiLevels:[1,20]}),f=e.fighters[1];f.x=600;e.fighters[0].x=400;const star=e.spawnItem('star',650,f.y-20);Object.assign(star,{vx:0,vy:0});let collected=false;
 for(let i=0;i<80;i++){e.step();if((f.starMs??0)>0){collected=true;break;}}assert.ok(collected);assert.equal(f.deaths,0);
});
test('high AI dodges away from an armed mine on supported ground',()=>{
 const e=match({ai:[false,true],aiLevels:[1,20]}),f=e.fighters[1];f.x=600;const item=e.spawnItem('mine',620,f.y);Object.assign(item,{state:'attached',armed:true,activeMs:2000,owner:0});e.step();assert.equal(f.action,'dodge');assert.ok(f.vx<0);assert.equal(f.damage,0);
});
