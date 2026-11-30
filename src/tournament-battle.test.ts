import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './game/engine';
import type {MatchConfig} from './game/model';
import {ENTRANTS, type Cup, type CupMatch} from './tournament';
import {makeCupConfig, judgeCupGame, simulateCupGame} from './tournament-battle';

// All fixtures are synthetic memory state; no browser, persistence, network or services.
function fixture(): {cup: Cup; match: CupMatch} {
  const match: CupMatch = {id: 10, round: 3, seats: [ENTRANTS[0].id, ENTRANTS[2].id], winner: null, games: [], stages: ['rooftop', 'b52', 'space']};
  return {cup: {seed: 42, level: 8, player: null, matches: [match]}, match};
}

function config(): MatchConfig {
  const {cup, match} = fixture();
  return makeCupConfig(cup, match, 0);
}

function playing(): ArenaEngine {
  const engine = new ArenaEngine(config());
  engine.phase = 'playing';
  return engine;
}

function freezeConfig(value: MatchConfig): MatchConfig {
  for (const entry of Object.values(value)) if (Array.isArray(entry)) Object.freeze(entry);
  return Object.freeze(value);
}

test('cup config preserves seat order, human slot, fixed rules and deterministic identity', () => {
  const {cup, match} = fixture();
  cup.player = match.seats[1];
  const before = structuredClone(cup);
  const normal = makeCupConfig(cup, match, 0);
  assert.deepEqual(normal.characters, [ENTRANTS[0].character, ENTRANTS[2].character]);
  assert.deepEqual(normal.forms, [ENTRANTS[0].form, ENTRANTS[2].form]);
  assert.deepEqual(normal.ai, [true, false]);
  assert.deepEqual(normal.aiLevels, [8, 8]);
  assert.deepEqual(normal.teams, [0, 1]);
  assert.deepEqual(normal.skins, ['red', 'blue']);
  assert.equal(normal.mode, 'versus');
  assert.equal(normal.stocks, 3);
  assert.equal(normal.rule, 'stock');
  assert.equal(normal.timeLimitMs, 300000);
  assert.equal(normal.itemFrequency, 0);
  assert.equal(normal.starItems, false);
  assert.equal(normal.stage, 'rooftop');
  assert.deepEqual(normal, makeCupConfig(cup, match, 0));
  assert.notEqual(normal.seed, makeCupConfig({...cup, seed: 43}, match, 0).seed);
  assert.notEqual(normal.seed, makeCupConfig(cup, {...match, id: 9}, 0).seed);
  assert.deepEqual(cup, before);
  cup.player = match.seats[0];
  assert.deepEqual(makeCupConfig(cup, match, 0).ai, [false, true]);
  cup.player = ENTRANTS[4].id;
  assert.deepEqual(makeCupConfig(cup, match, 0).ai, [true, true]);
});

test('final stage uses completed games; every overtime starts one new stock on the same stage', () => {
  const {cup, match} = fixture();
  const first = makeCupConfig(cup, match, 0);
  match.games.push({winner: match.seats[0]!, stage: 'rooftop'});
  const second = makeCupConfig(cup, match, 0);
  assert.equal(second.stage, 'b52');
  assert.notEqual(first.seed, second.seed);
  for (const overtime of [1, 2, 17]) {
    const extra = makeCupConfig(cup, match, overtime);
    assert.equal(extra.stocks, 1);
    assert.equal(extra.stage, second.stage);
    assert.notEqual(extra.seed, second.seed);
    assert.deepEqual(extra, makeCupConfig(cup, match, overtime));
    const engine = new ArenaEngine(extra);
    assert.deepEqual(engine.fighters.map(f => [f.stocks, f.damage]), [[1, 0], [1, 0]]);
    assert.equal(engine.suddenDeath, null);
  }
  assert.notEqual(makeCupConfig(cup, match, 1).seed, makeCupConfig(cup, match, 2).seed);
  assert.equal(match.games.length, 1);
});

test('clock ignores countdown and waits until five minutes before stocks then current damage decide', () => {
  const engine = new ArenaEngine(config());
  assert.equal(judgeCupGame(engine, 0), null);
  engine.phase = 'playing';
  engine.timeMs = 300000 - engine.stepMs;
  Object.assign(engine.fighters[0], {stocks: 3, damage: 250, score: -99});
  Object.assign(engine.fighters[1], {stocks: 2, damage: 0, score: 99});
  assert.equal(judgeCupGame(engine, 0), null);
  engine.timeMs = 300000;
  assert.equal(judgeCupGame(engine, 0), 0);
  engine.fighters[0].stocks = 1;
  assert.equal(judgeCupGame(engine, 0), 1);
  engine.fighters[0].stocks = 2;
  assert.equal(judgeCupGame(engine, 0), 1);
  engine.fighters[0].damage = 0;
  engine.fighters[1].damage = 20;
  assert.equal(judgeCupGame(engine, 0), 0);
  engine.fighters[1].damage = 0;
  engine.winner = 0;
  const before = engine.exportState();
  assert.equal(judgeCupGame(engine, 0), 'tie');
  assert.deepEqual(engine.exportState(), before);
});

test('five-minute boundary is reached by an actual default-step engine frame', () => {
  const engine = playing();
  engine.config.ai = [false, false];
  engine.timeMs = 300000 - engine.stepMs;
  engine.fighters[1].damage = 10;
  assert.equal(judgeCupGame(engine, 0), null);
  engine.step();
  assert.equal(engine.timeMs, 300000);
  assert.equal(judgeCupGame(engine, 0), 0);
});

test('stock elimination and double KO are judged after the whole engine frame without slot preference', () => {
  for (const overtime of [0, 1, 2]) for (const eliminated of [0, 1, 'both'] as const) {
    const engine = playing();
    engine.config.ai = [false, false];
    for (const [slot, fighter] of engine.fighters.entries()) {
      fighter.stocks = 1;
      if (eliminated === 'both' || slot === eliminated) fighter.x = -10000;
    }
    engine.step();
    assert.equal(engine.phase, 'finished');
    assert.equal(judgeCupGame(engine, overtime), eliminated === 'both' ? 'tie' : eliminated === 0 ? 1 : 0);
  }
});

test('overtime also times out fairly and equal damage keeps requesting another fresh game', () => {
  const engine = playing();
  engine.timeMs = 300000;
  engine.fighters.forEach(fighter => {fighter.stocks = 1; fighter.damage = 33;});
  assert.equal(judgeCupGame(engine, 1), 'tie');
  engine.fighters[0].damage = 34;
  assert.equal(judgeCupGame(engine, 1), 1);
  engine.fighters[0].damage = 32;
  assert.equal(judgeCupGame(engine, 2), 0);
});

test('quick simulation matches live fixed-step results and final state across stage, forms and overtime', async t => {
  const {cup, match} = fixture();
  const originalStep = ArenaEngine.prototype.step;
  for (const [index, overtime] of [0, 1, 0].entries()) {
    cup.seed = 42 + index;
    match.seats = [ENTRANTS[index * 3].id, ENTRANTS[index * 3 + 1].id];
    if (index > 0) match.games.push({winner: match.seats[0]!, stage: match.stages[index - 1]});
    const value = freezeConfig(makeCupConfig(cup, match, overtime));
    const before = structuredClone(value);
    const live = new ArenaEngine(structuredClone(value));
    let expected: ReturnType<typeof judgeCupGame> = null;
    let frames = 0;
    while (expected === null && frames++ < 100000) {
      live.step();
      expected = judgeCupGame(live, overtime);
    }
    assert.notEqual(expected, null, 'live match must finish');
    let simulated: ArenaEngine | undefined;
    const probe = t.mock.method(ArenaEngine.prototype, 'step', function(this: ArenaEngine, ...args: Parameters<ArenaEngine['step']>) {
      simulated = this;
      return originalStep.apply(this, args);
    });
    let yielded = false;
    const pending = simulateCupGame(value, overtime, new AbortController().signal);
    setTimeout(() => {yielded = true;}, 0);
    assert.equal(await pending, expected);
    probe.mock.restore();
    assert.equal(yielded, true, 'simulation yields to event-loop tasks');
    assert.ok(simulated);
    assert.equal(simulated.stateHash(), live.stateHash());
    assert.deepEqual(value, before);
  }
});

test('simulation yields by elapsed CPU budget before a fixed large batch',async t=>{
 let now=0,steps=0;const controller=new AbortController();
 t.mock.method(performance,'now',()=>now);
 t.mock.method(ArenaEngine.prototype,'step',()=>{now+=2.1;steps++;if(steps===1)setTimeout(()=>controller.abort(),0);});
 await assert.rejects(simulateCupGame(config(),0,controller.signal),{name:'AbortError'});
 assert.equal(steps,3);
});

test('pre-cancelled simulation preserves the abort reason and all caller state', async () => {
  const value = freezeConfig(config());
  const before = structuredClone(value);
  const controller = new AbortController();
  const reason = new Error('cancel before start');
  controller.abort(reason);
  await assert.rejects(simulateCupGame(value, 0, controller.signal), error => error === reason);
  assert.deepEqual(value, before);
});

test('mid-simulation cancellation stops at a small chunk without writing cup or config', async t => {
  const {cup, match} = fixture();
  const value = freezeConfig(makeCupConfig(cup, match, 0));
  const beforeCup = structuredClone(cup), beforeConfig = structuredClone(value);
  const controller = new AbortController();
  const originalStep = ArenaEngine.prototype.step;
  let steps = 0;
  t.mock.method(ArenaEngine.prototype, 'step', function(this: ArenaEngine, ...args: Parameters<ArenaEngine['step']>) {
    steps++;
    if (steps === 1) setTimeout(() => controller.abort(), 0);
    return originalStep.apply(this, args);
  });
  await assert.rejects(simulateCupGame(value, 0, controller.signal), {name: 'AbortError'});
  assert.ok(steps > 0 && steps <= 1200);
  const stoppedAt = steps;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(steps, stoppedAt);
  assert.deepEqual(cup, beforeCup);
  assert.deepEqual(value, beforeConfig);
});

test('simulation prohibits every human slot, including omitted AI flags, before any frame', async t => {
  let steps = 0;
  t.mock.method(ArenaEngine.prototype, 'step', () => {steps++;});
  for (const ai of [[false, true], [true, false], [false, false], [true], undefined]) {
    const value = freezeConfig({...config(), ai});
    await assert.rejects(simulateCupGame(value, 0, new AbortController().signal), /Only CPU/);
  }
  assert.equal(steps, 0);
});

test('invalid overtime, empty seats and missing final stages fail without mutating the cup', () => {
  const {cup, match} = fixture();
  const before = structuredClone(cup);
  for (const overtime of [-1, 0.5, NaN, Infinity]) assert.throws(() => makeCupConfig(cup, match, overtime), /Invalid overtime/);
  assert.throws(() => makeCupConfig(cup, {...match, seats: [null, match.seats[1]]}, 0), /two known entrants/);
  assert.throws(() => makeCupConfig(cup, {...match, stages: []}, 0), /Missing stage/);
  assert.deepEqual(cup, before);
});
