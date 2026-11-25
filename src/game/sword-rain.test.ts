import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput,STEP_MS,type ProjectileVolley} from './model';
import {SWORD_RAIN,SUPER_SPECIALS,SUPER_KNOCKBACK_SCALE} from './combat-rules';
function make(rate=STEP_MS){const e=new ArenaEngine({mode:'versus',stage:'rooftop',characters:['aubergine','peach','coffee'],stocks:9,itemFrequency:0,seed:19},rate);e.phase='playing';e.fighters.forEach((f,i)=>Object.assign(f,{x:500+i*120,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',spawnMs:0,invulnerableMs:0,combo:2}));return e;}
// Synthetic integer budget isolates aggregation from the authored emitter schedule.
const volley=():ProjectileVolley=>({maxHits:5,firstHitDamage:20,followupDamage:8,aggregateImpact:true,targets:[]});
function inject(e:ArenaEngine,v:ProjectileVolley,n:number,player=1){const b=e.fighters[player];for(let i=0;i<n;i++)e.projectiles.push({id:900+e.projectiles.length,kind:'pencil',owner:0,x:b.x,y:b.y-45,vx:0,vy:18,ageMs:0,lifeMs:1000,damage:20,power:6,gravity:0,angle:65*e.fighters[0].facing,downSpecial:true,volley:v});}
for(const rate of [STEP_MS,25])for(const facing of [-1,1] as const){
 test('rain summons ahead and falls vertically with five separated impact lanes '+rate+' '+facing,()=>{const e=make(rate),a=e.fighters[0],b=e.fighters[1];a.facing=facing;b.x=a.x+120*facing;e.fighters[2].x=1000;e.step([{...idleInput(),special:true,down:true}]);while(!e.projectiles.length&&e.timeMs<300)e.step([]);assert.equal(e.projectiles.length,5);const xs=e.projectiles.map(p=>p.x);assert.equal(Math.max(...xs)-Math.min(...xs),112);for(let i=1;i<xs.length;i++)assert.equal(Math.abs(xs[i]-xs[i-1]),28);for(const p of e.projectiles){assert.equal(p.vx,0);assert.equal(p.vy,18);assert.equal(p.gravity,0);assert.ok((p.x-a.x)*facing>=64);assert.ok(p.y<a.y-100);}e.step([]);assert.deepEqual(e.projectiles.map(p=>p.x),xs);while(b.damage===0&&e.timeMs<900)e.step([]);assert.equal(b.damage,28);assert.equal(b.combo,3);assert.ok(b.vx*facing>0);assert.equal(e.events.filter(v=>v.kind==='hit').length,1);assert.equal(e.effects.filter(v=>v.kind==='hit').length,1);assert.equal(e.effects.find(v=>v.kind==='hit')!.size,43);assert.equal(a.damage,0);assert.ok(Math.hypot(b.vx,b.vy)>0);});
 for(let count=1;count<=5;count++)test('only '+count+' colliding swords count '+rate+' '+facing,()=>{const e=make(rate);e.fighters[0].facing=facing;inject(e,volley(),count);e.step([]);assert.equal(e.fighters[1].damage,20+(count-1)*8);assert.equal(e.events.filter(v=>v.kind==='hit').length,1);});
}
for(const rate of [STEP_MS,25]){
 test('cross-frame rain accumulates feedback without adding old damage again '+rate,()=>{const e=make(rate),v=volley(),b=e.fighters[1];inject(e,v,1);e.step([]);assert.equal(b.damage,20);inject(e,v,2);e.step([]);assert.equal(b.damage,36);inject(e,v,2);e.step([]);assert.equal(b.damage,52);assert.equal(b.combo,3);assert.equal(v.targets[0].impactDamage,52);assert.equal(e.effects.filter(f=>f.kind==='hit').at(-1)!.size,67);inject(e,v,1);e.step([]);assert.equal(b.damage,52);});
 test('separate victims retain their own first sword '+rate,()=>{const e=make(rate),v=volley();inject(e,v,2,1);inject(e,v,3,2);e.step([]);assert.equal(e.fighters[1].damage,28);assert.equal(e.fighters[2].damage,36);});
 test('shields block swords and shield-break remainder combines correctly '+rate,()=>{for(const shield of [100,4]){const e=make(rate),b=e.fighters[1],v=volley();Object.assign(b,{state:'shield',shield});inject(e,v,5);e.step([idleInput(),{...idleInput(),shield:true}]);assert.equal(b.damage,shield===100?0:44);assert.equal(v.targets[0].impactDamage,shield===100?undefined:44);}});
 test('immunity and solid cover prevent damage '+rate,()=>{const e=make(rate);e.fighters[1].invulnerableMs=1000;inject(e,volley(),5);e.step([]);assert.equal(e.fighters[1].damage,0);const cover=make(rate),b=cover.fighters[1];Object.assign(b,{y:254.05,platformId:'roof'});const v=volley();for(let i=0;i<5;i++)cover.projectiles.push({id:900+i,kind:'pencil',owner:0,x:b.x,y:140,vx:0,vy:180,ageMs:0,lifeMs:1000,gravity:0,damage:20,power:6,downSpecial:true,volley:v});cover.step([]);assert.equal(b.damage,0);assert.equal(cover.projectiles.length,0);});
 test('swords above upper culling boundary fall back into arena '+rate,()=>{const e=make(rate);e.projectiles.push({id:999,kind:'pencil',owner:0,x:600,y:e.bounds.top-150,vx:0,vy:18,ageMs:0,lifeMs:1000,gravity:0,downSpecial:true,volley:volley()});e.step([]);assert.equal(e.projectiles.length,1);});
 test('serialized mid-volley resumes identical damage and impact '+rate,()=>{const a=make(rate),v=volley();inject(a,v,1);a.step([]);inject(a,v,4);const b=make(rate);b.importState(JSON.parse(JSON.stringify(a.exportState())));for(let i=0;i<6;i++){a.step([]);b.step([]);assert.equal(a.stateHash(),b.stateHash());}assert.equal(b.fighters[1].damage,52);});
}

for(const rate of [STEP_MS,25])for(const count of [1,2,5])test('current super volley merges '+count+' contacts and floors once at '+rate,()=>{
 const e=make(rate),b=e.fighters[1],rule=SUPER_SPECIALS.aubergine;
 const v:ProjectileVolley={maxHits:15,firstHitDamage:rule.damage,followupDamage:rule.followupDamage,aggregateImpact:true,targets:[]};
 inject(e,v,count);for(const p of e.projectiles){p.power=rule.power;p.rainSuper=true;p.knockbackScale=SUPER_KNOCKBACK_SCALE;}
 e.step();assert.equal(b.damage,Math.floor(rule.damage+(count-1)*rule.followupDamage!));assert.equal(v.targets[0].hits,count);assert.equal(b.combo,3);assert.equal(e.events.filter(v=>v.kind==='hit').length,1);
});
for(const rate of [STEP_MS,25])test('fractional super budget retains captured combo across frames and JSON '+rate,()=>{
 const e=make(rate),b=e.fighters[1],rule=SUPER_SPECIALS.aubergine;Object.assign(b,{y:100,grounded:false,platformId:null,combo:4});
 const v:ProjectileVolley={maxHits:15,firstHitDamage:rule.damage,followupDamage:rule.followupDamage,aggregateImpact:true,targets:[]};
 inject(e,v,1);e.step();assert.equal(b.damage,82);assert.equal(b.combo,5);
 // Keep a live non-colliding sword so the engine snapshot owns the shared budget.
 inject(e,v,1);e.projectiles[0].x=100;e.projectiles[0].vy=0;
 const restored=make(rate);restored.importState(JSON.parse(JSON.stringify(e.exportState())));
 for(const match of [e,restored]){const target=match.fighters[1];target.combo=9;const budget=match.projectiles[0].volley!;
 inject(match,budget,2);match.step();assert.equal(target.damage,146);assert.equal(target.combo,9);assert.equal(budget.targets[0].hits,3);}
 assert.equal(e.stateHash(),restored.stateHash());
});
