import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {SUPER_SPECIALS} from './combat-rules';
import {STEP_MS,idleInput,type CharacterId} from './model';
const roster=Object.keys(SUPER_SPECIALS) as CharacterId[];
for(const rate of [25,STEP_MS])for(const attacker of roster)for(const victim of roster)test(attacker+' super does not ring out fresh '+victim+' from central rooftop at '+rate,()=>{
 const e=new ArenaEngine({mode:'versus',stage:'rooftop',characters:[attacker,victim],stocks:3,itemFrequency:0,ai:[false,false],seed:11},rate);e.phase='playing';
 e.fighters.forEach((f,i)=>Object.assign(f,{x:440+i*180,y:attacker==='coffee'?152.65:254.05,platformId:attacker==='coffee'?'upper':'roof',grounded:true,vx:0,vy:0,spawnMs:0,invulnerableMs:0,state:'idle',combo:2}));
 e.step([{...idleInput(),special:true,downModifier:true,superDirection:1},idleInput()]);let peak=e.fighters[1].damage,maxSpeed=0;
 for(let n=0;n<Math.ceil(5000/rate);n++){e.step();const f=e.fighters[1];peak=Math.max(peak,f.damage);maxSpeed=Math.max(maxSpeed,Math.hypot(f.vx,f.vy));}
 assert.equal(peak,attacker==='aubergine'?62:SUPER_SPECIALS[attacker].damage);assert.equal(e.fighters[1].deaths,0,'full-health central target must survive without input, speed='+maxSpeed);assert.equal(e.fighters[1].stocks,3);assert.ok(maxSpeed<12,'fresh-target launch speed bounded');
});
test('shortened beam leaves a target 350 units away untouched on actual rooftop',()=>{
 const e=new ArenaEngine({mode:'versus',stage:'rooftop',characters:['strawberry','peach'],stocks:3,itemFrequency:0,seed:7});e.phase='playing';e.fighters.forEach((f,i)=>Object.assign(f,{x:440+i*350,y:254.05,platformId:'roof',grounded:true,spawnMs:0,invulnerableMs:0,state:'idle'}));e.step([{...idleInput(),special:true,downModifier:true,superDirection:1},idleInput()]);for(let n=0;n<40;n++)e.step();assert.equal(e.fighters[1].damage,0);assert.equal(e.fighters[1].deaths,0);
});
test('super retains stronger finishing knockback against accumulated damage',()=>{
 const speeds=[];
 for(const damage of [0,150]){const e=new ArenaEngine({mode:'versus',characters:['peach','coffee'],stocks:3,itemFrequency:0,seed:17});e.phase='playing';e.fighters.forEach((f,i)=>Object.assign(f,{x:440+i*100,y:254.05,platformId:'roof',grounded:true,spawnMs:0,invulnerableMs:0,state:'idle',damage:i?damage:0}));e.step([{...idleInput(),special:true,downModifier:true,superDirection:1},idleInput()]);for(let n=0;n<60&&!e.fighters[1].damage;n++)e.step();for(let n=0;n<60&&e.fighters[1].lastAttacker===null;n++)e.step();const f=e.fighters[1];speeds.push(Math.hypot(f.vx,f.vy));}assert.ok(speeds[1]>speeds[0]*1.5);
});
