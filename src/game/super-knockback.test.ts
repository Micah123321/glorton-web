import {readySupers,castReadySuper} from './test-fixtures';
import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {SUPER_SPECIALS} from './combat-rules';
import {STEP_MS,idleInput,type CharacterId} from './model';
const roster=Object.keys(SUPER_SPECIALS) as CharacterId[];
test('shortened beam leaves a target 350 units away untouched on actual rooftop',()=>{
 const e=new ArenaEngine({mode:'versus',stage:'rooftop',characters:['strawberry','peach'],stocks:3,itemFrequency:0,seed:7});e.phase='playing';readySupers(e);e.fighters.forEach((f,i)=>Object.assign(f,{x:440+i*350,y:254.05,platformId:'roof',grounded:true,spawnMs:0,invulnerableMs:0,state:'idle'}));castReadySuper(e);for(let n=0;n<40;n++)e.step();assert.equal(e.fighters[1].damage,0);assert.equal(e.fighters[1].deaths,0);
});
test('super retains stronger finishing knockback against accumulated damage',()=>{
 const speeds=[];
 for(const damage of [0,150]){const e=new ArenaEngine({mode:'versus',characters:['peach','coffee'],stocks:3,itemFrequency:0,seed:17});e.phase='playing';readySupers(e);e.fighters.forEach((f,i)=>Object.assign(f,{x:440+i*100,y:254.05,platformId:'roof',grounded:true,spawnMs:0,invulnerableMs:0,state:'idle',damage:i?damage:0}));castReadySuper(e);for(let n=0;n<60&&e.fighters[1].lastAttacker===null;n++)e.step();assert.equal(e.fighters[1].lastAttacker,0);const f=e.fighters[1];speeds.push(Math.hypot(f.vx,f.vy));}assert.ok(speeds[1]>speeds[0]*1.5);
});
