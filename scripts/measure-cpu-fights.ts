import {ArenaEngine} from '../src/game/engine';
import {formsFor} from '../src/game/forms';
import {CHARACTER, type Action, type CombatEvent, type ControlInput, type Fighter, type MatchConfig, type StageId} from '../src/game/model';

// Run with TSX_DISABLE_CACHE=1 node --import tsx scripts/measure-cpu-fights.ts [--verify].
// All observation is instance-local; no AI decisions, RNG, inputs or world state are changed.
const STAGES: StageId[] = ['rooftop', 'mogadishu', 'b52', 'space'];
const LEVELS = [1, 7, 13, 20]; // All four selectable difficulty tiers, including before the AI change.
const SEEDS = [0x13579bdf, 0x2468ace1];
const CHARACTERS = Object.keys(CHARACTER) as (keyof typeof CHARACTER)[];
const ATTACKS: Action[] = ['punch', 'runPunch', 'airPunch', 'uppercut', 'special', 'upSpecial', 'downSpecial', 'superSpecial', 'backThrow', 'getup'];
const LIMIT_MS = 60000, WINDOW_MS = 1500, GRACE_MS = 250, MOVE_PX = 6;
const EPS = 1e-6;
type Mode = '1v1' | '2v2';
type Counts = Record<string, number>;
interface Totals {
  attackStarts: Counts; repeatExtras: Counts; hits: number; damage: number;
  aliveMs: number; closeGroundMs:number; closeStridingMs:number; eligibleGroundMs: number; stationaryNoHitMs: number;
}
interface Player extends Totals {
  id: number; character: string; form: string; maxAttackStreak: number;
}
interface HitObservation {
  attacker: Fighter; victim: Fighter; meta?: {source?: string}; tag?: string;
}
interface Hooks {
  start(f: Fighter, action: Action): void;
  hit(hit: HitObservation): void;
  emit(event: CombatEvent): void;
  think(f: Fighter, opponent: Fighter): ControlInput;
}
interface Window {
  opponent: number; platform: string; elapsed: number; credited: number;
  minX: number; maxX: number; minY: number; maxY: number;
  otherMinX: number; otherMaxX: number; otherMinY: number; otherMaxY: number;
}
const counts = (): Counts => Object.fromEntries(ATTACKS.map(action => [action, 0]));
const totals = (): Totals => ({attackStarts: counts(), repeatExtras: counts(), hits: 0, damage: 0, aliveMs: 0, closeGroundMs:0, closeStridingMs:0, eligibleGroundMs: 0, stationaryNoHitMs: 0});
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const ratio = (n: number, d: number) => d > 0 ? round(n / d) : null;
const sum = (c: Counts) => Object.values(c).reduce((a, b) => a + b, 0);
const opposite = (a: Fighter, b: Fighter) => a.id !== b.id && (a.team === undefined || b.team === undefined || a.team !== b.team);
function add(to: Totals, from: Totals) {
  for (const action of ATTACKS) {to.attackStarts[action] += from.attackStarts[action]; to.repeatExtras[action] += from.repeatExtras[action];}
  for (const key of ['hits', 'damage', 'aliveMs', 'closeGroundMs', 'closeStridingMs', 'eligibleGroundMs', 'stationaryNoHitMs'] as const) to[key] += from[key];
}
function summarize(t: Totals) {
  return {attackStarts: t.attackStarts, repeatExtras: t.repeatExtras,
    repeatExtraFraction: ratio(sum(t.repeatExtras), sum(t.attackStarts)), hits: t.hits, damage: t.damage,
    closeGroundSeconds:round(t.closeGroundMs/1000), closeStridingSeconds:round(t.closeStridingMs/1000), closeStridingFraction:ratio(t.closeStridingMs,t.closeGroundMs),
    aliveSeconds: round(t.aliveMs / 1000), hitsPerAlivePlayerMinute: ratio(t.hits * 60000, t.aliveMs),
    eligibleGroundSeconds: round(t.eligibleGroundMs / 1000), stationaryNoHitSeconds: round(t.stationaryNoHitMs / 1000),
    stationaryFractionOfAlive: ratio(t.stationaryNoHitMs, t.aliveMs),
    stationaryFractionOfEligibleGround: ratio(t.stationaryNoHitMs, t.eligibleGroundMs)};
}
function configFor(mode: Mode, stageIndex: number, levelIndex: number, seedIndex: number): MatchConfig {
  const size = mode === '1v1' ? 2 : 4;
  const characters = Array.from({length: size}, (_, slot) => CHARACTERS[(stageIndex * 2 + levelIndex + seedIndex * 3 + slot) % CHARACTERS.length]);
  const forms = characters.map((character, slot) => {
    const enabled = formsFor(character);
    return enabled[(stageIndex + levelIndex + seedIndex + slot) % enabled.length].id;
  });
  return {mode: 'versus', stage: STAGES[stageIndex], seed: SEEDS[seedIndex], characters, forms,
    ai: characters.map(() => true), aiLevels: characters.map(() => LEVELS[levelIndex]),
    teams: characters.map((_, slot) => slot < size / 2 ? 0 : 1), stocks: 3, rule: 'stock', itemFrequency: 0, starItems: false};
}
function simulate(config: MatchConfig) {
  const engine = new ArenaEngine(config);
  const hook = engine as unknown as Hooks;
  for (const name of ['start', 'hit', 'emit', 'think'] as const) {
    if (typeof hook[name] !== 'function') throw new Error('Missing observation method: ' + name);
  }
  const original = {start: hook.start, hit: hook.hit, emit: hook.emit, think: hook.think};
  const players: Player[] = engine.fighters.map(f => ({...totals(), id: f.id, character: f.character, form: f.form ?? 'classic', maxAttackStreak: 0}));
  const streak = players.map(() => ({action: 'none' as Action, length: 0}));
  const busyUntil = players.map(() => 0);
  const intent: (ControlInput | undefined)[] = players.map(() => undefined);
  const windows: (Window | undefined)[] = players.map(() => undefined);
  const activity = new Set<number>();
  let hitContext: {events: number} | undefined;
  const events = {rawHit: 0, effectiveAttackHit: 0, environmentalHit: 0, otherHit: 0, shield: 0};
  hook.start = function(f, action) {
    original.start.call(this, f, action);
    activity.add(f.id);
    if (!ATTACKS.includes(action)) return;
    const p = players[f.id], s = streak[f.id];
    p.attackStarts[action]++;
    s.length = s.action === action ? s.length + 1 : 1;
    s.action = action;
    p.maxAttackStreak = Math.max(p.maxAttackStreak, s.length);
    if (s.length >= 3) p.repeatExtras[action]++;
  };
  hook.think = function(f, opponent) {
    const input = original.think.call(this, f, opponent);
    intent[f.id] = {...input};
    return input;
  };
  hook.emit = function(event) {
    original.emit.call(this, event);
    if (event.kind === 'hit') {
      events.rawHit++;
      if (!hitContext) throw new Error('Hit event outside observed hit(): update measurement semantics');
      hitContext.events++;
    }
    if (event.kind === 'shield') {events.shield++; if (event.player !== undefined) activity.add(event.player);}
  };
  hook.hit = function(hit) {
    const parent = hitContext, context = {events: 0};
    const before = hit.victim.damage;
    hitContext = context;
    try {original.hit.call(this, hit);} finally {hitContext = parent;}
    if (!context.events) return;
    activity.add(hit.victim.id);
    if (hit.attacker.id >= 0) activity.add(hit.attacker.id);
    const damage = hit.victim.damage - before;
    if (hit.attacker.id < 0 || hit.meta?.source === 'hazard' || hit.tag === 'hazard') {
      events.environmentalHit += context.events;
    } else if (damage > 0 && opposite(hit.attacker, hit.victim) && players[hit.attacker.id]) {
      events.effectiveAttackHit += context.events;
      players[hit.attacker.id].hits += context.events;
      players[hit.attacker.id].damage += damage;
    } else events.otherHit += context.events;
  };
  function free(f: Fighter): boolean {
    return f.stocks > 0 && f.grounded && f.platformId !== null && (f.state === 'idle' || f.state === 'run') &&
      f.action === 'none' && f.stunMs <= 0 && f.hitstopMs <= 0 && f.spawnMs <= 0 && f.invulnerableMs <= 0 &&
      (f.electricMs ?? 0) <= 0 && (f.voidMs ?? 0) <= 0 && !f.formState?.root && !f.formState?.displacement &&
      !f.formState?.down && !f.formState?.ultimate;
  }
  function quietInput(id: number): boolean {
    const i = intent[id];
    return !!i && !i.jump && !i.jumpPressed && !i.punch && !i.punchPressed && !i.special && !i.specialPressed &&
      !i.shield && !i.down && !i.downModifier && !i.upModifier && !i.superPressed && !i.superDirection;
  }
  let steps = 0, activeMs = 0;
  while (engine.phase !== 'finished' && engine.timeMs + engine.stepMs <= LIMIT_MS + EPS) {
    if (++steps > 60000) throw new Error('Simulation did not advance within deterministic step budget');
    const beforeTime = engine.timeMs;
    const before = engine.fighters.map(f => {
      const platform = engine.platforms.find(p => p.id === f.platformId);
      return {free: free(f), stocks: f.stocks, platform: f.platformId, x: f.x - (platform?.x ?? 0), y: f.y - (platform?.y ?? 0)};
    });
    activity.clear(); intent.fill(undefined);
    engine.step();
    const elapsed = engine.timeMs - beforeTime;
    if (elapsed <= 0) continue; // Countdown and super cut-ins do not advance the effective fight clock.
    activeMs += elapsed;
    // Conservative: pending projectiles, traps, summons and super effects can justify deliberate waiting.
    const pending = engine.projectiles.length + engine.specialFields.length + engine.superAttacks.length +
      engine.explosions.length + engine.formEntities.length + engine.formCasts.length > 0;
    for (const f of engine.fighters) {
      if (before[f.id].stocks > 0) players[f.id].aliveMs += elapsed;
      if (f.stocks !== before[f.id].stocks) {streak[f.id] = {action: 'none', length: 0}; activity.add(f.id);}
      if (!before[f.id].free || !free(f) || !quietInput(f.id) || activity.has(f.id)) busyUntil[f.id] = engine.timeMs + GRACE_MS;
    }
    const eligible = engine.fighters.map(f => !pending && before[f.id].free && free(f) && quietInput(f.id) &&
      engine.timeMs + EPS >= busyUntil[f.id] && f.aiCooldownMs <= 0);
    for (const f of engine.fighters) {
      // Nearest living enemy, not a convenient farther idle enemy; both must share a support surface.
      const other = engine.fighters.filter(o => o.stocks > 0 && opposite(f, o))
        .sort((a, b) => Math.hypot(f.x - a.x, f.y - a.y) - Math.hypot(f.x - b.x, f.y - b.y) || a.id - b.id)[0];
      const prev=before[f.id], ctl=intent[f.id];
      if(other && prev.free && free(f) && f.platformId===prev.platform && Math.abs(f.x-other.x)<=180 && Math.abs(f.y-other.y)<=75){
        players[f.id].closeGroundMs+=elapsed;
        const surface=engine.platforms.find(p=>p.id===f.platformId)!;
        if(ctl && ctl.left!==ctl.right && Math.abs((f.x-surface.x)-prev.x)>.25) players[f.id].closeStridingMs+=elapsed;
      }
      if (!eligible[f.id] || !other || !eligible[other.id] || f.platformId !== other.platformId ||
          before[f.id].platform !== f.platformId || before[other.id].platform !== other.platformId || Math.abs(f.x - other.x) > 240) {
        windows[f.id] = undefined; continue;
      }
      players[f.id].eligibleGroundMs += elapsed;
      const platform = engine.platforms.find(p => p.id === f.platformId)!;
      const x = f.x - platform.x, y = f.y - platform.y, ox = other.x - platform.x, oy = other.y - platform.y;
      let w = windows[f.id];
      if (!w || w.opponent !== other.id || w.platform !== platform.id) {
        w = {opponent: other.id, platform: platform.id, elapsed: 0, credited: 0,
          minX: before[f.id].x, maxX: before[f.id].x, minY: before[f.id].y, maxY: before[f.id].y,
          otherMinX: before[other.id].x, otherMaxX: before[other.id].x, otherMinY: before[other.id].y, otherMaxY: before[other.id].y};
      }
      w.minX = Math.min(w.minX, x); w.maxX = Math.max(w.maxX, x); w.minY = Math.min(w.minY, y); w.maxY = Math.max(w.maxY, y);
      w.otherMinX = Math.min(w.otherMinX, ox); w.otherMaxX = Math.max(w.otherMaxX, ox);
      w.otherMinY = Math.min(w.otherMinY, oy); w.otherMaxY = Math.max(w.otherMaxY, oy);
      if (Math.hypot(w.maxX - w.minX, w.maxY - w.minY) > MOVE_PX ||
          Math.hypot(w.otherMaxX - w.otherMinX, w.otherMaxY - w.otherMinY) > MOVE_PX) {
        windows[f.id] = undefined; continue;
      }
      w.elapsed += elapsed;
      if (w.elapsed + EPS >= WINDOW_MS) {
        // Retroactively credit the qualifying segment once; never count overlapping windows twice.
        players[f.id].stationaryNoHitMs += w.elapsed - w.credited;
        w.credited = w.elapsed;
      }
      windows[f.id] = w;
    }
  }
  if (events.rawHit !== events.effectiveAttackHit + events.environmentalHit + events.otherHit) throw new Error('Hit accounting mismatch');
  for (const p of players) {
    if (p.stationaryNoHitMs > p.eligibleGroundMs + EPS || p.eligibleGroundMs > p.aliveMs + EPS) throw new Error('Time accounting mismatch');
  }
  return {config, activeMs, steps, events, players, finished: engine.phase === 'finished', stateHash: engine.stateHash()};
}
type Result = ReturnType<typeof simulate>;
function aggregate(results: Result[]) {
  const t = totals();
  for (const r of results) for (const p of r.players) add(t, p);
  const activeMs = results.reduce((n, r) => n + r.activeMs, 0);
  return {matches: results.length, finished: results.filter(r => r.finished).length,
    capped: results.filter(r => !r.finished).length, effectiveFightSeconds: round(activeMs / 1000),
    hitsPerFightMinute: ratio(t.hits * 60000, activeMs), ...summarize(t),
    eventAudit: Object.fromEntries(Object.keys(results[0].events).map(k => [k, results.reduce((n, r) => n + r.events[k as keyof Result['events']], 0)]))};
}
function group(results: Result[], key: (r: Result) => string) {
  return Object.fromEntries([...new Set(results.map(key))].map(k => [k, aggregate(results.filter(r => key(r) === k))]));
}
function formGroups(results: Result[]) {
  const groups: Record<string, Totals & {appearances: number}> = {};
  for (const r of results) for (const p of r.players) {
    const key = p.character + '/' + p.form;
    groups[key] ??= {...totals(), appearances: 0}; groups[key].appearances++; add(groups[key], p);
  }
  return Object.fromEntries(Object.entries(groups).map(([key, t]) => [key, {appearances: t.appearances, ...summarize(t)}]));
}
const args = process.argv.slice(2);
if (args.some(arg => arg !== '--verify')) throw new Error('Only optional argument: --verify');
const modes = ['1v1', '2v2'] as const;
const runs = modes.flatMap(mode => STAGES.flatMap((_, s) => LEVELS.flatMap((_, l) => SEEDS.map((_, r) => ({mode, result: simulate(configFor(mode, s, l, r))})))));
const verified: string[] = [];
if (args.includes('--verify')) {
  // Replay one full natural-spawn game per mode and compare against an entirely uninstrumented engine.
  for (const mode of modes) {
    const first = runs.find(r => r.mode === mode)!.result;
    if (JSON.stringify(simulate(first.config)) !== JSON.stringify(first)) throw new Error('Nondeterministic measurements: ' + mode);
    const clean = new ArenaEngine(first.config);
    for (let step = 0; step < first.steps; step++) clean.step();
    if (clean.stateHash() !== first.stateHash) throw new Error('Instrumentation changed gameplay: ' + mode);
    verified.push(mode);
  }
}
console.log(JSON.stringify({schema: 1, protocol: {
  matchesPerMode: 32, stages: STAGES, levels: LEVELS, seeds: SEEDS, stocks: 3, effectiveLimitMs: LIMIT_MS,
  spawn: 'Unmodified engine countdown, spawn points, protection and stock respawns; items disabled, native map hazards retained.',
  design: '4 maps x 4 selectable difficulty tiers x 2 fixed seeds per mode. Rotated characters and enabled forms; descriptive mixed-roster coverage, not a full form/matchup factorial. Teams [0,1] or [0,0,1,1].',
  clock: 'Sum of positive engine.timeMs deltas; excludes countdown and cinematic freeze, includes hitstop, stun and respawn during play. Early stock wins stop immediately.',
  starts: 'Observe original start(fighter, action), not final action/actionMs samples or requested input. Includes same-frame interruptions, same-action restarts and automatic backThrow/getup; each continuation that calls start is another start. No frame-boundary start omission.',
  repeats: 'Per fighter per life, consecutive attack-start sequence, ignoring movement/idle/dodge between attacks. Different attack or stock loss resets; N identical starts contribute max(0,N-2) extra starts. Includes the third; not an efficacy score.',
  hits: 'Count hit events emitted inside original hit() only when target damage increases and attacker is an opposing real fighter; exclude hazard tag/source/negative id, shield-only and zero-damage contacts. One aggregate volley event is one contact, not number of pellets. Devices are excluded. Raw/shield/environment/other event counters retained.',
  rates: 'hitsPerFightMinute uses summed effective match time; hitsPerAlivePlayerMinute uses summed living-fighter time (including spawn protection and incapacitation). Overall ratios use pooled numerators/denominators, not averages of rates.',
  stationary: {windowMs: WINDOW_MS, maximumPositionSpanPx: MOVE_PX, recoveryGraceMs: GRACE_MS, maximumEnemyDistancePx: 240,
    eligibility: 'Both fighter and nearest living enemy grounded idle/run with no action, stun, hitstop, spawn/protection, root, displacement or active form skill; same platform; quiet combat/defense inputs, expired AI decision cooldown; 250ms since busy/contact/start. Exclude any pending projectile, field, explosion, super, form entity/cast. Require pre/post-step readiness.',
    counting: 'Continuous eligible no-hit segments; both platform-relative position bounding-box diagonals <=6px for >=1.5s. Credit entire segment once at threshold and subsequent time once. Break on activity, eligibility, target/platform changes or movement; use per-fighter time, not pair-time.',
    limitation: 'Conservative stationary-without-hit proxy, not proven AI deadlock or wasted time. Exclusions intentionally omit many valid waiting/recovery scenarios and can undercount stalls. Unobservable tactical intent remains unknown; zero does not establish absence of stalls.'},
  observation: 'Uses existing start/hit/emit/think methods and pre-change fighter fields, never new AI memory fields. Missing hooks fail loudly. No file/network writes; disable tsx loader cache with TSX_DISABLE_CACHE=1 or use a read-only bwrap filesystem.'
}, verification: {repeatedAndUninstrumentedModes: verified}, overall: aggregate(runs.map(r => r.result)),
  modes: Object.fromEntries(modes.map(mode => {const results = runs.filter(r => r.mode === mode).map(r => r.result); return [mode, {
    ...aggregate(results), byStage: group(results, r => r.config.stage!), byDifficulty: group(results, r => String(r.config.aiLevels![0])), byForm: formGroups(results)}];})),
  matches: runs.map(({mode, result: r}) => ({mode, stage: r.config.stage, level: r.config.aiLevels![0], seed: r.config.seed,
    seconds: round(r.activeMs / 1000), finished: r.finished, stateHash: r.stateHash,
    players: r.players.map(p => ({id: p.id, character: p.character, form: p.form, maxAttackStreak: p.maxAttackStreak, ...summarize(p)}))}))}));
