import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {networkInterfaces} from 'node:os';
import {ArenaEngine} from '../src/game/engine';
import {STEP_MS, type CombatEvent, type Fighter, type MatchConfig, type StageId} from '../src/game/model';

const stages: StageId[] = ['rooftop','mogadishu','b52','space'];
const levels = [7,20], seeds = [11,29,47,83], durationMs = 60000;
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const counts = () => ({starts:0, damagingHits:0, damage:0, dashKOs:0, creditedKOs:0,
  ringouts:0, uncreditedRingouts:0, uncreditedSoonAfterDash:0, activeMs:0, cpuActiveMs:0});
type Contact = {attacker:Fighter; victim:Fighter; superHit?:boolean};
type Hooks = {startSuper(f:Fighter):void; hit(h:Contact):void; emit(e:CombatEvent):void};
function simulate(config:MatchConfig, observe:boolean) {
  const engine = new ArenaEngine(structuredClone(config),STEP_MS), c = counts();
  const events: Record<string,unknown>[] = [];
  const casts = new Map<number,{id:number; atMs:number}>();
  const lastHit = new Map<number,{attacker:number; castId:number|null; atMs:number}>();
  if (observe) {
    const h = engine as unknown as Hooks, {startSuper, hit, emit} = h;
    for (const fn of [startSuper,hit,emit]) assert.equal(typeof fn,'function');
    h.startSuper = function(f) {
      startSuper.call(this,f);
      const a = engine.superAttacks.find(a=>a.owner===f.id && a.kind==='electricDash');
      assert.ok(a && a.id!==casts.get(f.id)?.id,'Expected a newly created electric dash');
      casts.set(f.id,{id:a.id,atMs:engine.timeMs}); c.starts++;
      const v = engine.fighters[1-f.id];
      events.push({kind:'start',atMs:engine.timeMs,player:f.id,castId:a.id,x:f.x,y:f.y,dx:v.x-f.x,dy:v.y-f.y});
    };
    h.hit = function(contact) {
      const {victim:v,attacker:a} = contact, before = v.damage, shield = v.shield, combo = v.combo, stamp = v.hitAtMs;
      hit.call(this,contact);
      const damage = v.damage-before;
      if (!(damage>0 || v.shield<shield || v.combo!==combo || v.hitAtMs!==stamp)) return;
      // With this fixed classic/default roster, superHit identifies only dash impact/burst.
      const castId = contact.superHit ? casts.get(a.id)?.id : null;
      assert.notEqual(castId,undefined,'Super hit has no matching start');
      lastHit.set(v.id,{attacker:a.id,castId:castId??null,atMs:engine.timeMs});
      if (castId!=null && damage>0) {
        c.damagingHits++; c.damage+=damage;
        events.push({kind:'damage',atMs:engine.timeMs,player:a.id,victim:v.id,castId,damage});
      }
    };
    h.emit = function(event) {
      if (event.kind==='death' && event.player!==undefined) {
        const f=engine.fighters[event.player], contact=lastHit.get(f.id), cast=casts.get(f.id);
        const killer=f.lastAttacker, dashKO=killer!==null && contact?.attacker===killer && contact.castId!==null;
        const sinceOwnDashMs=cast ? round(engine.timeMs-cast.atMs) : null;
        c.ringouts++;
        if (killer!==null) c.creditedKOs++; else c.uncreditedRingouts++;
        if (dashKO) c.dashKOs++;
        if (killer===null && sinceOwnDashMs!==null && sinceOwnDashMs<=1500) c.uncreditedSoonAfterDash++;
        events.push({kind:'ringout',atMs:engine.timeMs,player:f.id,killer,dashKO,lastHit:contact??null,
          ownCastId:cast?.id??null,sinceOwnDashMs,x:f.x,y:f.y,bounds:{...engine.bounds}});
        lastHit.delete(f.id); casts.delete(f.id);
      }
      emit.call(this,event);
    };
  }
  let steps=0;
  while (c.activeMs+STEP_MS<=durationMs+1e-6) {
    assert.ok(++steps<20000 && engine.phase!=='finished','Match clock stopped early');
    const before=engine.timeMs;
    engine.step();
    const elapsed=engine.timeMs-before;
    c.activeMs+=elapsed;
    c.cpuActiveMs+=elapsed*2; // Endless time rule: both CPU seats stay in play after a death.
  }
  assert.ok(Math.abs(c.activeMs-durationMs)<1e-6);
  c.activeMs=round(c.activeMs); c.cpuActiveMs=round(c.cpuActiveMs);
  if (observe) {
    assert.equal(c.creditedKOs,engine.fighters.reduce((n,f)=>n+f.kills,0));
    assert.equal(c.ringouts,engine.fighters.reduce((n,f)=>n+f.deaths,0));
  }
  return {config,stepMs:STEP_MS,steps,counts:c,events,stateHash:engine.stateHash()};
}

const variant=process.argv[2];
assert.ok(variant==='new' || variant==='baseline');
assert.equal(process.cwd(),'/work'); assert.equal(process.env.ARENA_THUNDER_DASH_ISOLATED,'1');
for (const path of ['/mnt','/home','/etc/resolv.conf','/work/.env','/work/.local','/work/.wrangler']) assert.ok(!existsSync(path),path);
assert.ok(Object.keys(networkInterfaces()).every(name=>name==='lo'));
const runs:ReturnType<typeof simulate>[]=[];
for (const stage of stages) for (const level of levels) for (const seed of seeds) {
  runs.push(simulate({mode:'versus',stage,seed,characters:['default','default'],forms:['classic','classic'],
    ai:[true,true],aiLevels:[level,level],stocks:3,rule:'time',timeLimitMs:0,itemFrequency:0,starItems:false},true));
}
const sample=runs.find(r=>r.counts.starts>0)??runs[0], clean=simulate(sample.config,false);
assert.equal(sample.stateHash,clean.stateHash,'Observation altered match state');
const totals=counts();
for (const r of runs) for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key]+=r.counts[key];
console.log(JSON.stringify({schema:1,variant,protocol:{durationMs,stages,levels,seeds,
  activeMs:'Engine clock; excludes countdown and cinematic freeze; cpuActiveMs sums both CPU seats.',
  dashKOs:'Engine credits the killer and the last accepted hit/shield contact was their dash or burst.',
  uncreditedRingouts:'No killer assigned by the engine; not proof the dash caused a fall.',
  uncreditedSoonAfterDash:'Subset within 1500 active ms of own dash start, in the same life; temporal association only.'},
  engineSha256:readFileSync('artifacts/engine-sha256.txt','utf8').trim().split(/\s+/)[0],
  totals,verification:{config:sample.config,observedHash:sample.stateHash,cleanHash:clean.stateHash},runs},null,2));
