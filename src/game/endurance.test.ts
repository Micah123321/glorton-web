import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaEngine } from './engine';
import { CHARACTER, STEP_MS, idleInput } from './model';
import type { CharacterId, Fighter, MatchConfig } from './model';

function match(opponents: number, stepMs = STEP_MS, patch: Partial<MatchConfig> = {}): ArenaEngine {
  const characters: CharacterId[] = ['strawberry', ...Array<CharacterId>(opponents).fill('default')];
  const engine = new ArenaEngine({ mode: 'endurance', characters, stocks: 3, seed: 42, ...patch }, stepMs);
  engine.phase = 'playing';
  engine.fighters.forEach((fighter, id) => Object.assign(fighter, {
    x: 500 + id * 75, y: 152.65, vx: 0, vy: 0, grounded: true, platformId: 'upper',
    state: 'idle', spawnMs: 0, invulnerableMs: 0, aiCooldownMs: 1000,
  }));
  return engine;
}

function ringOut(engine: ArenaEngine, fighter: Fighter, attacker: number | null = 0): void {
  Object.assign(fighter, { x: engine.bounds.right + 200, lastAttacker: attacker, hitstopMs: 1000 });
}

for (const stepMs of [25, STEP_MS]) {
  for (const opponents of [1, 2, 3]) {
    test(`endurance forces one human against ${opponents} CPUs without mutating setup at ${stepMs}ms`, () => {
      const ai = [true, ...Array<boolean>(opponents).fill(false)];
      const teams = Array<number>(opponents + 1).fill(7);
      const levels = Array<number>(opponents + 1).fill(99);
      const engine = match(opponents, stepMs, { ai, teams, aiLevels: levels, rule: 'time' });
      assert.deepEqual(engine.config.ai, [false, ...Array<boolean>(opponents).fill(true)]);
      assert.deepEqual(engine.config.teams, [0, ...Array<number>(opponents).fill(1)]);
      assert.deepEqual(engine.fighters.map(f => f.team), engine.config.teams);
      assert.deepEqual(engine.config.aiLevels, [20, ...Array<number>(opponents).fill(1)]);
      assert.deepEqual(engine.fighters.map(f => f.stocks), [3, ...Array<number>(opponents).fill(1)]);
      assert.equal(engine.config.rule, 'stock');
      engine.step([{ ...idleInput(), right: true }]);
      assert.ok(Math.abs(engine.fighters[0].x - (500 + 4.8 * stepMs / 25)) < 1e-8);
      engine.step([{ ...idleInput(), jump: true }]);
      assert.equal(engine.fighters[0].jumpCount, 1);
      assert.ok(engine.fighters[0].vy < 0);
      assert.deepEqual(ai, [true, ...Array<boolean>(opponents).fill(false)]);
      assert.deepEqual(teams, Array<number>(opponents + 1).fill(7));
      assert.deepEqual(levels, Array<number>(opponents + 1).fill(99));
    });
  }

  for (const opponents of [2, 3]) {
    test(`${opponents} endurance CPUs replace simultaneous losses and count each kill once at ${stepMs}ms`, () => {
      const engine = match(opponents, stepMs);
      const cpus = engine.fighters.slice(1);
      for (let wave = 1; wave <= 3; wave++) {
        cpus.forEach(fighter => ringOut(engine, fighter));
        engine.step();
        const kills = wave * opponents;
        assert.equal(engine.phase, 'playing');
        assert.equal(engine.enduranceKills, kills);
        assert.equal(engine.enduranceLevel, kills + 1);
        assert.equal(engine.fighters[0].kills, kills);
        assert.equal(engine.fighters[0].score, kills);
        assert.deepEqual(engine.config.aiLevels?.slice(1), cpus.map(() => kills + 1));
        for (const fighter of cpus) {
          assert.equal(fighter.stocks, 1);
          assert.equal(fighter.state, 'spawn');
          assert.equal(fighter.damage, 0);
          assert.equal(fighter.deaths, wave);
          assert.equal(fighter.score, -wave);
          assert.equal(fighter.team, 1);
          assert.equal(engine.config.ai?.[fighter.id], true);
          assert.equal(engine.config.characters[fighter.id], fighter.character);
          assert.ok(fighter.character in CHARACTER);
        }
        engine.step();
        assert.equal(engine.enduranceKills, kills);
        assert.equal(engine.fighters[0].score, kills);
      }
      assert.equal(engine.events.filter(event => event.kind === 'endurance').length, opponents * 3);
    });

    test(`${opponents} endurance CPUs only target the player, including secondary skill scans at ${stepMs}ms`, () => {
      const engine = match(opponents, stepMs);
      engine.fighters[0].x = 950;
      const cpus = engine.fighters.slice(1);
      cpus.forEach((fighter, index) => Object.assign(fighter, { x: 570 + index * 25, aiTargetId: index === 0 ? 2 : 1 }));
      for (const fighter of cpus) {
        assert.equal(engine.selectTarget(fighter)?.id, 0);
        fighter.aiCooldownMs = 0;
      }
      engine.step();
      for (const fighter of cpus) {
        assert.equal(fighter.aiTargetId, 0);
        assert.notEqual(fighter.action, 'downSpecial');
        assert.equal(fighter.downSpecialCooldownMs, 0);
      }
      engine.fighters[0].stocks = 0;
      for (const fighter of cpus) {
        assert.equal(engine.selectTarget(fighter), undefined);
        assert.equal(fighter.aiTargetId, null);
      }
    });

    test(`${opponents} endurance CPUs spare allies with melee, projectiles, fields and forced explosions at ${stepMs}ms`, () => {
      for (const attack of ['melee', 'projectile', 'field', 'explosion']) {
        const engine = match(opponents, stepMs);
        const [player, attacker, ...allies] = engine.fighters;
        player.x = attack === 'melee' ? 620 : 650;
        attacker.x = attack === 'projectile' ? 500 : 600;
        allies.forEach((fighter, index) => { fighter.x = attack === 'projectile' ? 600 + index * 10 : 630 + index * 5; });
        if (attack === 'melee') Object.assign(attacker, { facing: 1, state: 'attack', action: 'punch', actionMs: 2 * 1000 / 30 });
        if (attack === 'projectile') engine.projectiles.push({
          id: 100, kind: 'bullet', owner: 1, x: 575, y: 128.65, vx: 100, vy: 0, ageMs: 0, lifeMs: 1000,
        });
        if (attack === 'field') engine.specialFields.push({
          id: 100, kind: 'electric', owner: 1, x: 600, y: 132.65, facing: 1, ageMs: 400, lifeMs: 900,
          hitIds: [], platformId: null, offsetX: 0, offsetY: 0, vx: 0, vy: 0,
        });
        if (attack === 'explosion') engine.explosions.push({
          id: 100, owner: 1, x: 620, y: 132.65, size: 4, ageMs: 0, activeMs: 250, lifeMs: 700, hitIds: [], excludeOwner: true,
        });
        engine.step();
        assert.ok(player.damage > 0, attack + ' must still damage the player');
        assert.equal(player.lastAttacker, 1, attack);
        for (const ally of allies) {
          assert.equal(ally.damage, 0, attack);
          assert.equal(ally.shield, 100, attack);
          assert.equal(ally.hitstopMs, 0, attack);
          assert.equal(ally.stunMs, 0, attack);
          assert.equal(ally.lastAttacker, null, attack);
          assert.notEqual(ally.state, 'thrown', attack);
          assert.notEqual(ally.state, 'grabbed', attack);
        }
      }
    });

    test(`${opponents} endurance CPUs remain opponents after a nonfinal player ringout at ${stepMs}ms`, () => {
      const engine = match(opponents, stepMs, { stocks: 2 });
      ringOut(engine, engine.fighters[0], 1);
      engine.fighters.slice(1).forEach(fighter => ringOut(engine, fighter));
      engine.step();
      assert.equal(engine.phase, 'playing');
      assert.ok(engine.fighters.every(fighter => fighter.stocks === 1 && fighter.state === 'spawn'));
      assert.equal(engine.enduranceKills, opponents);
      assert.equal(engine.enduranceLevel, opponents + 1);
      assert.equal(engine.fighters[0].kills, opponents);
      assert.equal(engine.fighters[0].deaths, 1);
      assert.equal(engine.fighters[0].score, opponents - 1);
      assert.equal(engine.fighters[1].kills, 1);
      assert.deepEqual(engine.config.aiLevels?.slice(1), Array<number>(opponents).fill(opponents + 1));
    });

    test(`final player stock ends endurance against ${opponents} CPUs, including simultaneous ringouts at ${stepMs}ms`, () => {
      for (const simultaneous of [false, true]) {
        const engine = match(opponents, stepMs, { stocks: 1 });
        ringOut(engine, engine.fighters[0], 1);
        if (simultaneous) engine.fighters.slice(1).forEach(fighter => ringOut(engine, fighter));
        engine.step();
        assert.equal(engine.phase, 'finished');
        assert.equal(engine.fighters[0].state, 'eliminated');
        assert.equal(engine.fighters[0].stocks, 0);
        assert.equal(engine.enduranceKills, simultaneous ? opponents : 0);
        assert.equal(engine.enduranceLevel, simultaneous ? opponents + 1 : 1);
        assert.equal(engine.fighters[0].score, (simultaneous ? opponents : 0) - 1);
        assert.deepEqual(engine.winners, simultaneous ? [] : engine.fighters.slice(1).map(f => f.id));
        assert.equal(engine.winningTeam, simultaneous ? null : 1);
        assert.equal(engine.events.filter(event => event.kind === 'endurance').length, 0);
        if (simultaneous) assert.ok(engine.fighters.every(f => f.stocks === 0 && f.state === 'eliminated'));
        const time = engine.timeMs;
        engine.step([{ ...idleInput(), right: true }]);
        assert.equal(engine.timeMs, time);
      }
    });
  }

  test(`endurance updates surviving CPUs and caps AI at 20 while the displayed level keeps rising at ${stepMs}ms`, () => {
    const engine = match(3, stepMs);
    engine.fighters[2].damage = 37;
    ringOut(engine, engine.fighters[1]);
    engine.step();
    assert.deepEqual(engine.config.aiLevels?.slice(1), [2, 2, 2]);
    assert.equal(engine.fighters[2].damage, 37);
    assert.equal(engine.fighters[2].deaths, 0);
    assert.notEqual(engine.fighters[2].state, 'spawn');
    for (let wave = 0; wave < 7; wave++) {
      engine.fighters.slice(1).forEach(fighter => ringOut(engine, fighter));
      engine.step();
    }
    assert.equal(engine.enduranceKills, 22);
    assert.equal(engine.enduranceLevel, 23);
    assert.equal(engine.fighters[0].kills, 22);
    assert.equal(engine.fighters[0].score, 22);
    assert.deepEqual(engine.config.aiLevels?.slice(1), [20, 20, 20]);
    assert.ok(engine.fighters.slice(1).every(f => f.stocks === 1));
  });
}
