import test from 'node:test';
import assert from 'node:assert/strict';
import {teamSupportX, teamTargetBias} from './ai-teamplay';
import type {Fighter, Platform} from './model';

const floor: Platform = {id: 'team-floor', x: 100, y: 250, width: 800, height: 30, oneWay: false, dx: 0, dy: 0};
function fighter(id: number, team: number, x: number, patch: Partial<Fighter> = {}): Fighter {
  return {id, team, character: 'default', x, y: floor.y, vx: 0, vy: 0, facing: 1,
    grounded: true, jumpCount: 0, state: 'idle', action: 'none', actionMs: 0, actionFrame: 0,
    damage: 0, combo: 2, stocks: 3, shield: 100, invulnerableMs: 0, stunMs: 0, hitstopMs: 0, spawnMs: 0,
    downSpecialCooldownMs: 0, upSpecialReady: true, lastAttacker: null, kills: 0, deaths: 0,
    actionHit: [], fired: false, aiCooldownMs: 0, platformId: floor.id, dropMs: 0, targetId: null, ...patch};
}
function arena() {
  const cpu = fighter(10, 0, 400), ally = fighter(20, 0, 460, {aiTargetId: 30});
  const occupied = fighter(30, 1, 490), alternate = fighter(40, 1, 600);
  return {cpu, ally, occupied, alternate, fighters: [cpu, ally, occupied, alternate]};
}
function overlap() {
  const a = arena();
  Object.assign(a.cpu, {x: 400, aiTargetId: a.occupied.id});
  a.ally.x = 404; a.occupied.x = 530; a.alternate.x = 760;
  return a;
}

test('bias splits an engaged pair toward a reachable opponent despite the current target lock', () => {
  const a = arena(); a.cpu.aiTargetId = a.occupied.id;
  const crowded = teamTargetBias(a.cpu, a.occupied, a.fighters);
  const free = teamTargetBias(a.cpu, a.alternate, a.fighters);
  assert.ok(crowded < 0); assert.ok(free >= 0);
  assert.ok(-200 + free > -90 + 42 + crowded);
});

test('equal-distance attackers keep one primary instead of both switching', () => {
  const a = arena(); a.ally.x = a.cpu.x; a.occupied.x = 470; a.cpu.aiTargetId = a.occupied.id;
  assert.equal(teamTargetBias(a.cpu, a.occupied, a.fighters), 0);
  assert.ok(teamTargetBias(a.ally, a.occupied, a.fighters) < 0);
  assert.ok(teamTargetBias(a.ally, a.alternate, [...a.fighters].reverse()) >= 0);
});

test('different target locks are not penalized, even when the ally passes the other enemy', () => {
  const a = arena(); a.ally.aiTargetId = a.alternate.id;
  assert.equal(teamTargetBias(a.cpu, a.occupied, a.fighters), 0);
  a.alternate.x = 530;
  assert.ok(teamTargetBias(a.cpu, a.occupied, a.fighters) >= 0);
});

test('a human without an AI lock occupies only the nearest engaged enemy', () => {
  for (const lock of [undefined, null]) {
    const a = arena(); a.ally.aiTargetId = lock;
    assert.ok(teamTargetBias(a.cpu, a.occupied, a.fighters) < 0);
    a.alternate.x = a.ally.x - 10;
    assert.ok(teamTargetBias(a.cpu, a.occupied, a.fighters) >= 0);
  }
});

test('distant or disabled allies do not reserve enemies', () => {
  for (const patch of [{x: 750}, {stocks: 0}, {spawnMs: 100}, {stunMs: 100},
    {state: 'down'}, {state: 'grabbed'}, {platformId: 'other-floor'}] satisfies Partial<Fighter>[]) {
    const a = arena(); Object.assign(a.ally, patch);
    assert.equal(teamTargetBias(a.cpu, a.occupied, a.fighters), 0);
  }
});

test('an unavailable, remote or different-platform alternative never forces a split', () => {
  for (const patch of [{stocks: 0}, {state: 'eliminated'}, {spawnMs: 100}, {invulnerableMs: 100},
    {starMs: 100}, {voidMs: 100}, {state: 'dodge'}, {state: 'grabbed'},
    {x: 900}, {platformId: 'other-floor'}, {grounded: false}, {y: 190}] satisfies Partial<Fighter>[]) {
    const a = arena(); Object.assign(a.alternate, patch);
    assert.equal(teamTargetBias(a.cpu, a.occupied, a.fighters), 0);
    assert.equal(teamTargetBias(a.cpu, a.alternate, a.fighters), 0);
  }
});

test('real melee and a nearby high-damage finish keep both target scores neutral', () => {
  for (const patch of [{x: 440}, {damage: 120}] satisfies Partial<Fighter>[]) {
    const a = arena(); Object.assign(a.occupied, patch);
    for (const target of [a.occupied, a.alternate]) assert.equal(teamTargetBias(a.cpu, target, a.fighters), 0);
  }
  const a = arena(); a.alternate.x = a.cpu.x - 40;
  assert.equal(teamTargetBias(a.cpu, a.occupied, a.fighters), 0);
});

test('remote high damage and horizontal overlap on a different height are not finish opportunities', () => {
  const a = arena(); a.occupied.x = 590; a.occupied.damage = 150; a.ally.x = 560;
  assert.ok(teamTargetBias(a.cpu, a.occupied, a.fighters) < 0);
  a.occupied.x = 440; a.occupied.y = 200; a.occupied.damage = 0; a.ally.x = 460; a.ally.y = 200;
  assert.ok(teamTargetBias(a.cpu, a.occupied, a.fighters) < 0);
});

test('both helpers are neutral outside an explicit two-team 2v2 roster', () => {
  for (const variant of ['free-for-all', 'missing-team', 'three-teams', 'three-against-one', 'duel', 'extra', 'duplicate-id']) {
    const a = overlap();
    if (variant === 'free-for-all') a.fighters.forEach(f => { f.team = undefined; });
    if (variant === 'missing-team') a.alternate.team = undefined;
    if (variant === 'three-teams') a.alternate.team = 2;
    if (variant === 'three-against-one') a.alternate.team = 0;
    if (variant === 'duel') a.fighters = [a.cpu, a.occupied];
    if (variant === 'extra') a.fighters.push(fighter(50, 1, 800));
    if (variant === 'duplicate-id') a.alternate.id = a.occupied.id;
    assert.equal(teamTargetBias(a.ally, a.occupied, a.fighters), 0, variant);
    assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, floor), null, variant);
  }
  const a = overlap();
  assert.equal(teamTargetBias(a.cpu, a.ally, a.fighters), 0);
  assert.equal(teamSupportX(a.cpu, a.ally, a.fighters, floor), null);
});

test('overlapping allies deterministically choose one support runner ahead of a grounded target', () => {
  const a = overlap();
  assert.equal(teamSupportX(a.cpu, a.occupied, a.fighters, floor), null);
  const x = teamSupportX(a.ally, a.occupied, a.fighters, floor);
  assert.equal(x, a.occupied.x + 56); assert.ok(x! > a.occupied.x);
  assert.equal(teamSupportX(a.ally, a.occupied, [...a.fighters].reverse(), floor), x);
});

test('support reads retreat direction and leads a descending landing', () => {
  const a = overlap(); a.occupied.vx = -4;
  assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, floor), 474);
  Object.assign(a.occupied, {grounded: false, platformId: null, y: 190, vy: 3, vx: 4});
  assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, floor), 610);
});

test('support clamps to the safe platform interior in either direction', () => {
  for (const mirrored of [false, true]) {
    const a = overlap(), small = {...floor, width: 200};
    a.cpu.x = a.ally.x = mirrored ? 250 : 150; a.occupied.x = mirrored ? 105 : 295;
    assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, small), mirrored ? 122 : 278);
  }
});

test('support keeps melee, a finish and the sole surviving enemy available for joint attacks', () => {
  for (const kind of ['melee', 'finish', 'sole-enemy', 'other-melee']) {
    const a = overlap();
    if (kind === 'melee') a.occupied.x = a.ally.x + 35;
    if (kind === 'finish') a.occupied.damage = 120;
    if (kind === 'sole-enemy') a.alternate.stocks = 0;
    if (kind === 'other-melee') a.alternate.x = a.ally.x - 20;
    assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, floor), null, kind);
  }
});

test('support does not reorganize teammates already chasing different targets', () => {
  const a = overlap(); a.cpu.aiTargetId = a.alternate.id;
  assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, floor), null);
  a.cpu.aiTargetId = a.occupied.id; a.ally.aiTargetId = a.alternate.id;
  assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, floor), null);
});

test('support infers human focus without requiring an AI target id', () => {
  const a = overlap(); a.cpu.aiTargetId = undefined;
  assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, floor), 586);
  a.alternate.x = a.cpu.x - 60;
  assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, floor), null);
});

test('support requires overlapping, active allies on the same safe floor', () => {
  for (const patch of [{x: 450}, {grounded: false}, {platformId: null}, {platformId: 'other-floor'},
    {y: 248}, {dropMs: 50}, {x: 110}, {stocks: 0}, {state: 'grabbed'}, {stunMs: 100}, {spawnMs: 100}] satisfies Partial<Fighter>[]) {
    const a = overlap(); Object.assign(a.cpu, patch);
    assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, floor), null);
  }
  const a = overlap();
  assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, {...floor, width: 80}), null);
});

test('support ignores other platforms, rising or remote targets and landing points outside the floor', () => {
  for (const patch of [{platformId: 'other-floor'}, {x: 800}, {invulnerableMs: 100},
    {grounded: false, vy: -1, y: 190}, {grounded: false, vy: 3, y: 100},
    {grounded: false, vy: 3, y: 270}, {grounded: false, vy: 3, y: 190, x: 110, vx: -10}] satisfies Partial<Fighter>[]) {
    const a = overlap(); Object.assign(a.occupied, patch);
    assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, floor), null);
  }
});

test('support holds ordinary movement when clamping leaves no room to separate', () => {
  const a = overlap(); a.cpu.x = a.ally.x = 250; a.occupied.x = 180; a.occupied.vx = 2;
  assert.equal(teamSupportX(a.ally, a.occupied, a.fighters, {...floor, width: 200}), null);
});

test('helpers preserve frozen fixture state and are independent of roster order', () => {
  for (const scenario of [arena(), overlap()]) {
    const before = JSON.stringify(scenario.fighters);
    scenario.fighters.forEach(f => { Object.freeze(f.actionHit); Object.freeze(f); });
    const roster = Object.freeze(scenario.fighters);
    const bias = teamTargetBias(scenario.cpu, scenario.occupied, roster);
    const x = teamSupportX(scenario.ally, scenario.occupied, roster, Object.freeze({...floor}));
    for (let i = 0; i < 4; i++) {
      assert.equal(teamTargetBias(scenario.cpu, scenario.occupied, [...roster].reverse()), bias);
      assert.equal(teamSupportX(scenario.ally, scenario.occupied, [...roster].reverse(), floor), x);
    }
    assert.equal(JSON.stringify(roster), before);
  }
});
