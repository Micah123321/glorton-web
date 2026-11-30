import {ArenaEngine} from './game/engine';
import {attachCombatStats, readCombatStats} from './game/combat-stats';
import type {MatchConfig} from './game/model';
import type {ReplayRound} from './tournament-replay';
import {cupMembers, type Cup, type CupMatch} from './tournament';

const GAME_LIMIT_MS = 5 * 60 * 1000;
const CHUNK_BUDGET_MS = 6;
const MAX_CHUNK_STEPS = 1200;
export type CupSeat = 0 | 1 | 2 | 3;
export type CupResult = CupSeat | 'tie';

function checkOvertime(overtime: number): void {
  if (!Number.isSafeInteger(overtime) || overtime < 0) throw new RangeError('Invalid overtime');
}

export function makeCupConfig(cup: Cup, match: CupMatch, overtime: number, gameIndex = match.games.length): MatchConfig {
  checkOvertime(overtime);
  const membersPerSide = cup.format === 'duos' ? 2 : 1;
  if (match.seats.length !== (cup.format === 'ffa' ? 4 : 2)) throw new Error('Invalid cup seat count');
  const entrants = match.seats.flatMap(id => {
    const members = cupMembers(cup, id);
    if (members.length !== membersPerSide) throw new Error('Cup game requires two known entrants or complete teams');
    return members;
  });
  if (!Number.isInteger(gameIndex) || gameIndex < 0) throw new RangeError('Invalid cup game index');
  const stage = match.stages[gameIndex];
  if (!stage) throw new Error('Missing stage for cup game');
  let seed = 0x811c9dc5;
  const identity = JSON.stringify([cup.seed, match.id, gameIndex, overtime]);
  for (let i = 0; i < identity.length; i++) seed = Math.imul(seed ^ identity.charCodeAt(i), 0x01000193);
  return {
    mode: 'versus',
    characters: entrants.map(entrant => entrant.character),
    forms: entrants.map(entrant => entrant.form),
    ai: entrants.map(entrant => entrant.id !== cup.player),
    aiLevels: entrants.map(() => cup.level),
    skins: entrants.map((entrant, slot) => (cup.roster && entrant.skin) ?? (slot < membersPerSide ? 'red' : 'blue')),
    teams: entrants.map((_, slot) => cup.format === 'ffa' ? slot : slot < membersPerSide ? 0 : 1),
    stocks: overtime > 0 ? 1 : 3,
    seed: seed >>> 0,
    stage,
    rule: 'stock',
    timeLimitMs: GAME_LIMIT_MS,
    itemFrequency: 0,
    starItems: false,
  };
}

function isFfa(engine: ArenaEngine): boolean {
  return engine.fighters.length === 4 && engine.fighters.every((fighter, slot) => (fighter.team ?? engine.config.teams?.[slot]) === slot);
}
function placementCompare(engine: ArenaEngine, a: number, b: number): number {
  const first = engine.fighters[a], second = engine.fighters[b];
  if (first.stocks > 0 || second.stocks > 0) {
    return Math.max(0, second.stocks) - Math.max(0, first.stocks) || first.damage - second.damage;
  }
  return (second.eliminatedAtMs ?? -1) - (first.eliminatedAtMs ?? -1);
}
function ffaOrder(engine: ArenaEngine): CupSeat[] {
  return ([0, 1, 2, 3] as CupSeat[]).sort((a, b) => placementCompare(engine, a, b));
}
export function cupRunnerUp(engine: ArenaEngine): CupSeat | null {
  if (!isFfa(engine)) return null;
  const order = ffaOrder(engine);
  if (engine.fighters[order[0]].stocks <= 0 || placementCompare(engine, order[0], order[1]) === 0 || placementCompare(engine, order[1], order[2]) === 0) return null;
  return order[1];
}

export function judgeCupGame(engine: ArenaEngine, overtime: number, requireRunnerUp = false): CupResult | null {
  checkOvertime(overtime);
  const count = engine.fighters.length;
  if (count !== 2 && count !== 4) throw new Error('Cup game requires two or four fighters');
  if (engine.phase === 'countdown') return null;
  if (isFfa(engine)) {
    const alive = engine.fighters.filter(fighter => fighter.stocks > 0).length;
    if (alive === 0) return 'tie';
    if (alive > 1 && engine.timeMs < GAME_LIMIT_MS && engine.phase !== 'finished') return null;
    const order = ffaOrder(engine);
    if (placementCompare(engine, order[0], order[1]) === 0 || requireRunnerUp && placementCompare(engine, order[1], order[2]) === 0) return 'tie';
    return order[0];
  }
  const membersPerSide = count / 2;
  const timedOut = engine.timeMs >= GAME_LIMIT_MS;
  let stocksA = 0, stocksB = 0, damageA = 0, damageB = 0;
  // Fixed seat order keeps this per-frame check allocation-free. Eliminated damage never counts.
  for (let slot = 0; slot < count; slot++) {
    const fighter = engine.fighters[slot];
    const side = slot < membersPerSide ? 0 : 1;
    if (count === 4 && (fighter.team ?? engine.config.teams?.[slot]) !== side) {
      throw new Error('Cup duos require teams [0, 0, 1, 1]');
    }
    if (fighter.stocks <= 0) continue;
    if (side === 0) {
      stocksA += fighter.stocks;
      if (timedOut) damageA += fighter.damage;
    } else {
      stocksB += fighter.stocks;
      if (timedOut) damageB += fighter.damage;
    }
  }
  // Inspect both stocks together: the engine winner must never break a double KO tie.
  if (stocksA === 0 && stocksB === 0) return 'tie';
  if (stocksA === 0) return 1;
  if (stocksB === 0) return 0;
  if (!timedOut) return null;
  if (stocksA !== stocksB) return stocksA > stocksB ? 0 : 1;
  if (damageA !== damageB) return damageA < damageB ? 0 : 1;
  return 'tie';
}

function yieldToEventLoop(signal: AbortSignal): Promise<void> {
  const scheduler=(globalThis as unknown as {scheduler?:{postTask?:(task:()=>void,options:{signal:AbortSignal})=>Promise<void>}}).scheduler;
  if(scheduler?.postTask)return scheduler.postTask(()=>{}, {signal});
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      reject(signal.reason ?? new DOMException('Cup simulation aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, 0);
    signal.addEventListener('abort', abort, {once: true});
    if (signal.aborted) abort();
  });
}

export async function simulateCupGame(config: MatchConfig, overtime: number, signal: AbortSignal, onFinish?: (round:ReplayRound)=>void, onReplay?: (round:ReplayRound)=>void, requireRunnerUp = false, onRunnerUp?: (seat:CupSeat)=>void): Promise<CupResult> {
  signal.throwIfAborted();
  checkOvertime(overtime);
  if ((config.characters.length !== 2 && config.characters.length !== 4) || config.characters.some((_, slot) => config.ai?.[slot] !== true)) {
    throw new Error('Only CPU cup games can be simulated');
  }
  if (config.characters.length === 4 && !config.characters.every((_, slot) => config.teams?.[slot] === slot) && config.characters.some((_, slot) => config.teams?.[slot] !== (slot < 2 ? 0 : 1))) {
    throw new Error('Cup duos require teams [0, 0, 1, 1]');
  }
  // The engine retains some config arrays, so keep the caller's state fully detached.
  const engine = new ArenaEngine(structuredClone(config));
  attachCombatStats(engine);
  let frames = 0;
  for (;;) {
    await yieldToEventLoop(signal);
    const deadline=performance.now()+CHUNK_BUDGET_MS;
    for (let step = 0; step < MAX_CHUNK_STEPS; step++) {
      signal.throwIfAborted();
      engine.step();
      frames++;
      const result = judgeCupGame(engine, overtime, requireRunnerUp);
      signal.throwIfAborted();
      if (result !== null) {
        if (requireRunnerUp && result !== 'tie') onRunnerUp?.(cupRunnerUp(engine)!);
        (onReplay ?? onFinish)?.({hash:engine.stateHash(),frames,inputs:[],pauses:[],stats:readCombatStats(engine)});
        return result;
      }
      if(performance.now()>=deadline)break;
    }
  }
}
