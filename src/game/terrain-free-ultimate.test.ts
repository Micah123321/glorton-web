import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import type {FormRuntime} from './skill-runtime';
for(const form of ['thorn_queen','demolition'] as const)for(const air of [false,true])test(form+' R survives walls, short floors and absent support, air='+air,()=>{
 const e=new ArenaEngine({mode:'versus',characters:[form==='thorn_queen'?'strawberry':'peach','coffee'],forms:[form,'classic'],stocks:9,seed:1,itemFrequency:0});e.phase='playing';const y=air?80:250;
 e.platforms=[{id:'tiny',x:390,y:250,width:30,height:20,oneWay:false,dx:0,dy:0},{id:'wall',x:450,y:-100,width:100,height:350,oneWay:false,dx:0,dy:0}];
 const [a,b]=e.fighters;for(const f of [a,b])Object.assign(f,{state:'idle',action:'none',spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,y,grounded:!air,platformId:air?null:'tiny',superSpecialCooldownMs:0});a.x=400;a.facing=1;b.x=570;
 const rt=(e as unknown as {formRuntime:FormRuntime}).formRuntime;rt.input(a,'ultimate',0);e.effects=[];const s=a.formState!.ultimate!;s.phaseElapsedMs=s.durationMs;rt.tick();
 const entities=e.formEntities;assert.equal(entities.length,form==='demolition'?3:1);assert.ok(entities.every(x=>x.platformId===null&&x.y===y));e.platforms=e.platforms.filter(x=>x.id==='wall');rt.beginFrame();assert.ok(entities.every(x=>x.phase!=='spent'));
 if(form==='thorn_queen'){const g=entities[0];g.stage=2;g.phaseMs=650;rt.tick();assert.ok(b.damage>0);assert.equal(g.range,280);}
 else{e.timeMs=600;rt.tick();assert.ok(b.damage>0);assert.equal(entities.filter(x=>x.kind==='blastPoint').length,3);}
});
