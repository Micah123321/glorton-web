import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {CHARACTER,STEP_MS,idleInput,type Action,type CharacterId,type ControlInput,type Fighter,type ProjectileVolley} from './model';
import {PROJECTILE_RULES,TRASH_SCATTER} from './combat-rules';
function arena(character:CharacterId,stepMs=STEP_MS,characters:CharacterId[]=[character,'strawberry']){
 const e=new ArenaEngine({mode:'versus',characters,stocks:99,seed:71,itemFrequency:0,ai:characters.map(()=>false)},stepMs);e.phase='playing';
 e.fighters.forEach((f,i)=>Object.assign(f,{x:500+i*10,y:152.65,vx:0,vy:0,facing:1,state:'idle',grounded:true,platformId:'upper',spawnMs:0,invulnerableMs:0}));return e;
}
const control=(action:Action):ControlInput=>({...idleInput(),special:true,upModifier:action==='upSpecial',down:action==='downSpecial'});
function cast(e:ArenaEngine,action:Action,ms=2000){let peak=0,combo=0;for(let i=0;i<Math.ceil(ms/e.stepMs);i++){e.step([i===0?control(action):idleInput(),idleInput()]);peak=Math.max(peak,e.fighters[1].damage);combo=Math.max(combo,e.fighters[1].combo);}return {peak,combo};}
for(const stepMs of [25,STEP_MS]){
 for(const facing of [-1,1] as const){
  test('volley keeps a close-range advantage without combo multiplication '+stepMs+' '+facing,()=>{
   for(const [character,action,cap]of [['trash','upSpecial',18],['aubergine','downSpecial',20]] as const){
    const e=arena(character,stepMs);e.fighters[0].facing=facing;e.fighters[1].x=500+(character==='aubergine'?120:10)*facing;
    const result=cast(e,action);assert.equal(result.peak,cap,character);assert.equal(result.combo,3);
    assert.equal(e.fighters[0].damage,0);assert.ok(e.projectiles.every(p=>p.ageMs<=p.lifeMs+stepMs));
   }
  });
  test('ordinary garbage reaches a target two hundred units away '+stepMs+' '+facing,()=>{
   const e=arena('trash',stepMs);Object.assign(e.fighters[0],{x:600,facing});e.fighters[1].x=600+200*facing;
   assert.equal(cast(e,'special').peak,8);
  });
 }
 test('same volley handles separate opponents, later contacts and preexisting combos '+stepMs,()=>{
  const e=arena('trash',stepMs,['trash','strawberry','peach','default']),a=e.fighters[0],b=e.fighters[1],c=e.fighters[2];
  const volley:ProjectileVolley={maxHits:3,targets:[]};
  const hit=(victim:Fighter)=> (e as any).hit({attacker:a,victim,damage:6,power:3,angle:45,volley});
  b.combo=4;hit(b);hit(c);hit(b);hit(c);hit(b);hit(b);
  assert.equal(b.damage,36);assert.equal(b.combo,5);assert.equal(c.damage,12);assert.equal(c.combo,3);
  const fresh:ProjectileVolley={maxHits:3,targets:[]};(e as any).hit({attacker:a,victim:b,damage:6,power:3,angle:45,volley:fresh});
  assert.equal(b.damage,51);assert.equal(b.combo,6);
 });
 test('shields spend volley contacts, immunity and allies take none '+stepMs,()=>{
  const e=arena('trash',stepMs),[a,b]=e.fighters,volley:ProjectileVolley={maxHits:3,targets:[]};
  const hit=()=> (e as any).hit({attacker:a,victim:b,damage:6,power:3,angle:45,volley});
  for(const patch of [{invulnerableMs:100},{starMs:100},{state:'dodge'},{team:0}]){
   Object.assign(b,{invulnerableMs:0,starMs:0,state:'idle',team:undefined,...patch});a.team=0;hit();assert.equal(volley.targets.length,0);
  }
  Object.assign(b,{team:1,state:'shield',invulnerableMs:0,starMs:0});hit();hit();hit();hit();
  assert.equal(b.damage,0);assert.equal(b.combo,2);assert.ok(Math.abs(b.shield-96.4)<1e-8);
  b.state='idle';hit();assert.equal(b.damage,0);
 });
 test('trash burst retains twenty original ballistic fragments '+stepMs,()=>{
  const e=arena('trash',stepMs);e.fighters[1].x=1000;
  for(let i=0;i<Math.ceil((1000/3-1e-7)/stepMs);i++)e.step([control('upSpecial'),idleInput()]);
  assert.equal(e.projectiles.length,20);const volley=e.projectiles[0].volley;
  assert.ok(volley);assert.ok(e.projectiles.every(p=>p.volley===volley&&p.damage===6&&p.gravity===.5&&p.lifeMs===500));
  assert.equal(volley.maxHits,3);assert.equal(TRASH_SCATTER.damage,6);
 });
 test('strawberry keeps startup, close blind spot and finite stronger beam '+stepMs,()=>{
  for(const [distance,damage]of [[20,0],[30,10],[120,8],[180,7],[220,6],[221,0],[-60,0]] as const){
   const e=arena('strawberry',stepMs);e.fighters[1].x=500+distance;
   const ticks=Math.ceil((8*1000/30-1e-7)/stepMs);for(let i=0;i<ticks-1;i++)e.step([control('special'),idleInput()]);
   assert.equal(e.fighters[1].damage,0);e.step([control('special'),idleInput()]);assert.equal(e.fighters[1].damage,damage);
   if(damage){const beam=e.effects.find(f=>f.kind==='beam')!;assert.equal(beam.x+beam.size!,720);}
  }
 });
 test('peach recovery improves without matching high-jump fighters '+stepMs,()=>{
  function rise(character:CharacterId){const e=arena(character,stepMs),a=e.fighters[0];(e as any).updatePlatforms=()=>{e.platforms=[];};Object.assign(a,{y:200,grounded:false,platformId:null,jumpCount:2});let low=a.y;for(let i=0;i<Math.ceil(1200/stepMs);i++){e.step([i===0?control('upSpecial'):idleInput(),idleInput()]);low=Math.min(low,a.y);}return 200-low;}
  const peach=rise('peach');assert.ok(peach>95&&peach<125,String(peach));assert.ok(peach<rise('strawberry'));assert.ok(peach<rise('aubergine'));
 });
}
test('role identity retains movement and weight with twelve damage coffee shots',()=>{
 assert.deepEqual(Object.values(CHARACTER).map(c=>[c.weight,c.speed]),[[.5,.5],[.4,.5],[.6,.4],[.4,.7],[.5,.5],[.5,.6]]);
 assert.equal(PROJECTILE_RULES.energy.speed,6.5);assert.equal(PROJECTILE_RULES.energy.damage,7);
 assert.equal(PROJECTILE_RULES.poop.damage,12);assert.equal(PROJECTILE_RULES.pencil.damage,20);
});
