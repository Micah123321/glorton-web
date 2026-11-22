import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {platformsAt} from './stage';
import {STEP_MS,idleInput,type ControlInput,type Fighter} from './model';
const make=(rate=STEP_MS)=>{const e=new ArenaEngine({mode:'versus',stage:'rooftop',characters:['peach','trash'],stocks:5,seed:17,itemFrequency:0},rate);e.phase='playing';e.fighters.forEach((f,i)=>Object.assign(f,{x:550+i*200,y:254.05,vx:0,vy:0,grounded:true,platformId:'roof',state:'idle',action:'none',spawnMs:0,invulnerableMs:0}));return e;};
const tick=(e:ArenaEngine,patch:Partial<ControlInput>={})=>e.step([{...idleInput(),...patch},idleInput()]);
for(const rate of [STEP_MS,25])for(const facing of [-1,1] as const){
 test('roof-level peach upper clears the upper deck facing '+facing+' at '+rate,()=>{
  const e=make(rate),a=e.fighters[0];a.x=facing===1?500:700;a.facing=facing;e.fighters[1].x=facing===1?300:900;let oldest=0,above=false;
  for(let i=0;i<Math.ceil(1000/rate);i++){tick(e,i===0?{special:true,upModifier:true}:{});for(const p of e.projectiles)if(p.kind==='rocket'){oldest=Math.max(oldest,p.ageMs);above ||= p.y<140;}}
  assert.ok(oldest>=300,'rocket must survive the climb through a one-way deck');assert.ok(above);assert.equal(a.damage,0);
 });
 test('one-way deck sides never intercept a horizontal rocket facing '+facing+' at '+rate,()=>{
  const e=make(rate);e.fighters[1].x=1000;const upper=e.platforms.find(p=>p.id==='upper')!;e.projectiles.push({id:900,kind:'rocket',owner:0,x:facing===1?upper.x-5:upper.x+upper.width+5,y:158,vx:facing*120,vy:-.5*(rate/25+1),ageMs:0,lifeMs:3000});tick(e);assert.equal(e.projectiles.length,1);assert.equal(e.explosions.length,0);
 });
 test('a falling rocket still hits the deck top and spares its owner at '+rate+' '+facing,()=>{
  const e=make(rate);e.fighters[1].x=1000;e.projectiles.push({id:900,kind:'rocket',owner:0,x:600,y:140,vx:facing,vy:40,ageMs:0,lifeMs:3000});tick(e);assert.equal(e.projectiles.length,0);assert.equal(e.explosions.length,1);assert.ok(Math.abs(e.explosions[0].y-152.65)<1e-6);assert.equal(e.fighters[0].damage,0);
 });
}
for(const rate of [STEP_MS,25]){
 test('peach bomb leaves its supporting solid roof before falling back at '+rate,()=>{
  const e=make(rate);tick(e,{special:true,down:true,downModifier:true});while(!e.specialFields.length&&e.timeMs<300)tick(e);const bomb=e.specialFields[0];assert.ok(bomb);assert.ok(bomb.vy<0);assert.ok(bomb.vx>0);assert.equal(bomb.platformId,null);assert.ok(bomb.y<254.05-8);while(e.timeMs<1100)tick(e);assert.equal(bomb.platformId,'roof');assert.equal(e.events.filter(v=>v.kind==='explosion').length,0);while(e.timeMs<1550)tick(e);assert.equal(e.events.filter(v=>v.kind==='explosion').length,1);assert.equal(e.fighters[0].damage,0);
 });
 test('ranged impact does not freeze a distant launcher at '+rate,()=>{
  const e=make(rate),[a,b]=e.fighters;Object.assign(a,{x:500});Object.assign(b,{x:750});e.projectiles.push({id:900,kind:'bullet',owner:0,x:720,y:230,vx:30,vy:0,ageMs:0,lifeMs:3000});tick(e,{right:true});assert.equal(b.damage,10);assert.equal(a.hitstopMs,0);assert.ok(b.hitstopMs>=30);const x=a.x;tick(e,{right:true});assert.ok(a.x>x);
 });
 test('melee target pauses with its attacker rather than slipping away at '+rate,()=>{
  const e=make(rate),[a,b]=e.fighters;b.x=a.x+30;tick(e,{punch:true});while(b.damage===0&&e.timeMs<200)tick(e);assert.equal(b.damage,5);assert.ok(a.hitstopMs>=20&&a.hitstopMs<=40);assert.ok(b.hitstopMs>=a.hitstopMs&&b.hitstopMs<=75);
 });
 test('tap during hitstop is buffered once and released promptly at '+rate,()=>{
  const e=make(rate),a=e.fighters[0];a.hitstopMs=50;tick(e,{punch:true});for(let i=0;i<Math.ceil(100/rate);i++)tick(e);assert.equal(a.action,'punch');assert.equal(e.events.filter(v=>v.kind==='punch').length,1);
 });
 test('expired buffered taps do not execute after a long stun at '+rate,()=>{
  const e=make(rate),a=e.fighters[0];a.hitstopMs=250;tick(e,{punch:true});for(let i=0;i<Math.ceil(400/rate);i++)tick(e);assert.equal(a.action,'none');assert.equal(e.events.filter(v=>v.kind==='punch').length,0);
 });
 test('holding a buffered attack never turns it into auto fire at '+rate,()=>{
  const e=make(rate),a=e.fighters[0];a.hitstopMs=50;for(let i=0;i<Math.ceil(900/rate);i++)tick(e,{punch:true});assert.equal(e.events.filter(v=>v.kind==='punch').length,1);assert.equal(a.action,'none');
 });
 test('buffered directional specials keep their modifier after releasing the keys at '+rate,()=>{
  const e=make(rate),a=e.fighters[0];a.hitstopMs=50;tick(e,{special:true,down:true,downModifier:true});for(let i=0;i<Math.ceil(100/rate);i++)tick(e);assert.equal(a.action,'downSpecial');assert.ok(a.downSpecialCooldownMs>7800);
 });
}
test('pausing cancels a buffered tap rather than replaying it after resume',()=>{
 const e=make(),a=e.fighters[0];a.hitstopMs=50;tick(e,{punch:true});e.paused=true;tick(e);e.paused=false;for(let i=0;i<12;i++)tick(e);assert.equal(a.action,'none');assert.equal(e.events.filter(v=>v.kind==='punch').length,0);
});
test('peach bomb beside a deck cannot land on its expanded side before crossing the top',()=>{
 const e=make();e.specialFields.push({id:999,kind:'peachBomb',owner:0,x:347,y:144.5,vx:2,vy:-4/15,facing:1,ageMs:0,lifeMs:1550,hitIds:[],platformId:null,offsetX:0,offsetY:0});tick(e);const bomb=e.specialFields[0];assert.equal(bomb.platformId,null);assert.ok(Math.abs(bomb.x-(347+4/3))<1e-7);assert.ok(bomb.y<144.65);
});
test('distant explosions spare the launcher from hitstop while keeping electric victim lock',()=>{
 const e=make(),[a,b]=e.fighters;const combat=e as unknown as {hit(hit:{attacker:Fighter;victim:Fighter;damage:number;power:number;angle:number;electricMs?:number}):void};combat.hit({attacker:a,victim:b,damage:30,power:8,angle:45,electricMs:300});assert.equal(a.hitstopMs,0);assert.equal(b.hitstopMs,300);assert.equal(b.damage,30);
});

for(const rate of [STEP_MS,25]){
 test('later down input cannot change a buffered ordinary special at '+rate,()=>{
  const e=make(rate),a=e.fighters[0];a.hitstopMs=50;tick(e,{special:true,downModifier:false});while(a.hitstopMs>0)tick(e);tick(e,{down:true});assert.equal(a.action,'special');assert.equal(a.downSpecialCooldownMs,0);
 });
 test('buffer uses the same effective down modifier as a direct attack at '+rate,()=>{
  const e=make(rate),a=e.fighters[0];a.hitstopMs=50;tick(e,{special:true,down:true,downModifier:false});while(a.hitstopMs>0)tick(e);tick(e);assert.equal(a.action,'downSpecial');
 });
 test('bombs slide down a solid side after contact rather than hanging there at '+rate,()=>{
  const e=make(rate);const field={id:999,kind:'peachBomb' as const,owner:0,x:870,y:240,vx:10,vy:0,facing:1 as const,ageMs:0,lifeMs:1550,hitIds:[],platformId:null,offsetX:0,offsetY:0};e.specialFields.push(field);for(let i=0;i<Math.ceil(100/rate);i++)tick(e);assert.ok(field.y>241);assert.ok(field.x<=870.6+1e-7);
 });
 test('bombs fall away from a solid ceiling after contact at '+rate,()=>{
  const e=make(rate);e.platforms=[{id:'ceiling',x:450,y:100,width:200,height:10,oneWay:false,dx:0,dy:0}];const field={id:999,kind:'peachBomb' as const,owner:0,x:500,y:120,vx:2,vy:-10,facing:1 as const,ageMs:0,lifeMs:1550,hitIds:[],platformId:null,offsetX:0,offsetY:0};e.specialFields.push(field);const internal=e as unknown as {updateSpecialFields(hits:unknown[]):void};internal.updateSpecialFields([]);assert.ok(Math.abs(field.y-118)<1e-7);internal.updateSpecialFields([]);internal.updateSpecialFields([]);assert.ok(field.y>118);assert.ok(field.vy>0);
 });
}

test('melee hitstop remains bounded for light and heavy impacts',()=>{
 for(const damage of [1,5,20,30,100]){const e=make(),[a,b]=e.fighters;const internal=e as unknown as {hit(hit:{attacker:Fighter;victim:Fighter;damage:number;power:number;angle:number;melee:boolean}):void};internal.hit({attacker:a,victim:b,damage,power:8,angle:45,melee:true});assert.ok(a.hitstopMs>=24&&a.hitstopMs<=40);assert.ok(b.hitstopMs>=34&&b.hitstopMs<=66);}
});
for(const rate of [STEP_MS,25])test('moving one-way decks preserve upward passage and descending impacts at '+rate,()=>{
 for(const [stage,id] of [['rooftop','moving'],['b52','moving1'],['b52','moving2']] as const)for(const falling of [false,true]){
  const e=make(rate);e.config.stage=stage;e.platforms=platformsAt(0,stage);const deck=platformsAt(rate,stage).find(p=>p.id===id)!;e.projectiles.push({id:999,kind:'rocket',owner:0,x:deck.x+deck.width/2,y:deck.y+(falling?-20:20),vx:0,vy:falling?90:-90,ageMs:0,lifeMs:3000});tick(e);assert.equal(e.projectiles.length,falling?0:1,stage+' '+id);assert.equal(e.explosions.length,falling?1:0);if(falling)assert.ok(Math.abs(e.explosions[0].y-deck.y)<1e-7);
 }
});
