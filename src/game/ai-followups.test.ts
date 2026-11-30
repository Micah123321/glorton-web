import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput, STEP_MS, type CharacterId, type Fighter, type Platform} from './model';
import type {FormId} from './forms';
import {FORM_TUNING, type SkillChannel} from './skill-definitions';

// Only stage animation is replaced; casts, CPU decisions, collisions and damage use step().
function arena(rate: number, character: CharacterId, form: FormId, count = 2) {
  const e = new ArenaEngine({mode: 'versus',
    characters: [character, ...Array<CharacterId>(count - 1).fill('peach')],
    forms: [form, ...Array<FormId>(count - 1).fill('classic')],
    ai: Array<boolean>(count).fill(false), aiLevels: [20], stocks: 5, seed: 71,
    itemFrequency: 0, rule: 'time', timeLimitMs: 0}, rate);
  e.phase = 'playing';
  const floor: Platform = {id: 'followup-floor', x: 100, y: 250, width: 1000,
    height: 30, oneWay: false, dx: 0, dy: 0};
  e.platforms = [floor];
  (e as unknown as {updatePlatforms(): void}).updatePlatforms = () => {};
  e.fighters.forEach((f, i) => {
    place(e, f, i === 0 ? 400 : 900 + (i - 1) * 150);
    f.facing = 1;
    f.superSpecialCooldownMs = 10000;
  });
  return e;
}

function place(e: ArenaEngine, f: Fighter, x: number) {
  Object.assign(f, {x, y: e.platforms[0].y, vx: 0, vy: 0, grounded: true,
    platformId: e.platforms[0].id, state: 'idle', action: 'none', actionMs: 0,
    actionFrame: 0, stunMs: 0, hitstopMs: 0, spawnMs: 0, invulnerableMs: 0});
}
function advance(e: ArenaEngine, ms: number) {
  for (let i = 0; i < Math.ceil((ms - 1e-7) / e.stepMs); i++) e.step();
}
function until(e: ArenaEngine, ready: () => boolean, budgetMs: number, message: string) {
  for (let i = 0; i < Math.ceil(budgetMs / e.stepMs) && !ready(); i++) e.step();
  assert.ok(ready(), message);
}
function cast(e: ArenaEngine, channel: SkillChannel) {
  const f = e.fighters[0];
  if (channel === 'ultimate') f.superSpecialCooldownMs = 0;
  e.step(e.fighters.map((_, i) => i === 0 ? {...idleInput(), special: true,
    specialPressed: true, downModifier: channel === 'down',
    superPressed: channel === 'ultimate', superDirection: 0 as const} : idleInput()));
  assert.equal(f.action, channel === 'down' ? 'downSpecial' : 'superSpecial');
  assert.equal(f.formState?.[channel]?.phase, 'windup');
  assert.ok((channel === 'down' ? f.downSpecialCooldownMs : f.superSpecialCooldownMs!) > 0);
}
function cpu(e: ArenaEngine) {
  e.config.ai![0] = true;
  e.fighters[0].aiCooldownMs = 0;
}
function ultimateReady(rate: number, character: CharacterId, form: FormId) {
  const e = arena(rate, character, form);
  e.fighters[0].downSpecialCooldownMs = 10000;
  cast(e, 'ultimate');
  // Include the real cinematic clock instead of deleting its effect or seeding ready state.
  until(e, () => e.fighters[0].formState?.ultimate?.phase === 'ready', 1800, 'R becomes ready');
  assert.equal(e.fighters[0].action, 'none');
  return e;
}
function mineReady(rate: number, armed = true) {
  const e = arena(rate, 'peach', 'demolition', 3);
  cast(e, 'down');
  until(e, () => e.formEntities.some(d => d.kind === 'mine'), 500, 'first Q tosses a real mine');
  const mine = e.formEntities.find(d => d.kind === 'mine')!;
  until(e, () => mine.phase === (armed ? 'ready' : 'growing') &&
    e.fighters[0].formState?.down?.phase === 'ready', 1000, 'mine lands before arming');
  assert.equal(mine.platformId, e.platforms[0].id);
  const [f, decoy, victim] = e.fighters;
  place(e, f, mine.x - 220);
  place(e, decoy, f.x - 60);
  place(e, victim, mine.x + 60);
  f.aiTargetId = decoy.id;
  assert.equal(e.selectTarget(f)?.id, decoy.id);
  return {e, f, decoy, victim, mine, skill: f.formState!.down!};
}
function lidReady(rate: number, offset: number) {
  const e = arena(rate, 'trash', 'scrap_fortress');
  cast(e, 'down');
  until(e, () => e.fighters[0].formState?.down?.phase === 'stance', 200, 'Q raises its lid');
  place(e, e.fighters[1], e.fighters[0].x + offset);
  return e;
}

for (const rate of [25, STEP_MS]) {
  test(`CPU plans the whole mine sequence without shooting its target out of the blast at ${rate}`, () => {
    const e=arena(rate,'peach','demolition',3),[f,decoy,victim]=e.fighters;
    place(e,decoy,f.x+100);place(e,victim,f.x+300);cpu(e);
    until(e,()=>e.formEntities.some(m=>m.kind==='mine'&&m.phase==='growing'),900,'CPU places its own mine');
    const mine=e.formEntities.find(m=>m.kind==='mine')!;
    place(e,decoy,f.x-55);place(e,victim,mine.x+105);
    until(e,()=>f.formState?.down?.phase==='confirm',700,'AI presses the second Q');
    assert.equal(f.aiTargetId,decoy.id);
    until(e,()=>mine.phase==='spent',500,'mine detonates');
    assert.equal(victim.damage,28);assert.equal(decoy.damage,0);
    assert.ok(e.effects.some(effect=>effect.owner===f.id&&effect.effectTag==='mine'));
  });

  test(`CPU returns to a valid espresso anchor for a hit at low damage at ${rate}`, () => {
    const e=arena(rate,'coffee','double_espresso'),[f,target]=e.fighters;
    cast(e,'down');until(e,()=>f.formState?.down?.phase==='ready',900,'return window opens');
    const anchor=e.formEntities.find(d=>d.kind==='afterimage')!;
    place(e,target,anchor.x+20);cpu(e);
    until(e,()=>f.formState?.down?.phase==='return',150,'CPU activates Q at low damage');
    until(e,()=>target.damage>0,250,'return connects');
    assert.equal(f.x,anchor.x);assert.equal(target.damage,FORM_TUNING.coffee.returnDamage);
  });

  for (const dx of [0, 105]) test(`CPU confirms a real mine for a non-lock enemy at dx=${dx}, ${rate}`, () => {
    const {e, f, decoy, victim, mine, skill} = mineReady(rate);
    place(e, victim, mine.x + dx);
    const castId = skill.castId;
    cpu(e);
    e.step();
    assert.equal(f.aiTargetId, decoy.id, 'a closer opponent still attracts the CPU');
    assert.equal(f.formState?.down?.castId, castId);
    assert.equal(skill.phase, 'confirm', 'CPU actually starts the second Q');
    assert.equal(f.action, 'downSpecial');
    assert.equal(mine.phase, 'ready');
    assert.equal(victim.damage, 0);
    until(e, () => mine.phase === 'warning', 150, 'confirmation finishes before warning');
    assert.equal(victim.damage, 0, 'warning is harmless');
    assert.ok(mine.triggerAtMs! > e.timeMs);
    until(e, () => victim.damage > 0, 250, 'warning resolves into explosion damage');
    assert.equal(victim.damage, 28, 'body edge at dx=105 lies within the blast');
    assert.equal(decoy.damage, 0);
    assert.equal(e.formEntities.some(d => d.id === mine.id), false);
    assert.ok(e.effects.some(effect => effect.owner === f.id && effect.effectTag === 'mine'));
  });

  for (const blocked of ['teammate', 'invulnerable', 'wall', 'unarmed'] as const) {
    test(`CPU leaves a mine untriggered for ${blocked} at ${rate}`, () => {
      const {e, f, decoy, victim, mine, skill} = mineReady(rate, blocked !== 'unarmed');
      if (blocked === 'teammate') { f.team = victim.team = 0; decoy.team = 1; }
      if (blocked === 'invulnerable') victim.invulnerableMs = 2000;
      if (blocked === 'wall') e.platforms.push({id: 'mine-wall', x: mine.x + 25, y: 150,
        width: 10, height: 100, oneWay: false, dx: 0, dy: 0});
      const phase = mine.phase;
      cpu(e);
      advance(e, 150);
      assert.equal(skill.phase, 'ready');
      assert.equal(mine.phase, phase);
      assert.equal(mine.triggerAtMs, undefined);
      assert.equal(victim.damage, 0);
      assert.ok(e.formEntities.includes(mine));
    });
  }

  test(`CPU actively pushes a reachable front enemy before the lid times out at ${rate}`, () => {
    const e = lidReady(rate, 120), [f, target] = e.fighters;
    const skill = f.formState!.down!, start = e.timeMs;
    cpu(e);
    advance(e, 250);
    assert.equal(skill.phase, 'stance', 'an untouched lid waits at least 300ms');
    until(e, () => skill.phase === 'push', 550, 'CPU presses Q during stance');
    assert.ok(e.timeMs - start >= 300 - 1e-7);
    assert.ok(e.timeMs - start < FORM_TUNING.lid.stanceMs, 'not the automatic timeout');
    assert.equal(skill.lockedFacing, 1);
    assert.equal(f.action, 'downSpecial');
    until(e, () => target.damage > 0, 200, 'active push actually hits');
    assert.equal(target.damage, 10);
    assert.ok(e.formCasts.find(c => c.id === skill.castId)?.parts.push.includes(target.id));
  });

  test(`CPU keeps its lid raised for an enemy behind the locked facing at ${rate}`, () => {
    const e = lidReady(rate, -120), f = e.fighters[0], skill = f.formState!.down!;
    cpu(e);
    advance(e, 650);
    assert.equal(skill.phase, 'stance');
    assert.equal(skill.lockedFacing, 1);
    assert.equal(f.facing, 1);
    assert.equal(e.fighters[1].damage, 0);
  });

  for (const dx of [120, 200]) test(`CPU actively releases an R sword pair at dx=${dx}, ${rate}`, () => {
    const e = ultimateReady(rate, 'aubergine', 'sword_master'), [f, target] = e.fighters;
    const skill = f.formState!.ultimate!, guard = e.formEntities.find(d => d.id === skill.anchorId)!;
    place(e, target, f.x + dx);
    assert.equal(guard.count, 6);
    cpu(e);
    e.step();
    assert.equal(skill.phase, 'release', 'R follow-up wins over a normal single sword');
    assert.equal(f.action, 'superSpecial');
    assert.equal(guard.count, 6, 'release retains its windup');
    until(e, () => guard.count === 4, 200, 'R releases two real flying swords');
    e.config.ai![0] = false;
    const swords = e.formEntities.filter(d => d.kind === 'flyingSword' && d.castId === skill.castId);
    assert.equal(swords.length, 2);
    assert.equal(skill.remainingUses, 4);
    assert.equal(skill.stage, 1);
    assert.ok(swords.every(d => d.group === 1 && d.meta.source === 'ultimate' && !d.final));
    until(e, () => target.damage > 0, 500, 'released pair reaches the enemy');
    assert.equal(target.damage, 10);
  });

  test(`CPU keeps the distant R single-sword attack at ${rate}`, () => {
    const e = ultimateReady(rate, 'aubergine', 'sword_master'), [f, target] = e.fighters;
    const skill = f.formState!.ultimate!, guard = e.formEntities.find(d => d.id === skill.anchorId)!;
    place(e, target, f.x + 500);
    cpu(e);
    e.step();
    e.config.ai![0] = false;
    assert.equal(f.action, 'punch');
    assert.equal(skill.phase, 'ready');
    assert.equal(guard.count, 5);
    assert.equal(skill.remainingUses, 5);
    assert.equal(e.formEntities.filter(d => d.kind === 'flyingSword').length, 1);
    until(e, () => target.damage > 0, 1250, 'long-range single remains effective');
    assert.equal(target.damage, 10);
  });

  test(`CPU retains its R swords and parries an incoming shot at ${rate}`, () => {
    const e = ultimateReady(rate, 'aubergine', 'sword_master'), [f, target] = e.fighters;
    const skill = f.formState!.ultimate!, guard = e.formEntities.find(d => d.id === skill.anchorId)!;
    place(e, target, f.x + 160);
    e.projectiles.push({id: 9000, owner: target.id, kind: 'bullet', x: f.x + 140, y: f.y - 20,
      vx: -8, vy: 0, ageMs: 0, lifeMs: 1000});
    cpu(e);
    e.step();
    assert.equal(skill.phase, 'ready');
    assert.equal(guard.count, 6);
    assert.equal(e.formEntities.some(d => d.kind === 'flyingSword'), false);
    until(e, () => e.projectiles.length === 0, 500, 'orbit guard intercepts the shot');
    assert.equal(guard.count, 6);
    assert.equal(f.damage, 0);
    assert.equal(e.formEntities.some(d => d.kind === 'flyingSword'), false);
    assert.ok(e.effects.some(effect => effect.effectTag === 'parrySlash'));
  });

  test(`CPU continues coffee R through the second and third real dash at ${rate}`, () => {
    const e = ultimateReady(rate, 'coffee', 'double_espresso'), [f, target] = e.fighters;
    const skill = f.formState!.ultimate!, castId = skill.castId, deadline = skill.windowEndMs;
    assert.equal(skill.stage, 0);
    assert.equal(skill.remainingUses, 2);
    for (const stage of [1, 2]) {
      place(e, target, f.x + 140);
      const x = f.x, damage = target.damage;
      cpu(e);
      e.step();
      assert.equal(f.formState?.ultimate?.castId, castId);
      assert.equal(skill.phase, 'dash');
      assert.equal(skill.stage, stage);
      assert.equal(skill.remainingUses, 2 - stage);
      assert.equal(f.action, 'superSpecial');
      assert.ok(f.x > x && skill.distance > 0, 'continuation actually moves');
      until(e, () => target.damage > damage, 350, 'dash ' + stage + ' connects');
      assert.equal(target.damage - damage, stage === 1 ? 8 : 26);
      if (stage === 1) {
        until(e, () => skill.phase === 'ready', 500, 'second dash opens the final continuation');
        assert.equal(skill.windowEndMs, deadline, 'continuations never extend their window');
      }
    }
  });

  test(`CPU does not continue coffee R across an unsupported landing at ${rate}`, () => {
    const e = ultimateReady(rate, 'coffee', 'double_espresso'), [f, target] = e.fighters;
    const skill = f.formState!.ultimate!, x = f.x;
    place(e, target, x + 140);
    e.platforms[0].width = x + 45 - e.platforms[0].x;
    cpu(e);
    e.step();
    assert.equal(skill.stage, 0);
    assert.equal(skill.remainingUses, 2);
    assert.equal(skill.phase, 'ready');
    assert.notEqual(f.action, 'superSpecial');
    assert.ok(Math.abs(f.x - x) < 10, 'no unsafe dash displacement');
    assert.equal(target.damage, 0);
  });
}
