import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaEngine } from './engine';
import { InputBuffer } from '../input';
import { CHARACTER, STEP_MS, idleInput } from './model';
import type { Action, CharacterId, ControlInput, Fighter, MatchConfig } from './model';
import { getStage, platformsAt } from './stage';
import { DEFENSE, ITEM_SPAWNS, shieldCost } from './combat-rules';

// Synthetic in-memory matches only; no browser, storage or services.
const input = (patch: Partial<ControlInput> = {}): ControlInput => ({ ...idleInput(), ...patch });
function step(engine: ArenaEngine, count = 1, a: Partial<ControlInput> = {}, b: Partial<ControlInput> = {}): void {
  for (let i = 0; i < count; i++) engine.step([input(a), input(b)]);
}
const LEGACY_STEP_MS = 25;
function match(patch: Partial<MatchConfig> = {}, stepMs = LEGACY_STEP_MS): ArenaEngine {
  const engine = new ArenaEngine({ mode: 'versus', characters: ['strawberry', 'peach'], stocks: 3, seed: 42, ...patch }, stepMs);
  step(engine, Math.round(3000 / stepMs));
  for (const [i, fighter] of engine.fighters.entries()) {
    Object.assign(fighter, { x: 500 + i * 150, y: 152.65, vx: 0, vy: 0, grounded: true,
      platformId: 'upper', state: 'idle', spawnMs: 0, invulnerableMs: 0 });
  }
  return engine;
}
function near(actual: number, expected: number, epsilon = 1e-8): void { assert.ok(Math.abs(actual - expected) < epsilon, 'expected ' + expected + ', got ' + actual); }

test('legacy countdown lasts 120 fixed steps; pause freezes all simulation state', () => {
  const e = new ArenaEngine({ mode: 'versus', characters: ['strawberry', 'peach'], stocks: 3, seed: 1 }, LEGACY_STEP_MS);
  step(e, 119, { right: true });
  assert.equal(e.countdownMs, 25); assert.equal(e.phase, 'countdown'); assert.equal(e.timeMs, 0);
  e.paused = true; const before = JSON.stringify(e); step(e, 10, { punch: true }); assert.equal(JSON.stringify(e), before);
  e.paused = false; step(e); assert.equal(e.phase, 'playing'); step(e); assert.equal(e.timeMs, 25);
});

test('movement uses twenty percent faster speed with unchanged air friction', () => {
  const e = match(); const f = e.fighters[0];
  step(e, 1, { right: true }); near(f.x, 504.8); near(f.vx, 4.8); step(e); near(f.vx, 0);
  Object.assign(f, { y: 30, vx: 4, grounded: false, platformId: null }); step(e); near(f.vx, 2.8); near(f.vy, 0.5);
});

test('jump requests require vy >= -3 for the second jump and never allow a third jump', () => {
  const e = match(); const f = e.fighters[0];
  step(e, 1, { jump: true }); near(f.vy, -8.5); assert.equal(f.jumpCount, 1);
  step(e); step(e, 1, { jump: true }); assert.equal(f.jumpCount, 1);
  step(e, 10); assert.ok(f.vy >= -3); step(e, 1, { jump: true }); assert.equal(f.jumpCount, 2); near(f.vy, -8.5);
  step(e, 12); step(e, 1, { jump: true }); assert.equal(f.jumpCount, 2);
  assert.equal(e.events.filter(event => event.kind === 'jump').length, 2);
});

test('punch has startup, 30fps clock, single hit per action and exact knockback', () => {
  const e = match(); const [a, b] = e.fighters; b.x = 530;
  step(e, 2, { punch: true }); assert.equal(b.damage, 0); assert.equal(a.actionMs, 50); assert.equal(a.actionFrame, 2);
  step(e, 1, { punch: true }); assert.equal(b.damage, 5); assert.equal(b.combo, 3);
  const k = 3 + 3 * 0.5 - 3 * 0.4 + 0.05 * Math.log(3) * 3 + 3 / 4;
  near(b.vx, Math.cos(Math.PI / 4) * k); near(b.vy, -Math.sin(Math.PI / 4) * k); near(b.stunMs, k * k * 5);
  Object.assign(b, { x: 530, y: 152.65, vx: 0, vy: 0, state: 'idle', grounded: true, platformId: 'upper', stunMs: 0, hitstopMs: 0 });
  step(e, 7, { punch: true }); assert.equal(b.damage, 5);
  step(e, 20, { punch: true }); assert.equal(a.action, 'none'); assert.equal(b.damage, 5);
});

test('simultaneous active punches trade fairly', () => {
  const e = match(); e.fighters[1].x = 530; step(e, 3, { punch: true }, { punch: true });
  assert.equal(e.fighters[0].damage, 5); assert.equal(e.fighters[1].damage, 5);
});

test('airborne combo scales damage before knockback; landing retains timed ringout attribution', () => {
  const e = match(); const [a, b] = e.fighters;
  Object.assign(b, { x: 530, y: 150, vy: 0, grounded: false, platformId: null, combo: 4 });
  step(e, 3, { punch: true }); assert.equal(b.damage, 10); assert.equal(b.combo, 5); assert.equal(b.lastAttacker, 0);
  Object.assign(b, { x: 650, y: 150, vy: 6, vx: 0, hitstopMs: 0, stunMs: 500, state: 'thrown' });
  step(e); assert.equal(b.state, 'down'); assert.equal(b.combo, 2); assert.equal(b.lastAttacker, 0); assert.ok(b.grounded); assert.ok(a.actionHit.includes(1));
});

test('shield drains .5, applies block cost and push, and regenerates .1', () => {
  const e = match(); const b = e.fighters[1]; b.x = 530;
  step(e, 3, { punch: true }, { shield: true }); assert.equal(b.damage, 0); near(b.shield, 100-3*DEFENSE.drainPer25Ms-shieldCost(5,3)); assert.ok(b.vx>0); assert.equal(b.state, 'shield');
  step(e); near(b.shield, 92);
});

test('depleted shield breaks instead of allowing indefinite protection', () => {
  const e = match(); const b = e.fighters[1]; b.x = 530; b.shield = 0.5;
  step(e, 1, {}, { shield: true }); assert.equal(b.shield, 0); assert.equal(b.stunMs,DEFENSE.breakMs); step(e,3,{punch:true},{shield:true});assert.notEqual(b.state,'shield');assert.ok(b.damage>0);
});

test('shield plus movement dodges, moves and avoids active punch', () => {
  const e = match(); const b = e.fighters[1]; b.x = 530;
  step(e, 3, { punch: true }, { shield: true, left: true });
  assert.equal(b.state, 'dodge'); assert.equal(b.action, 'dodge'); assert.equal(b.damage, 0); near(b.x, 530-3*8*CHARACTER.peach.speed*1.2*DEFENSE.dodgeSpeedScale);
  step(e, 16, {}, { shield: true, left: true }); assert.equal(b.action, 'none');
});

test('strawberry beam has frame 9 startup, distance decay and rear/range exclusions', () => {
  const damageAt = (distance: number) => {
    const e = match(); e.fighters[0].x = 560; e.fighters[1].x = 560 + distance;
    step(e, 10, { special: true }); assert.equal(e.fighters[1].damage, 0);
    step(e, 1, { special: true }); return e.fighters[1].damage;
  };
  assert.equal(damageAt(60), 9);
  assert.equal(damageAt(150), 7);
  assert.equal(damageAt(185), 7); assert.equal(damageAt(220),6); assert.equal(damageAt(221),0); assert.equal(damageAt(-60), 0); assert.equal(damageAt(20), 0);
});

test('peach emits one bullet at frame five with original velocity and lifetime', () => {
  const e = match({ characters: ['peach', 'strawberry'] }); e.fighters[1].x = 800;
  step(e, 5, { special: true }); assert.equal(e.projectiles.length, 0);
  step(e, 1, { special: true }); assert.equal(e.projectiles.length, 1);
  assert.equal(e.projectiles[0].kind, 'bullet'); assert.equal(e.projectiles[0].vx, 20); assert.equal(e.projectiles[0].lifeMs, 3000);
  step(e, 20, { special: true }); assert.equal(e.events.filter(event => event.kind === 'shoot').length, 1);
});

test('swept projectile cannot tunnel through a fighter', () => {
  const e = match(); e.fighters[1].x = 650;
  e.projectiles.push({ id: 100, kind: 'bullet', owner: 0, x: 600, y: 130, vx: 100, vy: 0, ageMs: 0, lifeMs: 3000 });
  step(e); assert.equal(e.fighters[1].damage, 10); assert.equal(e.projectiles.length, 0);
});

test('solid walls consume bullets and projectile expiry is bounded', () => {
  const e = match(); e.fighters[1].x = 700;
  e.projectiles.push({ id: 100, kind: 'bullet', owner: 0, x: 850, y: 240, vx: 100, vy: 0, ageMs: 0, lifeMs: 3000 });
  step(e); assert.equal(e.projectiles.length, 0);
  e.projectiles.push({ id: 101, kind: 'bullet', owner: 0, x: 600, y: -100, vx: 0, vy: 0, ageMs: 3000, lifeMs: 3000 });
  step(e); assert.equal(e.projectiles.length, 0);
});

test('peach rocket launches upward from the original socket on both sides and travels beyond its old drop range',()=>{
 for(const stepMs of [LEGACY_STEP_MS,STEP_MS])for(const facing of [1,-1] as const){
  const e=match({characters:['peach','strawberry'],mode:'tutorial'},stepMs),f=e.fighters[0];
  Object.assign(f,{x:facing===1?500:700,facing});e.fighters[1].x=facing===1?300:850;
  while(!e.projectiles.length&&e.timeMs<1000)e.step([input({special:true,upModifier:true})]);
  const rocket=e.projectiles[0];assert.ok(rocket,'upper special emits its rocket');
  near(rocket.vx,7.5*facing);assert.ok(rocket.vy< -12,'rocket initially climbs');
  const dt=stepMs/25,initialVy=-Math.sqrt(3)*7.5;
  near(rocket.x-f.x,(facing===1?8.35:-16.3)+7.5*facing*dt);
  near(rocket.y-f.y,-12.35+initialVy*dt+.25*dt*(dt+1));
  const origin=rocket.x;step(e,Math.round(700/stepMs));
  assert.ok(e.projectiles.includes(rocket),'rocket survives a clear long arc');
  assert.ok((rocket.x-origin)*facing>200);assert.ok(rocket.y<200);
 }
});

test('rockets explode against the nearest wall in either direction without tunnelling to a distant fighter',()=>{
 for(const stepMs of [LEGACY_STEP_MS,STEP_MS])for(const facing of [1,-1] as const){
  const e=match({},stepMs),wall=e.platforms.find(p=>p.id==='right-block')!;
  Object.assign(e.fighters[0],{x:500,y:152.65});Object.assign(e.fighters[1],{x:facing===1?1000:750,y:250});
  e.projectiles.push({id:100,kind:'rocket',owner:0,x:facing===1?840:960,y:240,vx:500*facing,vy:0,ageMs:0,lifeMs:3000});
  e.step([]);assert.equal(e.projectiles.length,0);assert.equal(e.explosions.length,1);
  near(e.explosions[0].x,facing===1?wall.x:wall.x+wall.width);assert.equal(e.fighters[1].damage,0);
  step(e,3);assert.equal(e.explosions.length,1,'one impact creates one explosion');
 }
});

test('rockets can leave a platform surface but explode if spawned inside terrain or heading into it',()=>{
 for(const outgoing of [true,false]){
  const e=match();e.fighters[1].x=800;
  e.projectiles.push({id:100,kind:'rocket',owner:0,x:600,y:152.65,vx:0,vy:outgoing?-10:10,ageMs:0,lifeMs:3000});
  e.step([]);assert.equal(e.projectiles.length,outgoing?1:0);assert.equal(e.explosions.length,outgoing?0:1);
 }
 const embedded=match();embedded.fighters[1].x=800;
 embedded.projectiles.push({id:100,kind:'rocket',owner:0,x:600,y:260,vx:20,vy:0,ageMs:0,lifeMs:3000});
 embedded.step([]);assert.equal(embedded.projectiles.length,0);near(embedded.explosions[0].x,600);
});

test('rocket splash still damages other nearby fighters while expiry and world exit create no blast',()=>{
 const e=match({characters:['peach','strawberry']}),[a,b]=e.fighters;a.x=600;b.x=630;
 e.projectiles.push({id:100,kind:'rocket',owner:0,x:610,y:140,vx:10,vy:0,ageMs:0,lifeMs:3000});e.step([]);
 assert.equal(a.damage,0);assert.equal(b.damage,18);assert.equal(b.state,'thrown');
 for(const expired of [true,false]){
  const arena=match();arena.projectiles.push({id:100,kind:'rocket',owner:0,x:expired?100:1245,y:-100,vx:20,vy:0,ageMs:expired?3000:0,lifeMs:3000});arena.step([]);
  assert.equal(arena.projectiles.length,0);assert.equal(arena.explosions.length,0);
 }
});

test('rockets collide with platform decks before travelling through them and never damage their launcher',()=>{
 const e=match(),f=e.fighters[0];Object.assign(f,{x:600,y:152.65});e.fighters[1].x=800;
 e.projectiles.push({id:100,kind:'rocket',owner:0,x:600,y:140,vx:0,vy:20,ageMs:0,lifeMs:3000});
 e.step([]);assert.equal(e.projectiles.length,0);near(e.explosions[0].y,152.65);assert.equal(f.damage,0);assert.equal(f.state,'idle');
 step(e,12);assert.equal(f.damage,0,'lingering blast also excludes its launcher');
});

test('peach upper special lifts in frames 7-13 and shoots once after frame 14', () => {
  const e = match({ characters: ['peach', 'strawberry'] }); const f = e.fighters[0];
  step(e, 8, { special: true, upModifier: true }); assert.ok(f.vy < 0); assert.equal(e.projectiles.length, 0);
  step(e, 10, { special: true, upModifier: true }); assert.equal(e.events.filter(event => event.kind === 'shoot').length, 0);
  step(e, 1, { special: true, upModifier: true }); assert.equal(e.projectiles[0]?.kind, 'rocket'); near(f.vy, -5);
  step(e, 1, { special: true, upModifier: true }); assert.notEqual(f.vy, -5);
  step(e, 20); assert.equal(e.events.filter(event => event.kind === 'shoot').length, 1);
});

test('peach rocket explosion spares its launcher and only nudges a shielding target', () => {
  const e = match(); const [a, b] = e.fighters; a.x = 600; b.x = 630;
  e.projectiles.push({ id: 100, kind: 'rocket', owner: 0, x: 610, y: 140, vx: 10, vy: 0, ageMs: 0, lifeMs: 3000 });
  step(e, 1, {}, { shield: true });
  assert.equal(a.damage, 0); assert.equal(a.state, 'idle'); assert.equal(b.damage, 0); assert.equal(b.state, 'shield'); near(b.vx, 1 + 4.5 * .3); near(b.shield, 100 - DEFENSE.drainPer25Ms - shieldCost(18, 4.5));
  assert.equal(e.events.filter(event => event.kind === 'explosion').length, 1); step(e, 5); assert.equal(a.damage, 0); assert.equal(e.projectiles.length, 0);
});

test('back throw grabs only close rear targets and releases with 15 damage', () => {
  const e = match(); const [a, b] = e.fighters; b.x = 485;
  step(e, 3, { punch: true }); assert.equal(a.action, 'backThrow'); assert.equal(b.state, 'grabbed'); assert.equal(b.damage, 0);
  step(e, 8); assert.equal(b.damage, 15); assert.equal(b.state, 'thrown'); assert.equal(a.targetId, null);
  const far = match(); far.fighters[1].x = 475; step(far, 8, { punch: true }); assert.equal(far.fighters[1].damage, 0); assert.notEqual(far.fighters[0].action, 'backThrow');
});

test('interrupting a captor releases the victim', () => {
  const e = match(); const [a, b] = e.fighters; b.x = 485;
  step(e, 3, { punch: true }); assert.equal(b.state, 'grabbed');
  e.projectiles.push({ id: 100, kind: 'bullet', owner: 1, x: a.x + 20, y: a.y - 20, vx: -20, vy: 0, ageMs: 0, lifeMs: 3000 });
  step(e); assert.equal(a.state, 'thrown'); assert.notEqual(b.state, 'grabbed'); assert.equal(a.targetId, null);
});

test('upper special is consumed in air, restores on landing and consumes remaining jumps', () => {
  const e = match(); const f = e.fighters[0]; Object.assign(f, { y: 80, grounded: false, platformId: null, jumpCount: 1 });
  step(e, 1, { special: true, upModifier: true }); assert.equal(f.upSpecialReady, false);
  step(e, 19); assert.equal(f.action, 'none'); assert.equal(f.jumpCount, 3);
  step(e, 1, { special: true, upModifier: true }); assert.equal(f.action, 'none');
  Object.assign(f, { x: 500, y: 150, vy: 6 }); step(e); assert.equal(f.upSpecialReady, true); assert.equal(f.jumpCount, 0);
});

test('one-way supports landing, upward passage and explicit drop-through', () => {
  const e = match(); const f = e.fighters[0];
  step(e, 1, { down: true }); assert.equal(f.grounded, false); assert.ok(f.y > 152.65); assert.ok(f.dropMs > 0);
  step(e, 20); assert.equal(f.platformId, 'roof'); near(f.y, 254.05);
  Object.assign(f, { x: 500, y: 165, vy: -9, grounded: false, platformId: null, dropMs: 0 }); step(e, 3); assert.ok(f.y < 152.65); assert.equal(f.grounded, false);
});

test('moving platform carries by exact timeline delta', () => {
  const e = match(); e.timeMs = 1000; e.platforms = platformsAt(1000);
  const p = e.platforms.find(p => p.id === 'moving')!; const f = e.fighters[0];
  Object.assign(f, { x: p.x + p.width / 2, y: p.y, platformId: p.id, grounded: true });
  const before = f.x; step(e); const next = e.platforms.find(p => p.id === 'moving')!;
  near(f.x - before, next.dx); near(f.y, next.y); assert.equal(f.platformId, 'moving');
});

test('solid sides and underside resolve at contact even at high velocity', () => {
  const e = match(); const f = e.fighters[0];
  // Collision-unit fixture: rooftop has no reachable exposed solid ceiling.
  e.platforms = [{ id: 'box', x: 100, y: 100, width: 100, height: 20, oneWay: false, dx: 0, dy: 0 }];
  const physics = e as unknown as { move(fighter: Fighter): void };
  Object.assign(f, { x: 60, y: 125, vx: 80, vy: 0, grounded: false }); physics.move(f); near(f.x, 86); near(f.vx, 0);
  Object.assign(f, { x: 150, y: 180, vx: 0, vy: -50, grounded: false }); physics.move(f); near(f.y, 160); assert.ok(f.vy >= 0);
  Object.assign(f, { x: 150, y: 40, vx: 0, vy: 90, grounded: false }); physics.move(f); near(f.y, 100); assert.equal(f.grounded, true);
});

test('knockdown accepts an early tap at the 100ms getup window', () => {
  for (const attack of ['punch','special'] as const) {
    const e = match(); const f = e.fighters[0];
    Object.assign(f, { state: 'thrown', y: 150, vy: 6, stunMs: 1000, damage: 0, grounded: false });
    step(e); assert.equal(f.state, 'down'); step(e); assert.equal(f.state, 'down');
    step(e, 1, { [attack]: true }); step(e,2); assert.equal(f.action, 'getup');
    step(e, 15); assert.equal(f.action, 'none'); assert.equal(f.state, 'idle');
  }
});

test('ringouts decrement stocks, credit kills and respawn with three seconds protection', () => {
  const e = match(); const f = e.fighters[0]; f.x = -60; f.lastAttacker = 1;
  step(e); assert.equal(f.stocks, 2); assert.equal(f.deaths, 1); assert.equal(e.fighters[1].kills, 1); assert.equal(f.invulnerableMs, 3000); assert.equal(f.state, 'spawn');
  step(e, 24); assert.equal(f.spawnMs, 0); assert.equal(f.invulnerableMs, 2400);
  e.projectiles.push({ id: 100, kind: 'bullet', owner: 1, x: f.x - 20, y: f.y - 20, vx: 40, vy: 0, ageMs: 0, lifeMs: 3000 }); step(e); assert.equal(f.damage, 0);
  step(e, 95); assert.equal(f.invulnerableMs, 0);
  f.x = -60; step(e); assert.equal(f.stocks, 1); f.x = -60; step(e); assert.equal(e.phase, 'finished'); assert.equal(e.winner, 1); assert.equal(f.state, 'eliminated');
});

test('simultaneous final ringouts draw and emit win only once', () => {
  const e = match({ stocks: 1 }); e.fighters[0].x = -60; e.fighters[1].x = 1160;
  step(e); assert.equal(e.phase, 'finished'); assert.equal(e.winner, null); assert.deepEqual(e.fighters.map(f => f.stocks), [0, 0]);
  step(e, 20); assert.equal(e.events.filter(event => event.kind === 'win').length, 1);
});

test('effects age after finishing; pause freezes effects', () => {
  const e = match({ stocks: 1 }); e.fighters[0].x = -60; step(e); assert.ok(e.effects.length > 0);
  e.paused = true; step(e, 40); assert.equal(e.effects[0].ageMs, 0); e.paused = false; step(e, 40); assert.equal(e.effects.length, 0);
});

test('solo AI takes P2, is deterministic, pursues and jumps toward higher platforms', () => {
  const a = match({ mode: 'solo' }), b = match({ mode: 'solo' }); step(a, 40, {}, { right: true, punch: true }); step(b, 40);
  assert.deepEqual(a.fighters, b.fighters); assert.ok(a.fighters[1].x < 650);
  const e = match({ mode: 'solo' }); Object.assign(e.fighters[1], { x: 600, y: 254.05, platformId: 'roof' }); step(e); assert.equal(e.fighters[1].jumpCount, 1); assert.ok(e.fighters[1].vy < 0);
});

test('AI steers inward and uses recovery special after exhausting jumps', () => {
  const e = match({ mode: 'solo' }); const f = e.fighters[1]; Object.assign(f, { x: 1000, y: 270, grounded: false, platformId: null, jumpCount: 2, vy: 4 });
  step(e); assert.ok(f.vx < 0); assert.equal(f.action, 'upSpecial');
});

test('long synthetic match keeps finite state and event/effect queues bounded', () => {
  const e = match({ mode: 'solo', stocks: 30 });
  for (let i = 0; i < 8000; i++) {
    step(e, 1, { punch: i % 20 === 0, special: i % 40 === 1, jump: i % 80 === 2, right: i % 160 < 80, left: i % 160 >= 80 });
    for (const f of e.fighters) for (const n of [f.x, f.y, f.vx, f.vy, f.damage, f.stocks, f.shield]) assert.ok(Number.isFinite(n));
    assert.ok(e.events.length <= 128); assert.ok(e.effects.length <= 128); assert.ok(e.projectiles.length < 100);
  }
  assert.ok(e.events.length > 0); const drained = e.events.splice(0); assert.ok(drained.length > 0); assert.equal(e.events.length, 0);
});

test('simultaneous rear grab and punch outcome is independent of player index',()=>{
 const results=[];
 for(const reverse of [false,true]){const e=match({characters:['strawberry','strawberry']});e.fighters.forEach((f,i)=>{f.x=(i===0)!==reverse?500:515;f.facing=1;});step(e,3,{punch:true},{punch:true});results.push([...e.fighters].sort((a,b)=>a.x-b.x).map(f=>({damage:f.damage,state:f.state,action:f.action})));}
 assert.deepEqual(results[0],results[1]);
});
test('peach bullets hit point-blank targets on either side of the muzzle',()=>{
 for(const facing of [1,-1] as const){const e=match({characters:['peach','strawberry']});const [a,b]=e.fighters;a.facing=facing;b.x=a.x+10*facing;step(e,7,{special:true});assert.equal(b.damage,10);}
});
test('projectile sweep accounts for a moving target during the same step',()=>{
 const e=match();const b=e.fighters[1];Object.assign(b,{x:610,y:145,vy:-20,vx:0,grounded:false,platformId:null,state:'thrown',stunMs:1000});
 e.projectiles.push({id:100,kind:'bullet',owner:0,x:590,y:130,vx:20,vy:0,ageMs:0,lifeMs:3000});step(e);assert.equal(b.damage,10);
});


test('default 60Hz runs exactly 180 countdown steps and 60 playing steps per second', () => {
  const e = new ArenaEngine({ mode: 'versus', characters: ['strawberry', 'peach'], stocks: 3, seed: 1 });
  assert.equal(STEP_MS, 1000 / 60); assert.equal(e.stepMs, STEP_MS);
  step(e, 179); assert.equal(e.phase, 'countdown'); near(e.countdownMs, STEP_MS);
  step(e); assert.equal(e.phase, 'playing'); assert.equal(e.countdownMs, 0); assert.equal(e.timeMs, 0);
  Object.assign(e.fighters[0], { x: 500, y: 152.65, vx: 0, vy: 0, grounded: true, platformId: 'upper', state: 'idle', spawnMs: 0 });
  step(e, 59, { right: true }); near(e.timeMs, 1000 - STEP_MS);
  step(e, 1, { right: true }); assert.equal(e.timeMs, 1000); near(e.fighters[0].x, 692);
});

test('25ms and 60Hz preserve one-second movement and shield drain/regeneration', () => {
  for (const stepMs of [LEGACY_STEP_MS, STEP_MS]) {
    const e = match({}, stepMs); const f = e.fighters[0]; const ticks = Math.round(1000 / stepMs);
    step(e, ticks, { right: true }); near(f.x, 692); near(f.vx, 4.8);
    f.shield = 80; step(e, ticks, { shield: true }); near(f.shield, 60);
    step(e, ticks); near(f.shield, 64);
    f.shield = 0.4; step(e, Math.ceil(0.4/(DEFENSE.drainPer25Ms*stepMs/25)), { shield: true });
    assert.equal(f.shield, 0); assert.notEqual(f.state, 'shield');
  }
});

test('25ms and 60Hz preserve jump samples, apex and landing time', () => {
  const results = [LEGACY_STEP_MS, STEP_MS].map(stepMs => {
    const e = match({}, stepMs); const f = e.fighters[0]; f.x = 650;
    const samples: { y: number; vy: number }[] = []; let apex = f.y; let ticks = 0;
    for (let sample = 0; sample < 18; sample++) {
      for (let tick = 0; tick < Math.round(50 / stepMs); tick++) {
        step(e, 1, { jump: ticks === 0 }); ticks++; apex = Math.min(apex, f.y);
      }
      samples.push({ y: f.y, vy: f.vy });
    }
    while (!f.grounded && ticks < 100) { step(e); ticks++; }
    assert.equal(f.platformId, 'upper'); near(samples[8].y, 152.65 - 85.5);
    return { samples, height: 152.65 - apex, landingMs: ticks * stepMs };
  });
  for (let i = 0; i < results[0].samples.length; i++) {
    near(results[0].samples[i].y, results[1].samples[i].y);
    near(results[0].samples[i].vy, results[1].samples[i].vy);
  }
  near(results[0].height, results[1].height, 0.1);
  assert.ok(Math.abs(results[0].landingMs - results[1].landingMs) <= LEGACY_STEP_MS);
});

test('air friction preserves velocity and integrated distance across step rates', () => {
  const results = [LEGACY_STEP_MS, STEP_MS].map(stepMs => {
    const e = match({}, stepMs); const f = e.fighters[0];
    Object.assign(f, { x: 650, y: 0, vx: 4, vy: 0, grounded: false, platformId: null, state: 'air' });
    step(e, Math.round(50 / stepMs)); return { x: f.x, vx: f.vx, y: f.y, vy: f.vy };
  });
  for (const key of ['x', 'vx', 'y', 'vy'] as const) near(results[0][key], results[1][key]);
  near(results[1].x, 654.76); near(results[1].vx, 1.96);
});

test('bullets and accelerating rockets preserve trajectory across step rates', () => {
  for (const kind of ['bullet', 'rocket'] as const) {
    const results = [LEGACY_STEP_MS, STEP_MS].map(stepMs => {
      const e = match({}, stepMs);
      e.projectiles.push({ id: 100, kind, owner: 0, x: 100, y: -100, vx: kind === 'bullet' ? 20 : 9, vy: kind === 'bullet' ? 0 : 12, ageMs: 0, lifeMs: 3000 });
      step(e, Math.round(200 / stepMs)); assert.equal(e.projectiles.length, 1); return e.projectiles[0];
    });
    for (const key of ['x', 'y', 'vx', 'vy', 'ageMs'] as const) near(results[0][key], results[1][key]);
    near(results[1].x, kind === 'bullet' ? 260 : 172); near(results[1].y, kind === 'bullet' ? -100 : 14);
  }
});

test('60Hz timers, effects and legacy projectile lifetime handle exact floating boundaries', () => {
  for (const stepMs of [LEGACY_STEP_MS, STEP_MS]) {
    const e = match({}, stepMs); const f = e.fighters[0];
    Object.assign(f, { spawnMs: 600, invulnerableMs: 3000, state: 'spawn', dropMs: 250 });
    e.effects.push({ id: 101, kind: 'hit', x: 0, y: 0, ageMs: 0, lifeMs: 300, color: 0 });
    e.projectiles.push({ id: 100, kind: 'bullet', owner: 0, x: 50, y: -100, vx: 0, vy: 0, ageMs: 0, lifeMs: 3000 });
    step(e, Math.round(600 / stepMs)); assert.equal(f.spawnMs, 0); near(f.invulnerableMs, 2400);
    assert.equal(f.dropMs, 0); assert.equal(e.effects.length, 0);
    step(e, Math.round(2400 / stepMs)); assert.equal(f.invulnerableMs, 0);
    assert.equal(e.projectiles.length, 1); assert.equal(e.projectiles[0].ageMs, 3000);
    step(e); assert.equal(e.projectiles.length, 0);
    f.hitstopMs = 50; step(e, Math.round(50 / stepMs), { punch: true });
    assert.equal(f.hitstopMs, 0); assert.equal(f.action, 'none');
    step(e); step(e, 1, { punch: true }); assert.equal(f.action, 'punch');
  }
});

test('action windows use accelerated basic playback and unchanged skill playback at both rates', () => {
  const actions: [CharacterId, Action, number][] = [
    ['strawberry', 'punch', 7], ['strawberry', 'runPunch', 13], ['strawberry', 'airPunch', 11],
    ['strawberry', 'uppercut', 8], ['strawberry', 'special', 15], ['peach', 'special', 12],
    ['strawberry', 'upSpecial', 14], ['peach', 'upSpecial', 20], ['strawberry', 'backThrow', 7],
    ['strawberry', 'getup', 10], ['strawberry', 'dodge', 13],
  ];
  for (const [character, action, frames] of actions) for (const stepMs of [LEGACY_STEP_MS, STEP_MS]) {
    const e = match({ characters: [character, 'strawberry'] }, stepMs); const f = e.fighters[0];
    e.fighters[1].invulnerableMs = 10000;
    (e as unknown as { start(fighter: Fighter, action: Action): void }).start(f, action);
    let ticks = 0;
    while (f.action !== 'none' && ticks < 100) {
      const previousMs = f.actionMs; step(e); ticks++;
      const speed=['punch','runPunch','airPunch','uppercut'].includes(action)?1.25:1;
      if (f.actionMs > 0) {
        near(f.actionMs, previousMs + stepMs);
        assert.equal(f.actionFrame, Math.min(frames, Math.floor((ticks * stepMs * speed + 1e-7) * 30 / 1000) + 1));
      }
    }
    assert.equal(f.action, 'none');
    const duration = ticks * stepMs, expected = (frames - 1) * 1000 / 30 / (['punch','runPunch','airPunch','uppercut'].includes(action)?1.25:1);
    assert.ok(duration + 1e-7 >= expected && duration - expected < stepMs + 1e-7);
    if (stepMs === STEP_MS) near(duration, Math.ceil(expected/stepMs-1e-7)*stepMs);
  }
  const e = match({}, STEP_MS); e.fighters[1].x = 530;
  step(e, 3, { punch: true }); assert.equal(e.fighters[1].damage, 0); assert.equal(e.fighters[0].actionFrame, 2);
  step(e, 1, { punch: true }); assert.equal(e.fighters[1].damage, 5); assert.equal(e.fighters[0].actionFrame, 3);
});

test('up punch selects uppercut on ground and air punch in air',()=>{
 for(const hz of [25,STEP_MS]){const e=match({},hz);Object.assign(e.fighters[0],{grounded:false,platformId:null,y:60});step(e,1,{punch:true,upModifier:true});assert.equal(e.fighters[0].action,'airPunch');const run=match({},hz);step(run,1,{right:true,punch:true,upModifier:true});assert.equal(run.fighters[0].action,'uppercut');const still=match({},hz);step(still,1,{punch:true,upModifier:true});assert.equal(still.fighters[0].action,'uppercut');}
});

test('default 60Hz long match keeps all clocks, fighters and projectiles finite', () => {
  const e = match({ mode: 'solo', stocks: 999 }, STEP_MS);
  let cutInSteps=0;
  for (let i = 0; i < 12000; i++) {
    if(e.effects.some(effect=>effect.kind==='superCast'))cutInSteps++;
    step(e, 1, { punch: i % 30 === 0, special: i % 60 === 1, jump: i % 120 === 2, right: i % 240 < 120, left: i % 240 >= 120 });
    assert.ok(Number.isFinite(e.timeMs));
    for (const f of e.fighters) for (const key of ['x', 'y', 'vx', 'vy', 'damage', 'shield', 'actionMs', 'invulnerableMs', 'stunMs', 'hitstopMs', 'spawnMs', 'dropMs', 'aiCooldownMs'] as const) assert.ok(Number.isFinite(f[key]), key);
    for (const p of e.projectiles) for (const key of ['x', 'y', 'vx', 'vy', 'ageMs', 'lifeMs'] as const) assert.ok(Number.isFinite(p[key]), key);
    assert.ok(e.events.length <= 128 && e.effects.length <= 128 && e.projectiles.length < 100);
  }
  assert.ok(cutInSteps>0);assert.equal(e.timeMs, Math.round((12000-cutInSteps)*STEP_MS)); assert.equal(e.phase, 'playing');
});


test('Mogadishu explosion regions damage entrants and preserve environmental attribution',()=>{
 const e=match({stage:'mogadishu'}),f=e.fighters[0],hazard=getStage('mogadishu').hazards[0];
 Object.assign(f,{x:hazard.x+hazard.width/2,y:hazard.y+10,vx:0,vy:0,grounded:false,platformId:null,state:'air',lastAttacker:1});
 e.step([]);
 assert.ok(f.damage>0);assert.equal(f.lastAttacker,1);assert.ok(e.explosions.some(x=>x.environmental));
 f.x=getStage('mogadishu').bounds.left-1;f.hitstopMs=0;e.step([]);
 assert.equal(e.fighters[1].kills,1);assert.equal(f.deaths,1);
});

test('B52 lower airflow carries a falling fighter right and resets downward velocity',()=>{
 const e=match({stage:'b52'}),f=e.fighters[0];
 Object.assign(f,{x:300,y:310,vx:0,vy:4,grounded:false,platformId:null,state:'air'});
 e.step([]);near(f.x,330);near(f.vy,0);assert.equal(f.damage,0);
});
const fourCharacters: CharacterId[] = ['strawberry', 'peach', 'trash', 'coffee'];

test('four human slots move independently and omitted controls are idle', () => {
  const e = match({characters:fourCharacters});
  assert.equal(e.fighters.length,4);
  e.fighters.forEach((f,i)=>{f.x=400+i*100;});
  e.step([input({left:true}),input({right:true}),input({left:true}),input({left:true})]);
  near(e.fighters[0].vx,-4.8); near(e.fighters[1].vx,4.8);
  near(e.fighters[2].vx,-3.84); near(e.fighters[3].vx,-6.72);
  e.step([]); assert.ok(e.fighters.every(f => f.vx === 0));
  assert.throws(() => match({characters:['peach']}), /2 to 4/);
});

test('four-player AI targets living opponents, excludes teammates and self, and retargets eliminated slots', () => {
  const e = match({characters:fourCharacters,ai:[false,false,true,false],teams:[1,2,1,2]});
  e.fighters[1].stocks = 0; e.fighters[1].state = 'eliminated';
  // Keep both actors on the upper platform so edge recovery cannot override pursuit.
  e.fighters[2].x=600;e.fighters[3].x=700;e.fighters[2].aiCooldownMs=1000;
  assert.equal(e.selectTarget(e.fighters[2])?.id,3);
  e.step([]); assert.equal(e.fighters[2].aiTargetId,3);
  assert.ok(e.fighters[2].vx > 0);
  e.fighters[3].stocks = 0;
  assert.equal(e.selectTarget(e.fighters[2]),undefined);
  assert.equal(e.fighters[2].aiTargetId,null);
});

test('explicit human/CPU config overrides solo defaults and AI difficulty changes response delay', () => {
  const human = match({mode:'solo',ai:[false,false]});
  step(human,1,{}, {right:true}); near(human.fighters[1].vx,4.8);
  const delays = [1,9].map(level => {
    const e = match({ai:[true,false],aiLevels:[level,5]});
    e.step([]); return e.fighters[0].aiCooldownMs;
  });
  assert.ok(delays[0] > delays[1] + 200);
});

test('teams block friendly melee and projectile hits, then finish together in stock mode', () => {
  const e = match({characters:fourCharacters,teams:[1,1,2,2],stocks:1});
  e.fighters[1].x = 530;
  step(e,3,{punch:true}); assert.equal(e.fighters[1].damage,0);
  e.projectiles.push({id:100,kind:'bullet',owner:0,x:510,y:130,vx:40,vy:0,ageMs:0,lifeMs:3000});
  step(e); assert.equal(e.fighters[1].damage,0);
  e.fighters[2].x = -60; e.fighters[3].x = 1160;
  step(e); assert.equal(e.phase,'finished'); assert.deepEqual(e.winners,[0,1]); assert.equal(e.winningTeam,1);
});

test('time mode respawns indefinitely and resolves equal scores through sudden death', () => {
  const e = match({characters:fourCharacters,stocks:1,rule:'time',timeLimitMs:100});
  Object.assign(e.fighters[0],{x:-60,lastAttacker:1});
  Object.assign(e.fighters[1],{x:1160,lastAttacker:0});
  step(e);
  assert.equal(e.phase,'playing'); assert.ok(e.fighters.every(f => f.stocks === 1));
  assert.deepEqual(e.fighters.map(f=>f.score),[0,0,0,0]);
  assert.equal(e.fighters[0].kills,1); assert.equal(e.fighters[1].kills,1);
  step(e,3); assert.equal(e.remainingMs,30000); assert.equal(e.phase,'playing');
  assert.deepEqual(e.suddenDeath?.participants,[0,1,2,3]);assert.ok(e.fighters.every(f=>f.damage===150&&f.stocks===1));
  e.remainingMs=e.stepMs;step(e);assert.equal(e.phase,'finished');assert.equal(e.winner,null);
  assert.deepEqual(e.rankings.map(r=>r.rank),[1,1,1,1]);
});

test('time winner uses kills minus deaths and team totals; pause freezes the clock', () => {
  const e = match({characters:fourCharacters,rule:'time',timeLimitMs:50,teams:[1,1,2,2]});
  e.fighters[2].x = -60; e.fighters[2].lastAttacker = 1;
  step(e); assert.equal(e.remainingMs,25); assert.equal(e.fighters[1].score,1); assert.equal(e.fighters[2].score,-1);
  e.paused = true; step(e,10); assert.equal(e.remainingMs,25);
  e.paused = false; step(e); assert.deepEqual(e.winners,[0,1]); assert.equal(e.winningTeam,1);
  assert.equal(e.rankings[0].player,1); assert.equal(e.rankings[0].rank,1);
  assert.deepEqual(e.rankings.map(r=>r.rank),[1,2,2,4]);
});

test('endurance replaces defeated CPUs, increases difficulty and ends on human elimination', () => {
  const e = match({mode:'endurance',stocks:2,ai:[false,false]});
  assert.equal(e.fighters[1].stocks,1);
  for(let i=0;i<3;i++) {
    Object.assign(e.fighters[1],{x:-60,lastAttacker:0}); step(e);
    assert.equal(e.phase,'playing'); assert.equal(e.fighters[1].stocks,1); assert.equal(e.fighters[1].state,'spawn');
    assert.equal(e.enduranceKills,i+1); assert.equal(e.enduranceLevel,i+2); assert.equal(e.config.aiLevels?.[1],i+2);
    assert.equal(e.fighters[0].kills,i+1); assert.equal(e.fighters[1].damage,0);
  }
  e.fighters[0].x = -60; step(e); assert.equal(e.phase,'playing');
  e.fighters[0].x = -60; step(e); assert.equal(e.phase,'finished'); assert.equal(e.winner,1);
});

test('tutorial stays open after ringouts and timer, supports healing and practice reset', () => {
  const e = match({mode:'tutorial',stocks:1,rule:'time',timeLimitMs:25});
  e.fighters[0].damage = 140; e.heal(0,40); assert.equal(e.fighters[0].damage,100); e.heal(); assert.equal(e.fighters[0].damage,0);
  e.fighters.forEach(f=>{f.x=-60;}); step(e,3); assert.equal(e.phase,'playing'); assert.ok(e.fighters.every(f=>f.stocks===1));
  e.tutorialStep = 4; e.spawnItem('mine',500,150); e.resetTutorial();
  assert.equal(e.tutorialStep,0); assert.equal(e.items.length,0); assert.ok(e.fighters.every(f=>f.damage===0));
});

test('every stage uses its own four spawns and blast bounds', () => {
  for(const stage of ['rooftop','mogadishu','b52','space'] as const) {
    const e = new ArenaEngine({mode:'versus',characters:fourCharacters,stocks:2,seed:42,stage});
    const definition = getStage(stage);
    e.fighters.forEach((f,i)=>{near(f.x,definition.spawns[i].x);near(f.y,definition.spawns[i].y);});
    e.phase='playing'; e.fighters[3].x=definition.bounds.left-10; e.step([]);
    assert.equal(e.fighters[3].stocks,1); near(e.fighters[3].x,definition.spawns[3].x);
  }
});

test('all six fighters retain weight and speed with current special timeline lengths', () => {
  const expected = {strawberry:[.5,.5,15,10],peach:[.4,.5,12,20],trash:[.6,.4,13,20],coffee:[.4,.7,16,10],default:[.5,.5,9,19],aubergine:[.5,.6,10,15]};
  for(const character of Object.keys(expected) as CharacterId[]) {
    const c=CHARACTER[character]; assert.deepEqual([c.weight,c.speed,c.specialFrames,c.upFrames],expected[character]);
    for(const hz of [25,STEP_MS]) for(const action of ['special','upSpecial'] as const) {
      const e=match({characters:[character,'strawberry']},hz); e.fighters[1].invulnerableMs=10000;
      const f=e.fighters[0]; f.x=650;
      (e as unknown as {start(f:Fighter,a:Action):void}).start(f,action);
      let ticks=0; while(f.action!=='none'&&ticks<200){e.step([]);ticks++;}
      const duration=ticks*hz, expectedMs=((action==='special'?c.specialFrames:character==='strawberry'?14:c.upFrames)-1)*1000/30;
      assert.ok(duration+1e-7>=expectedMs&&duration-expectedMs<hz+1e-7, character+' '+action);
    }
  }
});

test('coffee, aubergine and trash launch distinct damage/speed/lifetime projectiles once', () => {
  for(const [character,kind,frame,damage,speed,life] of [
    ['coffee','poop',9,12,9,3000],['aubergine','pencil',9,20,7,2500],['trash','garbage',6,8,8,650],
  ] as const) {
    const e=match({characters:[character,'peach']},STEP_MS); e.fighters[0].x=600; e.fighters[1].x=800;
    const ticks=(frame-1)*2;
    step(e,ticks-1,{special:true}); assert.equal(e.projectiles.length,0);
    step(e,1,{special:true}); const p=e.projectiles[0]; assert.equal(p?.kind,kind); assert.equal(p.vx,speed); assert.equal(p.damage,damage); assert.equal(p.lifeMs,life);
    step(e,30,{special:true}); assert.equal(e.events.filter(event=>event.kind==='shoot').length,1);
  }
});

function resolveCoffeeProjectiles(e: ArenaEngine): void {
  const hits: unknown[]=[];
  const combat=e as unknown as {updateProjectiles(hits:unknown[]):void;hit(hit:unknown):void};
  combat.updateProjectiles(hits);hits.forEach(hit=>combat.hit(hit));
}

function coffeeWallImpact(stepMs=STEP_MS, teams?:number[]): ArenaEngine {
  const e=match({characters:['coffee','peach','trash','aubergine'],teams},stepMs);
  e.platforms=[{id:'splash-wall',x:600,y:0,width:5,height:300,oneWay:false,dx:0,dy:0}];
  e.fighters.forEach((f,i)=>Object.assign(f,{x:i===0?550:1000,y:120}));
  e.projectiles.push({id:10000,kind:'poop',owner:0,x:590,y:100,vx:30,vy:0,ageMs:0,lifeMs:3000});
  return e;
}

for (const stepMs of [LEGACY_STEP_MS,STEP_MS]) {
  test('coffee special damages a direct target and nearby airborne enemy once at '+stepMs+'ms',()=>{
    for(const facing of [-1,1] as const){
      const e=match({characters:['coffee','peach','trash','aubergine']},stepMs),a=e.fighters[0];
      Object.assign(a,{x:600,facing});
      Object.assign(e.fighters[1],{x:600+90*facing});
      Object.assign(e.fighters[2],{x:600+90*facing,y:90,grounded:false,platformId:null,hitstopMs:1000});
      Object.assign(e.fighters[3],{x:600+250*facing,hitstopMs:1000});
      let launched=false;
      for(let n=0;n<Math.ceil(650/stepMs);n++){step(e,1,{special:true});if(e.fighters[1].damage>0&&e.fighters[1].vx*facing>0)launched=true;}
      assert.deepEqual(e.fighters.map(f=>f.damage),[0,12,12,0]);
      assert.equal(e.events.filter(event=>event.kind==='shoot').length,1);
      assert.equal(e.events.filter(event=>event.kind==='hit').length,2);
      assert.equal(e.projectiles.length,0);
      assert.ok(launched);
    }
  });

  test('coffee projectile catches exact seven pixel grazes but misses outside its body radius at '+stepMs+'ms',()=>{
    for(const y of [122,121.99]){
      const e=match({characters:['coffee','peach']},stepMs);e.platforms=[];
      Object.assign(e.fighters[1],{x:620,y});
      e.projectiles.push({id:10000,kind:'poop',owner:0,x:590,y:129,vx:30,vy:0,ageMs:0,lifeMs:3000});
      resolveCoffeeProjectiles(e);
      assert.equal(e.fighters[1].damage,y===122?12:0);
      assert.equal(e.projectiles.length,y===122?0:1);
    }
  });

  test('coffee wall splash uses a forty-two pixel circle with exact edges and blocks the far side at '+stepMs+'ms',()=>{
    for(const [x,y,inside]of [[544,120,true],[543.99,120,false],[586,58,true],[586,57.99,false],[586,182,true],[586,182.01,false],[558,70,true],[556,70,false],[640,120,false]] as const){
      const e=coffeeWallImpact(stepMs);Object.assign(e.fighters[1],{x,y});
      resolveCoffeeProjectiles(e);
      assert.equal(e.fighters[1].damage,inside?12:0,'body at '+x+','+y);
      assert.equal(e.fighters[0].damage,0);
      assert.equal(e.projectiles.length,0);
      const fx=e.effects.find(effect=>effect.kind==='coffeeBurst');
      assert.ok(fx);near(fx.x,600);near(fx.y,100);assert.equal(fx.size,42);
    }
  });

  test('coffee splash preserves team immunity, shields, invincibility and knockback strength at '+stepMs+'ms',()=>{
    const e=coffeeWallImpact(stepMs,[1,2,1,3]);
    Object.assign(e.fighters[1],{x:560});Object.assign(e.fighters[2],{x:560});
    Object.assign(e.fighters[3],{x:560,state:'shield'});
    resolveCoffeeProjectiles(e);
    assert.deepEqual(e.fighters.map(f=>f.damage),[0,12,0,0]);
    assert.equal(e.fighters[3].state,'shield');near(e.fighters[3].shield,100-shieldCost(12,3));near(e.fighters[3].vx,1+3*.3);
    const power=3,expected=power+power*.4-power*.4+.12*Math.log(power)*power+3/4;
    near(e.fighters[1].vx,-Math.cos(Math.PI/4)*expected);
    for(const patch of [{invulnerableMs:100},{starMs:100},{state:'dodge'},{state:'down'},{state:'spawn'}]){
      const immune=coffeeWallImpact(stepMs);Object.assign(immune.fighters[1],{x:560,...patch});
      resolveCoffeeProjectiles(immune);assert.equal(immune.fighters[1].damage,0);
    }
  });

  test('coffee sweep retains fast crossing targets and expiring shots create no splash at '+stepMs+'ms',()=>{
    const e=match({characters:['coffee','peach']},stepMs),b=e.fighters[1];e.platforms=[];
    Object.assign(b,{x:590,y:152.65,vx:-200,grounded:false,platformId:null});
    e.projectiles.push({id:10000,kind:'poop',owner:0,x:590,y:128.65,vx:9,vy:0,ageMs:0,lifeMs:3000});
    e.step([]);assert.equal(b.damage,12);
    const expired=coffeeWallImpact(stepMs);expired.projectiles[0].ageMs=3000;
    resolveCoffeeProjectiles(expired);assert.equal(expired.projectiles.length,0);assert.equal(expired.effects.length,0);
  });
}

test('default special electrocutes nearby fighters and releases a bouncing energy ball at final frame', () => {
  const e=match({characters:['default','peach']}); e.fighters[1].x=530;
  step(e,3,{special:true}); assert.equal(e.fighters[1].damage,10); assert.equal(e.fighters[1].electricMs,100); assert.ok(e.fighters[1].hitstopMs>=100);
  const far=match({characters:['default','peach']}); far.fighters[1].x=800;
  step(far,10,{special:true}); assert.equal(far.projectiles.length,0);
  step(far,1,{special:true}); assert.equal(far.projectiles[0]?.kind,'energy'); assert.equal(far.projectiles[0].vx,6.5);
  const bounce=match(); bounce.projectiles.push({id:100,kind:'energy',owner:0,x:860,y:240,vx:20,vy:0,ageMs:0,lifeMs:2000});
  step(bounce); assert.equal(bounce.projectiles.length,1); assert.equal(bounce.projectiles[0].vx,-20); assert.ok(bounce.projectiles[0].x<876.6);
});

test('trash upper special waits until frame eleven and scatters twenty ballistic pieces once', () => {
  const e=match({characters:['trash','peach']},STEP_MS); const [a,b]=e.fighters;
  Object.assign(b,{x:800,y:-100,grounded:false,platformId:null,hitstopMs:1000});
  step(e,19,{special:true,upModifier:true}); assert.equal(e.projectiles.length,0);
  step(e,1,{special:true,upModifier:true}); assert.equal(e.projectiles.length,20);
  assert.ok(e.projectiles.every(p=>p.kind==='garbage'&&p.lifeMs===500));
  assert.ok(e.projectiles.some(p=>p.vx<0)&&e.projectiles.some(p=>p.vx>0)); assert.ok(a.vy<0);
  step(e,10,{special:true,upModifier:true}); assert.equal(e.events.filter(event=>event.kind==='explosion').length,1);
});

test('aubergine upper special only hits above thirty pixels with near-vertical launch', () => {
  for(const distance of [20,30,40,60]) {
    const e=match({characters:['aubergine','peach']});const [a,b]=e.fighters;
    Object.assign(a,{action:'upSpecial',state:'attack',actionMs:250,actionFrame:8});
    Object.assign(b,{x:a.x+10,y:a.y-distance,grounded:false,platformId:null});
    const hits: unknown[]=[];
    const combat=e as unknown as {attack(f:Fighter,hits:unknown[]):void;hit(h:unknown):void};
    combat.attack(a,hits); hits.forEach(h=>combat.hit(h));
    assert.equal(b.damage,distance>=30?20:0);
    if(distance>=30) assert.ok(-b.vy>Math.abs(b.vx)*10);
  }
});

test('default upper special starts electricity after frame ten and rejects targets below', () => {
  for(const [frame,vertical,damage] of [[10,-10,0],[11,-10,26],[11,15,26],[11,16,0]]) {
    const e=match({characters:['default','peach']}); const [a,b]=e.fighters;
    Object.assign(a,{action:'upSpecial',state:'attack',actionFrame:frame}); Object.assign(b,{x:a.x+10,y:a.y+vertical});
    const hits:unknown[]=[];const combat=e as unknown as {attack(f:Fighter,h:unknown[]):void;hit(h:unknown):void};
    combat.attack(a,hits);hits.forEach(h=>combat.hit(h));assert.equal(b.damage,damage);
    if(damage) assert.equal(b.electricMs,300);
  }
});

test('punch picks up a mine then a new punch throws it; held buttons never retrigger', () => {
  const e=match(); const f=e.fighters[0], item=e.spawnItem('mine',f.x+20,f.y-2);
  step(e,3,{punch:true}); assert.equal(item.heldBy,0); assert.equal(f.heldItem,'mine');
  step(e,20,{punch:true}); assert.equal(item.state,'held');
  step(e); step(e,1,{punch:true}); assert.equal(item.state,'flying'); assert.equal(item.heldBy,null); assert.equal(f.heldItem,null);
  assert.ok(item.vx>7&&item.vy<0); assert.equal(e.events.filter(event=>event.kind==='throw').length,1);
});

test('uppercut throws held grenades vertically with original power fifteen', () => {
  const e=match(); const f=e.fighters[0], item=e.spawnItem('grenade',f.x,f.y-2);
  step(e,12,{punch:true}); step(e); step(e,1,{punch:true,upModifier:true});
  assert.equal(item.state,'flying'); near(item.vx,0); near(item.vy,-14.4); assert.equal(f.heldItem,null);
});

test('grenade impact explodes once with size four and preserves owner attribution', () => {
  const e=match(); const [a,b]=e.fighters; a.x=550;b.x=630;
  const item=e.spawnItem('grenade',600,140);Object.assign(item,{state:'flying',owner:0,vx:40,vy:0});
  step(e);assert.equal(e.items.length,0);assert.equal(b.damage,20);assert.equal(b.lastAttacker,0);
  assert.equal(e.events.filter(event=>event.kind==='explosion').length,1);step(e,5);assert.equal(b.damage,20);
});

test('thrown mines attach, arm after one second and explode on proximity including the owner', () => {
  const e=match();const [a,b]=e.fighters;a.x=750;b.x=790;
  const item=e.spawnItem('mine',600,150);Object.assign(item,{state:'flying',owner:0,vx:0,vy:5});
  step(e);assert.equal(item.state,'attached');assert.equal(item.platformId,'upper');assert.equal(item.armed,false);
  step(e,39);assert.equal(item.armed,false);step(e);assert.equal(item.armed,true);
  Object.assign(a,{x:item.x,y:152.65,grounded:true,platformId:'upper'});step(e);
  assert.equal(e.items.length,0);assert.equal(a.damage,15);assert.equal(a.lastAttacker,null);
});

test('a flying mine damages each target once and ricochets instead of exploding', () => {
  const e=match(); e.fighters[0].x=550;e.fighters[1].x=630;
  const item=e.spawnItem('mine',600,140);Object.assign(item,{state:'flying',owner:0,vx:40,vy:0});
  step(e);assert.equal(e.fighters[1].damage,20);assert.ok(item.vx<0);assert.deepEqual(item.hitIds,[1]);assert.equal(e.items.length,1);
  assert.equal(e.events.filter(event=>event.kind==='explosion').length,0);
});

test('star contact grants nine seconds of protection and default random items exclude stars', () => {
  const e=match({},STEP_MS);const f=e.fighters[0];
  const star=e.spawnItem('star',f.x,f.y-20);Object.assign(star,{vx:0,vy:0});step(e);
  assert.equal(f.starMs,9000);assert.equal(e.items.length,0);
  e.projectiles.push({id:100,kind:'bullet',owner:1,x:f.x-20,y:f.y-20,vx:40,vy:0,ageMs:0,lifeMs:3000});step(e);assert.equal(f.damage,0);
  step(e,539);assert.equal(f.starMs,0);
  const gen=match({mode:'tutorial',itemFrequency:5,seed:42});
  for(let i=0;i<2400;i++){gen.step([]);assert.ok(gen.items.every(item=>item.kind!=='star'));}
  assert.ok(gen.events.some(event=>event.kind==='itemSpawn'));
});

test('optional star generation remains outside the default original item pool',()=>{
 for(const enabled of [false,true]){
  const e=match({mode:'tutorial',itemFrequency:5,starItems:enabled});
  let star=false;for(let i=0;i<20000;i++){e.step([]);star ||= e.items.some(item=>item.kind==='star');}
  assert.equal(star,enabled);
 }
});

test('item generation is seeded, frequency zero is disabled, idle items expire and pause freezes them', () => {
  const a=match({mode:'tutorial',itemFrequency:5}),b=match({mode:'tutorial',itemFrequency:5}),off=match({mode:'tutorial'});
  for(let i=0;i<2400;i++){a.step([]);b.step([]);off.step([]);}
  assert.deepEqual(a.items,b.items);assert.equal(off.items.length,0);
  const e=match();const item=e.spawnItem('mine',500,150);e.paused=true;step(e,500);assert.equal(item.ageMs,0);
  e.paused=false;step(e,400);assert.equal(e.items.length,1);step(e);assert.equal(e.items.length,0);
});

test('new ballistic and oscillating projectiles preserve trajectory at 25ms and 60Hz', () => {
  for(const kind of ['garbage','energy','pencil','poop'] as const) {
    const samples=[25,STEP_MS].map(hz=>{const e=match({},hz);e.projectiles.push({id:100,kind,owner:0,x:100,y:-100,vx:7,vy:-2,ageMs:0,lifeMs:3000});step(e,Math.round(200/hz));return e.projectiles[0];});
    for(const key of ['x','y','vx','vy','ageMs'] as const)near(samples[0][key],samples[1][key],1e-7);
  }
});


test('four-player projectile sweep hits the nearest hostile body rather than array order', () => {
  const e=match({characters:fourCharacters,teams:[0,1,0,2]});
  e.fighters[0].x=400;e.fighters[1].x=750;e.fighters[2].x=520;e.fighters[3].x=610;
  e.projectiles.push({id:100,kind:'pencil',owner:0,x:450,y:130,vx:400,vy:0,ageMs:0,lifeMs:2500});
  e.step([]);assert.equal(e.fighters[1].damage,0);assert.equal(e.fighters[2].damage,0);assert.equal(e.fighters[3].damage,20);
});

test('a third fighter can interrupt a back throw without leaving the victim attached', () => {
  const e=match({characters:fourCharacters});const [a,b,c]=e.fighters;b.x=485;c.x=700;e.fighters[3].x=800;
  step(e,3,{punch:true});assert.equal(b.state,'grabbed');
  e.projectiles.push({id:100,kind:'bullet',owner:2,x:a.x+20,y:a.y-20,vx:-20,vy:0,ageMs:0,lifeMs:3000});
  e.step([]);assert.equal(a.state,'thrown');assert.notEqual(b.state,'grabbed');assert.equal(a.targetId,null);
});

test('AI picks up items and deliberately throws them toward a distant opponent', () => {
  const e=match({ai:[true,false],aiLevels:[20,1]});const f=e.fighters[0];
  const item=e.spawnItem('grenade',f.x+15,f.y-2);
  for(let i=0;i<80&&!e.events.some(event=>event.kind==='throw');i++)e.step([]);
  assert.ok(e.events.some(event=>event.kind==='pickup'&&event.player===0));
  assert.ok(e.events.some(event=>event.kind==='throw'&&event.player===0));
  assert.equal(item.owner,0);assert.equal(item.heldBy,null);
});

test('item death cleanup frees held slots and zero time limit remains an open match', () => {
  const e=match({rule:'time',timeLimitMs:0,stocks:1});const f=e.fighters[0];
  e.spawnItem('mine',f.x+10,f.y-2);step(e,3,{punch:true});assert.equal(f.heldItem,'mine');
  f.x=-60;step(e);assert.equal(f.heldItem,null);assert.equal(e.items.length,0);
  step(e,400);assert.equal(e.phase,'playing');assert.equal(e.remainingMs,0);assert.equal(f.stocks,1);
});

test('all six characters retain finite state in a deterministic four-player match with items', () => {
  for(const characters of [fourCharacters,['default','aubergine','coffee','trash'] as CharacterId[]]) {
    const e=match({mode:'tutorial',characters,ai:[true,true,true,true],aiLevels:[1,7,12,20],itemFrequency:5},STEP_MS);
    let cutInSteps=0;
    for(let i=0;i<3600;i++) {
      if(e.effects.some(effect=>effect.kind==='superCast'))cutInSteps++;
      e.step([]);
      for(const f of e.fighters) for(const key of ['x','y','vx','vy','damage','actionMs','starMs','electricMs'] as const) assert.ok(Number.isFinite(f[key]),key);
      for(const item of e.items) for(const key of ['x','y','vx','vy','ageMs'] as const) assert.ok(Number.isFinite(item[key]),key);
      assert.ok(e.events.length<=128&&e.effects.length<=128&&e.projectiles.length<100&&e.items.length<=16);
    }
    assert.ok(cutInSteps>0);assert.equal(e.timeMs,Math.round((3600-cutInSteps)*STEP_MS));assert.equal(e.phase,'playing');
  }
});


test('item spawning samples original SpawnH rectangles in each selected stage', () => {
  for(const stage of ['rooftop','mogadishu','b52','space'] as const) {
    const e=match({stage});
    for(let i=0;i<20;i++) {
      const item=e.spawnItem('mine');
      assert.ok(ITEM_SPAWNS[stage].some(region=>Math.abs(item.y-(region.y-2))<1e-8&&item.x>=region.x&&item.x<region.x+region.width));
    }
  }
});

test('natural knockdown lasts clamp damage-times-ten between 300 and 1400ms', () => {
 for(const stepMs of [25,STEP_MS])for(const damage of [0,25,80,250,999]){
  const e=match({},stepMs),f=e.fighters[0];Object.assign(f,{state:'thrown',y:150,vy:6,stunMs:5000,damage,grounded:false});
  step(e);assert.equal(f.state,'down');const duration=Math.min(1400,Math.max(300,damage*10));
  const ticks=Math.ceil(duration/stepMs-1e-7);for(let i=1;i<ticks;i++){step(e);assert.equal(f.state,'down');}
  step(e);assert.equal(f.state,'idle');assert.equal(f.stunMs,0);assert.equal(f.invulnerableMs,0);
 }
});

test('getup attack becomes available at 100ms before natural recovery', () => {
 for(const stepMs of [25,STEP_MS])for(const attack of ['punch','special'] as const){
  const e=match({},stepMs),f=e.fighters[0];Object.assign(f,{state:'thrown',y:150,vy:6,stunMs:5000,damage:80,grounded:false});
  step(e);step(e,Math.round(100/stepMs)-1);assert.equal(f.state,'down');
  step(e,1,{[attack]:true});assert.equal(f.action,'getup');assert.equal(f.invulnerableMs,180);
 }
});

test('held hardware jump automatically double-jumps near the apex at 25ms and 60Hz', () => {
  for(const stepMs of [25,STEP_MS]) {
    const e=match({},stepMs), buffer=new InputBuffer(), f=e.fighters[0];
    buffer.feed('KeyW',true,0);
    let first=0, second=0;
    for(let tick=1;tick<=Math.ceil(600/stepMs);tick++) {
      const now=tick*stepMs, previousVy=f.vy, previousCount=f.jumpCount;
      buffer.feed('KeyW',true,now); // Browser autorepeat must not reset the combination window.
      e.step(buffer.sample(now));
      if(now<=50) assert.equal(f.jumpCount,0);
      if(previousCount===0&&f.jumpCount===1) first=now;
      if(previousCount===1&&f.jumpCount===2) { second=now; assert.ok(previousVy>=-3-1e-7); }
      assert.ok(f.jumpCount<=2);
    }
    assert.ok(first>50&&first<=50+stepMs); assert.ok(second>first);
    assert.equal(e.events.filter(event=>event.kind==='jump').length,2);
    buffer.feed('KeyW',false,610); e.step(buffer.sample(625));
    assert.equal(e.events.filter(event=>event.kind==='jump').length,2);
  }
});

test('real input retains short tap jumps, classic up attacks and autorepeat suppression', () => {
  for(const key of ['KeyJ','KeyK']) {
    const e=match(), buffer=new InputBuffer(), f=e.fighters[0];
    buffer.feed('KeyW',true,0);buffer.feed(key,true,50);e.step(buffer.sample(50));
    assert.equal(f.action,key==='KeyJ'?'uppercut':'upSpecial');
    assert.equal(e.events.filter(event=>event.kind==='jump').length,0);
    for(let time=75;time<=800;time+=25) { buffer.feed(key,true,time);e.step(buffer.sample(time)); }
    assert.equal(e.events.filter(event=>event.kind==='punch').length,key==='KeyJ'?1:0);
    assert.equal(f.action,'none');
  }
  const e=match(), buffer=new InputBuffer();
  buffer.feed('KeyW',true,0);buffer.feed('KeyW',false,20);
  for(let time=25;time<=600;time+=25)e.step(buffer.sample(time));
  assert.equal(e.events.filter(event=>event.kind==='jump').length,1);
});

test('thrown fighters bounce at half horizontal speed against either solid side wall at both rates', () => {
  for(const stepMs of [25,STEP_MS]) for(const direction of [-1,1]) {
    const e=match({},stepMs), f=e.fighters[0];
    e.platforms=[{id:'box',x:100,y:100,width:100,height:20,oneWay:false,dx:0,dy:0}];
    Object.assign(f,{x:direction===1?60:240,y:125,vx:80*direction,vy:0,state:'thrown',grounded:false});
    (e as unknown as {move(f:Fighter):void}).move(f);
    near(f.x,direction===1?86:214);near(f.vx,-80*direction*DEFENSE.wallBounce);assert.equal(f.state,'thrown');
  }
});

function grenadeExplosion(stepMs=25, teams?:number[]): ArenaEngine {
  const e=match({characters:fourCharacters,teams},stepMs);
  e.fighters[0].x=400;e.fighters[1].x=630;e.fighters[2].x=750;e.fighters[3].x=790;
  Object.assign(e.spawnItem('grenade',600,140),{state:'flying',owner:0,vx:80,vy:0});
  e.step([]);assert.equal(e.explosions.length,1);assert.equal(e.fighters[1].damage,20);
  return e;
}

test('explosion catches next-step entrants and influences each fighter once at both rates', () => {
  for(const stepMs of [25,STEP_MS]) {
    const e=grenadeExplosion(stepMs), explosion=e.explosions[0], f=e.fighters[2];
    assert.equal(f.damage,0);assert.deepEqual(explosion.hitIds,[1]);
    Object.assign(f,{x:explosion.x,y:152.65});e.step([]);
    assert.equal(f.damage,20);assert.equal(f.state,'thrown');assert.equal(f.lastAttacker,0);
    for(let i=0;i<5;i++) {
      Object.assign(f,{x:explosion.x,y:152.65,vx:0,vy:0,hitstopMs:0,stunMs:0,state:'idle',grounded:true,platformId:'upper'});
      e.step([]);assert.equal(f.damage,20);
    }
    assert.equal(explosion.hitIds.filter(id=>id===2).length,1);
    assert.equal(e.events.filter(event=>event.kind==='explosion').length,1);
  }
});

test('explosion damage ends on BoomMatter frame eight while BoomWave survives to frame twenty-one', () => {
  for(const stepMs of [25,STEP_MS]) for(const enterLate of [false,true]) {
    const e=grenadeExplosion(stepMs), explosion=e.explosions[0], f=e.fighters[2];
    near(explosion.activeMs,7*1000/30);near(explosion.lifeMs,20*1000/30);
    const finalActiveTick=Math.ceil((explosion.activeMs-1e-7)/stepMs)-1;
    step(e,finalActiveTick-1+(enterLate?1:0));
    Object.assign(f,{x:explosion.x,y:152.65});e.step([]);
    assert.equal(f.damage,enterLate?0:20);assert.ok(e.explosions.includes(explosion));
    assert.ok(e.effects.some(effect=>effect.kind==='burst'));
    while(explosion.ageMs+stepMs<explosion.lifeMs-1e-7)e.step([]);
    e.step([]);assert.equal(e.explosions.length,0);assert.equal(e.effects.some(effect=>effect.kind==='burst'),false);
  }
});

test('explosion force spares teammates but hits downed opponents and preserves immunity', () => {
  const e=grenadeExplosion(25,[1,2,1,2]), explosion=e.explosions[0], teammate=e.fighters[2], immune=e.fighters[3];
  Object.assign(teammate,{x:explosion.x,y:152.65,state:'down',damage:250});
  Object.assign(immune,{x:explosion.x,y:152.65,invulnerableMs:100});e.step([]);
  assert.equal(teammate.damage,250);assert.equal(teammate.state,'down');assert.equal(teammate.lastAttacker,null);
  const hostile=grenadeExplosion(25,[1,2,2,2]),downed=hostile.fighters[2];Object.assign(downed,{x:hostile.explosions[0].x,y:152.65,state:'down',damage:250});hostile.step([]);assert.equal(downed.damage,270);assert.equal(downed.state,'thrown');assert.equal(downed.lastAttacker,0);
  assert.equal(immune.damage,0);assert.ok(explosion.hitIds.includes(immune.id));
  immune.invulnerableMs=0;step(e);assert.equal(immune.damage,0);
  const shielded=grenadeExplosion(25,[1,2,2,2]), ally=shielded.fighters[2];
  Object.assign(ally,{x:shielded.explosions[0].x,y:152.65});
  shielded.step([idleInput(),idleInput(),input({shield:true})]);
  assert.equal(ally.damage,0);assert.equal(ally.state,'thrown');near(ally.shield,100-DEFENSE.drainPer25Ms-shieldCost(20,8));
});

test('pause freezes explosion lifetime and tutorial reset clears active explosions', () => {
  const e=grenadeExplosion(), explosion=e.explosions[0];
  e.paused=true;step(e,100);assert.equal(explosion.ageMs,0);e.paused=false;
  e.config.mode='tutorial';e.resetTutorial();assert.equal(e.explosions.length,0);
});

for (const stepMs of [LEGACY_STEP_MS, STEP_MS]) {
  for (const grounded of [true, false]) for (const target of ['above', 'below', 'eliminated'] as const) {
    test('trash upper emits twenty once: ' + stepMs + 'ms, grounded=' + grounded + ', target=' + target, () => {
      const e=match({mode:'tutorial',characters:['trash','peach']},stepMs), [a,b]=e.fighters;
      if (!grounded) Object.assign(a,{y:0,grounded:false,platformId:null});
      Object.assign(b,{x:1000,y:target==='above'?-120:250,grounded:false,platformId:null,hitstopMs:2000});
      if (target==='eliminated') Object.assign(b,{stocks:0,state:'eliminated'});
      const controls={special:true,upModifier:true}, firingTick=Math.ceil((10*1000/30-1e-7)/stepMs);
      step(e,firingTick-1,controls);assert.equal(e.projectiles.length,0);
      step(e,1,controls);assert.equal(a.actionFrame,11);assert.equal(e.projectiles.length,20);
      const emitted=new Set(e.projectiles.map(p=>p.id));assert.equal(emitted.size,20);
      assert.ok(e.projectiles.every(p=>p.kind==='garbage'&&p.lifeMs===500));
      for (let i=0;i<Math.ceil(700/stepMs);i++) {
        step(e,1,controls);
        assert.ok(e.projectiles.every(p=>emitted.has(p.id)), 'holding special must not emit another burst');
      }
      assert.equal(e.events.filter(event=>event.kind==='explosion').length,1);
      assert.equal(e.projectiles.length,0);
    });
  }

  test('trash upper remains interruptible before emission at ' + stepMs + 'ms', () => {
    const e=match({characters:['trash','peach']},stepMs), a=e.fighters[0];
    Object.assign(a,{y:0,grounded:false,platformId:null});
    step(e,Math.round(100/stepMs),{special:true,upModifier:true});
    e.projectiles.push({id:1000,kind:'bullet',owner:1,x:a.x+20,y:a.y-20,vx:-40,vy:0,ageMs:0,lifeMs:3000});
    step(e,1,{special:true,upModifier:true});assert.ok(a.damage>0);assert.equal(a.action,'none');
    step(e,Math.ceil(700/stepMs),{special:true,upModifier:true});
    assert.equal(e.events.filter(event=>event.kind==='explosion').length,0);
    assert.equal(e.projectiles.filter(p=>p.kind==='garbage').length,0);
  });

  for (const grounded of [true,false]) {
    test('trash ordinary special emits one garbage lasting 650ms: ' + stepMs + 'ms, grounded=' + grounded, () => {
      const e=match({characters:['trash','peach']},stepMs), [a,b]=e.fighters;
      if (!grounded) Object.assign(a,{y:0,grounded:false,platformId:null});
      Object.assign(b,{x:1000,y:-120,grounded:false,platformId:null,hitstopMs:2000});
      const firingTick=Math.ceil((5*1000/30-1e-7)/stepMs);
      step(e,firingTick-1,{special:true});assert.equal(e.projectiles.length,0);
      step(e,1,{special:true});assert.equal(e.projectiles.length,1);
      const p=e.projectiles[0];assert.equal(p.kind,'garbage');assert.equal(p.damage,8);assert.equal(p.lifeMs,650);near(p.ageMs,stepMs);
      while (p.ageMs<650-1e-7) {step(e,1,{special:true});assert.equal(e.projectiles[0],p);}
      near(p.ageMs,650);step(e,1,{special:true});assert.equal(e.projectiles.length,0);
      assert.equal(e.events.filter(event=>event.kind==='shoot').length,1);
    });
  }

  for (const facing of [-1,1] as const) {
    test('trash garbage hits once for eight damage at ' + stepMs + 'ms facing ' + facing, () => {
      const e=match({characters:['trash','peach']},stepMs), [a,b]=e.fighters;
      Object.assign(a,{x:600,facing});b.x=a.x+facing*90;
      step(e,Math.ceil(450/stepMs),{special:true});assert.equal(b.damage,8);assert.equal(e.projectiles.length,0);
      assert.equal(e.events.filter(event=>event.kind==='shoot').length,1);
      assert.equal(e.events.filter(event=>event.kind==='hit'&&event.player===a.id).length,1);
    });

    test('garbage terrain sweep starts at its muzzle at ' + stepMs + 'ms facing ' + facing, () => {
      for (const ahead of [false,true]) {
        const e=match({characters:['trash','peach']},stepMs), a=e.fighters[0];
        Object.assign(a,{x:500,y:100,facing});e.fighters[1].x=1000;
        const muzzleX=a.x+30*facing, wallX=a.x+(ahead?32:10)*facing;
        // A thin platform behind the muzzle is outside the projectile's flight segment.
        e.platforms=[{id:'test-wall',x:facing===1?wallX:wallX-2,y:60,width:2,height:30,oneWay:false,dx:0,dy:0}];
        const combat=e as unknown as {shoot(owner:Fighter,kind:'garbage'):void;updateProjectiles(hits:unknown[]):void};
        combat.shoot(a,'garbage');combat.updateProjectiles([]);
        assert.equal(e.projectiles.length,ahead?0:1);
        if (!ahead) {near(e.projectiles[0].x,muzzleX+8*facing*stepMs/25);near(e.projectiles[0].ageMs,stepMs);}
      }
    });

    test('garbage muzzle still hits a point-blank body at ' + stepMs + 'ms facing ' + facing, () => {
      const e=match({characters:['trash','peach']},stepMs), [a,b]=e.fighters;
      Object.assign(a,{x:600,facing});b.x=a.x+10*facing;
      step(e,Math.ceil((5*1000/30-1e-7)/stepMs),{special:true});
      assert.equal(b.damage,8);assert.equal(e.projectiles.length,0);
    });
  }
}
