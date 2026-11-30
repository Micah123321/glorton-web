import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {KNOCKDOWN} from './combat-rules';
import {STEP_MS, type CharacterId, type Fighter, type Platform} from './model';
import type {FormId} from './forms';

const forms: [CharacterId, FormId][] = [
  ['strawberry', 'thorn_queen'], ['peach', 'demolition'],
  ['trash', 'scrap_fortress'], ['coffee', 'double_espresso'],
  ['default', 'magnetic_core'], ['aubergine', 'sword_master'],
];
const unavailable: [string, Partial<Fighter>][] = [
  ['invulnerable', {invulnerableMs: 3000}],
  ['star', {starMs: 3000}],
  ['dodge', {state: 'dodge', action: 'dodge'}],
  ['spawn', {state: 'spawn', spawnMs: 3000}],
  ['void', {voidMs: 3000}],
];

// Pure simulation only; freeze one synthetic floor instead of relying on stage animation.
function arena(rate: number, character: CharacterId = 'default', form: FormId = 'classic', count = 2, seed = 71) {
  const e = new ArenaEngine({mode: 'versus', characters: [character, ...Array<CharacterId>(count - 1).fill('peach')],
    forms: [form, ...Array<FormId>(count - 1).fill('classic')], ai: [true, ...Array<boolean>(count - 1).fill(false)],
    aiLevels: [20], stocks: 5, seed, itemFrequency: 0, rule: 'time', timeLimitMs: 0}, rate);
  e.phase = 'playing';
  const floor: Platform = {id: 'tactics-floor', x: 100, y: 250, width: 800, height: 30, oneWay: false, dx: 0, dy: 0};
  e.platforms = [floor];
  (e as unknown as {updatePlatforms(): void}).updatePlatforms = () => {};
  e.fighters.forEach((f, i) => Object.assign(f, {x: 400 + i * 40, y: floor.y, vx: 0, vy: 0,
    grounded: true, platformId: floor.id, state: 'idle', action: 'none', spawnMs: 0, invulnerableMs: 0,
    aiCooldownMs: 0, downSpecialCooldownMs: 0, superSpecialCooldownMs: 0}));
  return e;
}
const input = (e: ArenaEngine) => e.exportState().memory[0].previous;
function intact(e: ArenaEngine) {
  assert.equal(e.phase, 'playing');
  for (const f of e.fighters) {
    assert.equal(f.stocks, e.config.stocks);
    assert.equal(f.deaths, 0);
  }
}
function holdGrenade(e: ArenaEngine) {
  const f = e.fighters[0];
  f.heldItem = 'grenade';
  e.items.push({id: 1000, kind: 'grenade', x: f.x, y: f.y, vx: 0, vy: 0, owner: f.id,
    ageMs: 0, armed: false, heldBy: f.id, state: 'held'});
}

for (const rate of [STEP_MS, 25]) {
  test(`CPU keeps comparable targets but switches to a close third enemy at ${rate}`, () => {
    for (const seed of [1, 2, 42, 991]) {
      const e = arena(rate, 'default', 'classic', 4, seed), [cpu, current, rival, close] = e.fighters;
      current.x = cpu.x + 160; rival.x = cpu.x - 150; close.x = cpu.x + 350;
      cpu.aiTargetId = current.id;
      for (const offset of [0, 5, -5, 0]) {
        rival.x = cpu.x - 150 + offset;
        assert.equal(e.selectTarget(cpu)?.id, current.id, `comparable distance, seed ${seed}`);
      }
      close.x = cpu.x + 30;
      e.step();
      assert.equal(cpu.aiTargetId, close.id, `close threat, seed ${seed}`);
      assert.equal(cpu.facing, 1);
      assert.ok(input(e).punch || input(e).special);
      intact(e);
    }
  });

  test(`CPU ignores a closer immune enemy and teammate when retaining its lock at ${rate}`, () => {
    for (const [, protection] of unavailable) {
      const e = arena(rate, 'default', 'classic', 4), [cpu, current, immune, ally] = e.fighters;
      cpu.team = ally.team = 0; current.team = immune.team = 1;
      current.x = cpu.x + 160; immune.x = cpu.x + 30; ally.x = cpu.x - 20;
      Object.assign(immune, protection);
      cpu.aiTargetId = current.id;
      assert.equal(e.selectTarget(cpu)?.id, current.id);
      e.step();
      assert.equal(cpu.aiTargetId, current.id);
      intact(e);
    }
  });

  for (const attack of ['punch', 'item', 'form-down', 'form-ultimate'] as const) {
    test(`CPU uses ${attack} against a hittable target at ${rate}`, () => {
      const e = arena(rate, 'default', attack.startsWith('form') ? 'magnetic_core' : 'classic'), cpu = e.fighters[0];
      if (attack !== 'form-down') cpu.downSpecialCooldownMs = 10000;
      if (attack === 'form-down') cpu.superSpecialCooldownMs = 10000;
      if (!attack.startsWith('form')) cpu.superSpecialCooldownMs = 10000;
      if (attack === 'item') holdGrenade(e);
      e.step();
      if (attack === 'punch') { assert.equal(input(e).punch, true); assert.equal(cpu.action, 'punch'); }
      if (attack === 'item') {
        assert.equal(input(e).punch, true);
        assert.equal(cpu.heldItem, null);
        assert.ok(e.events.some(event => event.kind === 'throw' && event.player === cpu.id));
        assert.ok(e.fighters[1].damage > 0);
      }
      if (attack.startsWith('form')) {
        assert.equal(input(e).special, true);
        assert.equal(cpu.action, attack === 'form-down' ? 'downSpecial' : 'superSpecial');
        assert.ok(cpu.formState?.[attack === 'form-down' ? 'down' : 'ultimate']);
      }
      intact(e);
    });
    for (const [name, protection] of unavailable) test(`CPU saves ${attack} against ${name} at ${rate}`, () => {
      const e = arena(rate, 'default', attack.startsWith('form') ? 'magnetic_core' : 'classic'), [cpu, target] = e.fighters;
      if (attack !== 'form-down') cpu.downSpecialCooldownMs = 10000;
      if (attack === 'form-down') cpu.superSpecialCooldownMs = 10000;
      if (!attack.startsWith('form')) cpu.superSpecialCooldownMs = 10000;
      if (attack === 'item') holdGrenade(e);
      Object.assign(target, protection);
      e.step();
      assert.equal(input(e).punch, false);
      assert.equal(input(e).special, false);
      assert.equal(cpu.action, 'none');
      assert.equal(cpu.formState?.down, undefined);
      assert.equal(cpu.formState?.ultimate, undefined);
      assert.equal(cpu.downSpecialCooldownMs, attack === 'form-down' ? 0 : 10000 - rate);
      assert.equal(cpu.superSpecialCooldownMs, attack === 'form-ultimate' ? 0 : 10000 - rate);
      if (attack === 'item') { assert.equal(cpu.heldItem, 'grenade'); assert.equal(e.items[0].heldBy, cpu.id); }
      assert.equal(target.damage, 0);
      assert.equal(cpu.platformId, e.platforms[0].id);
      intact(e);
    });
  }

  for (const [character, form] of forms) test(`${form} recovers offstage before using an offensive form skill at ${rate}`, () => {
    const e = arena(rate, character, form), [cpu, target] = e.fighters, floor = e.platforms[0];
    Object.assign(cpu, {x: floor.x + floor.width + 60, y: floor.y + 20, grounded: false,
      platformId: null, jumpCount: 2, upSpecialReady: true, vy: 4});
    target.x = floor.x + floor.width - 20;
    e.step();
    assert.equal(input(e).special, true);
    assert.equal(input(e).upModifier, true);
    assert.equal(input(e).left, true);
    assert.equal(cpu.action, 'upSpecial');
    assert.ok(cpu.vx < 0);
    assert.equal(cpu.upSpecialReady, false);
    assert.equal(cpu.downSpecialCooldownMs, 0);
    assert.equal(cpu.superSpecialCooldownMs, 0);
    assert.equal(cpu.formState?.down, undefined);
    assert.equal(cpu.formState?.ultimate, undefined);
    intact(e);
  });

  test(`downed CPU requests getup instead of chasing a star at ${rate}`, () => {
    const e = arena(rate), cpu = e.fighters[0], startX = cpu.x;
    Object.assign(cpu, {state: 'down', damage: 80, stunMs: KNOCKDOWN.maxMs});
    e.fighters[1].x = cpu.x + 300;
    e.items.push({id: 1000, kind: 'star', x: cpu.x - 180, y: cpu.y, vx: 0, vy: 0,
      owner: null, ageMs: 0, armed: false, heldBy: null, state: 'flying'});
    e.step();
    assert.equal(input(e).punch, true);
    assert.equal(input(e).left, false);
    assert.equal(input(e).right, false);
    for (let i = 1; i < Math.ceil(KNOCKDOWN.attackReadyMs / rate); i++) e.step();
    assert.equal(cpu.action, 'getup');
    assert.equal(cpu.x, startX);
    assert.equal(cpu.starMs ?? 0, 0);
    assert.equal(cpu.stunMs, 0);
    intact(e);
  });
}
