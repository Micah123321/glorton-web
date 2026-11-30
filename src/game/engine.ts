import type {CombatObserver} from './combat-stats';
import {getForm,normalizeForm,formsFor} from './forms';
import {FormRuntime} from './skill-runtime';
import {cpuLandingEvasion,type LandingPlan} from './ai-landing-evasion';
import {cpuCeilingEscape,filterCpuCeilingInput} from './ai-ceiling';
import {CPU_DIFFICULTIES,cpuDecisionMs,cpuDifficulty} from './difficulty';
import {cloneForm,hitMeta,type FormEntity,type FormCast,type HitMeta,type AttackTag} from './skill-definitions';
import {visible as formVisible} from './deployables';
import { CHARACTER, STEP_MS, idleInput } from './model';
import {SUPER_CINEMATIC_MS} from './super-cues';
import type { Action, CharacterId, CombatEvent, ControlInput, Effect, Explosion, Fighter, Item, ItemKind, MatchConfig, Platform, Projectile, ProjectileVolley, Ranking, SpecialField, SuperAttack, SuddenDeathState } from './model';
import { getStage, platformsAt } from './stage';
import {planPlatformRoute,type NavigationRoute} from './ai-navigation';
import {teamTargetBias,teamSupportX} from './ai-teamplay';
import { DEFENSE, HIT_REACTION, SUPER_TEMPO, shieldCost, hitstunDuration, KNOCKDOWN, BOOM_TRIGGER_COOLDOWN_MS, MOVEMENT_SPEED_SCALE, actionSpeed, COFFEE_SPECIAL, AIR_DOWN_SPECIAL, UPPERCUT_JUMP_WINDOW_MS, DOWN_SPECIALS, SUPER_SPECIALS, SUPER_KNOCKBACK_SCALE, STRAWBERRY_BEAM, TRASH_SCATTER, PENCIL_FAN_MAX_HITS, SWORD_RAIN, ITEM_SPAWNS, PEACH_ROCKET_SOCKET, PROJECTILE_RULES, SPECIAL_SHOTS, UPPER_MOTION, UPPER_ATTACKS } from './combat-rules';

// Independent TS implementation. Coordinates are feet positions, velocities are per 25ms step.
// Legacy movement 4, gravity .5 and jumps -9; defense tuning lives in combat-rules.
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
  special: 15, upSpecial: 10, downSpecial: 24, superSpecial: 15, backThrow: 7, getup: 10, dodge: 13,
};
const WINDOWS: Partial<Record<Action, readonly [number, number]>> = {
  punch: [3, 5], runPunch: [4, 8], airPunch: [3, 7], uppercut: [3, 6],
  special: [9, 14], upSpecial: [3, 9], getup: [3, 7],
};
interface Hit {cpuSwing?:boolean; meta?:HitMeta;tag?:AttackTag;origin?:{x:number;y:number};soft?:boolean; attacker: Fighter; victim: Fighter; damage: number; power: number; angle: number; force?: boolean; electricMs?: number; volley?: ProjectileVolley; volleyHits?:number; melee?:boolean; knockbackScale?:number; superHit?:boolean }
interface CpuBout {target:number;attempts:number;lastHit:number;anchor:number;enemyAnchor:number;since:number;restUntil:number;stepX?:number;stepUntil:number;floor?:string;}
interface Memory { bout?:CpuBout; launchedAtMs?:number; landingPlan?:LandingPlan; previous: ControlInput; downMs: number; groundJumpAtMs?:number; getupRequested?:boolean; boomReadyAtMs?:number; aiShieldUntilMs?:number; shieldBroken: boolean; defenseLockMs?:number; shieldBreakMs?:number; creditExpiresMs?:number; launchSpeed?:number; diOffset?:number; lastSuperCastMs?:number; navigation?:NavigationRoute; navigationRetryMs?:number; recoveryPlatformId?:string; buffered?:{punch:boolean;special:boolean;jump:boolean;shield?:boolean;dodgeDirection?:-1|0|1;superPressed?:boolean;upModifier:boolean;downModifier:boolean;superDirection:-1|0|1;expiresMs:number;formCastId?:number;formChannel?:'down'|'ultimate'}; travelX?: number; travelY?: number; nextVy?: number }
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

type SnapshotProjectile = Omit<Projectile, 'volley'> & { volleyId?: number };
type SnapshotSuperAttack = Omit<SuperAttack, 'volley'> & { volleyId?: number };

/** Frame-boundary state. Table indices preserve shared volley hit budgets over JSON. */
export interface EngineSnapshot {
  version: 5;
  formEntities:FormEntity[];
  formCasts:FormCast[];
  stepMs: number;
  config: MatchConfig;
  fighters: Fighter[];
  platforms: Platform[];
  projectiles: SnapshotProjectile[];
  superAttacks: SnapshotSuperAttack[];
  volleys: ProjectileVolley[];
  specialFields: SpecialField[];
  explosions: Explosion[];
  effects: Effect[];
  phase: 'countdown' | 'playing' | 'finished';
  timeMs: number;
  countdownMs: number;
  winner: number | null;
  paused: boolean;
  items: Item[];
  remainingMs: number;
  enduranceLevel: number;
  enduranceKills: number;
  enduranceStage: number;
  enduranceStageNoticeMs: number;
  enduranceStageHeal: number;
  suddenDeath: SuddenDeathState | null;
  tutorialStep: number;
  winners: number[];
  winningTeam: number | null;
  itemClockMs: number;
  serial: number;
  randomState: number;
  memory: Memory[];
  previousPositions: [number, {x:number;y:number}][];
  muzzleOrigins: [number, {x:number;y:number}][];
}

function copySnapshot(state: EngineSnapshot, ownedProjectiles=false): EngineSnapshot {
  const config = {...state.config, characters:[...state.config.characters]};
  if (config.forms) config.forms = [...config.forms];
  if (config.ai) config.ai = [...config.ai];
  if (config.aiLevels) config.aiLevels = [...config.aiLevels];
  if (config.skins) config.skins = [...config.skins];
  if (config.teams) config.teams = [...config.teams];
  // Copy every mutable branch explicitly; optional keys and undefined stay intact.
  return {
    ...state, config, formEntities:cloneForm(state.formEntities),formCasts:cloneForm(state.formCasts),
    fighters:state.fighters.map(fighter => ({...fighter, ...(fighter.formState===undefined?{}:{formState:cloneForm(fighter.formState)}),actionHit:[...fighter.actionHit]})),
    platforms:state.platforms.map(platform => ({...platform})),
    projectiles:ownedProjectiles?state.projectiles:state.projectiles.map(projectile => ({...projectile,...(projectile.meta===undefined?{}:{meta:cloneForm(projectile.meta)})})),
    superAttacks:ownedProjectiles?state.superAttacks:state.superAttacks.map(attack => ({...attack, hitIds:[...attack.hitIds]})),
    volleys:state.volleys.map(volley => ({...volley, targets:volley.targets.map(target => ({...target}))})),
    specialFields:state.specialFields.map(field => ({...field, hitIds:[...field.hitIds]})),
    explosions:state.explosions.map(explosion => ({...explosion,...(explosion.meta===undefined?{}:{meta:cloneForm(explosion.meta)}), hitIds:[...explosion.hitIds]})),
    effects:state.effects.map(effect => ({...effect})),
    items:state.items.map(item => item.hitIds ? {...item, hitIds:[...item.hitIds]} : {...item}),
    winners:[...state.winners],
    suddenDeath:state.suddenDeath ? {...state.suddenDeath,participants:[...state.suddenDeath.participants]} : null,
    memory:state.memory.map(memory => {
      const copy = {...memory, previous:{...memory.previous}};
      if (memory.buffered) copy.buffered = {...memory.buffered};
      if (memory.bout) copy.bout = {...memory.bout};
      if(memory.landingPlan)copy.landingPlan={...memory.landingPlan};
      if (memory.navigation) copy.navigation = {...memory.navigation, leg:{...memory.navigation.leg}};
      return copy;
    }),
    previousPositions:state.previousPositions.map(([id, position]) => [id, {...position}]),
    muzzleOrigins:state.muzzleOrigins.map(([id, position]) => [id, {...position}]),
  };
}

export class ArenaEngine {
  public config: MatchConfig;
  public fighters: Fighter[];
  public platforms: Platform[];
  public projectiles: Projectile[] = [];
  public specialFields: SpecialField[] = [];
  public formEntities:FormEntity[]=[];
  public formCasts:FormCast[]=[];
  private readonly formRuntime:FormRuntime;
  public superAttacks: SuperAttack[] = [];
  public explosions: Explosion[] = [];
  public effects: Effect[] = [];
  public events: CombatEvent[] = [];
  public combatObserver?: CombatObserver;
  public phase: 'countdown' | 'playing' | 'finished' = 'countdown';
  public timeMs = 0;
  public countdownMs = 3000;
  public winner: number | null = null;
  private pauseState = false;
  public get paused(){return this.pauseState;}
  public set paused(value:boolean){
    this.pauseState=value;
    if(value)for(const memory of this.memory??[]){memory.buffered=undefined;if(memory.getupRequested)memory.getupRequested=false;}
  }
  public items: Item[] = [];
  public remainingMs = 0;
  public enduranceLevel = 1;
  public enduranceKills = 0;
  public enduranceStage = 1;
  public enduranceStageNoticeMs = 0;
  public enduranceStageHeal = 0;
  public suddenDeath: SuddenDeathState | null = null;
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
  private stepping = false;

  public readonly stepMs: number;
  private readonly dt: number;

  constructor(config: MatchConfig, stepMs = STEP_MS) {
    if (stepMs !== STEP_MS && stepMs !== LEGACY_STEP_MS) throw new RangeError('stepMs must be 1000/60, or 25 for legacy regression');
    if (config.characters.length < 2 || config.characters.length > 4) throw new RangeError('matches require 2 to 4 fighters');
    const engine=this;
    this.formRuntime=new FormRuntime({
      get fighters(){return engine.fighters;},get projectiles(){return engine.projectiles;},get platforms(){return engine.platforms;},get timeMs(){return engine.timeMs;},get stepMs(){return engine.stepMs;},get bounds(){return engine.bounds;},get gravity(){return getStage(engine.config.stage).gravity??.5;},
      get formEntities(){return engine.formEntities;},set formEntities(value){engine.formEntities=value;},
      get formCasts(){return engine.formCasts;},set formCasts(value){engine.formCasts=value;},
      nextId:()=>++this.serial,opponent:(a,b)=>this.isOpponent(a,b),eligible:(a,b)=>this.projectileTarget(a,b),
      impact:(f,part,x,y,radius)=>{this.effects.push({id:++this.serial,kind:'formImpact',owner:f.id,character:f.character,form:f.form,effectTag:part,x,y,ageMs:0,lifeMs:260,color:getForm(f.character,f.form).color,size:radius,facing:f.facing});},
      hit:hit=>{const before=hit.victim.damage;this.hit(hit);return hit.victim.damage>before;},
      start:(f,a)=>this.start(f,a),finish:f=>this.finishAction(f),cinematic:f=>this.startSuper(f),frozen:f=>this.effects.some(e=>e.kind==='superCast'&&e.owner===f.id),
    });
    this.stepMs = stepMs;
    this.dt = stepMs / LEGACY_STEP_MS;
    this.config = { ...config, characters: [...config.characters], stocks: Math.max(1, Math.floor(config.stocks || 3)) };
    this.config.stage ??= 'rooftop';
    this.config.rule = config.mode === 'endurance' ? 'stock' : config.rule ?? 'stock';
    this.config.ai = config.characters.map((_, id) => config.mode === 'endurance' ? id > 0 : config.ai?.[id] ?? (config.mode === 'solo' && id > 0));
    this.config.aiLevels = config.characters.map((_, id) => config.mode === 'endurance' && id > 0 ? 1 : clamp(config.aiLevels?.[id] ?? 5, 1, 20));
    this.config.teams = config.mode === 'endurance' ? config.characters.map((_, id) => id === 0 ? 0 : 1) : config.teams ? [...config.teams] : undefined;
    this.config.skins = config.skins ? [...config.skins] : undefined;
    this.config.forms=config.characters.map((c,id)=>normalizeForm(c,config.forms?.[id]));
    this.config.itemFrequency = Math.round(clamp(config.itemFrequency ?? 0, 0, 5));
    if (this.config.rule === 'time' && config.mode !== 'tutorial') {
      this.config.timeLimitMs = config.timeLimitMs === 0 ? 0 : Math.max(this.stepMs, config.timeLimitMs ?? 120000);
      this.remainingMs = this.config.timeLimitMs;
    }
    this.randomState = config.seed >>> 0;
    this.platforms = platformsAt(0, this.config.stage);
    this.fighters = this.config.characters.map((character, id) => ({
      id, character, form:this.config.forms![id], ...this.spawnPoint(id), vx: 0, vy: 0, facing: id === 0 ? 1 : -1,
      grounded: false, jumpCount: 0, state: 'spawn', action: 'none', actionMs: 0, actionFrame: 0,
      damage: 0, combo: 2, stocks: config.mode === 'endurance' && id > 0 ? 1 : this.config.stocks, shield: 100, invulnerableMs: 3000,
      stunMs: 0, hitstopMs: 0, spawnMs: 600, downSpecialCooldownMs: 0, superSpecialCooldownMs: config.mode==='tutorial'?0:getForm(character,this.config.forms![id]).ultimateCooldownMs*SUPER_TEMPO.openingFraction, voidMs: 0, upSpecialReady: true, lastAttacker: null,
      kills: 0, deaths: 0, actionHit: [], fired: false, aiCooldownMs: 0,
      platformId: null, dropMs: 0, targetId: null, skin: config.skins?.[id], team: this.config.teams?.[id],
      score: 0, heldItem: null, starMs: 0, electricMs: 0, aiTargetId: null,
    }));
    this.memory = this.fighters.map(() => ({ previous: idleInput(), downMs: 0, shieldBroken: false }));
  }

  public exportState(): EngineSnapshot {
    if (this.stepping) throw new Error('Snapshots require a frame boundary');
    const volleys: ProjectileVolley[] = [];
    const indices = new Map<ProjectileVolley, number>();
    const volleyId = (volley: ProjectileVolley | undefined): number | undefined => {
      if (!volley) return undefined;
      let index = indices.get(volley);
      if (index === undefined) {
        index = volleys.length;
        indices.set(volley, index);
        volleys.push(volley);
      }
      return index;
    };
    const projectiles = this.projectiles.map(({volley, ...projectile}) => ({...projectile,...(projectile.meta===undefined?{}:{meta:cloneForm(projectile.meta)}), volleyId: volleyId(volley)}));
    const superAttacks = this.superAttacks.map(({volley, ...attack}) => ({...attack,hitIds:[...attack.hitIds], volleyId: volleyId(volley)}));
    return copySnapshot({
      version: 5, formEntities:this.formEntities,formCasts:this.formCasts,stepMs: this.stepMs, config: this.config, fighters: this.fighters,
      platforms: this.platforms, projectiles, superAttacks, volleys,
      specialFields: this.specialFields, explosions: this.explosions, effects: this.effects,
      phase: this.phase, timeMs: this.timeMs, countdownMs: this.countdownMs,
      winner: this.winner, paused: this.pauseState, items: this.items,
      remainingMs: this.remainingMs, enduranceLevel: this.enduranceLevel,
      enduranceKills: this.enduranceKills, tutorialStep: this.tutorialStep,
      enduranceStage:this.enduranceStage,enduranceStageNoticeMs:this.enduranceStageNoticeMs,enduranceStageHeal:this.enduranceStageHeal,suddenDeath:this.suddenDeath,
      winners: this.winners, winningTeam: this.winningTeam, itemClockMs: this.itemClockMs,
      serial: this.serial, randomState: this.randomState, memory: this.memory,
      previousPositions: [...this.previousPositions], muzzleOrigins: [...this.muzzleOrigins],
    },true);
  }

  public importState(state: EngineSnapshot): void {
    if (this.stepping) throw new Error('Snapshots require a frame boundary');
    if (state.version !== 5 || state.stepMs !== this.stepMs) throw new RangeError('Incompatible engine snapshot');
    const snapshot = copySnapshot(state);
    const volleyAt = (id: number | undefined): ProjectileVolley | undefined => {
      if (id === undefined) return undefined;
      if (!Number.isInteger(id) || id < 0 || id >= snapshot.volleys.length) throw new RangeError('Invalid volley reference');
      return snapshot.volleys[id];
    };
    const projectiles = snapshot.projectiles.map(({volleyId, ...projectile}) => ({...projectile, volley: volleyAt(volleyId)}));
    const superAttacks = snapshot.superAttacks.map(({volleyId, ...attack}) => ({...attack, volley: volleyAt(volleyId)}));
    this.config = snapshot.config;
    this.formEntities=snapshot.formEntities;this.formCasts=snapshot.formCasts;
    this.fighters = snapshot.fighters;
    this.platforms = snapshot.platforms;
    this.projectiles = projectiles;
    this.superAttacks = superAttacks;
    this.specialFields = snapshot.specialFields;
    this.explosions = snapshot.explosions;
    this.effects = snapshot.effects;
    this.phase = snapshot.phase;
    this.timeMs = snapshot.timeMs;
    this.countdownMs = snapshot.countdownMs;
    this.winner = snapshot.winner;
    // The pause setter drops buffered taps; restore its backing field instead.
    this.pauseState = snapshot.paused;
    this.items = snapshot.items;
    this.remainingMs = snapshot.remainingMs;
    this.enduranceLevel = snapshot.enduranceLevel;
    this.enduranceKills = snapshot.enduranceKills;
    this.enduranceStage = snapshot.enduranceStage ?? Math.floor(this.enduranceKills/5)+1;
    this.enduranceStageNoticeMs = snapshot.enduranceStageNoticeMs ?? 0;
    this.enduranceStageHeal = snapshot.enduranceStageHeal ?? 0;
    this.suddenDeath = snapshot.suddenDeath;
    this.tutorialStep = snapshot.tutorialStep;
    this.winners = snapshot.winners;
    this.winningTeam = snapshot.winningTeam;
    this.itemClockMs = snapshot.itemClockMs;
    this.serial = snapshot.serial;
    this.randomState = snapshot.randomState;
    this.memory = snapshot.memory;
    this.previousPositions = new Map(snapshot.previousPositions);
    this.muzzleOrigins = new Map(snapshot.muzzleOrigins);
    this.pendingGrabs = [];
    this.events.length = 0;
  }

  public stateHash(): string {
    const text = JSON.stringify(this.exportState(), (_key, value: unknown) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      const object = value as Record<string, unknown>;
      return Object.fromEntries(Object.keys(object).sort().map(key => [key, object[key]]));
    });
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return (hash >>> 0).toString(16).padStart(8, '0');
  }

  public step(inputs: ControlInput[] = []): void {
    if (this.stepping) throw new Error('Reentrant engine step');
    this.stepping = true;
    try {
      this.stepFrame(inputs);
    } finally {
      this.pendingGrabs = [];
      this.stepping = false;
    }
  }

  private stepFrame(inputs: ControlInput[]): void {
    if (this.paused) return;
    // Advance only the cut-in clock. This state is snapshotted for deterministic rollback.
    if(this.phase==='playing'&&this.effects.some(effect=>effect.kind==='superCast')){
      for(const f of this.fighters){
        const raw=inputs[f.id]??idleInput();
        if(!this.config.ai?.[f.id]&&f.form==='rocket_rider'&&f.formState?.ultimate?.phase==='windup')this.formRuntime.batchControl(f,raw,false,false);
        this.memory[f.id].previous={...raw};this.memory[f.id].buffered=undefined;
      }
      for(const effect of this.effects)if(effect.kind==='superCast')effect.ageMs=this.advanceTime(effect.ageMs);
      this.effects=this.effects.filter(effect=>effect.kind!=='superCast'||effect.ageMs+TIME_EPSILON<effect.lifeMs);
      return;
    }
    this.effects.forEach(effect => { effect.ageMs = this.advanceTime(effect.ageMs); });
    this.effects = this.effects.filter(effect => effect.ageMs + TIME_EPSILON < effect.lifeMs);
    if (this.phase === 'finished') return;
    if (this.phase === 'countdown') {
      this.countdownMs = subtract(this.countdownMs, this.stepMs);
      if (this.countdownMs === 0) this.phase = 'playing';
      return;
    }
    this.timeMs = this.advanceTime(this.timeMs);
    this.enduranceStageNoticeMs = subtract(this.enduranceStageNoticeMs,this.stepMs);
    this.explosions.forEach(explosion => { explosion.ageMs = this.advanceTime(explosion.ageMs); });
    this.explosions = this.explosions.filter(explosion => explosion.ageMs + TIME_EPSILON < explosion.lifeMs);
    this.previousPositions = new Map(this.fighters.map(f=>[f.id,{x:f.x,y:f.y}]));
    this.pendingGrabs = [];
    this.updatePlatforms();
    this.formRuntime.beginFrame();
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
      mem.defenseLockMs = subtract(mem.defenseLockMs??0,this.stepMs);
      mem.shieldBreakMs = subtract(mem.shieldBreakMs??0,this.stepMs);
      if(mem.creditExpiresMs!==undefined&&this.timeMs+TIME_EPSILON>=mem.creditExpiresMs){fighter.lastAttacker=null;mem.creditExpiresMs=undefined;}
      if(fighter.state==='shield'&&!fighter.grounded)fighter.state='air';
      const raw=controls[fighter.id],pending=mem.buffered;
      const recallEdge=raw.special&&(raw.specialPressed||!mem.previous.special)&&this.downIntent(raw)&&!raw.upModifier&&!raw.superPressed&&this.superDirection(raw)===0;
      const recallBuffered=pending?.special&&pending.formChannel==='down'&&pending.formCastId===fighter.formState?.down?.castId&&this.timeMs<=pending.expiresMs+TIME_EPSILON;
      const recalled=(recallEdge||recallBuffered)&&this.formRuntime.escapeReturn(fighter);
      if(recalled){
        mem.buffered=undefined;
        if(recalled==='returned'){
          delete mem.launchedAtMs;delete mem.landingPlan;
          mem.getupRequested=false;mem.downMs=0;mem.defenseLockMs=mem.shieldBreakMs=0;mem.diOffset=0;mem.launchSpeed=undefined;
          this.previousPositions.set(fighter.id,{x:fighter.x,y:fighter.y});
        }
        mem.previous={...raw};controls[fighter.id]={...raw,specialPressed:false};
      }
      const recallWaiting=!recalled&&fighter.form==='double_espresso'&&fighter.formState?.down?.phase==='ready'&&fighter.hitstopMs>0&&fighter.spawnMs<=0&&!['spawn','eliminated'].includes(fighter.state)&&(recallEdge||recallBuffered);
      if(fighter.formState?.root){controls[fighter.id]=idleInput();mem.buffered=undefined;}
      controls[fighter.id]=this.bufferedControl(fighter,controls[fighter.id]);
      if(recallWaiting)mem.buffered={punch:false,special:true,jump:false,upModifier:false,downModifier:true,superDirection:0,formChannel:'down',formCastId:fighter.formState!.down!.castId,expiresMs:recallBuffered?pending!.expiresMs:this.timeMs+150};
      fighter.invulnerableMs = subtract(fighter.invulnerableMs, this.stepMs);
      fighter.dropMs = subtract(fighter.dropMs, this.stepMs);
      if(fighter.form!=='thorn_queen')fighter.downSpecialCooldownMs = subtract(fighter.downSpecialCooldownMs, this.stepMs);
      fighter.superSpecialCooldownMs = subtract(fighter.superSpecialCooldownMs ?? 0, this.stepMs);
      fighter.starMs = subtract(fighter.starMs ?? 0, this.stepMs);
      fighter.electricMs = subtract(fighter.electricMs ?? 0, this.stepMs);
      if (fighter.hitstopMs > 0) {
        this.aimUpSpecial(fighter,controls[fighter.id]);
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
        fighter.shield = subtract(fighter.shield, DEFENSE.drainPer25Ms * this.dt);
        if (fighter.shield === 0) this.breakShield(fighter);
      } else fighter.shield = Math.min(100, fighter.shield + 0.1 * this.dt);
      if (!controls[fighter.id].shield && fighter.shield + TIME_EPSILON >= 10) mem.shieldBroken = false;
      if (fighter.state === 'grabbed') continue;
      active.add(fighter.id);
      if(this.effects.some(effect=>effect.kind==='superCast'&&effect.owner===fighter.id))continue;
      this.advanceAction(fighter);
      this.formRuntime.motion(fighter);
      this.move(fighter);
      this.stageHazards(fighter);
    }
    const hits: Hit[] = [];
    // Gather before applying so overlapping active windows can trade fairly.
    for (const fighter of this.fighters) if (active.has(fighter.id)) this.attack(fighter, hits);
    this.updateSuperAttacks(hits);
    this.updateSpecialFields(hits);
    this.updateProjectiles(hits);
    this.updateItems(hits);
    this.updateExplosions(hits);
    for (const hit of hits) {
      const before=hit.victim.damage;
      this.hit(hit);
      if(hit.victim.damage>before&&hit.attacker.form==='cold_brew'&&(hit.cpuSwing||hit.tag==='area'&&hit.meta?.source==='special'))this.formRuntime.frostHit(hit.attacker,hit.victim);
      const bout=hit.cpuSwing&&this.memory[hit.attacker.id]?.bout;
      if(bout&&bout.target===hit.victim.id&&hit.victim.damage>before){bout.attempts=0;bout.lastHit=bout.since=this.timeMs;}
    }
    this.formRuntime.tick();
    // Resolve grabs after ordinary simultaneous hits; a hit can interrupt either participant.
    const grabbed = new Set<number>();
    for (const {attacker,victim} of this.pendingGrabs) {
      if (!this.isOpponent(attacker,victim)||attacker.stocks<=0||victim.stocks<=0||this.formRuntime.ultimateProtected(victim)||grabbed.has(attacker.id)||grabbed.has(victim.id)||attacker.stunMs>0||victim.stunMs>0||!(['punch','runPunch'] as Action[]).includes(attacker.action)||(victim.voidMs??0)>0||victim.state==='thrown'||victim.state==='grabbed') continue;
      this.start(attacker,'backThrow');attacker.targetId=victim.id;this.releaseGrab(victim);
      this.formRuntime.interrupt(victim,true);victim.action='none';victim.actionMs=victim.actionFrame=0;victim.state='grabbed';victim.vx=victim.vy=0;victim.grounded=false;victim.platformId=null;
      this.memory[victim.id].groundJumpAtMs=undefined;
      delete this.memory[victim.id].launchedAtMs;delete this.memory[victim.id].landingPlan;
      grabbed.add(attacker.id);grabbed.add(victim.id);
    }
    for (const fighter of this.fighters) {
      if (fighter.stocks > 0 && fighter.action !== 'none' && fighter.actionMs + TIME_EPSILON >= this.actionDuration(fighter)) this.finishAction(fighter);
    }
    this.resolveStocks();
    if (this.phase === 'playing' && this.config.rule === 'time' && this.config.mode !== 'tutorial' && this.config.timeLimitMs !== 0 && !this.effects.some(effect=>effect.kind==='superCast')) {
      this.remainingMs = subtract(this.remainingMs, this.stepMs);
      if(this.suddenDeath)this.suddenDeath.remainingMs=this.remainingMs;
      if (this.remainingMs === 0) {if(this.suddenDeath)this.finish([]);else this.finishTimedMatch();}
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
          if(fighter.state==='shield')fighter.state='air';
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
    const jump=!!input.jump&&(!input.upModifier||!!input.punch)&&(!!input.jumpPressed||!mem.previous.jump);
    const direction=(Number(input.right)-Number(input.left)) as -1|0|1;
    const shield=input.shield&&(!mem.previous.shield||(input.left&&!mem.previous.left)||(input.right&&!mem.previous.right));
    const releasing=fighter.state==='shield'&&!input.shield;
    const busy=fighter.hitstopMs>0||fighter.action!=='none'||fighter.stunMs>this.stepMs||(mem.defenseLockMs??0)>0||releasing||(!fighter.grounded&&(shield||!!mem.buffered?.shield));
    if(punch||special||jump||shield){
      mem.buffered=busy?{punch,special,jump,shield,dodgeDirection:shield?direction:0,superPressed:!!input.superPressed,upModifier:input.upModifier,downModifier:this.downIntent(input),superDirection:special&&(input.superPressed||!input.upModifier&&this.downIntent(input))?this.superDirection(input):0,expiresMs:this.timeMs+150,...(special&&fighter.form&&fighter.form!=='classic'?(()=>{const channel=input.superPressed||this.downIntent(input)&&!input.upModifier&&this.superDirection(input)!==0?'ultimate':this.downIntent(input)&&!input.upModifier?'down':undefined;return channel?{formChannel:channel,formCastId:fighter.formState?.[channel]?.castId}:{};})():{})}:undefined;
      return input;
    }
    if(!busy&&mem.buffered){
      const pending=mem.buffered;mem.buffered=undefined;
      if(pending.formCastId!==undefined&&pending.formChannel&&fighter.formState?.[pending.formChannel]?.castId!==pending.formCastId)return input;
      // Replay action edges without replacing live crouch/fast-fall intent.
      mem.previous={...mem.previous,punch:false,special:false,...(pending.shield?{shield:false,left:false,right:false}:{})};
      return {...input,punch:pending.punch,special:pending.special,jump:pending.jump||input.jump,shield:!!pending.shield||input.shield,...(pending.shield?{left:pending.dodgeDirection===-1,right:pending.dodgeDirection===1}:{}),punchPressed:pending.punch,specialPressed:pending.special,jumpPressed:pending.jump,upModifier:pending.upModifier,downModifier:pending.downModifier,superDirection:pending.superDirection,superPressed:pending.superPressed};
    }
    return input;
  }

  private aimUpSpecial(fighter:Fighter,input:ControlInput):void {
    if(fighter.action!=='upSpecial'||fighter.formState?.root||fighter.stunMs>0||fighter.spawnMs>0||fighter.stocks<=0)return;
    const direction=Number(input.right)-Number(input.left);
    if(direction)fighter.facing=direction>0?1:-1;
  }

  private control(fighter: Fighter, input: ControlInput): void {
    if(fighter.formState?.root){fighter.vx=fighter.vy=0;return;}
    const mem = this.memory[fighter.id];
    const pressed = (key: keyof ControlInput) => input[key] && (!mem.previous[key] || (key==='punch'&&input.punchPressed) || (key==='special'&&input.specialPressed));
    if (fighter.state === 'down'&&(mem.shieldBreakMs??0)>0) return;
    if (fighter.state === 'down') {
      mem.downMs = this.advanceTime(mem.downMs);
      if(pressed('punch')||pressed('special'))mem.getupRequested=true;
      const duration=clamp(fighter.damage*KNOCKDOWN.perDamageMs,KNOCKDOWN.minMs,KNOCKDOWN.maxMs);
      // Remember an early tap until the recovery window, without changing skill cooldowns.
      if(mem.getupRequested&&mem.downMs+TIME_EPSILON>=KNOCKDOWN.attackReadyMs){
        mem.getupRequested=false;fighter.stunMs=0;
        fighter.invulnerableMs=Math.max(fighter.invulnerableMs,KNOCKDOWN.attackInvulnerableMs);
        this.start(fighter,'getup');
      }else if(mem.downMs+TIME_EPSILON>=duration){
        mem.getupRequested=false;fighter.stunMs=0;fighter.state=fighter.grounded?'idle':'air';
      }
      return;
    }
    if (fighter.stunMs > 0) {
      if(!fighter.grounded&&fighter.state==='thrown'){
        const decay=Math.pow(HIT_REACTION.airDecay,this.dt),previousOffset=mem.diOffset??0;
        const limit=Math.min(HIT_REACTION.diMaxSpeed,(mem.launchSpeed??Math.abs(fighter.vx))*HIT_REACTION.diFraction);
        const target=(Number(input.right)-Number(input.left))*limit;
        mem.diOffset=previousOffset+(target-previousOffset)*(1-Math.pow(0.8,this.dt));
        fighter.vx=(fighter.vx-previousOffset)*decay+mem.diOffset;
      }
      return;
    }
    if((mem.defenseLockMs??0)>0){fighter.vx*=Math.pow(0.65,this.dt);return;}
    const formEdge=!!pressed('special');
    if(this.formRuntime.batchControl(fighter,input,!!(input.jumpPressed||pressed('jump')),!!(formEdge&&input.superPressed))){mem.buffered=undefined;return;}
    const formChannel=input.superPressed||this.downIntent(input)&&!input.upModifier&&this.superDirection(input)!==0?'ultimate':this.downIntent(input)&&!input.upModifier?'down':null;
    if(fighter.form&&fighter.form!=='classic'&&formEdge&&formChannel){
      const specialState=fighter.formState?.[formChannel];
      if(fighter.action==='none'||specialState&&(specialState.phase==='stance')){
        const direction=(input.superDirection||Number(input.right)-Number(input.left)) as -1|0|1;
        if(this.formRuntime.input(fighter,formChannel,fighter.form==='magnetic_core'&&formChannel==='down'?0:direction)){mem.buffered=undefined;return;}
      }
    }
    if (fighter.action !== 'none') {
      this.aimUpSpecial(fighter,input);
      // Airborne ranged attacks can drift without redirecting the shot.
      if (!fighter.grounded && (fighter.action==='airPunch'||fighter.action==='special')) {
        const direction=Number(input.right)-Number(input.left);
        if(direction){
          if(fighter.action==='airPunch')fighter.facing=direction>0?1:-1;
          fighter.vx=direction*8*CHARACTER[fighter.character].speed*MOVEMENT_SPEED_SCALE;
        }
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
        fighter.vx = direction * 8 * CHARACTER[fighter.character].speed * MOVEMENT_SPEED_SCALE * DEFENSE.dodgeSpeedScale;
      } else {
        if (fighter.state !== 'shield') this.emit({ kind: 'shield', player: fighter.id });
        fighter.state = 'shield';
        fighter.vx = 0;
      }
      return;
    }
    if (fighter.state === 'shield') {
      fighter.state=fighter.grounded?'idle':'air';
      if(fighter.grounded){mem.defenseLockMs=DEFENSE.releaseMs;fighter.vx=0;return;}
    }
    if (direction) {
      fighter.facing = direction > 0 ? 1 : -1;
      fighter.vx = direction * 8 * CHARACTER[fighter.character].speed * MOVEMENT_SPEED_SCALE*this.formRuntime.moveScale(fighter);
    } else if (fighter.grounded) fighter.vx = this.formRuntime.moveScale(fighter)<1?fighter.vx*Math.pow(.82,this.dt):0;
    else {
      const decay = Math.pow(0.7, this.dt);
      const previousVx = fighter.vx;
      fighter.vx *= decay;
      if (Math.abs(fighter.vx) < 0.5) fighter.vx = 0;
      // Integrate the original geometric decay, including distance, in 25ms units.
      mem.travelX = fighter.vx === 0 ? 0 : previousVx * 0.7 * (1 - decay) / 0.3;
    }
    // Resolve the directional attack before crouch/drop-through or fast-fall.
    if (pressed('special') && input.superPressed) {
      if((fighter.superSpecialCooldownMs??0)<=0){const aim=input.superDirection||direction;if(aim)fighter.facing=aim>0?1:-1;this.startSuper(fighter);}
      return;
    }
    if (pressed('special') && this.downIntent(input) && !input.upModifier) {
      const superDirection=this.superDirection(input);
      if(superDirection!==0){
        if((fighter.superSpecialCooldownMs??0)<=0){fighter.facing=superDirection;this.startSuper(fighter);}
        return;
      }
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
      const freshGroundJump=mem.groundJumpAtMs!==undefined&&fighter.jumpCount===1&&this.timeMs-mem.groundJumpAtMs<=UPPERCUT_JUMP_WINDOW_MS+TIME_EPSILON;
      if(input.upModifier&&(fighter.grounded||freshGroundJump))this.start(fighter,'uppercut');
      else {
        if(input.upModifier&&input.jump&&!fighter.grounded)this.tryJump(fighter);
        this.start(fighter,!fighter.grounded?'airPunch':Math.abs(fighter.vx)>0?'runPunch':'punch');
      }
      return;
    }
    if(input.jump&&!input.upModifier)this.tryJump(fighter);
    fighter.state = fighter.grounded ? input.down ? 'crouch' : direction ? 'run' : 'idle' : 'air';
  }

  private tryJump(fighter:Fighter):void {
    if(!fighter.grounded&&!(fighter.jumpCount===1&&fighter.vy+TIME_EPSILON>=-3))return;
    this.memory[fighter.id].groundJumpAtMs=fighter.grounded?this.timeMs:undefined;
    fighter.jumpCount=fighter.grounded?1:2;fighter.grounded=false;fighter.platformId=null;fighter.vy=-9;
    this.emit({kind:'jump',player:fighter.id,x:fighter.x,y:fighter.y});
    this.effect('jump',fighter.x,fighter.y,250);
  }

  private start(fighter: Fighter, action: Action): void {
    const bout=this.memory[fighter.id].bout;
    if(bout&&!fighter.heldItem&&(action==='punch'||action==='runPunch'||action==='airPunch'||action==='uppercut'))bout.attempts++;
    this.memory[fighter.id].groundJumpAtMs=undefined;
    fighter.action = action;
    fighter.state = action === 'dodge' ? 'dodge' : 'attack';
    fighter.actionMs = 0;
    fighter.actionFrame = 1;
    fighter.actionHit = [];
    fighter.fired = false;
    fighter.targetId = null;
    if (fighter.grounded && action !== 'dodge' && action !== 'runPunch') fighter.vx = 0;
    if (action === 'airPunch' && fighter.vy > -5) fighter.vy -= 5;
    if (['punch', 'runPunch', 'airPunch', 'uppercut'].includes(action)) {this.throwHeldItem(fighter, action);this.formRuntime.onBasicAttack(fighter);}
    if (['punch', 'runPunch', 'airPunch', 'uppercut', 'getup', 'backThrow'].includes(action)) this.emit({ kind: 'punch', player: fighter.id });
  }

  private length(fighter: Fighter): number {
    if(fighter.form&&fighter.form!=='classic'&&(fighter.action==='downSpecial'||fighter.action==='superSpecial'))return 24;
    if (fighter.action === 'downSpecial') return DOWN_SPECIALS[fighter.character].frames;
    if (fighter.action === 'special') return CHARACTER[fighter.character].specialFrames;
    if (fighter.action === 'upSpecial') return fighter.character==='strawberry'?UPPER_ATTACKS.strawberry.frames:CHARACTER[fighter.character].upFrames;
    return LENGTHS[fighter.action];
  }

  private actionDuration(fighter:Fighter):number {
    if(fighter.form&&fighter.form!=='classic'&&(fighter.action==='downSpecial'||fighter.action==='superSpecial'))return Infinity;
    if(fighter.action==='superSpecial')return fighter.character==='strawberry'?SUPER_SPECIALS.strawberry.durationMs:fighter.character==='trash'?1450:fighter.character==='default'?300:450;
    // Original Animate releases control on entering the last authored frame.
    return (this.length(fighter)-(fighter.action==='downSpecial'?0:1))*FRAME_MS/actionSpeed(fighter.action);
  }

  private advanceAction(fighter: Fighter, clockOnly=false): void {
    if (fighter.action === 'none') return;
    fighter.actionMs = this.advanceTime(fighter.actionMs);
    fighter.actionFrame = Math.min(this.length(fighter), Math.floor((fighter.actionMs * actionSpeed(fighter.action) + TIME_EPSILON) / FRAME_MS) + 1);
    if(clockOnly)return;
    if(fighter.form&&fighter.form!=='classic'&&(fighter.action==='downSpecial'||fighter.action==='superSpecial'))return;
    if(fighter.action==='dodge'&&fighter.actionMs+TIME_EPSILON>=DEFENSE.dodgeInvulnerableMs)fighter.vx*=Math.pow(0.65,this.dt);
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
        const fixed = (getStage(this.config.stage).gravity??0.5) / (1 - motion.damping);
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
    if (!fighter.grounded && fighter.action !== 'dodge' && fighter.action !== 'downSpecial' && fighter.action !== 'superSpecial') fighter.jumpCount = 3;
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
    if(fighter.formState?.root){fighter.vx=fighter.vy=0;return;}
    if(fighter.formState?.ultimate?.skillId==='magnetic_core'&&fighter.formState.ultimate.phase==='dash'){fighter.vx=fighter.vy=0;return;}
    if(fighter.form==='rocket_rider'&&fighter.formState?.ultimate?.phase==='hold'){fighter.vx=fighter.vy=0;return;}
    if(this.moveSuper(fighter))return;
    const oldX = fighter.x;
    const oldY = fighter.y;
    const mem = this.memory[fighter.id];
    const slowFall=!fighter.grounded&&fighter.action==='downSpecial'&&fighter.state==='attack'&&fighter.stunMs<=0;
    const maxFallSpeed=slowFall?AIR_DOWN_SPECIAL.maxFallSpeed:6;
    if(slowFall)fighter.vy=Math.min(fighter.vy,maxFallSpeed);
    let nextVy = slowFall?undefined:mem.nextVy;
    const pull = this.vortexPull(fighter);
    let x = oldX + (mem.travelX ?? fighter.vx * this.dt) + pull * this.dt;
    const accelerating = (slowFall||this.dt !== 1) && !fighter.grounded && fighter.vy < maxFallSpeed;
    const gravity=getStage(this.config.stage).gravity??0.5;
    const gravityTime = accelerating ? Math.min(this.dt, (maxFallSpeed - fighter.vy) / gravity) : 0;
    // Fractional explicit-Euler steps preserve the 25ms jump arc, not just velocity.
    const travelY = accelerating
      ? fighter.vy * gravityTime + gravity * 0.5 * gravityTime * (gravityTime - 1) + maxFallSpeed * (this.dt - gravityTime)
      : fighter.vy * this.dt;
    // Apply the cap to displacement too; cached up-special motion must not bypass it.
    let y = oldY + (slowFall?travelY:mem.travelY ?? travelY);
    // Swept, axis-separated solid collision prevents tunnelling at high knockback.
    for (const p of this.platforms) {
      if (p.oneWay || oldY <= p.y + 0.01 || oldY - HEIGHT >= p.y + p.height) continue;
      if (x > oldX && oldX + HALF_WIDTH <= p.x + 0.01 && x + HALF_WIDTH > p.x) {
        x = Math.min(x, p.x - HALF_WIDTH);
        fighter.vx = fighter.state === 'thrown' ? -fighter.vx * DEFENSE.wallBounce : 0;
      } else if (x < oldX && oldX - HALF_WIDTH >= p.x + p.width - 0.01 && x - HALF_WIDTH < p.x + p.width) {
        x = Math.max(x, p.x + p.width + HALF_WIDTH);
        fighter.vx = fighter.state === 'thrown' ? -fighter.vx * DEFENSE.wallBounce : 0;
      }
    }
    let floor: Platform | undefined;
    for (const p of this.platforms) {
      if (x + HALF_WIDTH <= p.x || x - HALF_WIDTH >= p.x + p.width) continue;
      if (p.oneWay && fighter.dropMs > 0) continue;
      // Carried feet already use the new surface; airborne crossings still compare
      // against the previous height so rising platforms can catch falling fighters.
      const carried=fighter.grounded&&fighter.platformId===p.id;
      const oldSurface=carried?p.y:Math.abs(p.dy)<=50?p.y-p.dy:p.y;
      if (fighter.vy >= 0 && oldY <= oldSurface + 0.15 && y >= p.y && (!floor || p.y < floor.y)) floor = p;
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
        this.memory[fighter.id].getupRequested = Boolean(this.memory[fighter.id].buffered?.punch||this.memory[fighter.id].buffered?.special);
        this.memory[fighter.id].buffered = undefined;
        this.effect('hit', x, fighter.y, 200);
      }
      fighter.grounded = true;
      fighter.platformId = floor.id;
      delete mem.launchedAtMs;delete mem.landingPlan;
      mem.recoveryPlatformId = undefined;
      mem.groundJumpAtMs = undefined;
      fighter.vy = 0;
      fighter.jumpCount = 0;
      if (fighter.action !== 'upSpecial') fighter.upSpecialReady = true;
      fighter.combo = 2;
      mem.diOffset=0;
      if(fighter.lastAttacker!==null&&mem.creditExpiresMs===undefined)mem.creditExpiresMs=this.timeMs+HIT_REACTION.creditGraceMs;
    } else {
      if (fighter.grounded && fighter.jumpCount === 0) fighter.jumpCount = 1;
      fighter.grounded = false;
      fighter.platformId = null;
      if(fighter.state==='shield')fighter.state='air';
      if (nextVy !== undefined) fighter.vy = nextVy;
      else if (slowFall||fighter.vy !== 8) fighter.vy = Math.min(maxFallSpeed, fighter.vy + gravity * this.dt);
    }
  }

  private stageHazards(fighter:Fighter):void {
    if((fighter.voidMs??0)>0)return;
    for(const hazard of getStage(this.config.stage).hazards){
      if(fighter.x+HALF_WIDTH<=hazard.x||fighter.x-HALF_WIDTH>=hazard.x+hazard.width||fighter.y<=hazard.y||fighter.y-HEIGHT>=hazard.y+hazard.height)continue;
      if(hazard.kind==='wind'){
        // World.CollisionDetect's Killer region carries a falling fighter to the right.
        fighter.x+=30*this.dt;fighter.vy=0;
      }else{
        const mem=this.memory[fighter.id];
        if(fighter.stocks<=0||fighter.spawnMs>0||fighter.invulnerableMs>0||(fighter.starMs??0)>0||fighter.state==='dodge'||fighter.action==='dodge'||this.timeMs+TIME_EPSILON<(mem.boomReadyAtMs??0))continue;
        mem.boomReadyAtMs=this.timeMs+BOOM_TRIGGER_COOLDOWN_MS;
        this.explode(fighter,fighter.x,fighter.y,4);
        this.explosions[this.explosions.length-1].environmental=true;
      }
    }
  }

  private attack(attacker: Fighter, hits: Hit[]): void {
    if (attacker.action === 'none' || attacker.stocks <= 0) return;
    if(attacker.action==='special'&&attacker.character==='strawberry')for(const effect of this.effects)if(effect.kind==='beam'&&effect.owner===attacker.id){effect.x=attacker.x+attacker.facing*20;effect.y=attacker.y-24;effect.facing=attacker.facing;}
    const frame = attacker.actionFrame;
    if (attacker.action === 'superSpecial') return;
    if (attacker.action === 'downSpecial'&&attacker.form&&attacker.form!=='classic')return;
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
    this.formRuntime.strikeDevices(attacker,'action:'+attacker.id+':'+Math.round(this.timeMs-attacker.actionMs)+':'+attacker.action,e=>special?attacker.character==='strawberry'?Math.round(STRAWBERRY_BEAM.nearDamage+(STRAWBERRY_BEAM.farDamage-STRAWBERRY_BEAM.nearDamage)*clamp(((e.x-attacker.x)*attacker.facing-STRAWBERRY_BEAM.near)/(STRAWBERRY_BEAM.range-STRAWBERRY_BEAM.near),0,1)):10:upper?upperRule?.damage??20:attacker.action==='airPunch'||attacker.action==='uppercut'?10:5,e=>{
      const forward=(e.x-attacker.x)*attacker.facing,vertical=e.y-(attacker.y-20);
      return forward>=(special?0:-20)&&forward<=(special&&attacker.character==='strawberry'?220:upper?65:52)&&Math.abs(vertical)<=(upper?90:35)&&formVisible(this.platforms,attacker.x,attacker.y-20,e.x,e.y);
    });
    const prism=special&&attacker.character==='strawberry'?this.formRuntime.mirror(attacker,STRAWBERRY_BEAM.range):undefined;
    if (attacker.action === 'special' && attacker.character === 'strawberry' && !attacker.fired) {
      attacker.fired = true;
      this.effect('beam', attacker.x + attacker.facing * 20, attacker.y - 24, 200, STRAWBERRY_BEAM.range - STRAWBERRY_BEAM.near, attacker.facing);
      this.effects[this.effects.length-1].owner=attacker.id;
      this.emit({ kind: 'shoot', player: attacker.id });
    }
    if (['punch','runPunch','airPunch','uppercut'].includes(attacker.action)) this.pickupItem(attacker);
    for (const victim of this.fighters) {
      const rescuable=victim.state==='grabbed'&&this.fighters.some(captor=>captor.id!==attacker.id&&captor.targetId===victim.id&&captor.formState?.ultimate?.skillId==='scrap_fortress'&&captor.formState.ultimate.phase==='hold');
      if (!this.isOpponent(attacker, victim) || (victim.starMs ?? 0) > 0 || victim.id === attacker.id || victim.stocks <= 0 || attacker.actionHit.includes(victim.id) || victim.invulnerableMs > 0 || (victim.voidMs??0)>0 || victim.state === 'spawn' || victim.state === 'grabbed'&&!rescuable || this.downProtected(victim) || this.dodgeProtected(victim)) continue;
      const forward = (victim.x - attacker.x) * attacker.facing;
      const vertical = victim.y - attacker.y;
      let damage = 5, power = 3, angle = 45 * attacker.facing, electricMs = 0;
      if (attacker.action === 'special' && attacker.character === 'default') {
        if (forward < -10 || forward > 48 || Math.abs(vertical) > 35) continue;
        damage = 10; power = 2.5; electricMs = 100;
      } else if (attacker.action === 'special') {
        const rule=STRAWBERRY_BEAM;
        if (forward <= rule.near || forward > (prism?Math.min(rule.range,(prism.x-attacker.x)*attacker.facing):rule.range) || Math.abs(vertical) > 30) continue;
        if (!this.fieldVisible(attacker.x,attacker.y-24,victim)) continue;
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
        if (forward < 0 && !rescuable && !this.formRuntime.ultimateProtected(victim) && (attacker.action === 'punch' || attacker.action === 'runPunch')) {
          this.pendingGrabs.push({attacker,victim});
          return;
        }
      }
      attacker.actionHit.push(victim.id);
      hits.push({ attacker, victim, damage, power, angle, electricMs, melee:!special||attacker.character==='default',cpuSwing:!special&&!upper });
    }
  }

  private downIntent(input:ControlInput):boolean {
    // Event-sampled inputs own their modifier; legacy direct controls still use held down.
    return input.superDirection!==undefined?Boolean(input.downModifier??input.down):Boolean(input.downModifier||input.down);
  }

  private superDirection(input:ControlInput):-1|0|1 {
    return input.superDirection??(Number(input.right)-Number(input.left)) as -1|0|1;
  }

  private startSwordRain(owner:Fighter,superSkill:boolean):void {
    const rain=SWORD_RAIN,rule=superSkill?SUPER_SPECIALS.aubergine:DOWN_SPECIALS.aubergine;
    const volley:ProjectileVolley={maxHits:superSkill?rain.count*Math.ceil(rain.durationMs/rain.superIntervalMs):PENCIL_FAN_MAX_HITS,firstHitDamage:rule.damage,followupDamage:superSkill?SUPER_SPECIALS.aubergine.followupDamage:rain.followupDamage,aggregateImpact:true,targets:[]};
    this.superAttacks.push({id:++this.serial,kind:'swordRain',owner:owner.id,character:'aubergine',x:owner.x+(superSkill?24:rain.forward)*owner.facing,y:owner.y-(superSkill?rain.superHeight:rain.height),vx:0,vy:0,facing:owner.facing,ageMs:0,lifeMs:rain.durationMs,radius:(superSkill?rain.superSpacing:rain.spacing)*(rain.count-1)/2,range:rain.height,hitIds:[],volley,rainSuper:superSkill,wavesEmitted:0,startedAtMs:this.timeMs});
  }

  private updateSwordRain(attack:SuperAttack):boolean {
    const rain=SWORD_RAIN,rule=attack.rainSuper?SUPER_SPECIALS.aubergine:DOWN_SPECIALS.aubergine;
    if(attack.rainSuper&&attack.wavesEmitted===0)attack.startedAtMs=this.timeMs;
    attack.ageMs=this.timeMs-attack.startedAtMs!;
    if(attack.ageMs+TIME_EPSILON>=attack.lifeMs)return false;
    // Absolute wave indices keep both simulation rates and restored snapshots in sync.
    while((attack.wavesEmitted??0)*(attack.rainSuper?rain.superIntervalMs:rain.intervalMs)<=attack.ageMs+TIME_EPSILON){
      for(let i=0;i<rain.count;i++)this.projectiles.push({id:++this.serial,kind:'pencil',owner:attack.owner,x:attack.x+(attack.rainSuper?0:(i-(rain.count-1)/2)*rain.spacing*attack.facing),y:attack.y+(attack.rainSuper?(i-(rain.count-1)/2)*rain.superSpacing:0),vx:attack.rainSuper?rain.speed*attack.facing:0,vy:attack.rainSuper?0:rain.speed,ageMs:0,lifeMs:rain.durationMs,expiresAtMs:attack.startedAtMs!+attack.lifeMs,damage:rule.damage,power:rule.power,gravity:0,angle:attack.rainSuper?65:65*attack.facing,downSpecial:true,volley:attack.volley,rainSuper:attack.rainSuper,knockbackScale:attack.rainSuper?SUPER_KNOCKBACK_SCALE:1});
      attack.wavesEmitted=(attack.wavesEmitted??0)+1;
    }
    return true;
  }

  private startSuper(owner:Fighter):void {
    const rule=SUPER_SPECIALS[owner.character];
    const form=getForm(owner.character,owner.form);
    const recent=this.memory.some(mem=>mem.lastSuperCastMs!==undefined&&this.timeMs-mem.lastSuperCastMs<SUPER_TEMPO.chainWindowMs);
    const simultaneous=this.effects.find(effect=>effect.kind==='superCast'&&effect.castAtMs===this.timeMs);
    const cinematicMs=simultaneous?.lifeMs??(recent?SUPER_TEMPO.chainCinematicMs:SUPER_CINEMATIC_MS);
    this.memory[owner.id].lastSuperCastMs=this.timeMs;
    owner.superSpecialCooldownMs=form.ultimateCooldownMs;
    this.start(owner,'superSpecial');
    this.effects.push({id:++this.serial,kind:'superCast',x:owner.x,y:owner.y,ageMs:0,lifeMs:cinematicMs,castAtMs:this.timeMs,color:rule.color,character:owner.character,owner:owner.id,skin:owner.skin??['red','blue','green','orange'][owner.id%4],facing:owner.facing});
    this.emit({kind:'superCast',player:owner.id,character:owner.character,x:owner.x,y:owner.y});
    owner.vx=owner.vy=0;
    this.memory[owner.id].travelX=this.memory[owner.id].travelY=undefined;
    if(form.id!=='classic')return;
    if(owner.character==='aubergine'){this.startSwordRain(owner,true);return;}
    const kind:SuperAttack['kind']=owner.character==='strawberry'?'beam':owner.character==='peach'?'rocket':owner.character==='default'?'electricDash':owner.character==='trash'?'void':'coffeeBomb';
    const attack:SuperAttack={id:++this.serial,kind,owner:owner.id,character:owner.character,x:owner.x,y:owner.y-20,vx:0,vy:0,facing:owner.facing,ageMs:0,lifeMs:rule.durationMs,radius:rule.radius,range:rule.range,hitIds:[]};
    if(kind==='void'){
      owner.voidMs=1000;attack.lifeMs=1000;
      const p=this.platforms.find(p=>p.id===owner.platformId);
      attack.platformId=p?.id??null;attack.offsetX=owner.x-(p?.x??0);attack.offsetY=owner.y-20-(p?.y??0);
    }else if(kind==='coffeeBomb'){
      attack.charging=true;attack.lifeMs+=rule.windupMs;attack.distance=0;
      owner.grounded=false;owner.platformId=null;
    }else if(kind==='rocket'){attack.vx=16*owner.facing;attack.y=owner.y-28;}
    else if(kind==='electricDash'){attack.vx=35*owner.facing;attack.distance=0;}
    this.superAttacks.push(attack);
  }

  // Void anchors are independent of knockback and platform wrap teleports.
  private anchorVoid(attack:SuperAttack,owner:Fighter):void {
    const p=this.platforms.find(p=>p.id===attack.platformId);
    if(p&&Math.abs(p.dx)<=50&&Math.abs(p.dy)<=50){attack.x=p.x+attack.offsetX!;attack.y=p.y+attack.offsetY!;}
    else attack.platformId=null;
    owner.x=attack.x;owner.y=attack.y+20;owner.vx=owner.vy=0;
    owner.grounded=!!attack.platformId;owner.platformId=attack.platformId??null;
  }

  private moveSuper(owner:Fighter):boolean {
    const attack=this.superAttacks.find(a=>a.owner===owner.id&&(a.kind==='void'||a.kind==='electricDash'||a.charging));
    if(!attack)return false;
    if(attack.kind==='void'){this.anchorVoid(attack,owner);return true;}
    if(owner.action!=='superSpecial')return false;
    if(attack.kind==='electricDash'){owner.vx=owner.vy=0;return true;}
    const dy=-Math.min(100-(attack.distance??0),100*this.stepMs/SUPER_SPECIALS.coffee.windupMs);
    let fraction=1;
    for(const p of this.platforms){
      if(p.oneWay)continue;
      const t=this.segmentBox(owner.x,owner.y,0,dy,p.x-HALF_WIDTH,p.y,p.x+p.width+HALF_WIDTH,p.y+p.height+HEIGHT);
      // A floor touching the feet does not block upward travel away from it.
      if(t!==null&&!(t===0&&Math.abs(owner.y-p.y)<TIME_EPSILON))fraction=Math.min(fraction,t);
    }
    owner.y+=dy*fraction;owner.vx=owner.vy=0;
    attack.distance=(attack.distance??0)-dy*fraction;
    if(fraction<1)attack.distance=100;
    attack.x=owner.x;attack.y=owner.y-20;
    return true;
  }

  private superHit(attack:SuperAttack,victim:Fighter,hits:Hit[]):void {
    const owner=this.fighters[attack.owner];
    if(!owner||!this.projectileTarget(owner,victim)||attack.hitIds.includes(victim.id))return;
    attack.hitIds.push(victim.id);
    const rule=SUPER_SPECIALS[attack.character];
    // Only super swords merge contacts: ordinary scatter and pencil volleys keep their rules.
    const merged=attack.kind==='sword'&&attack.volley?.firstHitDamage!==undefined
      ?hits.find(hit=>hit.volley===attack.volley&&hit.victim.id===victim.id):undefined;
    if(merged){merged.volleyHits=(merged.volleyHits??1)+1;return;}
    hits.push({attacker:owner,victim,damage:rule.damage,power:rule.power,knockbackScale:SUPER_KNOCKBACK_SCALE*(attack.character==='default'?1.15:1),superHit:true,angle:45*attack.facing,electricMs:attack.character==='default'?300:0,volley:attack.volley});
  }

  private superArea(attack:SuperAttack,hits:Hit[]):void {
    const owner=this.fighters[attack.owner];
    this.formRuntime.areaDevices(owner,'super:'+attack.id,attack.x,attack.y,attack.radius,SUPER_SPECIALS[attack.character].damage);
    for(const victim of this.fighters){
      if(!this.projectileTarget(owner,victim)||attack.hitIds.includes(victim.id))continue;
      const dx=Math.max(0,Math.abs(victim.x-attack.x)-HALF_WIDTH);
      const dy=Math.max(0,attack.y-victim.y,victim.y-HEIGHT-attack.y);
      if(dx*dx+dy*dy<=attack.radius**2&&this.fieldVisible(attack.x,attack.y,victim))this.superHit(attack,victim,hits);
    }
  }

  private superDetonate(attack:SuperAttack,hits:Hit[]):void {
    attack.kind=attack.character==='default'?'electricBurst':attack.character==='coffee'?'coffeeBurst':'rocket';
    attack.exploded=true;attack.vx=attack.vy=0;attack.ageMs=0;attack.lifeMs=300;
    attack.radius=attack.character==='default'?120:attack.character==='coffee'?110:115;
    this.superArea(attack,hits);
    attack.resolved=true;
    this.emit({kind:'explosion',player:attack.owner,x:attack.x,y:attack.y});
  }

  private sweptBeamContact(attack:SuperAttack,victim:Fighter,previousAge:number):boolean {
    const forward=(victim.x-attack.x)*attack.facing;
    const lowUp=attack.y-victim.y,highUp=lowUp+HEIGHT;
    // Thickness widens the angular footprint without extending the authored radial reach.
    if(Math.hypot(Math.max(0,forward-HALF_WIDTH),Math.max(0,lowUp))>attack.range+TIME_EPSILON)return false;
    const left=forward-HALF_WIDTH-attack.radius,right=forward+HALF_WIDTH+attack.radius;
    const bottom=lowUp-attack.radius,top=highUp+attack.radius;
    if(right<0||top<0)return false;
    const first=Math.atan2(Math.max(0,bottom),Math.max(0,right));
    const last=Math.atan2(Math.max(0,top),Math.max(0,left));
    const start=clamp(previousAge/attack.lifeMs,0,1)*Math.PI/2;
    const end=clamp(attack.ageMs/attack.lifeMs,0,1)*Math.PI/2;
    return first<=end+TIME_EPSILON&&last+TIME_EPSILON>=start;
  }

  private updateSuperAttacks(hits:Hit[]):void {
    // All void windows expire together, before any outgoing attack chooses its targets.
    for(const attack of this.superAttacks){
      const owner=this.fighters[attack.owner];
      if(attack.kind==='void'&&owner)owner.voidMs=subtract(1000,this.advanceTime(attack.ageMs));
    }
    this.superAttacks=this.superAttacks.filter(attack=>{
      const owner=this.fighters[attack.owner];
      if(!owner||owner.stocks<=0||owner.state==='spawn'||owner.state==='eliminated')return false;
      // Launch in the cast direction after the cut-in ends.
      if(this.effects.some(effect=>effect.kind==='superCast'&&effect.owner===owner.id))return true;
      if(attack.kind==='swordRain')return this.updateSwordRain(attack);
      const previousAge=attack.ageMs;
      attack.ageMs=this.advanceTime(attack.ageMs);
      if(attack.kind==='void'){
        this.anchorVoid(attack,owner);
        owner.voidMs=subtract(1000,attack.ageMs);
        if(owner.voidMs>0)return true;
        attack.kind='flame';attack.ageMs=0;attack.lifeMs=SUPER_SPECIALS.trash.durationMs;attack.radius=SUPER_SPECIALS.trash.radius;
      }else if(attack.ageMs>attack.lifeMs+TIME_EPSILON&&!(attack.kind==='beam'&&previousAge<attack.lifeMs-TIME_EPSILON))return false;
      if(attack.kind==='beam'||attack.kind==='flame'){
        this.formRuntime.strikeDevices(owner,'super:'+attack.id,SUPER_SPECIALS[attack.character].damage,e=>{
          const proxy={...owner,x:e.x,y:e.y+20};
          return (attack.kind==='beam'?this.sweptBeamContact(attack,proxy,previousAge):(e.x-attack.x)*attack.facing>=0&&(e.x-attack.x)*attack.facing<=attack.range&&Math.abs(e.y-attack.y)<=attack.radius)&&formVisible(this.platforms,attack.x,attack.y,e.x,e.y);
        });
        for(const victim of this.fighters){
          if(!this.projectileTarget(owner,victim))continue;
          const forward=(victim.x-attack.x)*attack.facing;
          const overlaps=attack.kind==='beam'
            ?this.sweptBeamContact(attack,victim,previousAge)
            :forward+HALF_WIDTH>=0&&forward-HALF_WIDTH<=attack.range&&victim.y>=attack.y-attack.radius&&victim.y-HEIGHT<=attack.y+attack.radius;
          // Beam and flame share solid-only line-of-sight; one-way ledges transmit both.
          if(overlaps&&this.fieldVisible(attack.x,attack.y,victim))this.superHit(attack,victim,hits);
        }
        return true;
      }
      if(attack.exploded)return true;
      if(attack.charging){
        if(owner.action!=='superSpecial')return false;
        attack.x=owner.x;attack.y=owner.y-20;
        if(attack.ageMs+TIME_EPSILON<SUPER_SPECIALS.coffee.windupMs&&(attack.distance??0)<100-TIME_EPSILON)return true;
        attack.charging=false;attack.vx=9*attack.facing;attack.vy=10;
      }
      const dash=attack.kind==='electricDash';
      if(dash&&owner.action!=='superSpecial')return false;
      const dx=dash?attack.facing*Math.min(35*this.dt,attack.range-(attack.distance??0)):attack.vx*this.dt;
      const dy=attack.vy*this.dt;
      let first=2,target:Fighter|undefined;
      for(const victim of this.fighters){
        if(!this.projectileTarget(owner,victim)||attack.hitIds.includes(victim.id))continue;
        const previous=this.previousPositions.get(victim.id)??victim;
        const t=this.segmentBox(attack.x,attack.y,dx-(victim.x-previous.x),dy-(victim.y-previous.y),previous.x-HALF_WIDTH-attack.radius,previous.y-HEIGHT-attack.radius,previous.x+HALF_WIDTH+attack.radius,previous.y+attack.radius);
        if(t!==null&&t<first&&this.fieldVisible(attack.x+dx*t,attack.y+dy*t,victim)){first=t;target=victim;}
      }
      for(const p of this.platforms){
        // Dashes use the fighter body against terrain, projectiles their circular envelope.
        const rx=dash?HALF_WIDTH:attack.radius,ry=dash?HEIGHT/2:attack.radius;
        if(dash&&attack.y+ry<=p.y+TIME_EPSILON)continue;
        if(dash&&((dx>0&&attack.x>=p.x+p.width+rx-TIME_EPSILON)||(dx<0&&attack.x<=p.x-rx+TIME_EPSILON)))continue;
        const t=p.oneWay?(attack.kind==='coffeeBomb'?this.oneWayContact(p,attack.x,attack.y,dx,dy,rx,ry):null):this.segmentBox(attack.x,attack.y,dx,dy,p.x-rx,p.y-ry,p.x+p.width+rx,p.y+p.height+ry);
        if(t!==null&&t<=first){first=t;target=undefined;}
      }
      const device=this.formRuntime.projectileContact(owner,{id:attack.id,kind:'bullet',owner:owner.id,x:attack.x,y:attack.y,vx:attack.vx,vy:attack.vy,ageMs:attack.ageMs,lifeMs:attack.lifeMs,meta:hitMeta('ultimate')},dx,dy,attack.radius,!dash);
      const deviceFirst=device&&(device.t<first||device.guard&&device.t===first);
      if(deviceFirst){first=device.t;target=undefined;this.formRuntime.consumeProjectile(device,{id:attack.id,x:attack.x+dx*device.t,y:attack.y+dy*device.t} as Projectile,SUPER_SPECIALS[attack.character].damage);if(device.guard)return false;}
      const fraction=Math.min(first,1);
      attack.x+=dx*fraction;attack.y+=dy*fraction;
      if(dash){
        owner.x=attack.x;owner.y=attack.y+20;owner.vx=owner.vy=0;attack.distance=(attack.distance??0)+Math.abs(dx*fraction);
        const support=this.platforms.find(p=>Math.abs(owner.y-p.y)<1&&owner.x+HALF_WIDTH>p.x&&owner.x-HALF_WIDTH<p.x+p.width);
        owner.grounded=!!support;owner.platformId=support?.id??null;if(!support)owner.jumpCount=Math.max(1,owner.jumpCount);
      }
      if(first<=1){
        if(attack.kind==='sword'){if(target)this.superHit(attack,target,hits);return false;}
        if(dash&&!target){this.finishAction(owner);return false;}
        // The direct contact and splash share hitIds, so the impact is never counted twice.
        if(target)this.superHit(attack,target,hits);
        this.superDetonate(attack,hits);
        if(dash)this.finishAction(owner);
        return true;
      }
      if(dash&&(attack.distance??0)>=attack.range-TIME_EPSILON){this.finishAction(owner);return false;}
      const b=this.bounds;
      return attack.x>=b.left&&attack.x<=b.right&&attack.y>=b.top&&attack.y<=b.bottom;
    });
  }

  private fieldVisible(x:number, y:number, victim:Fighter):boolean {
    const dx=victim.x-x,dy=victim.y-20-y;
    return !this.platforms.some(p=>{
      if(p.oneWay)return false;
      const t=this.segmentBox(x,y,dx,dy,p.x,p.y,p.x+p.width,p.y+p.height);
      // A blast on a wall face can reach its exposed side, never the far side.
      const leaving=t===0&&((Math.abs(x-p.x)<TIME_EPSILON&&dx<0)||(Math.abs(x-p.x-p.width)<TIME_EPSILON&&dx>0)||(Math.abs(y-p.y)<TIME_EPSILON&&dy<0)||(Math.abs(y-p.y-p.height)<TIME_EPSILON&&dy>0));
      return t!==null&&!leaving;
    });
  }

  private vortexPull(fighter:Fighter):number {
    if (fighter.state==='shield'||fighter.state==='grabbed'||this.formRuntime.ultimateProtected(fighter)) return 0;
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
        this.startSwordRain(owner,false);
      } else if(owner.character!=='coffee') {
        const kind:SpecialField['kind']=owner.character==='strawberry'?'thorns':owner.character==='peach'?'peachBomb':owner.character==='trash'?'vortex':'electric';
        const platform=kind==='thorns'
          ?this.platforms.filter(p=>owner.x>=p.x&&owner.x<=p.x+p.width&&p.y>=owner.y&&p.y-owner.y<=AIR_DOWN_SPECIAL.strawberryReach).sort((a,b)=>a.y-b.y)[0]
          :kind!=='peachBomb'&&owner.grounded?this.platforms.find(p=>p.id===owner.platformId):undefined;
        const y=kind==='thorns'?(platform?.y??owner.y):owner.y-(kind==='peachBomb'?8:20);
        this.specialFields.push({id:++this.serial,kind,owner:owner.id,x:owner.x,y,facing:owner.facing,ageMs:0,lifeMs:rule.durationMs,hitIds:[],platformId:platform?.id??null,offsetX:owner.x-(platform?.x??0),offsetY:y-(platform?.y??0),vx:kind==='peachBomb'?owner.facing*2:0,vy:kind==='peachBomb'?-1.5:0});
      }
    }
    if(owner.character!=='coffee'||owner.actionMs-rule.windupMs>=rule.durationMs) return;
    this.formRuntime.areaDevices(owner,'down:'+owner.id+':'+Math.round(this.timeMs-owner.actionMs),owner.x,owner.y-20,35,rule.damage);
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
      const previousX=field.x,previousY=field.y;
      field.ageMs=this.advanceTime(field.ageMs);
      if(field.ageMs>field.lifeMs+TIME_EPSILON) return false;
      if(field.platformId) {
        const p=this.platforms.find(p=>p.id===field.platformId);
        if(!p||Math.abs(p.dx)>50||Math.abs(p.dy)>50) return false;
        field.x=p.x+field.offsetX;field.y=p.y+field.offsetY;
      } else if(field.kind==='peachBomb'&&field.ageMs<1200) {
        const gravity=getStage(this.config.stage).gravity??.5;
        const x=field.x,y=field.y,dx=field.vx*this.dt,dy=field.vy*this.dt+gravity*.5*this.dt*(this.dt+1);
        field.vy+=gravity*this.dt;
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
      if(field.kind==='peachBomb'&&field.ageMs<1200){
        const dx=field.x-previousX,dy=field.y-previousY;let first=2;
        for(const victim of this.fighters){
          if(!this.projectileTarget(owner,victim)||victim.state==='grabbed')continue;
          const contact=this.segmentBox(previousX,previousY,dx,dy,victim.x-HALF_WIDTH-8,victim.y-HEIGHT-8,victim.x+HALF_WIDTH+8,victim.y+8);
          if(contact!==null&&contact<first&&this.fieldVisible(previousX+dx*contact,previousY+dy*contact,victim))first=contact;
        }
        if(first>1)return true;
        field.x=previousX+dx*first;field.y=previousY+dy*first;field.ageMs=1200;field.vx=field.vy=0;
        if(field.platformId){const p=this.platforms.find(p=>p.id===field.platformId);if(p){field.offsetX=field.x-p.x;field.offsetY=field.y-p.y;}}
      }
      if(field.kind==='vortex'&&field.ageMs<750) return true;
      if(field.kind==='thorns'&&field.ageMs>400) return true;
      const radius=field.kind==='electric'?35+70*Math.min(1,field.ageMs/400):field.kind==='thorns'?rule.radius*(.2+.8*Math.min(1,field.ageMs/350)):rule.radius;
      this.formRuntime.areaDevices(owner,'field:'+field.id,field.x,field.kind==='thorns'?field.y-20:field.y,radius,rule.damage);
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

  private hit({ attacker, victim, damage, power, angle, force = false, electricMs = 0, volley, volleyHits = 1, melee = false, knockbackScale = 1, superHit = false,meta,tag,origin,soft=false }: Hit): void {
    const explicitMeta=meta!==undefined;
    meta??=hitMeta(superHit?'ultimate':force?(attacker.id<0?'hazard':'item'):attacker.action==='downSpecial'?'downSpecial':melee?'basic':'special',undefined,superHit);
    if(meta.source==='ultimate')meta={...meta,attackerRecharge:false,victimRecharge:false};
    superHit=meta.shieldProfile==='super';
    if(explicitMeta)knockbackScale=meta.knockbackScale;
    if((victim.voidMs??0)>0)return;
    // Endurance allies stay immune even to the forced hits used by item explosions.
    if (this.config.mode === 'endurance' && attacker.id > 0 && victim.id > 0 && attacker.id !== victim.id) return;
    if ((victim.id !== attacker.id && !this.isOpponent(attacker, victim)) || victim.stocks <= 0 || (victim.starMs ?? 0) > 0 || victim.invulnerableMs > 0 || victim.state === 'spawn' || this.dodgeProtected(victim) || (!force && this.downProtected(victim))) return;
    const keepNormalReaction=soft&&victim.hitAtMs===this.timeMs&&victim.stunMs>0;
    if(this.formRuntime.batchParry(victim,attacker,tag??(force?'hazard':melee?'melee':'area'),meta.source,origin??{x:attacker.x,y:attacker.y-20}))return;
    const lid=this.formRuntime.lid(victim,damage,tag??(force?'hazard':melee?'melee':'area'),origin??{x:attacker.x,y:attacker.y-20},meta.source);
    if(lid){damage=lid.damage;soft=lid.soft;}
    // A volley keeps its first-contact combo multiplier and advances that combo once.
    let contact=volley?.targets.find(target=>target.player===victim.id);
    let swordHits=0;
    if (volley) {
      if (!contact) {contact={player:victim.id,hits:0,combo:victim.combo,advanced:false};volley.targets.push(contact);}
      if (contact.hits >= volley.maxHits) return;
      const count=Math.min(volleyHits,volley.maxHits-contact.hits);
      contact.hits+=count;
      if(volley.firstHitDamage!==undefined){
        swordHits=count;
        const followup=volley.followupDamage??volley.firstHitDamage;
        damage=followup*count+(contact.firstHitConsumed?0:volley.firstHitDamage-followup);
      }
    }
    let impactDamage=damage;
    let shielded = victim.state === 'shield' && victim.shield > 0;
    let brokeShield=false;
    if (shielded) {
      let shieldDamage=shieldCost(damage,power,superHit),remaining=0;
      if(swordHits&&volley&&contact){
        // Shield contacts have their own first-hit budget; blocking cannot repeat the opener.
        shieldDamage=0;
        let blocked=0;
        while(blocked<swordHits&&shieldDamage+TIME_EPSILON<victim.shield){
          const first=!contact.firstHitConsumed&&!(contact.shieldContacts??0);
          shieldDamage+=shieldCost(first?volley.firstHitDamage!:(volley.followupDamage??volley.firstHitDamage!),power,superHit);
          contact.shieldContacts=(contact.shieldContacts??0)+1;
          blocked++;
        }
        remaining=swordHits-blocked;
        damage=(volley.followupDamage??volley.firstHitDamage!)*remaining+(remaining&&!contact.firstHitConsumed?volley.firstHitDamage!-(volley.followupDamage??volley.firstHitDamage!):0);
      }
      victim.shield = subtract(victim.shield, shieldDamage);
      const memory=this.memory[victim.id];
      memory.defenseLockMs=DEFENSE.blockMs;
      victim.vx=(victim.x===attacker.x?attacker.facing:Math.sign(victim.x-attacker.x))*Math.min(4,1+power*0.3);
      if(attacker.id>=0&&this.isOpponent(attacker,victim)){victim.lastAttacker=attacker.id;memory.creditExpiresMs=undefined;}
      this.emit({ kind: 'shield', player: victim.id });
      this.effect('ringout', victim.x, victim.y - 20, 150, 35);
      if (victim.shield === 0) {this.breakShield(victim);brokeShield=true;}
      if (!force&&!remaining) return;
      if(remaining)shielded=false;
    }
    if(!shielded) {
      // Overflow in the breaking contact keeps its punishment; a later valid hit replaces it.
      if(!brokeShield)this.memory[victim.id].shieldBreakMs=0;
      this.memory[victim.id].buffered=undefined;
      if(contact&&volley?.firstHitDamage!==undefined){
        // Shields consume the colliding swords, but preserve the first damaging hit.
        contact.firstHitConsumed=true;
      }
      if(meta.castId!==undefined&&contact&&!contact.advanced)contact.combo=victim.combo;
      const dealt=Math.min(999-victim.damage,Math.floor(damage*(contact?.combo??victim.combo)/2));
      victim.damage += dealt;
      if(this.combatObserver&&dealt>0&&meta.source!=='hazard'&&this.fighters[attacker.id]===attacker&&this.fighters[victim.id]===victim&&this.isOpponent(attacker,victim)){
        try { this.combatObserver.onDamage(attacker.id,victim.id,dealt,this.timeMs); } catch { /* Observers must not interrupt simulation. */ }
      }
      if(attacker.id>=0&&this.isOpponent(attacker,victim)){
        if(meta.attackerRecharge)attacker.superSpecialCooldownMs=subtract(attacker.superSpecialCooldownMs??0,dealt*SUPER_TEMPO.dealtRechargeMs);
        if(meta.victimRecharge)victim.superSpecialCooldownMs=subtract(victim.superSpecialCooldownMs??0,dealt*SUPER_TEMPO.takenRechargeMs);
      }
      if (!contact || !contact.advanced) victim.combo += 1;
      if (contact) contact.advanced = true;
      impactDamage=damage;
      if(contact&&volley?.aggregateImpact){contact.impactDamage=(contact.impactDamage??0)+damage;impactDamage=contact.impactDamage;}
      victim.electricMs = electricMs;
      victim.hitAtMs = this.timeMs;
      const impactStop=clamp(28+impactDamage*1.2+power*2,34,66);
      victim.hitstopMs = Math.max(victim.hitstopMs, impactStop, electricMs);
      // A remote projectile landing must not immobilize its launcher elsewhere on the stage.
      if (melee&&victim.id !== attacker.id) attacker.hitstopMs = Math.max(attacker.hitstopMs,clamp(impactStop*.6,24,42));
    }
    if(this.formRuntime.ultimateProtected(victim)||this.formRuntime.armored(victim)&&tag!=='grab'&&tag!=='hazard'&&meta.source!=='hazard'){
      victim.hitstopMs=0;victim.electricMs=0;
      if(attacker.id>=0&&this.isOpponent(attacker,victim)){victim.lastAttacker=attacker.id;this.memory[victim.id].creditExpiresMs=undefined;}
      this.emit({kind:'hit',player:attacker.id,x:victim.x,y:victim.y-20});return;
    }
    if(soft){
      if(keepNormalReaction)return;
      victim.hitstopMs=Math.min(40,victim.hitstopMs);victim.electricMs=0;
      if(!lid){this.formRuntime.interrupt(victim);victim.action='none';victim.actionMs=victim.actionFrame=0;victim.stunMs=0;victim.state=victim.grounded?'idle':'air';}
      if(attacker.id>=0&&this.isOpponent(attacker,victim)){victim.lastAttacker=attacker.id;this.memory[victim.id].creditExpiresMs=undefined;}
      this.emit({kind:'hit',player:attacker.id,x:victim.x,y:victim.y-20});return;
    }
    this.formRuntime.interrupt(victim);
    this.releaseGrab(victim);
    // A grabbed fighter hit by another source must not remain attached to its captor.
    for (const captor of this.fighters) if (captor.targetId === victim.id) {
      const hold=captor.formState?.ultimate;
      if(hold?.skillId==='scrap_fortress'&&hold.phase==='hold')this.formRuntime.interrupt(captor);
      captor.targetId = null;
    }
    if(attacker.id>=0&&this.isOpponent(attacker,victim))victim.lastAttacker=attacker.id;
    const reaction=this.memory[victim.id];
    if(attacker.id>=0&&this.isOpponent(attacker,victim))reaction.creditExpiresMs=undefined;
    reaction.defenseLockMs=0;
    reaction.groundJumpAtMs=undefined;
    reaction.diOffset=0;
    victim.upSpecialReady = true;
    victim.action = 'none';
    victim.actionMs = victim.actionFrame = 0;
    victim.actionHit = [];
    const knockback = Math.max(0, power + power * CHARACTER[attacker.character].weight - power * CHARACTER[victim.character].weight + victim.damage / 100 * Math.log(power) * power + victim.combo / 4);
    const radians = (angle < 0 ? 180 + angle : angle) * Math.PI / 180;
    victim.vx = Math.cos(radians) * knockback * knockbackScale;
    victim.vy = -Math.sin(radians) * knockback * knockbackScale;
    reaction.launchSpeed=Math.abs(victim.vx);
    if(this.config.ai?.[victim.id]){reaction.launchedAtMs=this.timeMs;delete reaction.landingPlan;}
    victim.stunMs = Math.max(reaction.shieldBreakMs??0,hitstunDuration(knockback));
    victim.state = 'thrown';
    victim.grounded = false;
    victim.platformId = null;
    victim.jumpCount = Math.max(1, victim.jumpCount);
    this.emit({ kind: 'hit', player: attacker.id<0?undefined:attacker.id, x: victim.x, y: victim.y - 20 });
    this.effect('hit', victim.x, victim.y - 20, 170, 15 + (volley?.aggregateImpact?Math.min(80,impactDamage):impactDamage),attacker.facing);
  }

  private breakShield(fighter: Fighter): void {
    this.formRuntime.interrupt(fighter);
    this.memory[fighter.id].shieldBroken = true;
    this.memory[fighter.id].groundJumpAtMs=undefined;
    this.releaseGrab(fighter);
    fighter.action = 'none';
    fighter.actionMs = fighter.actionFrame = 0;
    fighter.state = 'hurt';
    fighter.hitAtMs = this.timeMs;
    fighter.stunMs = DEFENSE.breakMs;
    this.memory[fighter.id].shieldBreakMs=DEFENSE.breakMs;
    this.memory[fighter.id].defenseLockMs=0;
    this.memory[fighter.id].buffered=undefined;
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

  private downProtected(fighter:Fighter):boolean {
    return fighter.state==='down'&&(this.memory[fighter.id].shieldBreakMs??0)<=0;
  }

  private dodgeProtected(fighter:Fighter):boolean {
    return fighter.state==='dodge'&&fighter.actionMs+TIME_EPSILON<DEFENSE.dodgeInvulnerableMs;
  }

  private projectileTarget(owner: Fighter, victim: Fighter): boolean {
    return (victim.voidMs??0)<=0 && this.isOpponent(owner, victim) && victim.id !== owner.id && victim.stocks > 0 && (victim.starMs ?? 0) <= 0 && victim.invulnerableMs <= 0 && !this.dodgeProtected(victim) && victim.state!=='spawn' && !this.downProtected(victim);
  }

  private updateProjectiles(hits: Hit[]): void {
    this.projectiles = this.projectiles.filter(projectile => {
      if(projectile.expiresAtMs!==undefined&&this.timeMs+TIME_EPSILON>=projectile.expiresAtMs)return false;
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
        // Negative fractions order barrel contacts before flight; terrain still starts at the muzzle.
        if (muzzleOrigin) {
          const barrel=this.segmentBox(muzzleOrigin.x,muzzleOrigin.y,origin.x-muzzleOrigin.x,origin.y-muzzleOrigin.y,victim.x-HALF_WIDTH-radius,victim.y-HEIGHT-radius,victim.x+HALF_WIDTH+radius,victim.y+radius);
          if(barrel!==null)t=barrel-1;
        }
        if (t !== null && (t < first||t===first&&!!target&&victim.id<target.id) && (projectile.kind!=='poop'||this.fieldVisible(muzzleOrigin?.x??origin.x,muzzleOrigin?.y??origin.y,victim))) { first = t; target = victim; }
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
      let deviceContact=this.formRuntime.projectileContact(owner,projectile,travelX,travelY,radius);
      if(muzzleOrigin){
        const barrel=this.formRuntime.projectileContact(owner,{...projectile,...muzzleOrigin},origin.x-muzzleOrigin.x,origin.y-muzzleOrigin.y,radius);
        if(barrel){barrel.t-=1;if(!deviceContact||barrel.t<deviceContact.t)deviceContact=barrel;}
      }
      const deviceFirst=deviceContact&&(deviceContact.t<first||deviceContact.t===first&&(deviceContact.guard||!!target&&deviceContact.entity.id<target.id));
      if(deviceFirst&&deviceContact){first=deviceContact.t;target=undefined;}
      const fraction = Math.max(0,Math.min(1, first));
      projectile.x = origin.x + travelX * fraction;
      projectile.y = origin.y + travelY * fraction;
      if(deviceFirst&&first<0&&muzzleOrigin){const barrelFraction=first+1;projectile.x=muzzleOrigin.x+(origin.x-muzzleOrigin.x)*barrelFraction;projectile.y=muzzleOrigin.y+(origin.y-muzzleOrigin.y)*barrelFraction;}
      if (first <= 1) {
        if(deviceFirst&&deviceContact){this.formRuntime.consumeProjectile(deviceContact,projectile,projectile.damage??rule.damage);if(deviceContact.guard)return false;}
        if(target&&!projectile.downSpecial&&!projectile.rainSuper&&(projectile.kind==='rocket'||projectile.kind==='poop')&&this.formRuntime.lidCovers(target,origin)){
          hits.push({attacker:owner,victim:target,damage:projectile.damage??rule.damage,power:projectile.power??rule.power,angle:(projectile.angle??rule.angle)*(projectile.vx>=0?1:-1),meta:projectile.meta??hitMeta('special'),tag:'projectile',origin});return false;
        }
        if (projectile.kind === 'rocket') this.explode(owner, projectile.x, projectile.y, 5, true, {damage:projectile.damage??rule.damage,power:projectile.power??rule.power,blockable:true,meta:projectile.meta??hitMeta('special')});
        else if (projectile.kind === 'poop') {
          // Circle/body contact includes nearby airborne opponents without double-counting the direct target.
          for (const victim of this.fighters) {
            if (!this.projectileTarget(owner, victim)) continue;
            const dx = Math.max(0, Math.abs(victim.x - projectile.x) - HALF_WIDTH);
            const dy = Math.max(0, projectile.y - victim.y, victim.y - HEIGHT - projectile.y);
            if (victim !== target && dx * dx + dy * dy > COFFEE_SPECIAL.splashRadius ** 2) continue;
            if (!this.fieldVisible(projectile.x,projectile.y,victim)) continue;
            hits.push({attacker:owner,victim,damage:projectile.damage ?? rule.damage,power:projectile.power ?? rule.power,angle:(projectile.angle ?? rule.angle) * (victim.x < projectile.x ? -1 : 1),meta:projectile.meta??hitMeta('special'),tag:'area',origin:{x:projectile.x,y:projectile.y}});
          }
          this.formRuntime.areaDevices(owner,'projectile:'+projectile.id,projectile.x,projectile.y,COFFEE_SPECIAL.splashRadius,projectile.damage??rule.damage);
          this.effect('coffeeBurst',projectile.x,projectile.y,COFFEE_SPECIAL.burstMs,COFFEE_SPECIAL.splashRadius);
        }
        else if (target) {
          const merged=projectile.volley?.aggregateImpact?hits.find(hit=>hit.volley===projectile.volley&&hit.victim.id===target.id):undefined;
          if(merged)merged.volleyHits=(merged.volleyHits??1)+1;
          else hits.push({ attacker: owner, victim: target, damage: projectile.damage ?? rule.damage, power: projectile.power ?? rule.power, angle: (projectile.angle ?? rule.angle) * (projectile.vx >= 0 ? 1 : -1), electricMs: projectile.electricMs ?? rule.electricMs, volley:projectile.volley, knockbackScale:projectile.knockbackScale,superHit:projectile.rainSuper,meta:projectile.meta??hitMeta(projectile.rainSuper?'ultimate':projectile.downSpecial?'downSpecial':'special',undefined,!!projectile.rainSuper),tag:'projectile',origin });
        }
        else if (projectile.kind === 'energy'&&!deviceFirst) {
          projectile.vx *= -1;
          projectile.x += projectile.vx > 0 ? 15 : -15;
          return true;
        }
        return false;
      }
      const bounds = this.bounds;
      return projectile.x >= bounds.left - 100 && projectile.x <= bounds.right + 100 && (projectile.y >= bounds.top - 100 || projectile.downSpecial&&projectile.volley?.aggregateImpact&&projectile.vy>0) && projectile.y <= bounds.bottom + 100;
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

  private explode(owner: Fighter, x: number, y: number, size: number, excludeOwner=false, impact:Pick<Explosion,'damage'|'power'|'blockable'|'meta'>={}): void {
    // SWF sprites 137/135: BoomMatter has 8 frames, BoomWave 21 at 30fps.
    // Explosion.DoExplosion stops damage on the last matter frame and removes the last wave frame.
    const activeMs = 7 * FRAME_MS, lifeMs = 20 * FRAME_MS;
    this.explosions.push({id:++this.serial,owner:owner.id,x,y,size,ageMs:0,activeMs,lifeMs,hitIds:[],excludeOwner,...impact});
    this.emit({kind:'explosion',player:owner.id,x,y});
    this.effect('burst',x,y,lifeMs,Math.sqrt((size * 10) ** 2 + 400));
  }

  private updateExplosions(hits: Hit[]): void {
    for (const explosion of this.explosions) {
      if (explosion.ageMs + TIME_EPSILON >= explosion.activeMs) continue;
      const owner = this.fighters[explosion.owner];
      if (!owner) continue;
      const {x,y,size} = explosion;
      this.formRuntime.areaDevices(owner,'explosion:'+explosion.id,x,y,Math.sqrt((size*10)**2+400),explosion.damage??size*5);
      for (const victim of this.fighters) {
        if ((explosion.excludeOwner && victim.id===explosion.owner) || explosion.hitIds.includes(victim.id) || (victim.x - x) ** 2 + (victim.y - y) ** 2 > (size * 10) ** 2 + 400) continue;
        // Original Influenced records contact even when Damage/Throw is blocked by invulnerability.
        explosion.hitIds.push(victim.id);
        const source=explosion.environmental?{...owner,id:-1,team:undefined,character:'strawberry' as const}:owner;
        hits.push({attacker:source,victim,damage:explosion.damage??size * 5,power:explosion.power??size * 2,angle:victim.x > x ? 45 : -45,force:!explosion.blockable,meta:explosion.meta??hitMeta(explosion.environmental?'hazard':'item'),tag:explosion.environmental?'hazard':'area',origin:{x,y}});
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
      const interval = [0,20000,15000,11000,8000,5000][frequency];
      while (this.itemClockMs + TIME_EPSILON >= interval) {
        this.itemClockMs -= interval;
        // Default pool follows ItemGen; the optional star exposes the original unused pickup.
        const pool:ItemKind[]=this.config.starItems?['mine','grenade','star']:['mine','grenade'];
        const choice = Math.floor(this.random() * pool.length);
        if (this.items.length < 16) this.spawnItem(pool[choice]);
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
        if(item.kind==='mine'&&item.activeMs+TIME_EPSILON>=18000)return false;
        item.armed = item.activeMs + TIME_EPSILON >= 1000;
        if (item.armed && this.fighters.some(f => f.stocks > 0 && f.state !== 'spawn' && Math.abs(f.x - item.x) <= HALF_WIDTH + 7 && item.y >= f.y - HEIGHT - 7 && item.y <= f.y + 7)) {
          const owner = this.fighters[item.owner ?? -1];
          if (owner) this.explode(owner,item.x,item.y,3);
          return false;
        }
        return true;
      }
      const x = item.x, y = item.y;
      const gravity = 0.6*((getStage(this.config.stage).gravity??.5)/.5), accelTime = Math.max(0, Math.min(this.dt, (6 - item.vy) / gravity));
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
          item.activeMs = 0; item.lifeMs = 18000; item.armed = false; item.vx = item.vy = 0;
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
    if (a.id < 0 || b.id < 0) return true;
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
      if (fighter.stocks > 0 && (fighter.action === 'backThrow'||fighter.formState?.ultimate?.phase==='hold') && held?.stocks > 0 && held.state === 'grabbed' && this.isOpponent(fighter,held)) continue;
      this.releaseGrab(fighter);
      if (fighter.action === 'backThrow') this.finishAction(fighter);
    }
    // A lost or invalid captor must never leave a fighter permanently skipping control.
    for (const fighter of this.fighters) if (fighter.state === 'grabbed' && !this.fighters.some(captor => captor.stocks > 0 && (captor.action === 'backThrow'||captor.formState?.ultimate?.phase==='hold') && captor.targetId === fighter.id && this.isOpponent(captor,fighter))) {
      fighter.state = fighter.grounded ? 'idle' : 'air'; fighter.stunMs = 0; fighter.action = 'none'; fighter.aiCooldownMs = 0;
    }
  }

  private attackable(fighter:Fighter, target:Fighter):boolean {
    return target.spawnMs<=0 && target.state!=='grabbed' && this.projectileTarget(fighter,target);
  }

  public selectTarget(fighter: Fighter): Fighter | undefined {
    const candidates = this.fighters.filter(f => f.stocks > 0 && this.isOpponent(fighter, f));
    const route=this.memory[fighter.id].navigation;
    // Mid-flight steering belongs to the landing, not to the enemy who is nearest this tick.
    const landing=(route?.launched||route?.departing) && !fighter.grounded && candidates.find(f=>f.id===route.targetId);
    let best=candidates[0];
    if(landing) best=landing;
    else if(candidates.length>1){
      let bestScore=-Infinity, bestAvailable=false;
      for(const candidate of candidates){
        const available=this.attackable(fighter,candidate);
        if(bestAvailable&&!available)continue;
        const distance=Math.hypot(candidate.x-fighter.x, (candidate.y-fighter.y)*1.5);
        const sharedFloor=fighter.grounded&&candidate.grounded&&fighter.platformId!==null&&fighter.platformId===candidate.platformId;
        const clear=this.fieldVisible(fighter.x,fighter.y-20,candidate);
        const teamBias=this.config.ai?.[fighter.id]&&this.config.ai?.[candidate.id]&&this.config.mode==='versus'?teamTargetBias(fighter,candidate,this.fighters):0;
        const score=-distance+(sharedFloor?48:0)+(clear?65:0)+(candidate.id===fighter.aiTargetId?42:0)+teamBias;
        if((available&&!bestAvailable)||score>bestScore){best=candidate;bestScore=score;bestAvailable=available;}
      }
    }
    fighter.aiTargetId=best?.id??null;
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
    for(const f of this.fighters)this.formRuntime.clear(f);
    this.winners = winners;
    this.winner = winners.length ? winners[0] : null;
    this.winningTeam = winners.length ? this.fighters[winners[0]].team ?? null : null;
    this.emit({kind:'win',...(this.winner === null ? {} : {player:this.winner})});
    this.projectiles = [];
    this.specialFields = [];
    this.superAttacks = [];
    this.fighters.forEach(f=>{f.voidMs=0;f.superSpecialCooldownMs=0;if(f.action==='superSpecial'){f.action='none';f.actionMs=f.actionFrame=0;f.state=f.grounded?'idle':'air';}});
    this.explosions = [];
    this.muzzleOrigins.clear();
    this.items = [];
    this.fighters.forEach(f => { f.heldItem = null; });
  }

  private finishTimedMatch(): void {
    const sides = new Map<string, {score:number;players:number[]}>();
    for (const f of this.fighters) {
      if(f.stocks<=0)continue;
      const key = f.team === undefined ? 'p' + f.id : 't' + f.team;
      const side = sides.get(key) ?? {score:0,players:[]};
      side.score += f.score ?? 0; side.players.push(f.id); sides.set(key, side);
    }
    const ordered = [...sides.values()].sort((a,b) => b.score - a.score);
    const leaders=ordered.filter(side=>side.score===ordered[0]?.score);
    if(leaders.length<2){this.finish(leaders[0]?.players??[]);return;}
    const participants=leaders.flatMap(side=>side.players);
    this.suddenDeath={participants,remainingMs:30000,startedAtMs:this.timeMs};
    this.remainingMs=30000;this.itemClockMs=0;
    this.items=[];this.projectiles=[];this.superAttacks=[];this.specialFields=[];this.explosions=[];this.effects=[];this.muzzleOrigins.clear();
    for(const fighter of this.fighters){
      fighter.stocks=participants.includes(fighter.id)?1:0;
      this.respawn(fighter);
      this.memory[fighter.id].previous=idleInput();
      if(fighter.stocks>0)fighter.damage=150;
    }
    this.emit({kind:'suddenDeath'});
  }

  // Tutorial UI owns progression; these hooks reset practice state without ending the match.
  public heal(player = 0, amount = Infinity): void {
    const f = this.fighters[player];
    if (f) f.damage = Math.max(0, f.damage - Math.max(0, amount));
  }

  public resetTutorial(): void {
    if (this.config.mode !== 'tutorial') return;
    for (const f of this.fighters) this.respawn(f,false);
    this.items = []; this.projectiles = []; this.specialFields = []; this.effects = []; this.explosions = []; this.muzzleOrigins.clear(); this.tutorialStep = 0;
  }

  private respawn(fighter: Fighter,preserveCooldown=true): void {
    const seedRecharge=preserveCooldown?fighter.formState?.seedRechargeAtMs:undefined;
    this.formRuntime.clear(fighter);
    if(seedRecharge)fighter.formState={seedRechargeAtMs:[...seedRecharge]};
    this.releaseGrab(fighter);
    for (const captor of this.fighters) if (captor.targetId === fighter.id) captor.targetId = null;
    this.items = this.items.filter(item => item.heldBy !== fighter.id);
    this.specialFields = this.specialFields.filter(field => field.owner !== fighter.id);
    this.superAttacks = this.superAttacks.filter(attack => attack.owner !== fighter.id);
    this.projectiles = this.projectiles.filter(projectile => !projectile.downSpecial || projectile.owner !== fighter.id);
    Object.assign(fighter, this.spawnPoint(fighter.id), {action:'none',actionMs:0,actionFrame:0,actionHit:[],fired:false,
      vx:0,vy:0,damage:0,combo:2,shield:100,stunMs:0,hitstopMs:0,dropMs:0,jumpCount:0,grounded:false,
      platformId:null,lastAttacker:null,voidMs:0,upSpecialReady:true,heldItem:null,starMs:0,electricMs:0,aiTargetId:null,aiCooldownMs:0});
    // A lost stock preserves elapsed cooldown; only an explicit tutorial reset refreshes skills.
    if(!preserveCooldown){fighter.downSpecialCooldownMs=0;fighter.superSpecialCooldownMs=0;}
    this.memory[fighter.id].buffered=undefined;
    this.memory[fighter.id].groundJumpAtMs=undefined;
    this.memory[fighter.id].shieldBroken = false;
    this.memory[fighter.id].defenseLockMs=0;
    this.memory[fighter.id].creditExpiresMs=undefined;
    this.memory[fighter.id].shieldBreakMs=0;
    this.memory[fighter.id].launchSpeed=0;
    delete this.memory[fighter.id].launchedAtMs;delete this.memory[fighter.id].landingPlan;
    this.memory[fighter.id].diOffset=0;
    this.memory[fighter.id].downMs = 0;
    this.memory[fighter.id].getupRequested = false;
    this.memory[fighter.id].boomReadyAtMs = 0;
    this.memory[fighter.id].aiShieldUntilMs = 0;
    this.memory[fighter.id].navigation = undefined;
    this.memory[fighter.id].navigationRetryMs = 0;
    this.memory[fighter.id].recoveryPlatformId = undefined;
    this.memory[fighter.id].bout = undefined;
    if (fighter.stocks > 0) {
      delete fighter.eliminatedAtMs;
      fighter.y -= 65; fighter.invulnerableMs = 3000; fighter.spawnMs = 600; fighter.state = 'spawn';
    } else { fighter.state = 'eliminated'; fighter.invulnerableMs = fighter.spawnMs = 0; }
  }

  private resolveStocks(): void {
    const bounds = this.bounds;
    const out = this.fighters.filter(f => f.stocks > 0 && (f.voidMs??0)<=0 && (f.x < bounds.left || f.x > bounds.right || f.y < bounds.top || f.y > bounds.bottom));
    // Credit all simultaneous deaths before respawn resets attribution.
    for (const fighter of out) {
      this.emit({kind:'death',player:fighter.id,x:fighter.x,y:fighter.y});
      this.effect('ringout',clamp(fighter.x,bounds.left,bounds.right),clamp(fighter.y,bounds.top,bounds.bottom),700,65);
      const killer = fighter.lastAttacker === null ? undefined : this.fighters[fighter.lastAttacker];
      if (killer && this.isOpponent(killer, fighter)) { killer.kills++; killer.score = (killer.score ?? 0) + 1; }
      fighter.deaths++; fighter.score = (fighter.score ?? 0) - 1;
      try { this.combatObserver?.onDeath(fighter.id,killer&&this.isOpponent(killer,fighter)?killer.id:null,this.timeMs); } catch { /* Observers must not interrupt simulation. */ }
      if (this.config.mode !== 'tutorial' && (this.config.rule !== 'time'||this.suddenDeath)) fighter.stocks--;
      if (fighter.stocks <= 0) fighter.eliminatedAtMs = this.timeMs;
    }
    if (this.config.mode === 'endurance') {
      const defeated = out.filter(fighter => fighter.id > 0 && fighter.stocks <= 0);
      // Count the whole tick before assigning difficulty, including the final player stock.
      const previousStage=this.enduranceStage;
      this.enduranceKills += defeated.length;
      this.enduranceStage=Math.floor(this.enduranceKills/5)+1;
      if(this.enduranceStage>previousStage&&this.fighters[0].stocks>0){
        const reward=10*(this.enduranceStage-previousStage);
        this.enduranceStageHeal=out.includes(this.fighters[0])?0:Math.min(reward,this.fighters[0].damage);
        this.heal(0,this.enduranceStageHeal);this.enduranceStageNoticeMs=3000;
        this.emit({kind:'enduranceStage',player:0});
      }
      this.enduranceLevel += defeated.length;
      for (const fighter of this.fighters) if (fighter.id > 0) this.config.aiLevels![fighter.id] = clamp(this.enduranceLevel, 1, 20);
      if (this.fighters[0].stocks > 0) for (const fighter of defeated) {
        const characters = Object.keys(CHARACTER) as CharacterId[];
        fighter.character = characters[Math.floor(this.random() * characters.length)];
        this.config.characters[fighter.id] = fighter.character;
        const enabled=formsFor(fighter.character);fighter.form=enabled[Math.floor(this.random()*enabled.length)].id;
        this.config.forms![fighter.id]=fighter.form;
        fighter.stocks = 1;
        this.emit({kind:'endurance',player:fighter.id});
      }
    }
    for (const fighter of out) this.respawn(fighter);
    if (this.config.mode === 'tutorial' || this.config.rule === 'time'&&!this.suddenDeath) return;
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
    if(fighter.form&&fighter.form!=='classic')return null;
    if (!fighter.grounded || fighter.downSpecialCooldownMs>this.stepMs || !this.projectileTarget(fighter,opponent) || opponent.state==='grabbed') return null;
    const rule=DOWN_SPECIALS[fighter.character];
    // Predict a short approach rather than spending the skill on a retreating target.
    const leadMs=fighter.character==='peach'?650:fighter.character==='trash'?400:rule.windupMs;
    const targetX=opponent.x+clamp(opponent.vx*leadMs/25,-70,70);
    const dx=targetX-fighter.x,dy=opponent.y-fighter.y;
    const facing:1|-1=dx<0?-1:1;
    if (fighter.character==='aubergine') {
      const rain=SWORD_RAIN;
      if(Math.abs(Math.abs(dx)-rain.forward)>(rain.count-1)*rain.spacing/2+HALF_WIDTH+3||dy< -rain.height)return null;
      // Match the five vertical trajectories, including the first obstructing surface.
      for(let i=0;i<rain.count;i++){
        const x=fighter.x+(rain.forward+(i-(rain.count-1)/2)*rain.spacing)*facing,y=fighter.y-rain.height,travel=rain.speed*rule.durationMs/25;
        const target=this.segmentBox(x,y,0,travel,targetX-HALF_WIDTH-3,opponent.y-HEIGHT-3,targetX+HALF_WIDTH+3,opponent.y+3);
        let terrain=2;
        for(const p of this.platforms){
          const t=p.oneWay?this.oneWayContact(p,x,y,0,travel):this.segmentBox(x,y,0,travel,p.x,p.y,p.x+p.width,p.y+p.height);
          if(t!==null)terrain=Math.min(terrain,t);
        }
        if(target!==null&&target<terrain)return facing;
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

  private superSpecialFacing(fighter:Fighter,opponent:Fighter):1|-1|null {
    if(fighter.form&&fighter.form!=='classic')return null;
    if((fighter.superSpecialCooldownMs??0)>this.stepMs||!this.projectileTarget(fighter,opponent)||opponent.state==='grabbed')return null;
    const rule=SUPER_SPECIALS[fighter.character];
    const dx=opponent.x-fighter.x,dy=opponent.y-fighter.y,distance=Math.abs(dx);
    const facing:1|-1=dx<0?-1:1;
    if(fighter.character==='strawberry'){
      if(dy>HEIGHT/2||Math.hypot(Math.max(0,distance-HALF_WIDTH),Math.max(0,-dy-20))>rule.range)return null;
      return this.fieldVisible(fighter.x,fighter.y-20,opponent)?facing:null;
    }
    if(distance<45&&fighter.character!=='default')return null;
    if(fighter.character==='trash'){
      if(!fighter.grounded||distance>rule.range||Math.abs(dy)>45)return null;
      return this.fieldVisible(fighter.x,fighter.y-20,opponent)?facing:null;
    }
    if(fighter.character==='coffee'){
      // Predict the diagonal bomb after its 100-unit rise, including its impact splash.
      if(distance>250||dy< -40||dy>180||Math.abs(distance-.9*(dy+100))>100)return null;
      for(const p of this.platforms){
        if(p.oneWay)continue;
        const t=this.segmentBox(fighter.x,fighter.y,0,-100,p.x-HALF_WIDTH,p.y,p.x+p.width+HALF_WIDTH,p.y+p.height+HEIGHT);
        if(t!==null&&!(t===0&&Math.abs(fighter.y-p.y)<TIME_EPSILON))return null;
      }
      let x=fighter.x,y=fighter.y-120;
      for(let time=0;time<rule.durationMs;time+=25){
        const dx=9*facing,dy=10;
        const target=this.segmentBox(x,y,dx,dy,opponent.x-HALF_WIDTH-rule.radius,opponent.y-HEIGHT-rule.radius,opponent.x+HALF_WIDTH+rule.radius,opponent.y+rule.radius);
        let terrain=2;
        for(const p of this.platforms){
          const t=p.oneWay?this.oneWayContact(p,x,y,dx,dy,rule.radius,rule.radius):this.segmentBox(x,y,dx,dy,p.x-rule.radius,p.y-rule.radius,p.x+p.width+rule.radius,p.y+p.height+rule.radius);
          if(t!==null)terrain=Math.min(terrain,t);
        }
        if(target!==null&&target<terrain&&this.fieldVisible(x+dx*target,y+dy*target,opponent))return facing;
        if(terrain<=1){
          x+=dx*terrain;y+=dy*terrain;
          const horizontal=Math.max(0,Math.abs(opponent.x-x)-HALF_WIDTH);
          const vertical=Math.max(0,y-opponent.y,opponent.y-HEIGHT-y);
          return Math.hypot(horizontal,vertical)<=110&&this.fieldVisible(x,y,opponent)?facing:null;
        }
        x+=dx;y+=dy;
      }
      return null;
    }
    if(fighter.character==='aubergine'){
      if(distance>650)return null;
      const x=fighter.x+24*facing,travel=facing*(distance+HALF_WIDTH+3);
      for(let row=0;row<SWORD_RAIN.count;row++){
        const y=fighter.y-SWORD_RAIN.superHeight+(row-(SWORD_RAIN.count-1)/2)*SWORD_RAIN.superSpacing;
        const contact=this.segmentBox(x,y,travel,0,opponent.x-HALF_WIDTH-3,opponent.y-HEIGHT-3,opponent.x+HALF_WIDTH+3,opponent.y+3);
        if(contact===null)continue;
        const blocked=this.platforms.some(p=>{
          if(p.oneWay)return false;
          const t=this.segmentBox(x,y,travel*contact,0,p.x,p.y,p.x+p.width,p.y+p.height);
          const leaving=t===0&&((Math.abs(x-p.x)<TIME_EPSILON&&travel<0)||(Math.abs(x-p.x-p.width)<TIME_EPSILON&&travel>0));
          return t!==null&&!leaving;
        });
        if(!blocked)return facing;
      }
      return null;
    }
    const dash=fighter.character==='default';
    if(distance>(dash?rule.range:fighter.character==='peach'?800:650))return null;
    if(fighter.character==='peach'?(dy< -50||dy>35):Math.abs(dy)>30)return null;
    const y=fighter.y-(fighter.character==='peach'?28:20);
    const radius=dash?HALF_WIDTH:rule.radius,vertical=dash?HEIGHT/2:rule.radius;
    const travel=facing*Math.max(0,distance-HALF_WIDTH-rule.radius);
    for(const p of this.platforms){
      if(p.oneWay||dash&&y+vertical<=p.y+TIME_EPSILON)continue;
      if((travel>0&&fighter.x>=p.x+p.width+radius-TIME_EPSILON)||(travel<0&&fighter.x<=p.x-radius+TIME_EPSILON))continue;
      if(this.segmentBox(fighter.x,y,travel,0,p.x-radius,p.y-vertical,p.x+p.width+radius,p.y+p.height+vertical)!==null)return null;
    }
    if(dash){
      if(!fighter.grounded)return null;
      // A missed dash stops at solid terrain; require footing up to that real endpoint.
      let stop=rule.range;
      for(const p of this.platforms){
        if(p.oneWay||fighter.y<=p.y+TIME_EPSILON)continue;
        if((facing>0&&fighter.x>=p.x+p.width+HALF_WIDTH-TIME_EPSILON)||(facing<0&&fighter.x<=p.x-HALF_WIDTH+TIME_EPSILON))continue;
        const t=this.segmentBox(fighter.x,y,facing*rule.range,0,p.x-HALF_WIDTH,p.y-HEIGHT/2,p.x+p.width+HALF_WIDTH,p.y+p.height+HEIGHT/2);
        if(t!==null)stop=Math.min(stop,t*rule.range);
      }
      // Authored floors can be split into touching pieces (notably the B-52 fuselage).
      const footing:{left:number;right:number}[]=[];
      for(const p of this.platforms.filter(p=>Math.abs(p.y-fighter.y)<8).sort((a,b)=>a.x-b.x)){
        const last=footing[footing.length-1];
        if(last&&p.x<=last.right+1)last.right=Math.max(last.right,p.x+p.width);
        else footing.push({left:p.x,right:p.x+p.width});
      }
      for(let travel=0;travel<stop+18;travel+=18){
        const x=fighter.x+facing*Math.min(travel,stop);
        if(x-HALF_WIDTH<this.bounds.left||x+HALF_WIDTH>this.bounds.right)return null;
        if(!footing.some(p=>x>=p.left+HALF_WIDTH&&x<=p.right-HALF_WIDTH))return null;
      }
    }
    return facing;
  }

  private navigatePlatforms(fighter:Fighter,opponent:Fighter):ControlInput|null {
    const mem=this.memory[fighter.id];
    if(fighter.state==='down'||fighter.state==='thrown'||fighter.state==='hurt'){mem.navigation=undefined;return null;}
    let route=mem.navigation;
    if(route&&fighter.grounded&&!route.launched&&(opponent.platformId===fighter.platformId||opponent.grounded&&opponent.platformId!==route.targetPlatformId)){mem.navigation=route=undefined;mem.navigationRetryMs=0;}
    // A connected platform can be entered without an airborne frame. Hand it off now,
    // rather than giving the old edge-recovery heuristic a turn during the retry delay.
    if(route&&(route.targetId!==opponent.id||this.timeMs-route.startedMs>4500||fighter.grounded&&(route.launched||fighter.platformId!==route.leg.from))){
      mem.navigation=route=undefined;mem.navigationRetryMs=0;
    }
    if(!route){
      if(!fighter.grounded||fighter.platformId===opponent.platformId)return null;
      if((mem.navigationRetryMs??0)>this.timeMs)return null;
      let destination=opponent;
      if(!opponent.grounded){
        if(!this.attackable(fighter,opponent))return null;
        // Pursue a surface under the airborne opponent, not a point in midair.
        // Without this, two CPUs on opposite roofs can spend every landing waiting
        // for the other CPU to land, then jump straight up again.
        let floor:Platform|undefined;
        for(const p of this.platforms){
          if(p.width<2*(HALF_WIDTH+3)||p.y<opponent.y-.15||opponent.x<p.x||opponent.x>p.x+p.width)continue;
          if(!floor||p.y<floor.y)floor=p;
        }
        if(!floor||floor.id===fighter.platformId)return null;
        destination={...opponent,y:floor.y,grounded:true,platformId:floor.id};
      }
      const leg=planPlatformRoute(fighter,destination,this.platforms,getStage(this.config.stage));
      mem.navigationRetryMs=leg?0:this.timeMs+250;
      if(!leg)return null;
      const from=this.platforms.find(p=>p.id===leg.from)!,to=this.platforms.find(p=>p.id===leg.to)!;
      mem.navigation=route={leg,startedMs:this.timeMs,launched:false,targetId:opponent.id,targetPlatformId:destination.platformId,takeoffOffset:leg.takeoffX-from.x,landingOffset:leg.landingX-to.x};
    }
    const from=this.platforms.find(p=>p.id===route.leg.from),to=this.platforms.find(p=>p.id===route.leg.to);
    if(!from||!to||Math.abs(to.dx)>50||Math.abs(to.dy)>50){mem.navigation=undefined;return null;}
    const input=idleInput(),speed=8*CHARACTER[fighter.character].speed*MOVEMENT_SPEED_SCALE;
    if(!fighter.grounded){
      route.launched=true;
      if(route.leg.kind==='doubleJump'&&!route.secondJumpUsed&&fighter.jumpCount===1&&fighter.vy+TIME_EPSILON>=-3){
        input.jump=true;route.secondJumpUsed=true;
      }
      // Stop controlling a missed landing before it suppresses the recovery jump.
      if(fighter.vy>=0&&fighter.y>to.y+6&&!input.jump){mem.navigation=undefined;return null;}
      // Any interior landing is valid. Chasing the simulated point can overshoot a
      // rising platform even though its near edge was already safely reachable.
      let landingPlatform=to;
      if(getStage(this.config.stage).platforms.find(p=>p.id===to.id)?.track){
        let y=fighter.y,vy=fighter.vy,previousSurface=to.y;
        for(let ms=25;ms<=1500;ms+=25){
          const next=platformsAt(this.timeMs+ms,this.config.stage).find(p=>p.id===to.id)!;
          const oldY=y;y+=vy;vy=Math.min(6,vy+(getStage(this.config.stage).gravity??.5));
          if(vy>=0&&oldY<=previousSurface+.15&&y>=next.y){landingPlatform=next;break;}
          previousSurface=next.y;
        }
      }
      const margin=Math.min(HALF_WIDTH+8,landingPlatform.width/2);
      const left=landingPlatform.x+margin,right=landingPlatform.x+landingPlatform.width-margin;
      const projected=fighter.x+fighter.vx*0.7/0.3;
      input.left=projected>right;
      input.right=projected<left;
      // Brake by releasing, then correct only if the body itself is outside.
      if(input.left&&fighter.vx>0&&fighter.x<right||input.right&&fighter.vx<0&&fighter.x>left)input.left=input.right=false;
      if(fighter.vy>=0&&fighter.y<to.y&&fighter.x>=left&&fighter.x<=right&&Math.abs(to.dy)>0.01)input.down=true;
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

  private recoverySupport(f:Fighter): Platform|undefined {
    const inset=HALF_WIDTH+8,gravity=getStage(this.config.stage).gravity??.5;
    const rise=(v:number)=>v<0?v*v/(2*gravity)-v/2:0;
    const available=rise(f.vy)+(f.jumpCount===1?rise(-9):0)+(f.upSpecialReady?rise(-9):0);
    let best:Platform|undefined,lowest=Infinity;
    for(const p of this.platforms){
      if(p.width<2*inset)continue;
      const x=clamp(f.x,p.x+inset,p.x+p.width-inset);
      // A stacked solid's buried top is not a landing (e.g. the underside of the space island).
      if(this.platforms.some(q=>q!==p&&!q.oneWay&&x+HALF_WIDTH>q.x&&x-HALF_WIDTH<q.x+q.width&&q.y<p.y&&q.y+q.height>p.y-HEIGHT))continue;
      const climb=Math.max(0,f.y-p.y),drop=Math.max(0,p.y-f.y);
      const underSolid=!p.oneWay&&f.y-HEIGHT>=p.y+p.height&&f.x+HALF_WIDTH>p.x&&f.x-HALF_WIDTH<p.x+p.width;
      const narrowDeck=p.oneWay?Math.max(0,120-p.width)*2:0;
      const cost=Math.abs(x-f.x)+climb+drop*.45+narrowDeck+(climb>available+2?1000:0)+(underSolid?1000:0);
      if(cost<lowest){lowest=cost;best=p;}
    }
    return best;
  }

  private safeStride(f:Fighter,p:Platform,x:number):number {
    const inset=Math.min(HALF_WIDTH+8,p.width/2),goal=clamp(x,p.x+inset,p.x+p.width-inset);
    const lo=Math.min(f.x,goal)-HALF_WIDTH,hi=Math.max(f.x,goal)+HALF_WIDTH;
    if(this.platforms.some(q=>q.id!==p.id&&!q.oneWay&&q.x<hi&&q.x+q.width>lo&&q.y<f.y-.15&&q.y+q.height>f.y-HEIGHT)||
      getStage(this.config.stage).hazards.some(h=>h.x<hi&&h.x+h.width>lo&&h.y<f.y&&h.y+h.height>f.y-HEIGHT))return f.x;
    return goal;
  }

  // Predict feet crossing this floor, in legacy 25 ms movement units. Prediction is
  // deliberately short: a future jump/DI can change the actual landing.
  private approachLanding(f:Fighter,enemy:Fighter,floor:Platform):number {
    const rise=floor.y-enemy.y,g=getStage(this.config.stage).gravity??.5;
    if(rise<0||rise>170||Math.abs(enemy.vx)<.5)return enemy.x;
    const v=enemy.vy-g/2,steps=Math.min(28,(Math.sqrt(v*v+2*g*rise)-v)/g);
    const lead=clamp(enemy.vx*steps,-145,145),x=enemy.x+lead;
    if(x<floor.x||x>floor.x+floor.width)return enemy.x;
    return this.safeStride(f,floor,x);
  }

  private changeAngle(f:Fighter,enemy:Fighter,p:Platform,b:CpuBout):ControlInput|null {
    const dx=enemy.x-f.x;
    if(b.floor!==p.id||Math.abs(f.x-b.anchor)>28||Math.abs(enemy.x-b.enemyAnchor)>36){b.anchor=f.x;b.enemyAnchor=enemy.x;b.since=this.timeMs;}
    if(b.floor!==p.id)b.stepX=undefined;
    b.floor=p.id;
    if(Math.abs(dx)>95||!this.attackable(f,enemy)){b.since=this.timeMs;b.stepX=undefined;return null;}
    const pinned=this.timeMs-b.since>900+((f.id*181)%500);
    if(b.stepX===undefined&&this.timeMs>=b.restUntil&&(b.attempts>=2||pinned)){
      const other=this.memory[enemy.id].bout;
      // Let one fighter break the lock; mirrors should not both retreat on the same tick.
      if(other?.target===f.id&&other.stepX!==undefined&&other.stepUntil>this.timeMs)return null;
      const towards=Math.sign(dx)||f.facing;
      const retreat=enemy.x-towards*(f.character==='peach'||f.character==='strawberry'?92:70);
      const cross=enemy.x+towards*43;
      const nearEdge=Math.min(f.x-p.x,p.x+p.width-f.x)<92;
      const primary=nearEdge?(Math.abs(cross-(p.x+p.width/2))<Math.abs(retreat-(p.x+p.width/2))?cross:retreat):retreat;
      let goal=this.safeStride(f,p,primary);
      if(Math.abs(goal-f.x)<24)goal=this.safeStride(f,p,primary===cross?retreat:cross);
      b.since=this.timeMs;b.restUntil=this.timeMs+720;
      if(Math.abs(goal-f.x)>=24){b.stepX=goal;b.stepUntil=this.timeMs+340;b.attempts=0;}
    }
    if(b.stepX===undefined)return null;
    const delta=this.safeStride(f,p,b.stepX)-f.x;
    if(this.timeMs>=b.stepUntil||Math.abs(delta)<6){b.stepX=undefined;b.since=this.timeMs;return null;}
    return {...idleInput(),left:delta<0,right:delta>0,superDirection:0};
  }

  private think(fighter: Fighter, opponent: Fighter): ControlInput {
    const c={bounds:this.bounds,gravity:getStage(this.config.stage).gravity??.5,stepMs:this.stepMs,platforms:this.platforms,formEntities:this.formEntities};
    const escape=cpuCeilingEscape(fighter,c);
    if(escape){this.memory[fighter.id].navigation=undefined;fighter.aiCooldownMs=subtract(fighter.aiCooldownMs,this.stepMs);return escape;}
    return filterCpuCeilingInput(fighter,this.thinkCombat(fighter,opponent),c);
  }

  private classicReadySkill(f:Fighter,opponent:Fighter):ControlInput|null {
    if(f.form&&f.form!=='classic'||f.heldItem||f.aiCooldownMs>0||f.state==='shield')return null;
    if(f.downSpecialCooldownMs>this.stepMs&&(f.superSpecialCooldownMs??0)>this.stepMs)return null;
    const targets=[opponent,...this.fighters.filter(v=>v!==opponent&&v.stocks>0&&this.isOpponent(f,v)).sort((a,b)=>Math.abs(a.x-f.x)-Math.abs(b.x-f.x)||a.id-b.id)];
    for(const target of targets)for(const superCast of [true,false]){
      const face=superCast?this.superSpecialFacing(f,target):this.downSpecialFacing(f,target);
      if(face===null)continue;
      f.facing=face;f.aiTargetId=target.id;
      return {...idleInput(),special:true,specialPressed:true,downModifier:true,superPressed:superCast,superDirection:superCast?face:0};
    }
    return null;
  }

  private thinkCombat(fighter: Fighter, opponent: Fighter): ControlInput {
    const input:ControlInput = {...idleInput(),superDirection:0};
    const mem=this.memory[fighter.id];
    if (fighter.stocks <= 0 || fighter.spawnMs > 0) return input;
    fighter.aiCooldownMs = subtract(fighter.aiCooldownMs, this.stepMs);
    const level = clamp(this.config.aiLevels?.[fighter.id] ?? 5, 1, 20);
    const tier=cpuDifficulty(level);
    const endurance=this.config.mode==='endurance'?this.enduranceLevel:1;
    const duel=this.config.mode==='versus'&&this.config.ai?.[opponent.id]===true;
    if(!duel)mem.bout=undefined;
    else if(mem.bout?.target!==opponent.id)mem.bout={target:opponent.id,attempts:0,lastHit:-10000,anchor:fighter.x,enemyAnchor:opponent.x,since:this.timeMs,restUntil:0,stepUntil:0};
    const bout=mem.bout,dy=opponent.y-fighter.y;
    const antiAir=!!bout&&fighter.grounded&&!opponent.grounded&&dy< -16&&dy> -62&&
      Math.abs(opponent.x+opponent.vx*3-fighter.x)<=42&&(opponent.vy>=0||this.timeMs-bout.lastHit<=420)&&bout.attempts<2;
    const busyB=this.formRuntime.batchBusyAI(fighter,opponent);if(busyB)return busyB;
    const recall=this.formRuntime.aiRecall(fighter);
    if(recall){fighter.aiCooldownMs=cpuDecisionMs(level,0.5,endurance);return recall;}
    if(mem.launchedAtMs!==undefined&&!fighter.grounded){
      const stage=getStage(this.config.stage),attacker=this.fighters[fighter.lastAttacker??-1];
      const threat=attacker&&this.isOpponent(fighter,attacker)&&attacker.stocks>0&&attacker.spawnMs<=0?attacker:opponent;
      const evasion=cpuLandingEvasion(fighter,threat,{platforms:this.platforms,bounds:this.bounds,hazards:stage.hazards,gravity:stage.gravity??.5,timeMs:this.timeMs,entities:this.formEntities,launchedAtMs:mem.launchedAtMs,stepMs:this.stepMs,launchSpeed:mem.launchSpeed,diOffset:mem.diOffset,moveScale:this.formRuntime.moveScale(fighter),controlLocked:(mem.defenseLockMs??0)>0},mem.landingPlan);
      if(evasion.plan)mem.landingPlan=evasion.plan;else delete mem.landingPlan;
      if(evasion.input){mem.navigation=undefined;return evasion.input;}
    }
    // The lid stance explicitly accepts a second Q while the original action is still locked.
    if((mem.defenseLockMs??0)<=0){const push=this.formRuntime.aiLidPush(fighter);if(push){fighter.aiCooldownMs=cpuDecisionMs(level,0.5,endurance);return push;}}
    // Attacks are edge-triggered. Do not press or spend a new decision while control is locked.
    if(fighter.action!=='none'||fighter.hitstopMs>0||(mem.defenseLockMs??0)>0||(fighter.stunMs>0&&fighter.state!=='down')||fighter.state==='grabbed') {
      // Block hitstop must not turn a sustained shield into a one-frame tap.
      if(fighter.state==='shield'&&!mem.shieldBroken&&(mem.aiShieldUntilMs??0)>this.timeMs)input.shield=true;
      else mem.aiShieldUntilMs=0;
      if(fighter.stunMs>0||fighter.state==='grabbed')mem.navigation=undefined;
      return input;
    }
    if(!fighter.grounded||mem.shieldBroken||fighter.shield<=0||fighter.state==='down')mem.aiShieldUntilMs=0;
    if(fighter.state==='down'){
      if(fighter.aiCooldownMs<=0&&!mem.getupRequested){input.punch=input.punchPressed=true;}
      return input;
    }
    if((mem.aiShieldUntilMs??0)>this.timeMs+TIME_EPSILON){input.shield=true;return input;}
    // A planned hop should not carry two fighters past a clean melee contact.
    // Only spend an aerial attack when there is a nearby landing under the body.
    if((!fighter.grounded||!opponent.grounded)&&(!bout||bout.attempts<2)&&fighter.aiCooldownMs<=0&&Math.abs(opponent.x-fighter.x)<48&&Math.abs(opponent.y-fighter.y)<34&&
      this.attackable(fighter,opponent)&&this.fieldVisible(fighter.x,fighter.y-20,opponent)&&
      (fighter.grounded||fighter.vy>=0&&this.platforms.some(p=>!p.oneWay&&p.width>=2*(HALF_WIDTH+8)&&p.y>=fighter.y&&p.y-fighter.y<100&&fighter.x>p.x+HALF_WIDTH&&fighter.x<p.x+p.width-HALF_WIDTH))){
      fighter.facing=opponent.x<fighter.x?-1:1;input.punch=input.punchPressed=true;
      fighter.aiCooldownMs=cpuDecisionMs(level,.5,endurance);return input;
    }
    // Keep a viable navigation jump; otherwise recover before reacting to nearby hazards.
    if(!fighter.grounded){const navigation=this.navigatePlatforms(fighter,opponent);if(navigation)return navigation;}
    if(fighter.grounded)mem.recoveryPlatformId=undefined;
    const support=this.platforms.find(p=>p.id===(fighter.grounded?fighter.platformId:mem.recoveryPlatformId))
      ?? this.recoverySupport(fighter);
    if(!fighter.grounded&&support)mem.recoveryPlatformId=support.id;
    const outside=support?fighter.x<support.x+6||fighter.x>support.x+support.width-6:false;
    const recovering=!fighter.grounded&&(outside||fighter.y>(support?.y??250)+40);
    if(recovering){
      const margin=support?Math.min(45,support.width/2):0;
      const targetX=support?clamp(fighter.x,support.x+margin,support.x+support.width-margin):opponent.x;
      input.left=targetX<fighter.x-1;input.right=targetX>fighter.x+1;
      if(fighter.jumpCount===1&&fighter.vy+TIME_EPSILON>=-3)input.jump=true;
      else if(fighter.upSpecialReady&&fighter.vy>-2){input.special=true;input.upModifier=true;}
      return input;
    }
    if(tier!==CPU_DIFFICULTIES[0]){
      const danger=this.items.find(item=>item.kind!=='star'&&item.heldBy===null&&item.state!=='waiting'&&Math.abs(item.y-fighter.y)<70&&Math.abs(item.x-fighter.x)<100)
        ??this.specialFields.find(field=>field.kind==='peachBomb'&&this.fighters[field.owner]&&this.isOpponent(fighter,this.fighters[field.owner])&&Math.abs(field.y-fighter.y)<90&&Math.abs(field.x-fighter.x)<140);
      const shot=this.projectiles.find(p=>p.owner!==fighter.id&&this.fighters[p.owner]&&this.isOpponent(fighter,this.fighters[p.owner])&&Math.abs(p.y-(fighter.y-20))<35&&Math.abs(p.x-fighter.x)<80+level*4&&(fighter.x-p.x)*p.vx>0&&this.fieldVisible(p.x,p.y,fighter));
      if(danger){
        mem.navigation=undefined;
        const direction=fighter.x<danger.x?-1:1;
        const safe=this.platforms.some(p=>p.id===fighter.platformId&&fighter.x+direction*110>p.x+HALF_WIDTH&&fighter.x+direction*110<p.x+p.width-HALF_WIDTH);
        if(fighter.grounded&&safe){input.left=direction<0;input.right=direction>0;input.shield=fighter.shield>25&&!mem.shieldBroken;}
        else {input.jump=true;if(!fighter.grounded){input.left=direction<0;input.right=direction>0;}}
        return input;
      }
      if(shot&&fighter.grounded&&!mem.shieldBroken&&fighter.shield>15&&fighter.aiCooldownMs<=0){
        const guard=this.formRuntime.ai(fighter,opponent,level,true);
        if(guard){fighter.aiCooldownMs=cpuDecisionMs(level,0.5,endurance);return guard;}
        mem.aiShieldUntilMs=this.timeMs+260+level*8;input.shield=true;return input;
      }
    }
    const remote=this.formRuntime.aiMine(fighter);
    if(remote){if(remote.special)fighter.aiCooldownMs=cpuDecisionMs(level,0.5,endurance);return remote;}
    if(tier!==CPU_DIFFICULTIES[0]){
      const star=this.items.filter(item=>item.kind==='star'&&Math.abs(item.y-fighter.y)<120&&Math.abs(item.x-fighter.x)<450)
        .sort((a,b)=>Math.abs(a.x-fighter.x)-Math.abs(b.x-fighter.x))[0];
      const floor=this.platforms.find(p=>p.id===fighter.platformId);
      if(star&&floor&&star.x>floor.x+22&&star.x<floor.x+floor.width-22&&(fighter.starMs??0)<1000&&
        (tier===CPU_DIFFICULTIES[1]||Math.abs(star.x-fighter.x)<70||Math.abs(opponent.x-fighter.x)>80)){
        mem.navigation=undefined;input.left=star.x<fighter.x-8;input.right=star.x>fighter.x+8;input.jump=star.y<fighter.y-45;return input;
      }
    }
    if(tier.minLevel>=CPU_DIFFICULTIES[2].minLevel&&fighter.aiCooldownMs<=0&&fighter.grounded&&
      Math.abs(opponent.y-fighter.y)<=32&&this.fieldVisible(fighter.x,fighter.y-20,opponent)){
      // Read visible melee animation, not the opponent's next input. A spent swing cannot hit again.
      const swing=opponent.action==='punch'||opponent.action==='runPunch'||opponent.action==='uppercut'||opponent.action==='airPunch';
      const window=swing?WINDOWS[opponent.action]:undefined;
      const forward=(fighter.x-opponent.x)*opponent.facing;
      if(window&&opponent.actionFrame<=window[1]&&!opponent.actionHit.includes(fighter.id)&&forward>=-18&&
        forward<=52+clamp(opponent.vx*opponent.facing*3,0,28)&&!mem.shieldBroken&&fighter.shield>15){
        mem.aiShieldUntilMs=this.timeMs+240+level*5;input.shield=true;return input;
      }
      if(tier===CPU_DIFFICULTIES[3]&&window&&opponent.actionFrame>window[1]&&Math.abs(forward)<=42&&
        !fighter.heldItem&&this.attackable(fighter,opponent)){
        fighter.facing=opponent.x<fighter.x?-1:1;input.punch=input.punchPressed=true;
        fighter.aiCooldownMs=cpuDecisionMs(level,0.5,endurance);return input;
      }
    }
    const skill=this.classicReadySkill(fighter,opponent)??this.formRuntime.ai(fighter,opponent,level);
    if(skill){fighter.aiCooldownMs=cpuDecisionMs(level,.5,endurance);return skill;}
    const navigation=fighter.grounded?this.navigatePlatforms(fighter,opponent):null;
    if(navigation)return navigation;
    const standing = fighter.grounded ? this.platforms.find(p => p.id === fighter.platformId) : undefined;
    // Without a traversable route, hold a stable point inside the current support.
    // A position-dependent inward target flips back toward the enemy each edge frame.
    const samePlatform=standing&&opponent.grounded&&opponent.platformId===standing.id;
    const margin=standing?Math.min(samePlatform?6:HALF_WIDTH+8,standing.width/2):0;
    let targetX = standing ? clamp(opponent.x,standing.x+margin,standing.x+standing.width-margin)
      : support ? clamp(opponent.x, support.x + Math.min(45, support.width / 2), support.x + support.width - Math.min(45, support.width / 2)) : opponent.x;
    if (standing && !standing.oneWay && opponent.y > fighter.y + 60) {
      // Solid floors cannot be dropped through. Walk beyond a supported edge instead.
      const exits = [standing.x - HALF_WIDTH - 4, standing.x + standing.width + HALF_WIDTH + 4]
        .filter(x => this.platforms.some(p => p.id !== standing.id && p.y > standing.y + 20 && p.y < this.bounds.bottom && x + HALF_WIDTH > p.x && x - HALF_WIDTH < p.x + p.width))
        .sort((a,b) => Math.abs(a - opponent.x) + Math.abs(a - fighter.x) - Math.abs(b - opponent.x) - Math.abs(b - fighter.x));
      if (exits.length) targetX = exits[0];
    }
    const attackable=this.attackable(fighter,opponent);
    if(bout&&standing&&attackable){
      if(samePlatform){const stride=this.changeAngle(fighter,opponent,standing,bout);if(stride)return stride;}
      else {bout.stepX=undefined;bout.since=this.timeMs;}
      if(!opponent.grounded)targetX=this.approachLanding(fighter,opponent,standing);
      const cover=this.fighters.length===4?teamSupportX(fighter,opponent,this.fighters,standing):null;
      if(cover!==null)targetX=this.safeStride(fighter,standing,cover);
    }
    if(samePlatform&&!attackable){
      // Wait just outside striking distance without backing off a ledge.
      const side=fighter.x===opponent.x?-fighter.facing:Math.sign(fighter.x-opponent.x);
      const inset=Math.min(HALF_WIDTH+8,standing.width/2);
      targetX=clamp(opponent.x+side*105,standing.x+inset,standing.x+standing.width-inset);
    }
    const dx = targetX - fighter.x;
    const followingEdge = standing && !standing.oneWay && targetX !== opponent.x;
    const steeringTolerance=followingEdge?8*CHARACTER[fighter.character].speed*MOVEMENT_SPEED_SCALE*this.dt+1:25;
    input.left = dx < -steeringTolerance;
    input.right = dx > steeringTolerance;
    if (fighter.aiCooldownMs > 0) return input;
    fighter.aiCooldownMs = cpuDecisionMs(level,this.random(),endurance);
    if (!fighter.heldItem && this.items.some(item => item.state === 'waiting' && Math.abs(item.x - fighter.x) <= 40 && Math.abs(item.y - fighter.y) <= 40)) { input.left = input.right = false; input.punch = true; return input; }
    if(fighter.grounded&&!mem.shieldBroken&&fighter.shield>0&&opponent.action!=='none'&&Math.abs(opponent.x-fighter.x)<80&&Math.abs(opponent.y-fighter.y)<55&&this.random()<Math.min(.96,.1+level*.043)){
      mem.aiShieldUntilMs=this.timeMs+240+level*5;input.left=input.right=false;input.shield=true;return input;
    }
    const needsHeight = opponent.y < fighter.y - 45;
    const obstacle = this.platforms.some(p => !p.oneWay && fighter.y > p.y + 1 && fighter.y - HEIGHT < p.y + p.height && Math.abs((dx > 0 ? p.x : p.x + p.width) - fighter.x) < 60);
    // Close the last gap for a ready short-range Q instead of firing basic shots in place.
    if((!fighter.form||fighter.form==='classic')&&!fighter.heldItem&&samePlatform&&!obstacle&&!outside&&fighter.downSpecialCooldownMs<=this.stepMs&&Math.abs(dx)>DOWN_SPECIALS[fighter.character].radius+HALF_WIDTH&&Math.abs(dx)<300&&Math.abs(opponent.y-fighter.y)<20&&this.projectileTarget(fighter,opponent)&&this.fieldVisible(fighter.x,fighter.y-20,opponent))return input;
    if ((needsHeight || obstacle) && (fighter.grounded || (fighter.jumpCount === 1 && fighter.vy + TIME_EPSILON >= -3))) input.jump = true;
    else if (!attackable || !this.fieldVisible(fighter.x,fighter.y-20,opponent)) {
      // Keep steering and platform drops, but don't commit a swing, throw or ordinary shot.
      if(!input.left&&!input.right&&opponent.x!==fighter.x)fighter.facing=opponent.x<fighter.x?-1:1;
    } else if (fighter.heldItem && Math.abs(opponent.x - fighter.x) < 280 && Math.abs(opponent.y - fighter.y) < 100) {
      fighter.facing = opponent.x < fighter.x ? -1 : 1;
      input.punch = true;
    } else if (Math.abs(opponent.x - fighter.x) < 52 && Math.abs(opponent.y - fighter.y) < 55) {
      const stride=bout&&samePlatform&&Math.abs(dx)>28&&Math.abs(dx)<=52&&Math.abs(this.safeStride(fighter,standing!,opponent.x)-fighter.x)>18;
      input.left=!!stride&&dx<0;input.right=!!stride&&dx>0;
      fighter.facing = opponent.x < fighter.x ? -1 : 1;
      input.punch = true; input.upModifier = bout?antiAir:opponent.y < fighter.y - 20;
    } else if (Math.abs(opponent.x - fighter.x) < (fighter.character === 'strawberry' ? 175 : 380) && Math.abs(opponent.y - fighter.y) < 35 && this.random() < Math.min(0.95, 0.3 + level * 0.0325)) input.special = true;
    if (fighter.grounded && standing?.oneWay && opponent.y > fighter.y + 60 && !outside) input.down = true;
    return input;
  }
}
