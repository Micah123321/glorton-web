import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './game/engine';
import type {MatchConfig} from './game/model';
import {createCup, cupMembers, ENTRANTS} from './tournament';
import {makeCupConfig, judgeCupGame, simulateCupGame} from './tournament-battle';

// Synthetic memory only: the parent session runs these in its isolated test environment.
function config(overtime = 0): MatchConfig {
  return {
    mode: 'versus', characters: ENTRANTS.slice(0, 4).map(e => e.character),
    forms: ENTRANTS.slice(0, 4).map(e => e.form), ai: [true, true, true, true],
    aiLevels: [8, 8, 8, 8], teams: [0, 0, 1, 1], skins: ['red', 'red', 'blue', 'blue'],
    stocks: overtime > 0 ? 1 : 3, seed: 42 + overtime, stage: 'rooftop',
    rule: 'stock', timeLimitMs: 300000, itemFrequency: 0, starItems: false,
  };
}

function playing(): ArenaEngine {
  const engine = new ArenaEngine({...config(), ai: [false, false, false, false]});
  engine.phase = 'playing';
  return engine;
}

test('duos config expands ordered sides, assigns only the selected form to a human, and keeps overtime deterministic', () => {
  const cup = createCup(42, 8, null, 'duos');
  const match = cup.matches.find(entry => entry.seats.every(id => id !== null))!;
  const members = match.seats.flatMap(id => cupMembers(cup, id));
  assert.equal(members.length, 4);
  for (let human = 0; human < 4; human++) {
    cup.player = members[human].id;
    const before = structuredClone(cup), normal = makeCupConfig(cup, match, 0);
    assert.deepEqual(normal.characters, members.map(member => member.character));
    assert.deepEqual(normal.forms, members.map(member => member.form));
    assert.deepEqual(normal.ai, members.map((_, slot) => slot !== human));
    assert.deepEqual(normal.aiLevels, [8, 8, 8, 8]);
    assert.deepEqual(normal.teams, [0, 0, 1, 1]);
    assert.deepEqual(normal.skins, ['red', 'red', 'blue', 'blue']);
    assert.equal(normal.stocks, 3);
    assert.equal(normal.rule, 'stock');
    assert.equal(normal.timeLimitMs, 300000);
    assert.equal(normal.itemFrequency, 0);
    assert.equal(normal.starItems, false);
    assert.deepEqual(normal, makeCupConfig(cup, match, 0));
    for (const overtime of [1, 2]) {
      const extra = makeCupConfig(cup, match, overtime);
      assert.equal(extra.stocks, 1);
      assert.equal(extra.stage, normal.stage);
      assert.notEqual(extra.seed, normal.seed);
      assert.deepEqual(extra, makeCupConfig(cup, match, overtime));
      assert.deepEqual(new ArenaEngine(extra).fighters.map(f => f.stocks), [1, 1, 1, 1]);
    }
    assert.deepEqual(cup, before);
  }
  cup.player = ENTRANTS.find(entry => !members.some(member => member.id === entry.id))!.id;
  assert.deepEqual(makeCupConfig(cup, match, 0).ai, [true, true, true, true]);
  assert.throws(() => makeCupConfig(cup, {...match, seats: [null, match.seats[1]]}, 0), /complete teams/);
  assert.throws(() => makeCupConfig(cup, {...match, seats: ['missing-team', match.seats[1]]}, 0), /complete teams/);
});

test('duos continue after either teammate falls and finish only when an entire side falls', () => {
  for (const side of [0, 1]) for (const member of [0, 1]) {
    const engine = playing();
    const first = side * 2 + member, second = side * 2 + (1 - member);
    engine.fighters[first].stocks = 1;
    engine.fighters[first].x = -10000;
    engine.step();
    assert.equal(engine.fighters[first].stocks, 0);
    assert.equal(engine.phase, 'playing');
    assert.equal(judgeCupGame(engine, 0), null);
    engine.fighters[second].stocks = 1;
    engine.fighters[second].x = -10000;
    engine.step();
    assert.equal(engine.phase, 'finished');
    assert.equal(judgeCupGame(engine, 0), side === 0 ? 1 : 0);
  }
});

test('simultaneous last-stock team KOs tie, including repeated overtime', () => {
  for (const overtime of [0, 1, 2]) {
    const engine = playing();
    for (const fighter of engine.fighters) Object.assign(fighter, {stocks: 1, x: -10000});
    engine.step();
    assert.equal(engine.phase, 'finished');
    engine.winner = 0;
    assert.equal(judgeCupGame(engine, overtime), 'tie');
  }
});

test('duos timeout compares total stocks before surviving damage, ignoring score and dead damage', () => {
  const engine = playing();
  const assign = (stocks: number[], damage: number[]) => engine.fighters.forEach((f, i) => {
    Object.assign(f, {stocks: stocks[i], damage: damage[i], score: i < 2 ? -100 : 100});
  });
  assign([3, 0, 1, 1], [999, 999, 0, 0]);
  engine.timeMs = 300000 - engine.stepMs;
  assert.equal(judgeCupGame(engine, 0), null);
  engine.timeMs = 300000;
  assert.equal(judgeCupGame(engine, 0), 0);
  assign([1, 1, 0, 3], [0, 0, 999, 999]);
  assert.equal(judgeCupGame(engine, 0), 1);
  assign([2, 0, 1, 1], [20, 999, 11, 10]);
  assert.equal(judgeCupGame(engine, 0), 0);
  engine.fighters[0].damage = 22;
  assert.equal(judgeCupGame(engine, 0), 1);
  engine.fighters[0].damage = 21;
  const before = engine.stateHash();
  assert.equal(judgeCupGame(engine, 0), 'tie');
  assert.equal(engine.stateHash(), before);
  engine.phase = 'countdown';
  assert.equal(judgeCupGame(engine, 0), null);
});

test('duos reach the timeout on an actual frame and overtime starts all four at one stock', () => {
  const engine = playing();
  engine.timeMs = 300000 - engine.stepMs;
  engine.fighters[3].damage = 10;
  engine.step();
  assert.equal(engine.timeMs, 300000);
  assert.equal(judgeCupGame(engine, 0), 0);
  for (const overtime of [1, 2]) {
    const extra = new ArenaEngine(config(overtime));
    assert.deepEqual(extra.fighters.map(f => [f.stocks, f.damage]), [[1, 0], [1, 0], [1, 0], [1, 0]]);
    assert.equal(extra.suddenDeath, null);
    extra.phase = 'playing';
    extra.timeMs = 300000;
    assert.equal(judgeCupGame(extra, overtime), 'tie');
  }
});

test('duos use the engine friendly-fire rule while the same melee hits an enemy', () => {
  const engine = new ArenaEngine({...config(), characters: ['default', 'default', 'default', 'default'],
    forms: ['classic', 'classic', 'classic', 'classic'], ai: [false, false, false, false]});
  engine.phase = 'playing';
  engine.fighters.forEach((fighter, slot) => Object.assign(fighter, {
    x: slot === 0 ? 400 : slot === 3 ? 650 : 425, y: 100, vx: 0, vy: 0,
    state: 'air', grounded: false, spawnMs: 0, invulnerableMs: 0, facing: 1,
  }));
  Object.assign(engine.fighters[0], {action: 'punch', actionMs: 100, actionFrame: 3, state: 'attack'});
  engine.step();
  assert.equal(engine.fighters[1].damage, 0);
  assert.ok(engine.fighters[2].damage > 0);
  assert.equal(engine.selectTarget(engine.fighters[0])?.team, 1);
});

test('duos live and quick simulation have identical results and final states', async t => {
  const originalStep = ArenaEngine.prototype.step;
  for (const overtime of [0, 1]) {
    const value = config(overtime);
    for (const entry of Object.values(value)) if (Array.isArray(entry)) Object.freeze(entry);
    Object.freeze(value);
    const before = structuredClone(value);
    const live = new ArenaEngine(structuredClone(value));
    let expected: ReturnType<typeof judgeCupGame> = null;
    for (let frames = 0; expected === null && frames < 100000; frames++) {
      live.step();
      expected = judgeCupGame(live, overtime);
    }
    assert.notEqual(expected, null);
    let simulated: ArenaEngine | undefined;
    const probe = t.mock.method(ArenaEngine.prototype, 'step', function(this: ArenaEngine, ...args: Parameters<ArenaEngine['step']>) {
      simulated = this;
      return originalStep.apply(this, args);
    });
    try {
      assert.equal(await simulateCupGame(value, overtime, new AbortController().signal), expected);
    } finally {
      probe.mock.restore();
    }
    assert.ok(simulated);
    assert.equal(simulated.stateHash(), live.stateHash());
    assert.deepEqual(value, before);
  }
});

test('duos simulation rejects human or missing flags in every seat and invalid teams before stepping', async t => {
  let steps = 0;
  t.mock.method(ArenaEngine.prototype, 'step', () => {steps++;});
  for (let slot = 0; slot < 4; slot++) {
    const value = config();
    value.ai![slot] = false;
    await assert.rejects(simulateCupGame(value, 0, new AbortController().signal), /Only CPU/);
    value.ai = [true, true, true, true].slice(0, slot);
    await assert.rejects(simulateCupGame(value, 0, new AbortController().signal), /Only CPU/);
  }
  for (const teams of [undefined, [0, 1, 0, 1], [0, 0, 0, 0]]) {
    await assert.rejects(simulateCupGame({...config(), teams}, 0, new AbortController().signal), /require teams/);
  }
  assert.equal(steps, 0);
});

test('duos simulation cancellation yields within one chunk and preserves caller state', async t => {
  const value = config(), before = structuredClone(value), controller = new AbortController();
  const originalStep = ArenaEngine.prototype.step;
  let steps = 0;
  t.mock.method(ArenaEngine.prototype, 'step', function(this: ArenaEngine, ...args: Parameters<ArenaEngine['step']>) {
    if (++steps === 1) setTimeout(() => controller.abort(), 0);
    return originalStep.apply(this, args);
  });
  await assert.rejects(simulateCupGame(value, 0, controller.signal), {name: 'AbortError'});
  assert.ok(steps > 0 && steps <= 1200);
  assert.deepEqual(value, before);
});
