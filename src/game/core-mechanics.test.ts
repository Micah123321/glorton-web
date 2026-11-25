import test from 'node:test';
import assert from 'node:assert/strict';
import {InputBuffer} from '../input';
import {ArenaEngine, type EngineSnapshot} from './engine';
import {idleInput, STEP_MS, type ControlInput, type StageId} from './model';
import {getStage} from './stage';

// Only public match fixtures and step/input APIs; no private timers or methods.
const EPS = 1e-6;
function arena(rate: number, stage: StageId = 'rooftop', seed = 17, level?: number) {
  const e = new ArenaEngine({mode:'versus', stage, characters:['peach','trash'],
    stocks:9, seed, itemFrequency:0, ai:[false,level !== undefined], aiLevels:[1,level ?? 1]}, rate);
  e.phase = 'playing';
  e.fighters.forEach((f, i) => Object.assign(f, {x:500 + i * 250, y:254.05,
    vx:0, vy:0, grounded:true, platformId:'roof', state:'idle', action:'none',
    spawnMs:0, invulnerableMs:0, superSpecialCooldownMs:0, stunMs:0, hitstopMs:0}));
  return e;
}
const tick = (e: ArenaEngine, input: Partial<ControlInput> = {}) =>
  e.step([{...idleInput(), ...input}, idleInput()]);
const count = (e: ArenaEngine, kind: string, player = 0) =>
  e.events.filter(event => event.kind === kind && event.player === player).length;
function clone(e: ArenaEngine) {
  const snapshot: EngineSnapshot = JSON.parse(JSON.stringify(e.exportState()));
  const restored = new ArenaEngine(snapshot.config, e.stepMs);
  restored.importState(snapshot);
  assert.equal(restored.stateHash(), e.stateHash());
  return restored;
}
function landThrown(e: ArenaEngine, damage = 80) {
  const f = e.fighters[0];
  Object.assign(f, {x:500, y:253.05, vx:0, vy:6, grounded:false, platformId:null,
    state:'thrown', action:'none', damage, stunMs:5000, hitstopMs:0});
  tick(e);
  assert.equal(f.state, 'down', 'descending thrown body must enter down on the roof');
  assert.equal(f.platformId, 'roof');
  assert.equal(f.grounded, true);
  assert.equal(f.y, 254.05);
  return e.timeMs;
}
function tap(e: ArenaEngine, key: 'KeyJ' | 'KeyK') {
  const input = new InputBuffer();
  input.feed(key, true, 0);
  input.feed(key, false, 1);
  e.step(input.sample(e.stepMs));
}
function awaitGetup(e: ArenaEngine, landed: number) {
  while (e.fighters[0].action !== 'getup' && e.timeMs - landed < 150) tick(e);
  assert.equal(e.fighters[0].action, 'getup');
  const elapsed = e.timeMs - landed;
  assert.ok(elapsed >= 100 - EPS && elapsed <= 100 + e.stepMs + EPS, String(elapsed));
  assert.equal(e.fighters[0].stunMs, 0);
  assert.equal(e.fighters[0].invulnerableMs, 180);
}
function bullet(e: ArenaEngine, victim = 0) {
  const f = e.fighters[victim];
  e.projectiles.push({id:90000 + Math.round(e.timeMs), kind:'bullet', owner:1 - victim,
    x:f.x, y:f.y - 20, vx:0, vy:0, gravity:0, ageMs:0, lifeMs:1000, damage:10, power:2});
}
function pinHazard(e: ArenaEngine, seat = 0, hazardIndex = 0) {
  const hazard = getStage('mogadishu').hazards.filter(h => h.kind === 'boom')[hazardIndex];
  assert.ok(hazard, 'Mogadishu boom fixture');
  Object.assign(e.fighters[seat], {x:hazard.x + hazard.width / 2, y:hazard.y + 10,
    vx:0, vy:0, grounded:false, platformId:null, state:'air', action:'none',
    actionMs:0, actionFrame:0, stunMs:0, hitstopMs:0, spawnMs:0, invulnerableMs:0,
    starMs:0, voidMs:0});
}
function shieldChosen(rate: number, level: number) {
  for (let attempt = 1; attempt <= 256; attempt++) {
    const e = arena(rate, 'rooftop', Math.imul(attempt, 2654435761) >>> 0, level);
    const [human, ai] = e.fighters;
    ai.x = human.x + 45;
    ai.downSpecialCooldownMs = ai.superSpecialCooldownMs = 10000;
    ai.aiCooldownMs = 1000;
    tick(e, {special:true});
    ai.aiCooldownMs = 0;
    tick(e);
    if (ai.state !== 'shield') continue;
    assert.equal(ai.action, 'none');
    // Remove the threat after the real decision, so persistence cannot be re-selection.
    human.x = 750;
    human.action = 'none'; human.actionMs = human.actionFrame = 0; human.state = 'idle';
    return e;
  }
  assert.fail('no real AI shield decision across 256 deterministic seeds');
}

for (const rate of [25, STEP_MS]) {
  test('landing-frame punch becomes one buffered getup: '+rate,()=>{
    const e=arena(rate),f=e.fighters[0];Object.assign(f,{state:'thrown',y:253,vy:6,grounded:false,platformId:null,damage:100,stunMs:1000});
    tick(e,{punch:true,punchPressed:true});assert.equal(f.state,'down');awaitGetup(e,e.timeMs);assert.equal(count(e,'punch'),1);
  });
  test('released W cannot overwrite a buffered W+J combination: '+rate,()=>{
    const e=arena(rate),f=e.fighters[0],b=new InputBuffer();Object.assign(f,{action:'punch',state:'attack',actionMs:90});
    b.feed('KeyW',true,0);b.feed('KeyJ',true,5);b.feed('KeyJ',false,6);e.step(b.sample(10));e.step(b.sample(20));b.feed('KeyW',false,30);e.step(b.sample(40));
    for(let i=0;i<10&&f.action!=='uppercut';i++)e.step(b.sample(50+i*rate));assert.equal(f.action,'uppercut');assert.equal(f.grounded,true);
  });

  for (const damage of [0, 25, 80, 140, 250, 999]) {
    test('natural down duration clamps damage * 10: ' + damage + ' / ' + rate, () => {
      const e = arena(rate), landed = landThrown(e, damage), f = e.fighters[0];
      const duration = Math.max(300, Math.min(1400, damage * 10));
      while (e.timeMs - landed < duration + 2 * rate && f.state === 'down') {
        tick(e);
        if (e.timeMs - landed < duration - EPS) assert.equal(f.state, 'down');
      }
      assert.equal(f.state, 'idle');
      assert.ok(e.timeMs - landed >= duration - EPS);
      assert.ok(e.timeMs - landed <= duration + rate + EPS);
      assert.equal(f.action, 'none');
      assert.equal(f.stunMs, 0);
      assert.equal(f.invulnerableMs, 0);
    });
  }

  for (const key of ['KeyJ','KeyK'] as const) {
    test('early released getup tap survives until 100ms and JSON: ' + key + ' / ' + rate, () => {
      const e = arena(rate), landed = landThrown(e, 250);
      tap(e, key);
      assert.equal(e.fighters[0].state, 'down');
      const restored = clone(e);
      while (e.fighters[0].action !== 'getup' && e.timeMs - landed < 150) {
        tick(e); tick(restored);
        assert.equal(restored.stateHash(), e.stateHash());
        if (e.timeMs - landed < 100 - EPS) assert.equal(e.fighters[0].state, 'down');
      }
      awaitGetup(e, landed);
      assert.equal(count(e, 'punch'), 1);
      for (let i = 0; i < Math.ceil(500 / rate); i++) tick(e);
      assert.equal(count(e, 'punch'), 1, 'released tap must execute only once');
    });
    test('fresh getup tap after 100ms responds immediately: ' + key + ' / ' + rate, () => {
      const e = arena(rate), landed = landThrown(e);
      while (e.timeMs - landed < 125 - EPS) tick(e);
      tap(e, key);
      assert.equal(e.fighters[0].action, 'getup');
      assert.equal(e.fighters[0].invulnerableMs, 180);
    });
  }

  test('getup blocks a real projectile until its 180ms immunity expires: ' + rate, () => {
    const e = arena(rate), landed = landThrown(e), f = e.fighters[0];
    tap(e, 'KeyJ'); awaitGetup(e, landed);
    const started = e.timeMs, damage = f.damage;
    bullet(e); tick(e);
    assert.equal(f.damage, damage);
    e.projectiles.length = 0;
    while (e.timeMs - started + rate < 180 - EPS) {
      tick(e); assert.ok(f.invulnerableMs > 0);
    }
    assert.ok(f.invulnerableMs > 0);
    bullet(e); tick(e);
    assert.equal(f.invulnerableMs, 0);
    assert.equal(f.damage, damage + 10);
  });

  test('pause and stock loss clear an early getup request: ' + rate, () => {
    for (const reset of ['pause','respawn'] as const) {
      const e = arena(rate), landed = landThrown(e);
      tap(e, 'KeyJ');
      if (reset === 'pause') {
        e.paused = true;
        const time = e.timeMs; tick(e); assert.equal(e.timeMs, time);
        e.paused = false;
      } else {
        const deaths = e.fighters[0].deaths;
        e.fighters[0].x = getStage().bounds.left - 100;
        tick(e);
        assert.equal(e.fighters[0].deaths, deaths + 1);
        assert.equal(e.fighters[0].state, 'spawn');
        Object.assign(e.fighters[0], {spawnMs:0, invulnerableMs:0});
        landThrown(e);
      }
      while (e.timeMs - landed < 250) tick(e);
      assert.equal(e.fighters[0].state, 'down');
      assert.equal(count(e, 'punch'), 0);
    }
  });

  for (const direction of [-1,0,1] as const) {
    test('real W+J brakes ground motion and preserves facing: ' + direction + ' / ' + rate, () => {
      const e = arena(rate), f = e.fighters[0], input = new InputBuffer();
      f.facing = -1;
      if (direction) input.feed(direction < 0 ? 'KeyA' : 'KeyD', true, 0);
      e.step(input.sample(rate));
      const x = f.x;
      input.feed('KeyW', true, 100); input.feed('KeyJ', true, 150);
      e.step(input.sample(150));
      assert.equal(f.action, 'uppercut'); assert.equal(f.vx, 0); assert.equal(f.x, x);
      assert.equal(f.facing, direction || -1); assert.equal(f.jumpCount, 0);
      assert.equal(count(e, 'jump'), 0);
    });
  }

  for (const [jumpCount, vy, allowed] of [[1,-3,true],[1,-3.01,false],[2,0,false]] as const) {
    test('real airborne W+J retains conditional double jump: ' + jumpCount + '/' + vy + ' / ' + rate, () => {
      const e = arena(rate), f = e.fighters[0], input = new InputBuffer();
      Object.assign(f, {y:50, vy, jumpCount, grounded:false, platformId:null, state:'air'});
      input.feed('KeyW', true, 100); input.feed('KeyJ', true, 150);
      const sampled = input.sample(175);
      assert.equal(sampled[0].upModifier, true);
      assert.equal(sampled[0].jump, true); assert.equal(sampled[0].jumpPressed, true);
      e.step(sampled);
      assert.equal(f.action, 'airPunch');
      assert.equal(f.jumpCount, allowed ? 2 : jumpCount);
      assert.equal(count(e, 'jump'), allowed ? 1 : 0);
      if (allowed) assert.ok(f.vy < -8);
      input.feed('KeyJ', true, 180);
      assert.equal(input.sample(200)[0].punch, false, 'hardware autorepeat is not a second press');
    });
  }

  test('directional specials preserve explicit zero and legacy direction fallback: ' + rate, () => {
    for (const direction of [-1,1] as const) for (const explicitZero of [false,true]) {
      const e = arena(rate);
      const input = {...idleInput(), special:true, down:true, downModifier:true,
        left:direction === -1, right:direction === 1};
      if (explicitZero) input.superDirection = 0;
      else delete input.superDirection;
      tick(e, input);
      assert.equal(e.fighters[0].action, explicitZero ? 'downSpecial' : 'superSpecial');
      assert.equal(e.fighters[0].facing, direction);
    }
  });

  test('Mogadishu boom emits once per fighter per 500ms across JSON: ' + rate, () => {
    const e = arena(rate, 'mogadishu');
    e.fighters[1].x = -900; e.fighters[1].y = 0;
    pinHazard(e); tick(e);
    assert.equal(count(e, 'explosion'), 1);
    const first = e.timeMs, restored = clone(e), times = [first];
    let prior = 1;
    for (let i = 0; i < Math.ceil(1100 / rate); i++) {
      for (const candidate of [e,restored]) {
        // Keep the actor in the actual region despite the blast's physical knockback.
        candidate.explosions.length = 0;
        pinHazard(candidate); tick(candidate);
      }
      assert.equal(restored.stateHash(), e.stateHash());
      const next = count(e, 'explosion');
      if (next !== prior) {assert.equal(next, prior + 1); times.push(e.timeMs); prior = next;}
    }
    assert.equal(times.length, 3);
    for (let i = 1; i < times.length; i++) {
      assert.ok(times[i] - times[i - 1] >= 500 - EPS);
      assert.ok(times[i] - times[i - 1] <= 500 + rate + EPS);
    }
  });

  test('boom cooldown belongs to each fighter and resets on respawn: ' + rate, () => {
    const e = arena(rate, 'mogadishu');
    e.fighters[1].x = -900; e.fighters[1].y = 0;
    pinHazard(e); tick(e);
    e.explosions.length = 0;
    pinHazard(e, 1); pinHazard(e, 0); tick(e);
    assert.equal(count(e, 'explosion', 0), 1);
    assert.equal(count(e, 'explosion', 1), 1);
    e.explosions.length = 0;
    e.fighters[0].x = getStage('mogadishu').bounds.left - 100;
    e.fighters[0].hitstopMs = 0;
    tick(e); assert.equal(e.fighters[0].state, 'spawn');
    e.explosions.length = 0;
    pinHazard(e); tick(e);
    assert.equal(count(e, 'explosion', 0), 2);
  });

  for (const immunity of ['invulnerable','star','void','dodge','spawn'] as const) {
    test('boom skips ' + immunity + ' without spending cooldown: ' + rate, () => {
      const e = arena(rate, 'mogadishu');
      e.fighters[1].x = -900; e.fighters[1].y = 0;
      pinHazard(e);
      const f = e.fighters[0];
      if (immunity === 'invulnerable') f.invulnerableMs = 1000;
      if (immunity === 'star') f.starMs = 1000;
      if (immunity === 'void') f.voidMs = 1000;
      if (immunity === 'dodge') Object.assign(f, {state:'dodge', action:'dodge', actionMs:0, actionFrame:1});
      if (immunity === 'spawn') Object.assign(f, {state:'spawn', spawnMs:1000});
      tick(e); assert.equal(count(e, 'explosion'), 0);
      assert.equal(f.damage, 0);
      pinHazard(e); tick(e); assert.equal(count(e, 'explosion'), 1);
    });
  }

  test('boom protection does not suppress wind displacement: ' + rate, () => {
    const stage = (['rooftop','mogadishu','b52','space'] as const)
      .find(id => getStage(id).hazards.some(h => h.kind === 'wind'));
    assert.ok(stage);
    const e = arena(rate, stage), f = e.fighters[0];
    const wind = getStage(stage).hazards.find(h => h.kind === 'wind')!;
    const x = wind.x + wind.width / 2;
    Object.assign(f, {x, y:wind.y + 10, grounded:false, platformId:null, state:'air',
      invulnerableMs:1000, starMs:1000, vx:0, vy:0});
    tick(e); assert.ok(Math.abs(f.x - x - 30 * rate / 25) < EPS);
    assert.equal(f.vy, 0);
  });

  for (const level of [1,10,20]) {
    test('AI chosen shield stays still for 240 + level * 5ms and roundtrips: ' + level + ' / ' + rate, () => {
      const e = shieldChosen(rate, level), restored = clone(e), ai = e.fighters[1];
      const started = e.timeMs, x = ai.x, duration = 240 + level * 5;
      while (e.timeMs - started + rate < duration - EPS) {
        tick(e); tick(restored);
        assert.equal(restored.stateHash(), e.stateHash());
        assert.equal(ai.state, 'shield'); assert.equal(ai.action, 'none');
        assert.equal(ai.x, x); assert.equal(ai.vx, 0);
      }
      assert.equal(count(e, 'shield', 1), 1, 'hold must not flicker through repeated shield entries');
      while (e.timeMs - started <= duration + rate + EPS && ai.state === 'shield') tick(e);
      assert.notEqual(ai.state, 'shield', 'hold must expire after its deadline');
    });
  }

  for (const interrupt of ['break','air','hit','respawn'] as const) {
    test('AI shield hold cancels on ' + interrupt + ': ' + rate, () => {
      const e = shieldChosen(rate, 20), ai = e.fighters[1];
      ai.aiCooldownMs = 1000;
      if (interrupt === 'break') ai.shield = 0.01;
      if (interrupt === 'air') Object.assign(ai, {y:50, grounded:false, platformId:null, state:'air', vy:0});
      if (interrupt === 'hit') e.explosions.push({id:95000, owner:0, x:ai.x, y:ai.y,
        size:1, ageMs:0, activeMs:200, lifeMs:500, hitIds:[], excludeOwner:true});
      if (interrupt === 'respawn') ai.x = getStage().bounds.right + 100;
      tick(e); assert.notEqual(ai.state, 'shield');
      if (interrupt === 'hit') {
        assert.equal(ai.state, 'thrown', 'forced blast must interrupt a shield');
        e.explosions.length = 0;
        tick(e);
      }
      if (interrupt === 'break') assert.equal(ai.state, 'hurt');
      if (interrupt === 'respawn') assert.equal(ai.state, 'spawn');
      // Remove only the interruption, retaining the decision memory and cooldown.
      Object.assign(ai, {x:545, y:254.05, grounded:true, platformId:'roof', state:'idle',
        action:'none', stunMs:0, hitstopMs:0, spawnMs:0, invulnerableMs:0, vx:0, vy:0,
        shield:100, aiCooldownMs:1000});
      tick(e); assert.notEqual(ai.state, 'shield', 'cancelled hold must not resume on landing/recovery');
    });
  }
}
