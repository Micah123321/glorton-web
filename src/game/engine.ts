import { CHARACTER, STEP_MS, idleInput } from './model';
import type { Action, CharacterId, CombatEvent, ControlInput, Effect, Explosion, Fighter, Item, ItemKind, MatchConfig, Platform, Projectile, ProjectileVolley, Ranking, SpecialField } from './model';
import { getStage, platformsAt } from './stage';
import {planPlatformRoute,type NavigationRoute} from './ai-navigation';
import { COFFEE_SPECIAL, DOWN_SPECIALS, STRAWBERRY_BEAM, TRASH_SCATTER, PENCIL_FAN_MAX_HITS, ITEM_SPAWNS, PEACH_ROCKET_SOCKET, PROJECTILE_RULES, SPECIAL_SHOTS, UPPER_MOTION, UPPER_ATTACKS } from './combat-rules';

// Independent TS implementation. Coordinates are feet positions, velocities are per 25ms step.
// Verified rules: movement 4, gravity .5, jumps -9, shield -.2/+.1,
// combo damage and logarithmic knockback, 30fps action lengths, character specials.
// Port approximations: 28x40 body, authored melee windows below, symmetric muzzle,
// 600ms spawn lock and deterministic AI.
// Rockets detonate on terrain and spare their launcher, as requested for this port.
const HALF_WIDTH = 14;
const HEIGHT = 40;
const LEGACY_STEP_MS = 25;
const FRAME_MS = 1000 / 30;
const TIME_EPSILON = 1e-7;
const subtract = (value: number, amount: number) => value <= amount + TIME_EPSILON ? 0 : value - amount;
const LENGTHS: Record<Action, number> = {
  none: 0, punch: 7, runPunch: 13, airPunch: 11, uppercut: 8,
  special: 15, upSpecial: 10, downSpecial: 24, backThrow: 7, getup: 10, dodge: 13,
};
const WINDOWS: Partial<Record<Action, readonly [number, number]>> = {
  punch: [3, 5], runPunch: [4, 8], airPunch: [3, 7], uppercut: [3, 6],
  special: [9, 14], upSpecial: [3, 9], getup: [3, 7],
};
interface Hit { attacker: Fighter; victim: Fighter; damage: number; power: number; angle: number; force?: boolean; electricMs?: number; volley?: ProjectileVolley; melee?:boolean }
interface Memory { previous: ControlInput; downMs: number; shieldBroken: boolean; navigation?:NavigationRoute; navigationRetryMs?:number; buffered?:{punch:boolean;special:boolean;jump:boolean;upModifier:boolean;downModifier:boolean;expiresMs:number}; travelX?: number; travelY?: number; nextVy?: number }
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

export class ArenaEngine {
  public config: MatchConfig;
  public fighters: Fighter[];
  public platforms: Platform[];
  public projectiles: Projectile[] = [];
  public specialFields: SpecialField[] = [];
  public explosions: Explosion[] = [];
  public effects: Effect[] = [];
  public events: CombatEvent[] = [];
  public phase: 'countdown' | 'playing' | 'finished' = 'countdown';
  public timeMs = 0;
  public countdownMs = 3000;
  public winner: number | null = null;
  private pauseState = false;
  public get paused(){return this.pauseState;}
  public set paused(value:boolean){
    this.pauseState=value;
    if(value)for(const memory of this.memory??[])memory.buffered=undefined;
  }
  public items: Item[] = [];
  public remainingMs = 0;
  public enduranceLevel = 1;
  public enduranceKills = 0;
  public tutorialStep = 0;
  public winners: number[] = [];
  public winningTeam: number | null = null;
  private itemClockMs = 0;
  private serial = 0;
  private randomState: number;
  private memory: Memory[];
  private previousPositions = new Map<number, {x:number;y:number}>();
  private muzzleOrigins = new Map<number, {x:number;y:number}>();
  private pendingGrabs: {attacker:Fighter;victim:Fighter}[] = [];

  public readonly stepMs: number;
  private readonly dt: number;

  constructor(config: MatchConfig, stepMs = STEP_MS) {
    if (stepMs !== STEP_MS && stepMs !== LEGACY_STEP_MS) throw new RangeError('stepMs must be 1000/60, or 25 for legacy regression');
    if (config.characters.length < 2 || config.characters.length > 4) throw new RangeError('matches require 2 to 4 fighters');
    this.stepMs = stepMs;
    this.dt = stepMs / LEGACY_STEP_MS;
    this.config = { ...config, characters: [...config.characters], stocks: Math.max(1, Math.floor(config.stocks || 3)) };
    this.config.stage ??= 'rooftop';
    this.config.rule = config.mode === 'endurance' ? 'stock' : config.rule ?? 'stock';
    this.config.ai = config.characters.map((_, id) => config.mode === 'endurance' ? id > 0 : config.ai?.[id] ?? (config.mode === 'solo' && id > 0));
    this.config.aiLevels = config.characters.map((_, id) => config.mode === 'endurance' && id > 0 ? 1 : clamp(config.aiLevels?.[id] ?? 5, 1, 20));
    this.config.teams = config.mode === 'endurance' ? config.characters.map((_, id) => id === 0 ? 0 : 1) : config.teams ? [...config.teams] : undefined;
    this.config.skins = config.skins ? [...config.skins] : undefined;
    this.config.itemFrequency = clamp(config.itemFrequency ?? 0, 0, 5);
    if (this.config.rule === 'time' && config.mode !== 'tutorial') {
      this.config.timeLimitMs = config.timeLimitMs === 0 ? 0 : Math.max(this.stepMs, config.timeLimitMs ?? 120000);
      this.remainingMs = this.config.timeLimitMs;
    }
    this.randomState = config.seed >>> 0;
    this.platforms = platformsAt(0, this.config.stage);
    this.fighters = this.config.characters.map((character, id) => ({
      id, character, ...this.spawnPoint(id), vx: 0, vy: 0, facing: id === 0 ? 1 : -1,
      grounded: false, jumpCount: 0, state: 'spawn', action: 'none', actionMs: 0, actionFrame: 0,
      damage: 0, combo: 2, stocks: config.mode === 'endurance' && id > 0 ? 1 : this.config.stocks, shield: 100, invulnerableMs: 3000,
      stunMs: 0, hitstopMs: 0, spawnMs: 600, downSpecialCooldownMs: 0, upSpecialReady: true, lastAttacker: null,
      kills: 0, deaths: 0, actionHit: [], fired: false, aiCooldownMs: 0,
      platformId: null, dropMs: 0, targetId: null, skin: config.skins?.[id], team: this.config.teams?.[id],
      score: 0, heldItem: null, starMs: 0, electricMs: 0, aiTargetId: null,
    }));
    this.memory = this.fighters.map(() => ({ previous: idleInput(), downMs: 0, shieldBroken: false }));
  }

  public step(inputs: ControlInput[] = []): void {
    if (this.paused) return;
    this.effects.forEach(effect => { effect.ageMs = this.advanceTime(effect.ageMs); });
    this.effects = this.effects.filter(effect => effect.ageMs + TIME_EPSILON < effect.lifeMs);
    if (this.phase === 'finished') return;
    if (this.phase === 'countdown') {
      this.countdownMs = subtract(this.countdownMs, this.stepMs);
      if (this.countdownMs === 0) this.phase = 'playing';
      return;
    }
    this.timeMs = this.advanceTime(this.timeMs);
    this.explosions.forEach(explosion => { explosion.ageMs = this.advanceTime(explosion.ageMs); });
    this.explosions = this.explosions.filter(explosion => explosion.ageMs + TIME_EPSILON < explosion.lifeMs);
    this.previousPositions = new Map(this.fighters.map(f=>[f.id,{x:f.x,y:f.y}]));
    this.pendingGrabs = [];
    this.updatePlatforms();
    this.reconcileTargets();
    const controls = this.fighters.map(fighter => {
      if (!this.config.ai?.[fighter.id]) return inputs[fighter.id] ?? idleInput();
      const opponent = this.selectTarget(fighter);
      return opponent ? this.think(fighter, opponent) : idleInput();
    });
    const active = new Set<number>();
    for (const fighter of this.fighters) {
      if (fighter.stocks <= 0) continue;
      const mem = this.memory[fighter.id];
      mem.travelX = mem.travelY = mem.nextVy = undefined;
      controls[fighter.id]=this.bufferedControl(fighter,controls[fighter.id]);
      fighter.invulnerableMs = subtract(fighter.invulnerableMs, this.stepMs);
      fighter.dropMs = subtract(fighter.dropMs, this.stepMs);
      fighter.downSpecialCooldownMs = subtract(fighter.downSpecialCooldownMs, this.stepMs);
      fighter.starMs = subtract(fighter.starMs ?? 0, this.stepMs);
      fighter.electricMs = subtract(fighter.electricMs ?? 0, this.stepMs);
      if (fighter.hitstopMs > 0) {
        fighter.hitstopMs = subtract(fighter.hitstopMs, this.stepMs);
        // Flash movie clips keep playing while Paralized freezes physical movement.
        this.advanceAction(fighter, true);
        if(fighter.action!=='none')active.add(fighter.id);
        mem.previous = { ...controls[fighter.id] };
        continue;
      }
      fighter.stunMs = subtract(fighter.stunMs, this.stepMs);
      if (fighter.spawnMs > 0) {
        fighter.spawnMs = subtract(fighter.spawnMs, this.stepMs);
        if (fighter.spawnMs === 0) fighter.state = 'air';
      } else if (fighter.state !== 'grabbed') {
        this.control(fighter, controls[fighter.id]);
      }
      mem.previous = { ...controls[fighter.id] };
      if (fighter.state === 'shield' || fighter.state === 'dodge') {
        fighter.shield = subtract(fighter.shield, 0.2 * this.dt);
        if (fighter.shield === 0) this.breakShield(fighter);
      } else fighter.shield = Math.min(100, fighter.shield + 0.1 * this.dt);
      if (!controls[fighter.id].shield && fighter.shield + TIME_EPSILON >= 10) mem.shieldBroken = false;
      if (fighter.state === 'grabbed') continue;
      active.add(fighter.id);
      this.advanceAction(fighter);
      this.move(fighter);
      this.stageHazards(fighter);
    }
    const hits: Hit[] = [];
    // Gather before applying so overlapping active windows can trade fairly.
    for (const fighter of this.fighters) if (active.has(fighter.id)) this.attack(fighter, hits);
    this.updateSpecialFields(hits);
    this.updateProjectiles(hits);
    this.updateItems(hits);
    this.updateExplosions(hits);
    for (const hit of hits) this.hit(hit);
    // Resolve grabs after ordinary simultaneous hits; a hit can interrupt either participant.
    const grabbed = new Set<number>();
    for (const {attacker,victim} of this.pendingGrabs) {
      if (!this.isOpponent(attacker,victim)||attacker.stocks<=0||victim.stocks<=0||grabbed.has(attacker.id)||grabbed.has(victim.id)||attacker.stunMs>0||victim.stunMs>0||!(['punch','runPunch'] as Action[]).includes(attacker.action)||victim.state==='thrown'||victim.state==='grabbed') continue;
      this.start(attacker,'backThrow');attacker.targetId=victim.id;this.releaseGrab(victim);
      victim.action='none';victim.actionMs=victim.actionFrame=0;victim.state='grabbed';victim.vx=victim.vy=0;victim.grounded=false;victim.platformId=null;
      grabbed.add(attacker.id);grabbed.add(victim.id);
    }
    for (const fighter of this.fighters) {
      if (fighter.stocks > 0 && fighter.action !== 'none' && fighter.actionMs + TIME_EPSILON >= this.actionDuration(fighter)) this.finishAction(fighter);
    }
    this.resolveStocks();
    if (this.phase === 'playing' && this.config.rule === 'time' && this.config.mode !== 'tutorial' && this.config.timeLimitMs !== 0) {
      this.remainingMs = subtract(this.remainingMs, this.stepMs);
      if (this.remainingMs === 0) this.finishTimedMatch();
    }
  }

  private advanceTime(value: number): number {
    const next = value + this.stepMs;
    const integer = Math.round(next);
    return Math.abs(next - integer) < TIME_EPSILON ? integer : next;
  }

  private emit(event: CombatEvent): void {
    this.events.push(event);
    if (this.events.length > 128) this.events.splice(0, this.events.length - 128);
  }

  private effect(kind: Effect['kind'], x: number, y: number, lifeMs = 300, size = 24, facing = 1): void {
    this.effects.push({ id: ++this.serial, kind, x, y, ageMs: 0, lifeMs, color: kind === 'beam' ? 0x9fe8ff : 0xffdd8a, size, facing });
    if (this.effects.length > 128) this.effects.splice(0, this.effects.length - 128);
  }

  private updatePlatforms(): void {
    const old = this.platforms;
    this.platforms = platformsAt(this.timeMs, this.config.stage);
    for (const platform of this.platforms) {
      const previous = old.find(p => p.id === platform.id);
      if (!previous) continue;
      platform.dx = platform.x - previous.x;
      platform.dy = platform.y - previous.y;
      for (const fighter of this.fighters) {
        if (!fighter.grounded || fighter.platformId !== platform.id) continue;
        // The source timeline wraps offstage. A teleport is not a carry velocity.
        if (Math.abs(platform.dx) > 50 || Math.abs(platform.dy) > 50) {
          fighter.grounded = false;
          fighter.platformId = null;
          continue;
        }
        fighter.x += platform.dx;
        fighter.y += platform.dy;
      }
    }
  }

  private bufferedControl(fighter:Fighter,input:ControlInput):ControlInput {
    const mem=this.memory[fighter.id];
    if(this.config.ai?.[fighter.id]||['spawn','grabbed','down','eliminated'].includes(fighter.state)){mem.buffered=undefined;return input;}
    if(mem.buffered&&this.timeMs>mem.buffered.expiresMs+TIME_EPSILON)mem.buffered=undefined;
    const punch=!!input.punch&&(!!input.punchPressed||!mem.previous.punch),special=!!input.special&&(!!input.specialPressed||!mem.previous.special);
    const jump=!!input.jump&&!input.upModifier&&(!!input.jumpPressed||!mem.previous.jump);
    const busy=fighter.hitstopMs>0||fighter.action!=='none'||fighter.stunMs>this.stepMs;
    if(punch||special||jump){
      mem.buffered=busy?{punch,special,jump,upModifier:input.upModifier,downModifier:Boolean(input.downModifier||input.down),expiresMs:this.timeMs+100}:undefined;
      return input;
    }
    if(!busy&&mem.buffered){
      const pending=mem.buffered;mem.buffered=undefined;
      // Replayed taps need a fresh edge even when the physical key is still held.
      mem.previous={...mem.previous,punch:false,special:false};
      return {...input,punch:pending.punch,special:pending.special,jump:pending.jump||input.jump,punchPressed:pending.punch,specialPressed:pending.special,jumpPressed:pending.jump,upModifier:pending.upModifier,downModifier:pending.downModifier,down:pending.downModifier};
    }
    return input;
  }

  private control(fighter: Fighter, input: ControlInput): void {
    const mem = this.memory[fighter.id];
    const pressed = (key: keyof ControlInput) => input[key] && (!mem.previous[key] || (key==='punch'&&input.punchPressed) || (key==='special'&&input.specialPressed));
    if (fighter.state === 'down') {
      // Fighter.Attack and DoFighter check TimeKo before its tick increment.
      if ((pressed('punch') || pressed('special')) && mem.downMs > fighter.damage * 10 + TIME_EPSILON) {
        fighter.stunMs = 0;
        this.start(fighter, 'getup');
      } else if (mem.downMs > fighter.damage + TIME_EPSILON) {
        fighter.stunMs = 0;
        fighter.state = 'idle';
      }
      mem.downMs = this.advanceTime(mem.downMs);
      return;
    }
    if (fighter.stunMs > 0) return;
    if (fighter.action !== 'none') {
      // Ordinary air attacks keep directional control; recovery and committed skills keep their trajectory.
      if (!fighter.grounded && (fighter.action==='airPunch'||fighter.action==='special')) {
        const direction=Number(input.right)-Number(input.left);
        if(direction){fighter.facing=direction>0?1:-1;fighter.vx=direction*8*CHARACTER[fighter.character].speed;}
        if(input.down&&!input.downModifier)fighter.vy=8;
      }
      return;
    }
    if (fighter.state === 'hurt' || fighter.state === 'thrown') fighter.state = fighter.grounded ? 'idle' : 'air';
    const direction = Number(input.right) - Number(input.left);
    if (input.shield && !mem.shieldBroken && fighter.shield > 0 && fighter.grounded) {
      if (direction && (pressed('left') || pressed('right') || pressed('shield'))) {
        fighter.facing = direction > 0 ? 1 : -1;
        this.start(fighter, 'dodge');
        fighter.vx = direction * 4;
      } else {
        if (fighter.state !== 'shield') this.emit({ kind: 'shield', player: fighter.id });
        fighter.state = 'shield';
        fighter.vx = 0;
      }
      return;
    }
    if (fighter.state === 'shield') fighter.state = 'idle';
    if (direction) {
      fighter.facing = direction > 0 ? 1 : -1;
      fighter.vx = direction * 8 * CHARACTER[fighter.character].speed;
    } else if (fighter.grounded) fighter.vx = 0;
    else {
      const decay = Math.pow(0.7, this.dt);
      const previousVx = fighter.vx;
      fighter.vx *= decay;
      if (Math.abs(fighter.vx) < 0.5) fighter.vx = 0;
      // Integrate the original geometric decay, including distance, in 25ms units.
      mem.travelX = fighter.vx === 0 ? 0 : previousVx * 0.7 * (1 - decay) / 0.3;
    }
    // Resolve the directional attack before crouch/drop-through or fast-fall.
    if (pressed('special') && (input.downModifier || input.down) && !input.upModifier) {
      if (fighter.downSpecialCooldownMs <= 0) {
        fighter.downSpecialCooldownMs = DOWN_SPECIALS[fighter.character].cooldownMs;
        this.start(fighter, 'downSpecial');
        this.memory[fighter.id].travelX = undefined;
        this.effects.push({id:++this.serial,kind:'downCast',character:fighter.character,x:fighter.x,y:fighter.y-20,ageMs:0,lifeMs:DOWN_SPECIALS[fighter.character].windupMs+180,color:DOWN_SPECIALS[fighter.character].color,size:32,facing:fighter.facing});
      }
      return;
    }
    if (input.down) {
      if (fighter.grounded) {
        fighter.vx = 0;
        const platform = this.platforms.find(p => p.id === fighter.platformId);
        if (platform?.oneWay) {
          fighter.dropMs = 250;
          fighter.grounded = false;
          fighter.platformId = null;
          fighter.y += 2;
          fighter.vy = 5;
          fighter.jumpCount = Math.max(1, fighter.jumpCount);
        }
      } else fighter.vy = 8;
    }
    if (pressed('special')) {
      if (input.upModifier) {
        if (fighter.upSpecialReady) {
          fighter.upSpecialReady = false;
          this.start(fighter, 'upSpecial');
          fighter.grounded = false;
          fighter.platformId = null;
          fighter.jumpCount = Math.max(1, fighter.jumpCount);
        }
      } else this.start(fighter, 'special');
      return;
    }
    if (pressed('punch')) {
      if(input.upModifier){if(fighter.grounded&&Math.abs(fighter.vx)===0)this.start(fighter,'uppercut');}
      else this.start(fighter,!fighter.grounded?'airPunch':Math.abs(fighter.vx)>0?'runPunch':'punch');
      return;
    }
    if (input.jump && !input.upModifier && (fighter.grounded || (fighter.jumpCount === 1 && fighter.vy + TIME_EPSILON >= -3))) {
      fighter.jumpCount = fighter.grounded ? 1 : 2;
      fighter.grounded = false;
      fighter.platformId = null;
      fighter.vy = -9;
      this.emit({ kind: 'jump', player: fighter.id, x: fighter.x, y: fighter.y });
      this.effect('jump', fighter.x, fighter.y, 250);
    }
    fighter.state = fighter.grounded ? input.down ? 'crouch' : direction ? 'run' : 'idle' : 'air';
  }

  private start(fighter: Fighter, action: Action): void {
    fighter.action = action;
    fighter.state = action === 'dodge' ? 'dodge' : 'attack';
    fighter.actionMs = 0;
    fighter.actionFrame = 1;
    fighter.actionHit = [];
    fighter.fired = false;
    fighter.targetId = null;
    if (fighter.grounded && action !== 'dodge' && action !== 'runPunch') fighter.vx = 0;
    if (action === 'airPunch' && fighter.vy > -5) fighter.vy -= 5;
    if (['punch', 'runPunch', 'airPunch', 'uppercut'].includes(action)) this.throwHeldItem(fighter, action);
    if (['punch', 'runPunch', 'airPunch', 'uppercut', 'getup', 'backThrow'].includes(action)) this.emit({ kind: 'punch', player: fighter.id });
  }

  private length(fighter: Fighter): number {
    if (fighter.action === 'downSpecial') return DOWN_SPECIALS[fighter.character].frames;
    if (fighter.action === 'special') return CHARACTER[fighter.character].specialFrames;
    if (fighter.action === 'upSpecial') return fighter.character==='strawberry'?UPPER_ATTACKS.strawberry.frames:CHARACTER[fighter.character].upFrames;
    return LENGTHS[fighter.action];
  }

  private actionDuration(fighter:Fighter):number {
    // Original Animate releases control on entering the last authored frame.
    return (this.length(fighter)-(fighter.action==='downSpecial'?0:1))*FRAME_MS;
  }

  private advanceAction(fighter: Fighter, clockOnly=false): void {
    if (fighter.action === 'none') return;
    fighter.actionMs = this.advanceTime(fighter.actionMs);
    fighter.actionFrame = Math.min(this.length(fighter), Math.floor((fighter.actionMs + TIME_EPSILON) / FRAME_MS) + 1);
    if(clockOnly)return;
    if (fighter.action === 'downSpecial' && fighter.character === 'coffee') {
      const rule = DOWN_SPECIALS.coffee;
      const elapsed = fighter.actionMs - rule.windupMs;
      fighter.vx = elapsed >= 0 && elapsed < rule.durationMs ? fighter.facing * 12 : 0;
      this.memory[fighter.id].travelX = undefined;
      if (fighter.vx !== 0) this.effects.push({id:++this.serial,kind:'coffeeDash',x:fighter.x,y:fighter.y-20,ageMs:0,lifeMs:220,color:rule.color,size:35,facing:fighter.facing});
    }
    if (fighter.action === 'upSpecial') {
      const mem = this.memory[fighter.id];
      const motion = UPPER_MOTION[fighter.character];
      if (fighter.actionFrame <= motion.dampingUntil) {
        const decay = Math.pow(motion.damping, this.dt);
        const fixed = 0.5 / (1 - motion.damping);
        mem.travelY = motion.damping * fixed * this.dt + motion.damping * (fighter.vy - fixed) * (1 - decay) / (1 - motion.damping);
        mem.nextVy = fixed + (fighter.vy - fixed) * decay;
        fighter.vy *= decay;
      } else if (motion.liftUntil === undefined || fighter.actionFrame <= motion.liftUntil) {
        fighter.vy = motion.speed;
        mem.travelY = fighter.vy * this.dt;
      }
      fighter.grounded = false;
      fighter.platformId = null;
    }
  }

  private finishAction(fighter: Fighter): void {
    this.releaseGrab(fighter);
    if (!fighter.grounded && fighter.action !== 'dodge' && fighter.action !== 'downSpecial') fighter.jumpCount = 3;
    fighter.action = 'none';
    fighter.actionMs = 0;
    fighter.actionFrame = 0;
    fighter.actionHit = [];
    fighter.fired = false;
    fighter.state = fighter.grounded ? 'idle' : 'air';
  }

  private releaseGrab(fighter: Fighter): void {
    if (fighter.targetId === null) return;
    const target = this.fighters[fighter.targetId];
    if (target?.state === 'grabbed') {
      target.state = 'air';
      target.stunMs = 0;
    }
    fighter.targetId = null;
  }

  private move(fighter: Fighter): void {
    const oldX = fighter.x;
    const oldY = fighter.y;
    const mem = this.memory[fighter.id];
    let nextVy = mem.nextVy;
    const pull = this.vortexPull(fighter);
    let x = oldX + (mem.travelX ?? fighter.vx * this.dt) + pull * this.dt;
    const accelerating = this.dt !== 1 && !fighter.grounded && fighter.vy < 6;
    const gravityTime = accelerating ? Math.min(this.dt, (6 - fighter.vy) / 0.5) : 0;
    // Fractional explicit-Euler steps preserve the 25ms jump arc, not just velocity.
    const travelY = accelerating
      ? fighter.vy * gravityTime + 0.25 * gravityTime * (gravityTime - 1) + 6 * (this.dt - gravityTime)
      : fighter.vy * this.dt;
    let y = oldY + (mem.travelY ?? travelY);
    // Swept, axis-separated solid collision prevents tunnelling at high knockback.
    for (const p of this.platforms) {
      if (p.oneWay || oldY <= p.y + 0.01 || oldY - HEIGHT >= p.y + p.height) continue;
      if (x > oldX && oldX + HALF_WIDTH <= p.x + 0.01 && x + HALF_WIDTH > p.x) {
        x = Math.min(x, p.x - HALF_WIDTH);
        fighter.vx = fighter.state === 'thrown' ? -fighter.vx : 0;
      } else if (x < oldX && oldX - HALF_WIDTH >= p.x + p.width - 0.01 && x - HALF_WIDTH < p.x + p.width) {
        x = Math.max(x, p.x + p.width + HALF_WIDTH);
        fighter.vx = fighter.state === 'thrown' ? -fighter.vx : 0;
      }
    }
    let floor: Platform | undefined;
    for (const p of this.platforms) {
      if (x + HALF_WIDTH <= p.x || x - HALF_WIDTH >= p.x + p.width) continue;
      if (p.oneWay && fighter.dropMs > 0) continue;
      if (fighter.vy >= 0 && oldY <= p.y + 0.15 && y >= p.y && (!floor || p.y < floor.y)) floor = p;
      if (!p.oneWay && fighter.vy < 0 && oldY - HEIGHT >= p.y + p.height - 0.01 && y - HEIGHT < p.y + p.height) {
        y = Math.max(y, p.y + p.height + HEIGHT);
        fighter.vy = 0;
        nextVy = undefined;
      }
    }
    fighter.x = x;
    fighter.y = floor ? floor.y : y;
    if (floor) {
      if (fighter.state === 'thrown') {
        fighter.state = 'down';
        fighter.vx = 0;
        fighter.action = 'none';
        fighter.actionMs = fighter.actionFrame = 0;
        this.memory[fighter.id].downMs = 0;
        this.effect('hit', x, fighter.y, 200);
      }
      fighter.grounded = true;
      fighter.platformId = floor.id;
      fighter.vy = 0;
      fighter.jumpCount = 0;
      if (fighter.action !== 'upSpecial') fighter.upSpecialReady = true;
      fighter.combo = 2;
      fighter.lastAttacker = null;
    } else {
      if (fighter.grounded && fighter.jumpCount === 0) fighter.jumpCount = 1;
      fighter.grounded = false;
      fighter.platformId = null;
      if (nextVy !== undefined) fighter.vy = nextVy;
      else if (fighter.vy !== 8) fighter.vy = Math.min(6, fighter.vy + 0.5 * this.dt);
    }
  }

  private stageHazards(fighter:Fighter):void {
    for(const hazard of getStage(this.config.stage).hazards){
      if(fighter.x+HALF_WIDTH<=hazard.x||fighter.x-HALF_WIDTH>=hazard.x+hazard.width||fighter.y<=hazard.y||fighter.y-HEIGHT>=hazard.y+hazard.height)continue;
      if(hazard.kind==='wind'){
        // World.CollisionDetect's Killer region carries a falling fighter to the right.
        fighter.x+=30*this.dt;fighter.vy=0;
      }else{
        this.explode(fighter,fighter.x,fighter.y,4);
        this.explosions[this.explosions.length-1].environmental=true;
      }
    }
  }

  private attack(attacker: Fighter, hits: Hit[]): void {
    if (attacker.action === 'none' || attacker.stocks <= 0) return;
    const frame = attacker.actionFrame;
    if (attacker.action === 'downSpecial') { this.downSpecialAttack(attacker, hits); return; }
    if (attacker.action === 'backThrow') {
      if (attacker.targetId === null) return;
      const victim = this.fighters[attacker.targetId ?? -1];
      if (!victim || victim.stocks <= 0 || victim.state !== 'grabbed' || !this.isOpponent(attacker,victim)) { this.finishAction(attacker); return; }
      if (frame >= 7 && !attacker.fired) {
        attacker.fired = true;
        victim.state = 'air';
        hits.push({ attacker, victim, damage: 15, power: 5, angle: 30 * attacker.facing, melee:true });
        attacker.targetId = null;
      } else if (!attacker.fired) {
        const angle = frame / 7 * Math.PI * 0.8 - Math.PI;
        victim.x = attacker.x + Math.cos(angle) * 25 * attacker.facing;
        victim.y = attacker.y + Math.sin(angle) * 25;
        victim.vx = victim.vy = 0;
        victim.grounded = false;
        victim.platformId = null;
      }
      return;
    }
    const special = attacker.action === 'special', upper = attacker.action === 'upSpecial';
    if (special) {
      const shot = SPECIAL_SHOTS[attacker.character];
      if (shot && frame >= shot.frame && !attacker.fired) {
        attacker.fired = true;
        this.shoot(attacker, shot.kind);
      }
      if (attacker.character !== 'strawberry' && attacker.character !== 'default') return;
    }
    if (upper && attacker.character === 'peach') {
      if (frame > 14 && !attacker.fired) { attacker.fired = true; attacker.vy = -5; this.shoot(attacker, 'rocket'); }
      return;
    }
    if (upper && attacker.character === 'trash') {
      if (frame > 10 && !attacker.fired) {
        attacker.fired = true;
        const volley:ProjectileVolley={maxHits:TRASH_SCATTER.maxHits,targets:[]};
        for (let i = 0; i < 20; i++) this.shoot(attacker, 'garbage', Math.cos(i * Math.PI / 10) * 15, Math.sin(i * Math.PI / 10) * 15, true, volley);
        this.emit({kind:'explosion',player:attacker.id,x:attacker.x,y:attacker.y});
        this.effect('burst',attacker.x,attacker.y - 20,300,40);
      }
      return;
    }
    const upperRule=upper&&(attacker.character==='strawberry'||attacker.character==='default')?UPPER_ATTACKS[attacker.character]:undefined;
    const window = upperRule?[upperRule.firstFrame,upperRule.lastFrame]:special && attacker.character === 'default' ? [3, 9] : upper && attacker.character === 'aubergine' ? [8, 15] : WINDOWS[attacker.action];
    if (!window || frame < window[0] || frame > window[1]) return;
    if (attacker.action === 'special' && attacker.character === 'strawberry' && !attacker.fired) {
      attacker.fired = true;
      this.effect('beam', attacker.x + attacker.facing * 20, attacker.y - 24, 200, STRAWBERRY_BEAM.range - STRAWBERRY_BEAM.near, attacker.facing);
      this.emit({ kind: 'shoot', player: attacker.id });
    }
    if (attacker.action === 'punch' || attacker.action === 'uppercut') this.pickupItem(attacker);
    for (const victim of this.fighters) {
      if (!this.isOpponent(attacker, victim) || (victim.starMs ?? 0) > 0 || victim.id === attacker.id || victim.stocks <= 0 || attacker.actionHit.includes(victim.id) || victim.invulnerableMs > 0 || victim.state === 'spawn' || victim.state === 'grabbed' || victim.state === 'down' || victim.state === 'dodge') continue;
      const forward = (victim.x - attacker.x) * attacker.facing;
      const vertical = victim.y - attacker.y;
      let damage = 5, power = 3, angle = 45 * attacker.facing, electricMs = 0;
      if (attacker.action === 'special' && attacker.character === 'default') {
        if (forward < -10 || forward > 48 || Math.abs(vertical) > 35) continue;
        damage = 10; power = 2.5; electricMs = 100;
      } else if (attacker.action === 'special') {
        const rule=STRAWBERRY_BEAM;
        if (forward <= rule.near || forward > rule.range || Math.abs(vertical) > 30) continue;
        const t=(forward-rule.near)/(rule.range-rule.near);
        damage=Math.round(rule.nearDamage+(rule.farDamage-rule.nearDamage)*t);
        power=rule.nearPower+(rule.farPower-rule.nearPower)*t;
      } else if (attacker.action === 'uppercut' || attacker.action === 'airPunch') {
        if (forward < -18 || forward > 42 || vertical < -65 || vertical > 24) continue;
        damage = 10; power = 6; angle = (attacker.action === 'uppercut' ? 90 : 80) * attacker.facing;
      } else if (attacker.action === 'upSpecial') {
        if(upperRule){
          if(forward < -upperRule.back||forward > upperRule.forward||vertical < -upperRule.above||vertical > upperRule.below)continue;
        } else if (attacker.character === 'aubergine') {
          if (forward < -24 || forward > 45 || vertical > -30 || vertical < -110) continue;
          angle = 85 * attacker.facing;
        } else if (forward < -16 || forward > 45 || Math.abs(vertical) > 50 || (attacker.character === 'default' && vertical > 5)) continue;
        damage = upperRule?.damage??20; power = upperRule?.power??4;
        electricMs = upperRule?.electricMs??0;
      } else {
        if (Math.abs(vertical) > 32 || forward < -20 || forward > (attacker.action === 'runPunch' ? 52 : 42)) continue;
        if (forward < 0 && (attacker.action === 'punch' || attacker.action === 'runPunch') && victim.state !== 'shield') {
          this.pendingGrabs.push({attacker,victim});
          return;
        }
      }
      attacker.actionHit.push(victim.id);
      hits.push({ attacker, victim, damage, power, angle, electricMs, melee:!special||attacker.character==='default' });
    }
  }

  private fieldVisible(x:number, y:number, victim:Fighter):boolean {
    return !this.platforms.some(p=>!p.oneWay && this.segmentBox(x,y,victim.x-x,victim.y-20-y,p.x,p.y,p.x+p.width,p.y+p.height)!==null);
  }

  private vortexPull(fighter:Fighter):number {
    if (fighter.state==='shield'||fighter.state==='grabbed') return 0;
    let pull=0;
    for(const field of this.specialFields) {
      const owner=this.fighters[field.owner];
      if(field.kind!=='vortex'||field.ageMs>=750||!owner||!this.projectileTarget(owner,fighter)||!this.fieldVisible(field.x,field.y,fighter)) continue;
      const distance=Math.hypot(fighter.x-field.x,fighter.y-20-field.y);
      if(distance>DOWN_SPECIALS.trash.radius||distance<8) continue;
      pull+=clamp((field.x-fighter.x)*.08,-2.8,2.8);
    }
    return clamp(pull,-4,4);
  }

  private downSpecialAttack(owner:Fighter,hits:Hit[]):void {
    const rule=DOWN_SPECIALS[owner.character];
    if(owner.actionMs+TIME_EPSILON<rule.windupMs) return;
    if(!owner.fired) {
      owner.fired=true;
      this.emit({kind:'shoot',player:owner.id,x:owner.x,y:owner.y-20});
      if(owner.character==='aubergine') {
        const volley:ProjectileVolley={maxHits:PENCIL_FAN_MAX_HITS,targets:[]};
        for(const degrees of [20,35,50,65,80]) {
          const radians=degrees*Math.PI/180;
          this.projectiles.push({id:++this.serial,kind:'pencil',owner:owner.id,x:owner.x,y:owner.y-32,vx:Math.cos(radians)*11*owner.facing,vy:-Math.sin(radians)*11,ageMs:0,lifeMs:rule.durationMs,damage:rule.damage,power:rule.power,gravity:.5,angle:65,downSpecial:true,volley});
        }
        this.effects.push({id:++this.serial,kind:'pencilRain',x:owner.x,y:owner.y-30,ageMs:0,lifeMs:300,color:rule.color,size:45,facing:owner.facing});
      } else if(owner.character!=='coffee') {
        const kind:SpecialField['kind']=owner.character==='strawberry'?'thorns':owner.character==='peach'?'peachBomb':owner.character==='trash'?'vortex':'electric';
        const y=owner.y-(kind==='thorns'?0:kind==='peachBomb'?8:20);
        const platform=kind==='peachBomb'?undefined:this.platforms.find(p=>p.id===owner.platformId);
        this.specialFields.push({id:++this.serial,kind,owner:owner.id,x:owner.x,y,facing:owner.facing,ageMs:0,lifeMs:rule.durationMs,hitIds:[],platformId:platform?.id??null,offsetX:owner.x-(platform?.x??0),offsetY:y-(platform?.y??0),vx:kind==='peachBomb'?owner.facing*2:0,vy:kind==='peachBomb'?-1.5:0});
      }
    }
    if(owner.character!=='coffee'||owner.actionMs-rule.windupMs>=rule.durationMs) return;
    const previous=this.previousPositions.get(owner.id)??owner;
    for(const victim of this.fighters) {
      if(!this.projectileTarget(owner,victim)||victim.state==='grabbed'||owner.actionHit.includes(victim.id)) continue;
      const before=this.previousPositions.get(victim.id)??victim;
      const t=this.segmentBox(previous.x,previous.y-20,owner.x-previous.x-(victim.x-before.x),owner.y-previous.y-(victim.y-before.y),before.x-HALF_WIDTH-20,before.y-HEIGHT-10,before.x+HALF_WIDTH+20,before.y+10);
      if(t===null||!this.fieldVisible(owner.x,owner.y-20,victim)) continue;
      owner.actionHit.push(victim.id);
      hits.push({attacker:owner,victim,damage:rule.damage,power:rule.power,angle:35*owner.facing,melee:true});
    }
  }

  private updateSpecialFields(hits:Hit[]):void {
    this.specialFields=this.specialFields.filter(field=>{
      const owner=this.fighters[field.owner];
      if(!owner||owner.stocks<=0) return false;
      field.ageMs=this.advanceTime(field.ageMs);
      if(field.ageMs>field.lifeMs+TIME_EPSILON) return false;
      if(field.platformId) {
        const p=this.platforms.find(p=>p.id===field.platformId);
        if(!p||Math.abs(p.dx)>50||Math.abs(p.dy)>50) return false;
        field.x=p.x+field.offsetX;field.y=p.y+field.offsetY;
      } else if(field.kind==='peachBomb'&&field.ageMs<1200) {
        const x=field.x,y=field.y,dx=field.vx*this.dt,dy=field.vy*this.dt+.25*this.dt*(this.dt+1);
        field.vy+=.5*this.dt;
        let first=2,contact:Platform|undefined;
        for(const p of this.platforms) {
          // One-way decks have a top surface; their sides and undersides do not block a toss.
          const t=p.oneWay?this.oneWayContact(p,x,y,dx,dy,6,8):this.segmentBox(x,y,dx,dy,p.x-6,p.y-8,p.x+p.width+6,p.y+p.height+8);
          const separating=Math.abs(x-(p.x-6))<TIME_EPSILON&&dx<=0||Math.abs(x-(p.x+p.width+6))<TIME_EPSILON&&dx>=0||Math.abs(y-(p.y-8))<TIME_EPSILON&&dy<0||Math.abs(y-(p.y+p.height+8))<TIME_EPSILON&&dy>=0;
          if(!p.oneWay&&t===0&&separating)continue;
          if(t!==null&&t<first){first=t;contact=p;}
        }
        field.x=x+dx*Math.min(1,first);field.y=y+dy*Math.min(1,first);
        if(contact) {
          field.vx=0;
          if(dy>0&&y+8<=contact.y+.15) {field.y=contact.y-8;field.vy=0;field.platformId=contact.id;field.offsetX=field.x-contact.x;field.offsetY=-8;}
          else field.vy=Math.max(0,field.vy);
        }
      }
      const bounds=this.bounds;
      if(field.x<bounds.left-120||field.x>bounds.right+120||field.y>bounds.bottom+120) return false;
      const character:CharacterId=field.kind==='thorns'?'strawberry':field.kind==='peachBomb'?'peach':field.kind==='vortex'?'trash':'default';
      const rule=DOWN_SPECIALS[character];
      if(field.kind==='peachBomb'&&field.ageMs<1200) return true;
      if(field.kind==='vortex'&&field.ageMs<750) return true;
      if(field.kind==='thorns'&&field.ageMs>400) return true;
      const radius=field.kind==='electric'?35+70*Math.min(1,field.ageMs/400):field.kind==='thorns'?20+80*Math.min(1,field.ageMs/350):rule.radius;
      for(const victim of this.fighters) {
        if(field.hitIds.includes(victim.id)||!this.projectileTarget(owner,victim)||victim.state==='grabbed') continue;
        const dx=Math.max(0,Math.abs(victim.x-field.x)-HALF_WIDTH);
        const dy=Math.max(0,field.y-victim.y,victim.y-HEIGHT-field.y);
        if(field.kind==='thorns'?(dx>radius||Math.abs(victim.y-field.y)>42):dx*dx+dy*dy>radius*radius) continue;
        if(!this.fieldVisible(field.x,field.kind==='thorns'?field.y-20:field.y,victim)) continue;
        field.hitIds.push(victim.id);
        hits.push({attacker:owner,victim,damage:rule.damage,power:rule.power,angle:(field.kind==='thorns'?75:50)*(victim.x<field.x?-1:1),electricMs:field.kind==='electric'?300:0});
      }
      // One detonation event, independent of how many actors enter the blast.
      if((field.kind==='peachBomb'&&field.ageMs-this.stepMs<1200)||(field.kind==='vortex'&&field.ageMs-this.stepMs<750)) this.emit({kind:'explosion',player:owner.id,x:field.x,y:field.y});
      return true;
    });
  }

  private hit({ attacker, victim, damage, power, angle, force = false, electricMs = 0, volley, melee = false }: Hit): void {
    // Endurance allies stay immune even to the forced hits used by item explosions.
    if (this.config.mode === 'endurance' && attacker.id > 0 && victim.id > 0 && attacker.id !== victim.id) return;
    if ((!force && victim.id !== attacker.id && !this.isOpponent(attacker, victim)) || victim.stocks <= 0 || (victim.starMs ?? 0) > 0 || victim.invulnerableMs > 0 || victim.state === 'spawn' || victim.state === 'dodge' || (victim.state === 'down' && !force)) return;
    // A volley keeps its first-contact combo multiplier and advances that combo once.
    let contact=volley?.targets.find(target=>target.player===victim.id);
    if (volley) {
      if (!contact) {contact={player:victim.id,hits:0,combo:victim.combo,advanced:false};volley.targets.push(contact);}
      if (contact.hits >= volley.maxHits) return;
      contact.hits++;
    }
    const shielded = victim.state === 'shield' && victim.shield > 0;
    if (shielded) {
      victim.shield = subtract(victim.shield, damage / 5);
      this.emit({ kind: 'shield', player: victim.id });
      this.effect('ringout', victim.x, victim.y - 20, 150, 35);
      if (victim.shield === 0) this.breakShield(victim);
      if (!force) return;
    } else {
      this.memory[victim.id].buffered=undefined;
      victim.damage = Math.min(999, victim.damage + Math.floor(damage * (contact?.combo ?? victim.combo) / 2));
      if (!contact || !contact.advanced) victim.combo += 1;
      if (contact) contact.advanced = true;
      victim.electricMs = electricMs;
      const impactStop=clamp(28+damage*1.2+power*2,34,66);
      victim.hitstopMs = Math.max(victim.hitstopMs, impactStop, electricMs);
      // A remote projectile landing must not immobilize its launcher elsewhere on the stage.
      if (melee&&victim.id !== attacker.id) attacker.hitstopMs = Math.max(attacker.hitstopMs,clamp(impactStop*.6,24,42));
    }
    this.releaseGrab(victim);
    // A grabbed fighter hit by another source must not remain attached to its captor.
    for (const captor of this.fighters) if (captor.targetId === victim.id) captor.targetId = null;
    victim.lastAttacker = attacker.id<0?null:attacker.id;
    victim.upSpecialReady = true;
    victim.action = 'none';
    victim.actionMs = victim.actionFrame = 0;
    victim.actionHit = [];
    const knockback = Math.max(0, power + power * CHARACTER[attacker.character].weight - power * CHARACTER[victim.character].weight + victim.damage / 100 * Math.log(power) * power + victim.combo / 4);
    const radians = (angle < 0 ? 180 + angle : angle) * Math.PI / 180;
    victim.vx = Math.cos(radians) * knockback;
    victim.vy = -Math.sin(radians) * knockback;
    victim.stunMs = knockback * knockback * 5;
    victim.state = 'thrown';
    victim.grounded = false;
    victim.platformId = null;
    victim.jumpCount = Math.max(1, victim.jumpCount);
    this.emit({ kind: 'hit', player: attacker.id<0?undefined:attacker.id, x: victim.x, y: victim.y - 20 });
    this.effect('hit', victim.x, victim.y - 20, 170, 15 + damage,attacker.facing);
  }

  private breakShield(fighter: Fighter): void {
    this.memory[fighter.id].shieldBroken = true;
    this.releaseGrab(fighter);
    fighter.action = 'none';
    fighter.actionMs = fighter.actionFrame = 0;
    fighter.state = 'hurt';
    fighter.stunMs = 400;
    fighter.vx = 0;
  }

  private oneWayContact(platform:Platform,x:number,y:number,dx:number,dy:number,halfWidth=0,halfHeight=0):number|null {
    if(dy<=TIME_EPSILON||y+halfHeight>platform.y+TIME_EPSILON)return null;
    const t=(platform.y-halfHeight-y)/dy;
    if(t<-TIME_EPSILON||t>1+TIME_EPSILON)return null;
    const at=clamp(t,0,1),contactX=x+dx*at;
    return contactX>=platform.x-halfWidth-TIME_EPSILON&&contactX<=platform.x+platform.width+halfWidth+TIME_EPSILON?at:null;
  }

  private segmentBox(x: number, y: number, dx: number, dy: number, left: number, top: number, right: number, bottom: number): number | null {
    let near = 0, far = 1;
    for (const [origin, delta, low, high] of [[x, dx, left, right], [y, dy, top, bottom]]) {
      if (Math.abs(delta) < 1e-9) { if (origin < low || origin > high) return null; }
      else {
        const a = (low - origin) / delta, b = (high - origin) / delta;
        near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
        if (near > far) return null;
      }
    }
    return near;
  }

  private projectileTarget(owner: Fighter, victim: Fighter): boolean {
    return this.isOpponent(owner, victim) && victim.id !== owner.id && victim.stocks > 0 && (victim.starMs ?? 0) <= 0 && victim.invulnerableMs <= 0 && !['spawn', 'down', 'dodge'].includes(victim.state);
  }

  private updateProjectiles(hits: Hit[]): void {
    this.projectiles = this.projectiles.filter(projectile => {
      projectile.ageMs = this.advanceTime(projectile.ageMs);
      if (projectile.ageMs > projectile.lifeMs + TIME_EPSILON) return false;
      const rule = PROJECTILE_RULES[projectile.kind];
      const radius = projectile.kind === 'poop' ? COFFEE_SPECIAL.hitRadius : 3;
      const gravity = projectile.gravity ?? rule.gravity;
      let verticalTravel = projectile.vy * this.dt + gravity * 0.5 * this.dt * (this.dt + 1);
      projectile.vy += gravity * this.dt;
      if (projectile.kind === 'energy') {
        // Sum the original sinusoidal samples continuously, preserving 25ms endpoints.
        const k = Math.PI / 18, phase = projectile.x * k, delta = projectile.vx * k;
        verticalTravel += Math.abs(delta) < 1e-9 ? Math.sin(phase) * 2 * this.dt : 2 * Math.sin(this.dt * delta / 2) / Math.sin(delta / 2) * Math.sin(phase + (this.dt + 1) * delta / 2);
      }
      projectile.rotation = (projectile.rotation ?? 0) + (projectile.kind === 'pencil' ? 15 : projectile.kind === 'garbage' ? 20 : 0) * this.dt;
      const origin = {x:projectile.x,y:projectile.y};
      const muzzleOrigin = this.muzzleOrigins.get(projectile.id);
      this.muzzleOrigins.delete(projectile.id);
      const travelX = projectile.vx * this.dt, travelY = verticalTravel;
      let first = 2;
      let target: Fighter | undefined;
      const owner = this.fighters[projectile.owner];
      if (!owner) return false;
      for (const victim of this.fighters) {
        if (!this.projectileTarget(owner, victim)) continue;
        const previous=this.previousPositions.get(victim.id)??victim;
        let t = this.segmentBox(origin.x, origin.y, travelX-(victim.x-previous.x), travelY-(victim.y-previous.y), previous.x - HALF_WIDTH - radius, previous.y - HEIGHT - radius, previous.x + HALF_WIDTH + radius, previous.y + radius);
        // The barrel fills the point-blank gap at emission, but is not a terrain flight path.
        if (muzzleOrigin && this.segmentBox(muzzleOrigin.x, muzzleOrigin.y, origin.x-muzzleOrigin.x, origin.y-muzzleOrigin.y, victim.x-HALF_WIDTH-radius, victim.y-HEIGHT-radius, victim.x+HALF_WIDTH+radius, victim.y+radius) !== null) t = 0;
        if (t !== null && t < first) { first = t; target = victim; }
      }
      for (const p of this.platforms) {
        if(p.oneWay){
          if(projectile.kind!=='rocket'&&!projectile.downSpecial)continue;
          const t=this.oneWayContact(p,origin.x,origin.y,travelX,travelY);
          if(t!==null&&t<=first){first=t;target=undefined;}
          continue;
        }
        const t = this.segmentBox(origin.x, origin.y, travelX, travelY, p.x, p.y, p.x + p.width, p.y + p.height);
        // A shot on the surface travelling outward is leaving it, not impacting it.
        const leaving=(projectile.kind==='rocket'||projectile.downSpecial)&&t===0&&((Math.abs(origin.x-p.x)<TIME_EPSILON&&travelX<0)||(Math.abs(origin.x-p.x-p.width)<TIME_EPSILON&&travelX>0)||(Math.abs(origin.y-p.y)<TIME_EPSILON&&travelY<0)||(Math.abs(origin.y-p.y-p.height)<TIME_EPSILON&&travelY>0));
        if (!leaving && t !== null && t <= first) { first = t; target = undefined; }
      }
      const fraction = Math.min(1, first);
      projectile.x = origin.x + travelX * fraction;
      projectile.y = origin.y + travelY * fraction;
      if (first <= 1) {
        if (projectile.kind === 'rocket') this.explode(owner, projectile.x, projectile.y, 5, true);
        else if (projectile.kind === 'poop') {
          // Circle/body contact includes nearby airborne opponents without double-counting the direct target.
          for (const victim of this.fighters) {
            if (!this.projectileTarget(owner, victim)) continue;
            const dx = Math.max(0, Math.abs(victim.x - projectile.x) - HALF_WIDTH);
            const dy = Math.max(0, projectile.y - victim.y, victim.y - HEIGHT - projectile.y);
            if (victim !== target && dx * dx + dy * dy > COFFEE_SPECIAL.splashRadius ** 2) continue;
            hits.push({attacker:owner,victim,damage:projectile.damage ?? rule.damage,power:projectile.power ?? rule.power,angle:(projectile.angle ?? rule.angle) * (victim.x < projectile.x ? -1 : 1)});
          }
          this.effect('coffeeBurst',projectile.x,projectile.y,COFFEE_SPECIAL.burstMs,COFFEE_SPECIAL.splashRadius);
        }
        else if (target) hits.push({ attacker: owner, victim: target, damage: projectile.damage ?? rule.damage, power: projectile.power ?? rule.power, angle: (projectile.angle ?? rule.angle) * (projectile.vx >= 0 ? 1 : -1), electricMs: projectile.electricMs ?? rule.electricMs, volley:projectile.volley });
        else if (projectile.kind === 'energy') {
          projectile.vx *= -1;
          projectile.x += projectile.vx > 0 ? 15 : -15;
          return true;
        }
        return false;
      }
      const bounds = this.bounds;
      return projectile.x >= bounds.left - 100 && projectile.x <= bounds.right + 100 && projectile.y >= bounds.top - 100 && projectile.y <= bounds.bottom + 100;
    });
  }

  private shoot(owner: Fighter, kind: Projectile['kind'], vx?: number, vy?: number, radial = false, volley?:ProjectileVolley): void {
    const rule = radial && kind === 'garbage' ? TRASH_SCATTER : PROJECTILE_RULES[kind];
    const x = owner.x + (radial ? 0 : kind === 'rocket' ? (owner.facing===1?PEACH_ROCKET_SOCKET.rightX:PEACH_ROCKET_SOCKET.leftX) : owner.facing * 30);
    const y = owner.y + (kind === 'rocket' ? PEACH_ROCKET_SOCKET.y : -24);
    const projectile: Projectile = {id:++this.serial,kind,owner:owner.id,x,y,vx:vx ?? owner.facing * rule.speed,
      vy:vy ?? rule.vy,ageMs:0,lifeMs:rule.lifeMs,damage:rule.damage,power:rule.power,gravity:rule.gravity,angle:rule.angle,electricMs:'electricMs' in rule ? rule.electricMs : undefined,volley};
    this.projectiles.push(projectile);
    if (!radial && kind !== 'rocket') this.muzzleOrigins.set(projectile.id,{x:owner.x,y});
    if (!radial) { this.emit({kind:'shoot',player:owner.id,x:owner.x,y:owner.y}); this.effect('shot',x,y,150); }
  }

  private explode(owner: Fighter, x: number, y: number, size: number, excludeOwner=false): void {
    // SWF sprites 137/135: BoomMatter has 8 frames, BoomWave 21 at 30fps.
    // Explosion.DoExplosion stops damage on the last matter frame and removes the last wave frame.
    const activeMs = 7 * FRAME_MS, lifeMs = 20 * FRAME_MS;
    this.explosions.push({id:++this.serial,owner:owner.id,x,y,size,ageMs:0,activeMs,lifeMs,hitIds:[],excludeOwner});
    this.emit({kind:'explosion',player:owner.id,x,y});
    this.effect('burst',x,y,lifeMs,Math.sqrt((size * 10) ** 2 + 400));
  }

  private updateExplosions(hits: Hit[]): void {
    for (const explosion of this.explosions) {
      if (explosion.ageMs + TIME_EPSILON >= explosion.activeMs) continue;
      const owner = this.fighters[explosion.owner];
      if (!owner) continue;
      const {x,y,size} = explosion;
      for (const victim of this.fighters) {
        if ((explosion.excludeOwner && victim.id===explosion.owner) || explosion.hitIds.includes(victim.id) || (victim.x - x) ** 2 + (victim.y - y) ** 2 > (size * 10) ** 2 + 400) continue;
        // Original Influenced records contact even when Damage/Throw is blocked by invulnerability.
        explosion.hitIds.push(victim.id);
        const source=explosion.environmental?{...owner,id:-1,character:'strawberry' as const}:owner;
        hits.push({attacker:source,victim,damage:size * 5,power:size * 2,angle:victim.x > x ? 45 : -45,force:true});
      }
    }
  }

  public spawnItem(kind: ItemKind, x?: number, y?: number): Item {
    const regions = ITEM_SPAWNS[this.config.stage ?? 'rooftop'];
    const region = regions[Math.floor(this.random() * regions.length)];
    const item: Item = {id:++this.serial,kind,x:x ?? region.x + Math.floor(this.random() * region.width),
      y:y ?? region.y - (kind === 'star' ? 10 : 2),vx:kind === 'star' ? (Math.floor(this.random() * 3) - 1) * 5 : 0,
      vy:kind === 'star' ? -8 : 0,owner:null,ageMs:0,armed:false,heldBy:null,state:kind === 'star' ? 'flying' : 'waiting',
      lifeMs:kind === 'star' ? 20000 : 10000,activeMs:0,platformId:null,hitIds:[],rotation:0};
    this.items.push(item); this.emit({kind:'itemSpawn',x:item.x,y:item.y});
    return item;
  }

  private pickupItem(fighter: Fighter): void {
    if (fighter.heldItem) return;
    const item = this.items.find(item => item.kind !== 'star' && (item.state ?? 'waiting') === 'waiting' && item.heldBy === null && Math.abs(item.x - fighter.x) <= 42 && Math.abs(item.y - fighter.y) <= 42);
    if (!item) return;
    item.state = 'held'; item.heldBy = fighter.id; item.owner = fighter.id; item.platformId = null;
    fighter.heldItem = item.kind;
    this.emit({kind:'pickup',player:fighter.id,x:item.x,y:item.y});
  }

  private throwHeldItem(fighter: Fighter, action: Action): void {
    const item = this.items.find(item => item.heldBy === fighter.id);
    if (!item) return;
    const upper = action === 'uppercut', angle = (upper ? 90 : 10) * Math.PI / 180, power = upper ? 15 : 8;
    item.x = fighter.x + (upper ? 0 : 20 * fighter.facing); item.y = fighter.y - 24;
    item.vx = Math.cos(angle) * power * fighter.facing + fighter.vx;
    item.vy = -Math.sin(angle) * power + fighter.vy;
    item.state = 'flying'; item.heldBy = null; item.platformId = null; item.armed = false; item.activeMs = 0;
    fighter.heldItem = null;
    this.emit({kind:'throw',player:fighter.id,x:item.x,y:item.y});
  }

  private updateItems(hits: Hit[]): void {
    const frequency = this.config.itemFrequency ?? 0;
    if (frequency > 0) {
      this.itemClockMs += this.stepMs;
      const interval = 10000 / frequency;
      while (this.itemClockMs + TIME_EPSILON >= interval) {
        this.itemClockMs -= interval;
        // Default pool follows ItemGen; the optional star exposes the original unused pickup.
        const pool:ItemKind[]=this.config.starItems?['mine','grenade','star']:['mine','grenade'];
        const choice = Math.floor(this.random() * (pool.length + 50 / frequency));
        if (choice < pool.length && this.items.length < 16) this.spawnItem(pool[choice]);
      }
    }
    this.items = this.items.filter(item => {
      item.ageMs = this.advanceTime(item.ageMs);
      const state = item.state ?? (item.heldBy !== null ? 'held' : item.armed ? 'attached' : 'waiting');
      item.state = state;
      if ((state === 'waiting' || item.kind === 'star') && item.ageMs > (item.lifeMs ?? 10000) + TIME_EPSILON) return false;
      if (state === 'held') {
        const holder = this.fighters[item.heldBy ?? -1];
        if (!holder || holder.stocks <= 0) return false;
        item.x = holder.x + holder.facing * 20; item.y = holder.y - 24; return true;
      }
      if (state === 'waiting' || state === 'attached') {
        const platform = this.platforms.find(p => p.id === item.platformId);
        if (platform) { item.x = platform.x + (item.offsetX ?? 0); item.y = platform.y + (item.offsetY ?? 0); }
        if (state === 'waiting') return true;
        item.activeMs = (item.activeMs ?? 0) + this.stepMs;
        item.armed = item.activeMs + TIME_EPSILON >= 1000;
        if (item.armed && this.fighters.some(f => f.stocks > 0 && f.state !== 'spawn' && Math.abs(f.x - item.x) <= HALF_WIDTH + 7 && item.y >= f.y - HEIGHT - 7 && item.y <= f.y + 7)) {
          const owner = this.fighters[item.owner ?? -1];
          if (owner) this.explode(owner,item.x,item.y,3);
          return false;
        }
        return true;
      }
      const x = item.x, y = item.y;
      const gravity = 0.6, accelTime = Math.max(0, Math.min(this.dt, (6 - item.vy) / gravity));
      const dy = item.vy * accelTime + gravity * 0.5 * accelTime * (accelTime + 1) + 6 * (this.dt - accelTime);
      item.vy = Math.min(6, item.vy + gravity * this.dt);
      const dx = item.vx * this.dt;
      let first = 2, platformHit: Platform | undefined, target: Fighter | undefined;
      for (const platform of this.platforms) {
        let t: number | null = null;
        if (platform.oneWay) {
          if (dy > 0 && y <= platform.y && y + dy >= platform.y) {
            const cross = (platform.y - y) / dy, hitX = x + dx * cross;
            if (hitX >= platform.x && hitX <= platform.x + platform.width) t = cross;
          }
        } else t = this.segmentBox(x,y,dx,dy,platform.x,platform.y,platform.x + platform.width,platform.y + platform.height);
        if (t !== null && t < first) { first = t; platformHit = platform; }
      }
      for (const fighter of this.fighters) {
        if (fighter.stocks <= 0 || fighter.state === 'spawn') continue;
        if (item.kind !== 'star' && (fighter.id === item.owner || item.hitIds?.includes(fighter.id))) continue;
        const owner = this.fighters[item.owner ?? -1];
        if (owner && !this.isOpponent(owner,fighter)) continue;
        const previous = this.previousPositions.get(fighter.id) ?? fighter;
        const t = this.segmentBox(x,y,dx - (fighter.x - previous.x),dy - (fighter.y - previous.y),previous.x - HALF_WIDTH - 5,previous.y - HEIGHT - 5,previous.x + HALF_WIDTH + 5,previous.y + 5);
        if (t !== null && t < first) { first = t; target = fighter; platformHit = undefined; }
      }
      item.x = x + dx * Math.min(1,first); item.y = y + dy * Math.min(1,first);
      item.rotation = (item.rotation ?? 0) + 10 * this.dt;
      if (first <= 1) {
        const owner = this.fighters[item.owner ?? -1];
        if (item.kind === 'star') {
          if (target) { target.starMs = 9000; this.emit({kind:'pickup',player:target.id,x:item.x,y:item.y}); return false; }
          if (platformHit) {
            if (dy > 0 && y <= platformHit.y + 0.01) { item.vy = -Math.abs(item.vy); item.y = platformHit.y - 0.1; }
            else { item.vx *= -1; item.x += Math.sign(item.vx) * 0.1; }
          }
        } else if (item.kind === 'grenade') {
          if (owner) this.explode(owner,item.x,item.y,4);
          return false;
        } else if (platformHit) {
          item.state = 'attached'; item.platformId = platformHit.id;
          item.offsetX = item.x - platformHit.x; item.offsetY = item.y - platformHit.y;
          item.activeMs = 0; item.armed = false; item.vx = item.vy = 0;
        } else if (target && owner) {
          hits.push({attacker:owner,victim:target,damage:20,power:2,angle:45});
          (item.hitIds ??= []).push(target.id);
          // Mine ricochets after striking a fighter; each fighter is affected once.
          item.vx *= -0.6; item.vy = -Math.abs(item.vx) * Math.sin(5 * Math.PI / 180);
          item.x += Math.sign(item.vx) * 5;
        }
      }
      const bounds = this.bounds;
      return item.x >= bounds.left && item.x <= bounds.right && item.y >= bounds.top && item.y <= bounds.bottom;
    });
  }

  public get bounds() { return getStage(this.config.stage ?? 'rooftop').bounds; }

  private spawnPoint(id: number): {x:number;y:number} {
    const spawns = getStage(this.config.stage ?? 'rooftop').spawns;
    return spawns[id % spawns.length];
  }

  private isOpponent(a: Fighter, b: Fighter): boolean {
    if (a.id === b.id) return false;
    if (this.config.mode === 'endurance' && a.id >= 0 && b.id >= 0) return (a.id === 0) !== (b.id === 0);
    const teamA = a.team ?? this.config.teams?.[a.id], teamB = b.team ?? this.config.teams?.[b.id];
    return teamA === undefined || teamB === undefined || teamA !== teamB;
  }

  private reconcileTargets(): void {
    for (const fighter of this.fighters) {
      const target = this.fighters[fighter.aiTargetId ?? -1];
      if (target && (target.stocks <= 0 || !this.isOpponent(fighter,target))) { fighter.aiTargetId = null; fighter.aiCooldownMs = 0; }
      if (fighter.targetId === null) continue;
      const held = this.fighters[fighter.targetId];
      if (fighter.stocks > 0 && fighter.action === 'backThrow' && held?.stocks > 0 && held.state === 'grabbed' && this.isOpponent(fighter,held)) continue;
      this.releaseGrab(fighter);
      if (fighter.action === 'backThrow') this.finishAction(fighter);
    }
    // A lost or invalid captor must never leave a fighter permanently skipping control.
    for (const fighter of this.fighters) if (fighter.state === 'grabbed' && !this.fighters.some(captor => captor.stocks > 0 && captor.action === 'backThrow' && captor.targetId === fighter.id && this.isOpponent(captor,fighter))) {
      fighter.state = fighter.grounded ? 'idle' : 'air'; fighter.stunMs = 0; fighter.action = 'none'; fighter.aiCooldownMs = 0;
    }
  }

  public selectTarget(fighter: Fighter): Fighter | undefined {
    const candidates = this.fighters.filter(f => f.stocks > 0 && this.isOpponent(fighter, f));
    const planned = candidates.find(f=>f.id===this.memory[fighter.id].navigation?.targetId);
    if(planned)return planned;
    const current = candidates.find(f => f.id === fighter.aiTargetId);
    if (current && fighter.aiCooldownMs > 0) return current;
    let best: Fighter | undefined, bestScore = -Infinity;
    for (const candidate of candidates) {
      const score = -Math.hypot(candidate.x - fighter.x, candidate.y - fighter.y) / 5 + candidate.stocks * 2 + this.random() * 100 - 50;
      if (score > bestScore) { best = candidate; bestScore = score; }
    }
    fighter.aiTargetId = best?.id ?? null;
    return best;
  }

  public get rankings(): Ranking[] {
    const entries = this.fighters.map(f => ({player:f.id,score:f.score ?? f.kills - f.deaths,team:f.team,rank:0}));
    entries.sort((a,b) => b.score - a.score || a.player - b.player);
    entries.forEach((entry,i) => { entry.rank = i > 0 && entry.score === entries[i - 1].score ? entries[i - 1].rank : i + 1; });
    return entries;
  }

  private finish(winners: number[]): void {
    if (this.phase === 'finished') return;
    this.phase = 'finished';
    this.winners = winners;
    this.winner = winners.length ? winners[0] : null;
    this.winningTeam = winners.length ? this.fighters[winners[0]].team ?? null : null;
    this.emit({kind:'win',...(this.winner === null ? {} : {player:this.winner})});
    this.projectiles = [];
    this.specialFields = [];
    this.explosions = [];
    this.muzzleOrigins.clear();
    this.items = [];
    this.fighters.forEach(f => { f.heldItem = null; });
  }

  private finishTimedMatch(): void {
    const sides = new Map<string, {score:number;players:number[]}>();
    for (const f of this.fighters) {
      const key = f.team === undefined ? 'p' + f.id : 't' + f.team;
      const side = sides.get(key) ?? {score:0,players:[]};
      side.score += f.score ?? 0; side.players.push(f.id); sides.set(key, side);
    }
    const ordered = [...sides.values()].sort((a,b) => b.score - a.score);
    this.finish(ordered.length > 1 && ordered[0].score === ordered[1].score ? [] : ordered[0]?.players ?? []);
  }

  // Tutorial UI owns progression; these hooks reset practice state without ending the match.
  public heal(player = 0, amount = Infinity): void {
    const f = this.fighters[player];
    if (f) f.damage = Math.max(0, f.damage - Math.max(0, amount));
  }

  public resetTutorial(): void {
    if (this.config.mode !== 'tutorial') return;
    for (const f of this.fighters) this.respawn(f);
    this.items = []; this.projectiles = []; this.specialFields = []; this.effects = []; this.explosions = []; this.muzzleOrigins.clear(); this.tutorialStep = 0;
  }

  private respawn(fighter: Fighter): void {
    this.releaseGrab(fighter);
    for (const captor of this.fighters) if (captor.targetId === fighter.id) captor.targetId = null;
    this.items = this.items.filter(item => item.heldBy !== fighter.id);
    this.specialFields = this.specialFields.filter(field => field.owner !== fighter.id);
    this.projectiles = this.projectiles.filter(projectile => !projectile.downSpecial || projectile.owner !== fighter.id);
    Object.assign(fighter, this.spawnPoint(fighter.id), {action:'none',actionMs:0,actionFrame:0,actionHit:[],fired:false,
      vx:0,vy:0,damage:0,combo:2,shield:100,stunMs:0,hitstopMs:0,dropMs:0,jumpCount:0,grounded:false,
      platformId:null,lastAttacker:null,downSpecialCooldownMs:0,upSpecialReady:true,heldItem:null,starMs:0,electricMs:0,aiTargetId:null,aiCooldownMs:0});
    this.memory[fighter.id].shieldBroken = false;
    this.memory[fighter.id].downMs = 0;
    this.memory[fighter.id].navigation = undefined;
    this.memory[fighter.id].navigationRetryMs = 0;
    if (fighter.stocks > 0) {
      fighter.y -= 65; fighter.invulnerableMs = 3000; fighter.spawnMs = 600; fighter.state = 'spawn';
    } else { fighter.state = 'eliminated'; fighter.invulnerableMs = fighter.spawnMs = 0; }
  }

  private resolveStocks(): void {
    const bounds = this.bounds;
    const out = this.fighters.filter(f => f.stocks > 0 && (f.x < bounds.left || f.x > bounds.right || f.y < bounds.top || f.y > bounds.bottom));
    // Credit all simultaneous deaths before respawn resets attribution.
    for (const fighter of out) {
      this.emit({kind:'death',player:fighter.id,x:fighter.x,y:fighter.y});
      this.effect('ringout',clamp(fighter.x,bounds.left,bounds.right),clamp(fighter.y,bounds.top,bounds.bottom),700,65);
      const killer = fighter.lastAttacker === null ? undefined : this.fighters[fighter.lastAttacker];
      if (killer && this.isOpponent(killer, fighter)) { killer.kills++; killer.score = (killer.score ?? 0) + 1; }
      fighter.deaths++; fighter.score = (fighter.score ?? 0) - 1;
      if (this.config.mode !== 'tutorial' && this.config.rule !== 'time') fighter.stocks--;
    }
    if (this.config.mode === 'endurance') {
      const defeated = out.filter(fighter => fighter.id > 0 && fighter.stocks <= 0);
      // Count the whole tick before assigning difficulty, including the final player stock.
      this.enduranceKills += defeated.length;
      this.enduranceLevel += defeated.length;
      for (const fighter of this.fighters) if (fighter.id > 0) this.config.aiLevels![fighter.id] = clamp(this.enduranceLevel, 1, 20);
      if (this.fighters[0].stocks > 0) for (const fighter of defeated) {
        const characters = Object.keys(CHARACTER) as CharacterId[];
        fighter.character = characters[Math.floor(this.random() * characters.length)];
        this.config.characters[fighter.id] = fighter.character;
        fighter.stocks = 1;
        this.emit({kind:'endurance',player:fighter.id});
      }
    }
    for (const fighter of out) this.respawn(fighter);
    if (this.config.mode === 'tutorial' || this.config.rule === 'time') return;
    const survivors = this.fighters.filter(f => f.stocks > 0);
    if (this.config.mode === 'endurance') {
      if (this.fighters[0].stocks <= 0) this.finish(survivors.map(f => f.id));
      return;
    }
    const sides = new Set(survivors.map(f => f.team === undefined ? 'p' + f.id : 't' + f.team));
    if (sides.size <= 1) this.finish(survivors.map(f => f.id));
  }

  private random(): number {
    this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0;
    return this.randomState / 0x100000000;
  }

  private downSpecialFacing(fighter:Fighter,opponent:Fighter):1|-1|null {
    if (!fighter.grounded || fighter.downSpecialCooldownMs>this.stepMs || !this.projectileTarget(fighter,opponent) || opponent.state==='grabbed') return null;
    const rule=DOWN_SPECIALS[fighter.character];
    // Predict a short approach rather than spending the skill on a retreating target.
    const leadMs=fighter.character==='peach'?650:fighter.character==='trash'?400:rule.windupMs;
    const targetX=opponent.x+clamp(opponent.vx*leadMs/25,-70,70);
    const dx=targetX-fighter.x,dy=opponent.y-fighter.y;
    const facing:1|-1=dx<0?-1:1;
    if (fighter.character==='aubergine') {
      if(Math.abs(dx)>460||dy>60||dy< -200) return null;
      // Replay the actual five ballistic rays against the current terrain and body.
      // This also rejects ceilings and solid walls without a separate range guess.
      for(const degrees of [20,35,50,65,80]) {
        const radians=degrees*Math.PI/180,vx=Math.cos(radians)*11*facing;
        let x=fighter.x,y=fighter.y-32,vy=-Math.sin(radians)*11;
        for(let time=0;time<rule.durationMs;time+=25) {
          vy+=.5;
          const target=this.segmentBox(x,y,vx,vy,targetX-HALF_WIDTH-3,opponent.y-HEIGHT-3,targetX+HALF_WIDTH+3,opponent.y+3);
          let terrain=2;
          for(const p of this.platforms) {
            const t=this.segmentBox(x,y,vx,vy,p.x,p.y,p.x+p.width,p.y+p.height);
            if(t!==null)terrain=Math.min(terrain,t);
          }
          if(target!==null&&target<terrain) return facing;
          if(terrain<=1) break;
          x+=vx;y+=vy;
        }
      }
      return null;
    }
    if(!this.fieldVisible(fighter.x,fighter.y-20,{...opponent,x:targetX})) return null;
    if(fighter.character==='coffee') {
      if(Math.abs(dx)>170||Math.abs(dy)>30) return null;
      // The dash lasts 300ms at 12 units/25ms. Keep its whole landing path supported.
      for(let distance=18;distance<=162;distance+=18) {
        const x=fighter.x+facing*distance;
        if(!this.platforms.some(p=>x>=p.x+HALF_WIDTH&&x<=p.x+p.width-HALF_WIDTH&&Math.abs(p.y-fighter.y)<8)) return null;
      }
      return facing;
    }
    if(fighter.character==='strawberry') return Math.abs(dx)<=rule.radius+HALF_WIDTH&&Math.abs(dy)<=42?facing:null;
    if(fighter.character==='peach'&&Math.abs(dy)>42) return null;
    const vertical=Math.max(0,Math.abs(dy)-HEIGHT/2);
    return Math.hypot(Math.max(0,Math.abs(dx)-HALF_WIDTH),vertical)<=rule.radius?facing:null;
  }

  private navigatePlatforms(fighter:Fighter,opponent:Fighter):ControlInput|null {
    const mem=this.memory[fighter.id];
    if(fighter.state==='down'||fighter.state==='thrown'||fighter.state==='hurt'){mem.navigation=undefined;return null;}
    let route=mem.navigation;
    if(route&&fighter.grounded&&!route.launched&&(opponent.platformId===fighter.platformId||opponent.grounded&&opponent.platformId!==route.targetPlatformId)){mem.navigation=route=undefined;mem.navigationRetryMs=0;}
    if(route&&(route.targetId!==opponent.id||this.timeMs-route.startedMs>4500||fighter.grounded&&route.launched)) mem.navigation=route=undefined;
    if(!route){
      // Keep same-platform combat unchanged, and leave high recoveries to the jump AI.
      if(!fighter.grounded||!opponent.grounded||fighter.platformId===opponent.platformId||opponent.y<fighter.y-95)return null;
      if((mem.navigationRetryMs??0)>this.timeMs)return null;
      const leg=planPlatformRoute(fighter,opponent,this.platforms,getStage(this.config.stage));
      mem.navigationRetryMs=this.timeMs+250;
      if(!leg)return null;
      const from=this.platforms.find(p=>p.id===leg.from)!,to=this.platforms.find(p=>p.id===leg.to)!;
      mem.navigation=route={leg,startedMs:this.timeMs,launched:false,targetId:opponent.id,targetPlatformId:opponent.platformId,takeoffOffset:leg.takeoffX-from.x,landingOffset:leg.landingX-to.x};
    }
    const from=this.platforms.find(p=>p.id===route.leg.from),to=this.platforms.find(p=>p.id===route.leg.to);
    if(!from||!to||Math.abs(to.dx)>50||Math.abs(to.dy)>50){mem.navigation=undefined;return null;}
    const input=idleInput(),speed=8*CHARACTER[fighter.character].speed;
    if(!fighter.grounded){
      route.launched=true;
      const delta=to.x+route.landingOffset-fighter.x;
      input.left=delta< -2;input.right=delta>2;
      return input;
    }
    if(fighter.platformId!==from.id){mem.navigation=undefined;return null;}
    if(route.departing){input.left=route.leg.direction===-1;input.right=route.leg.direction===1;return input;}
    const delta=from.x+route.takeoffOffset-fighter.x,tolerance=speed*this.dt+1;
    if(Math.abs(delta)>tolerance){input.left=delta<0;input.right=delta>0;return input;}
    if(route.leg.kind==='walk'){
      route.departing=true;
      input.left=route.leg.direction===-1;input.right=route.leg.direction===1;
    }else if(route.leg.kind==='drop'){
      input.down=true;route.launched=true;
    }else if(fighter.aiCooldownMs<=0){
      input.left=route.leg.direction===-1;input.right=route.leg.direction===1;input.jump=true;route.launched=true;
    }
    return input;
  }

  private think(fighter: Fighter, opponent: Fighter): ControlInput {
    const input = idleInput();
    if (fighter.stocks <= 0 || fighter.spawnMs > 0) return input;
    fighter.aiCooldownMs = subtract(fighter.aiCooldownMs, this.stepMs);
    // Attacks are edge-triggered. Do not press or spend a new decision while control is locked.
    if(fighter.action!=='none'||fighter.hitstopMs>0||(fighter.stunMs>0&&fighter.state!=='down')||fighter.state==='grabbed') {
      if(fighter.stunMs>0||fighter.state==='grabbed')this.memory[fighter.id].navigation=undefined;
      return input;
    }
    const navigation=this.navigatePlatforms(fighter,opponent);
    if(navigation)return navigation;
    const solids = this.platforms.filter(p => !p.oneWay);
    const support = this.platforms.find(p=>fighter.grounded&&p.id===fighter.platformId) ?? [...(solids.length ? solids : this.platforms)].sort((a,b) => Math.abs(a.x + a.width / 2 - fighter.x) - Math.abs(b.x + b.width / 2 - fighter.x))[0];
    const outside = support ? fighter.x < support.x + 6 || fighter.x > support.x + support.width - 6 : false;
    let targetX = outside && support ? clamp(fighter.x, support.x + Math.min(45, support.width / 2), support.x + support.width - Math.min(45, support.width / 2)) : opponent.x;
    const standing = fighter.grounded ? this.platforms.find(p => p.id === fighter.platformId) : undefined;
    if (standing && !standing.oneWay && opponent.y > fighter.y + 60) {
      // Solid floors cannot be dropped through. Walk beyond a supported edge instead.
      const exits = [standing.x - HALF_WIDTH - 4, standing.x + standing.width + HALF_WIDTH + 4]
        .filter(x => this.platforms.some(p => p.id !== standing.id && p.y > standing.y + 20 && p.y < this.bounds.bottom && x + HALF_WIDTH > p.x && x - HALF_WIDTH < p.x + p.width))
        .sort((a,b) => Math.abs(a - opponent.x) + Math.abs(a - fighter.x) - Math.abs(b - opponent.x) - Math.abs(b - fighter.x));
      if (exits.length) targetX = exits[0];
    }
    const dx = targetX - fighter.x;
    const followingEdge = standing && !standing.oneWay && targetX !== opponent.x;
    input.left = dx < (followingEdge ? -1 : -25);
    input.right = dx > (followingEdge ? 1 : 25);
    if (fighter.aiCooldownMs > 0) return input;
    const level = clamp(this.config.aiLevels?.[fighter.id] ?? 5, 1, 20);
    fighter.aiCooldownMs = 250 / level + Math.floor(this.random() * 200);
    if (!fighter.heldItem && this.items.some(item => item.state === 'waiting' && Math.abs(item.x - fighter.x) <= 40 && Math.abs(item.y - fighter.y) <= 40)) { input.left = input.right = false; input.punch = true; return input; }
    if (fighter.state === 'down') { input.punch = true; return input; }
    const recovering = !fighter.grounded && (outside || fighter.y > (support?.y ?? 250) + 40);
    const needsHeight = opponent.y < fighter.y - 45;
    const obstacle = this.platforms.some(p => !p.oneWay && fighter.y > p.y + 1 && fighter.y - HEIGHT < p.y + p.height && Math.abs((dx > 0 ? p.x : p.x + p.width) - fighter.x) < 60);
    if(!recovering&&!outside&&!fighter.heldItem) {
      // Ready skills get the next usable decision, including an in-range secondary enemy.
      const targets=[opponent,...this.fighters.filter(f=>f.id!==opponent.id&&f.stocks>0&&this.isOpponent(fighter,f)).sort((a,b)=>Math.abs(a.x-fighter.x)-Math.abs(b.x-fighter.x))];
      for(const target of targets) {
        const facing=this.downSpecialFacing(fighter,target);
        if(facing===null) continue;
        fighter.facing=facing;fighter.aiTargetId=target.id;
        input.left=input.right=false;input.downModifier=input.special=true;return input;
      }
      // Close the remaining gap instead of repeatedly stopping to fire ordinary shots.
      const distance=Math.abs(opponent.x-fighter.x);
      if(!obstacle&&fighter.downSpecialCooldownMs<=this.stepMs&&fighter.grounded&&opponent.grounded&&fighter.platformId!==null&&fighter.platformId===opponent.platformId&&distance>DOWN_SPECIALS[fighter.character].radius+HALF_WIDTH&&distance<300&&Math.abs(opponent.y-fighter.y)<20&&this.projectileTarget(fighter,opponent)&&this.fieldVisible(fighter.x,fighter.y-20,opponent)) return input;
    }
    if ((recovering || needsHeight || obstacle) && (fighter.grounded || (fighter.jumpCount === 1 && fighter.vy + TIME_EPSILON >= -3))) input.jump = true;
    else if (recovering && fighter.upSpecialReady && fighter.vy > -2) { input.special = true; input.upModifier = true; }
    else if (fighter.heldItem && Math.abs(opponent.x - fighter.x) < 280 && Math.abs(opponent.y - fighter.y) < 100) {
      fighter.facing = opponent.x < fighter.x ? -1 : 1;
      input.punch = true;
    } else if (Math.abs(opponent.x - fighter.x) < 52 && Math.abs(opponent.y - fighter.y) < 55) {
      input.left = input.right = false;
      fighter.facing = opponent.x < fighter.x ? -1 : 1;
      if (opponent.action !== 'none' && fighter.grounded && this.random() < Math.min(0.85, level * 0.06)) input.shield = true;
      else { input.punch = true; input.upModifier = opponent.y < fighter.y - 20; }
    } else if (Math.abs(opponent.x - fighter.x) < (fighter.character === 'strawberry' ? 175 : 380) && Math.abs(opponent.y - fighter.y) < 35 && this.random() < Math.min(0.95, 0.3 + level * 0.07)) input.special = true;
    if (fighter.grounded && standing?.oneWay && opponent.y > fighter.y + 60 && !outside) input.down = true;
    return input;
  }
}
