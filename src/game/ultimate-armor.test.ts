import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {FORMS, type FormId} from './forms';
import {SUPER_TEMPO} from './combat-rules';
import {hitMeta, type HitMeta, type SkillPhase} from './skill-definitions';
import {STEP_MS, idleInput, type CharacterId, type ControlInput, type Fighter} from './model';
import {finishCutscene} from './test-fixtures';

// Pure simulation fixtures; the parent runner owns process/filesystem isolation.
const forms = FORMS.filter(f => f.availability === 'enabled');
const enabled = forms.filter(f => f.id !== 'classic');
const EPS = 1e-6;

function arena(character: CharacterId, form: FormId, rate: number, seat = 0, fortress = false) {
  const characters: CharacterId[] = ['peach', 'peach'];
  const selected: FormId[] = ['classic', 'classic'];
  characters[seat] = character; selected[seat] = form;
  if (fortress) {characters[1 - seat] = 'trash'; selected[1 - seat] = 'scrap_fortress';}
  const e = new ArenaEngine({mode:'versus', characters, forms:selected, stocks:5, seed:83,
    itemFrequency:0, rule:'time', timeLimitMs:0}, rate);
  e.phase = 'playing';
  e.platforms = [{id:'fixture', x:0, y:250, width:1100, height:20, oneWay:true, dx:0, dy:0}];
  (e as unknown as {updatePlatforms: () => void}).updatePlatforms = () => {};
  e.fighters.forEach((f, i) => Object.assign(f, {x:i === seat ? 350 : 1000, y:250,
    vx:0, vy:0, grounded:true, platformId:'fixture', state:'idle', spawnMs:0,
    invulnerableMs:0, superSpecialCooldownMs:i === seat ? 0 : 6000, facing:1}));
  return e;
}

function tick(e: ArenaEngine, seat = 0, input: Partial<ControlInput> = {}) {
  const inputs = e.fighters.map(() => idleInput());
  inputs[seat] = {...idleInput(), ...input}; e.step(inputs);
}
function press(e: ArenaEngine, seat = 0, down = false) {
  tick(e, seat, {special:true, specialPressed:true, superPressed:!down, downModifier:down,
    superDirection:down ? 0 : 1});
}
function until(e: ArenaEngine, done: () => boolean, label: string, limitMs = 3500) {
  for (let n = 0; !done(); n++) {
    assert.ok(n < Math.ceil(limitMs / e.stepMs), label); e.step();
  }
}
function cast(e: ArenaEngine, seat = 0) {
  press(e, seat);
  assert.equal(e.fighters[seat].action, 'superSpecial', 'input must start a real ultimate');
  assert.ok(e.events.some(v => v.kind === 'superCast' && v.player === seat));
  finishCutscene(e);
}
function near(actual: number, expected: number, label: string) {
  assert.ok(Math.abs(actual - expected) < EPS, `${label}: ${actual} != ${expected}`);
}
function protectedAction(f: Fighter) {
  assert.equal(f.action, 'superSpecial'); assert.equal(f.state, 'attack');
  noControlReaction(f);
}
function noControlReaction(f: Fighter) {
  assert.equal(f.stunMs, 0); assert.equal(f.hitstopMs, 0); assert.equal(f.electricMs, 0);
  assert.equal(f.formState?.root, undefined); assert.equal(f.formState?.displacement, undefined);
}
function incoming(e: ArenaEngine, victim: Fighter, source: HitMeta['source'] = 'special') {
  const shot = {id:900000 + e.projectiles.length, kind:'energy' as const, owner:1 - victim.id,
    x:victim.x, y:victim.y - 20, vx:0, vy:0, gravity:0, ageMs:0, lifeMs:1000,
    damage:8, power:4, electricMs:300, meta:hitMeta(source)};
  e.projectiles.push(shot); return shot;
}
function areaHit(e: ArenaEngine, victim: Fighter, environmental = false) {
  const explosion = {id:910000 + e.explosions.length, owner:1 - victim.id, x:victim.x, y:victim.y,
    size:2, ageMs:0, activeMs:100, lifeMs:120, hitIds:[] as number[], excludeOwner:true,
    damage:8, power:4, environmental, meta:hitMeta(environmental ? 'hazard' : 'special')};
  e.explosions.push(explosion); return explosion;
}
function primeGrab(e: ArenaEngine, seat: number) {
  tick(e, seat, {punch:true, punchPressed:true});
  until(e, () => e.fighters[seat].actionFrame >= 3, 'punch must enter its real grab window');
  assert.equal(e.fighters[seat].action, 'punch');
}
function product(e: ArenaEngine, seat: number) {
  const f = e.fighters[seat], form = f.form;
  if (form === 'classic') {
    until(e, () => e.superAttacks.some(a => a.owner === seat &&
      (a.ageMs > 0 || (a.wavesEmitted ?? 0) > 0)), 'classic ultimate must advance after the hit');
    if (f.character === 'default') assert.ok(f.x > 350, 'electric dash must move');
    if (f.character === 'aubergine') assert.ok(e.projectiles.some(p => p.owner === seat && p.rainSuper));
    return;
  }
  until(e, () => f.formState?.ultimate?.phase !== 'windup', 'form windup must actually resolve');
  assert.ok(f.formState?.ultimate, 'incoming hit must preserve the cast');
  const s = f.formState.ultimate;
  const entity = (kind: ArenaEngine['formEntities'][number]['kind']) => e.formEntities.find(v => v.owner === seat && v.castId === s.castId && v.kind === kind);
  switch (form) {
    case 'thorn_queen': assert.ok(e.formEntities.some(v => v.owner === seat && v.kind === 'garden')); break;
    case 'demolition': assert.equal(e.formEntities.filter(v => v.owner === seat && v.kind === 'blastPoint').length, 3); break;
    case 'sword_master': assert.equal(e.formEntities.find(v => v.owner === seat && v.kind === 'guardSword')?.count, 6); break;
    case 'scrap_fortress': assert.equal(f.formState.ultimate.phase, 'grab'); break;
    case 'double_espresso': case 'magnetic_core': {
      assert.equal(s.phase, 'dash'); const x = f.x; e.step(); assert.ok(f.x > x); break;
    }
    case 'aurora':
      assert.equal(s.phase, 'release'); e.step(); assert.equal(entity('auroraRay')?.b2Mode, 'fan'); break;
    case 'rocket_rider': {
      assert.equal(s.phase, 'hold'); const ride = entity('rideRocket'); assert.ok(ride);
      assert.equal(ride.id, s.anchorId); const x = ride.x; e.step(); assert.ok(ride.x > x); assert.equal(f.x, ride.x); break;
    }
    case 'recycler':
      assert.equal(s.phase, 'ready'); assert.equal(entity('mech')?.phase, 'active'); assert.equal(entity('mech')!.id, s.anchorId); break;
    case 'cold_brew':
      assert.equal(s.phase, 'hold'); assert.equal(entity('iceberg')?.phase, 'warning'); assert.equal(entity('iceberg')!.id, s.anchorId); break;
    case 'storm_core':
      assert.equal(s.phase, 'recover'); assert.equal(entity('stormCloud')?.phase, 'active'); break;
    case 'shadow_ronin':
      assert.equal(s.phase, 'ready'); assert.equal(s.remainingUses, 2);
      assert.ok(e.effects.some(v => v.owner === seat && v.kind === 'formImpact' && v.effectTag === 'moonSlash0')); break;
    default: assert.fail('No ultimate evidence for ' + form);
  }
}

test('armor matrix covers exactly six classics and twelve enabled variants', () => {
  assert.equal(forms.length, 18); assert.equal(enabled.length, 12);
  assert.equal(new Set(forms.map(v => `${v.character}/${v.id}`)).size, 18);
  assert.equal(forms.filter(f => f.id === 'classic').length, 6);
});

for (const rate of [25, STEP_MS]) {
  for(const seat of [0,1])for(const stage of [1,2])for(const source of ['projectile','area'] as const)
  test('moon continuation keeps armor and remaining cuts after '+source+' / '+rate+'/'+seat+'/'+stage,()=>{
    const e=arena('aubergine','shadow_ronin',rate,seat),f=e.fighters[seat];cast(e,seat);
    until(e,()=>f.formState?.ultimate?.phase==='ready','first slash');
    if(stage===2)press(e,seat);
    const s=f.formState!.ultimate!,remaining=s.remainingUses,deadline=s.windowEndMs,castId=s.castId;
    const x=f.x,y=f.y;
    if(source==='projectile')incoming(e,f);else areaHit(e,f);
    tick(e);assert.equal(f.damage,8);noControlReaction(f);
    assert.equal(f.x,x);assert.equal(f.y,y);assert.equal(f.formState?.ultimate?.castId,castId);
    assert.equal(s.remainingUses,remaining);assert.equal(s.windowEndMs,deadline);
    const restored=new ArenaEngine(e.config,rate);restored.importState(JSON.parse(JSON.stringify(e.exportState())));
    (restored as unknown as {updatePlatforms():void}).updatePlatforms=()=>{};
    press(e,seat);press(restored,seat);assert.equal(e.stateHash(),restored.stateHash());
    assert.equal(s.remainingUses,remaining-1);assert.ok(s.windowEndMs!>deadline!);near(s.windowEndMs!-e.timeMs,1800,'renewed continuation window');
    assert.ok(e.effects.some(v=>v.effectTag==='moonSlash'+stage));
  });
  for(const seat of [0,1])test('moon continuation rejects grab but expires on its original deadline / '+rate+'/'+seat,()=>{
    const e=arena('aubergine','shadow_ronin',rate,seat),f=e.fighters[seat],enemy=e.fighters[1-seat];cast(e,seat);
    until(e,()=>f.formState?.ultimate?.phase==='ready','first slash');
    const deadline=f.formState!.ultimate!.windowEndMs!;
    primeGrab(e,1-seat);enemy.x=f.x+15;tick(e);
    assert.notEqual(f.state,'grabbed');assert.equal(enemy.targetId,null);assert.ok(f.formState?.ultimate);
    enemy.x=1000;until(e,()=>e.timeMs+rate+EPS>=deadline,'last protected frame');
    const beforeDamage=f.damage;areaHit(e,f);tick(e);assert.equal(f.formState?.ultimate,undefined);
    assert.ok(f.damage>beforeDamage);assert.equal(f.state,'thrown');assert.ok(f.stunMs>0);
  });
  for (const definition of forms) for (const seat of [0, 1]) for (const source of ['special', 'ultimate'] as const) {
    test(`${definition.character}/${definition.id} same-frame ${source} hit, seat ${seat}, ${rate}`, () => {
      const e = arena(definition.character, definition.id, rate, seat), f = e.fighters[seat], other = e.fighters[1 - seat];
      // Thorn seeds derive their clock from charge timestamps, not this timer.
      const downCooldown = definition.id === 'thorn_queen' ? 0 : 2222;
      f.downSpecialCooldownMs = downCooldown;
      const shot = incoming(e, f, source);
      press(e, seat);
      const dealt = definition.id === 'classic' && definition.character === 'trash' ? 0 : 8;
      assert.equal(f.damage, dealt); protectedAction(f);
      if (dealt) {
        assert.ok(!e.projectiles.includes(shot), 'contact must consume the projectile');
        assert.ok(e.events.some(v => v.kind === 'hit' && v.player === other.id));
      } else assert.ok((f.voidMs ?? 0) > 0, 'classic void retains damage immunity');
      const recharge = source === 'special' ? dealt : 0;
      near(f.superSpecialCooldownMs!, definition.ultimateCooldownMs - recharge * SUPER_TEMPO.takenRechargeMs, 'victim meter');
      near(other.superSpecialCooldownMs!, 6000 - rate - recharge * SUPER_TEMPO.dealtRechargeMs, 'attacker meter');
      near(f.downSpecialCooldownMs, Math.max(0, downCooldown - rate), 'down skill economy');
      assert.equal(e.events.filter(v => v.kind === 'superCast' && v.player === seat).length, 1);
      finishCutscene(e); product(e, seat);
    });
  }

  for (const definition of forms.filter(v => v.id === 'classic')) test(`${definition.character} classic active action withstands electric hit, ${rate}`, () => {
    const e = arena(definition.character, 'classic', rate), [f] = e.fighters; cast(e); e.step();
    if (f.character === 'trash') until(e, () => (f.voidMs ?? 0) === 0, 'void immunity ends before flame armor');
    assert.equal(f.action, 'superSpecial');
    const shot = incoming(e, f); e.step();
    assert.ok(!e.projectiles.includes(shot)); assert.equal(f.damage, 8); protectedAction(f);
    assert.ok(e.superAttacks.some(v => v.owner === f.id) || e.projectiles.some(v => v.owner === f.id && v.rainSuper));
  });

  for (const definition of enabled) test(`${definition.id} hit on final windup frame still produces its attack, ${rate}`, () => {
    const e = arena(definition.character, definition.id, rate), f = e.fighters[0]; cast(e);
    until(e, () => {const s = f.formState!.ultimate!; return s.phaseElapsedMs + rate + EPS >= s.durationMs;}, 'reach release boundary');
    assert.equal(f.formState?.ultimate?.phase, 'windup');
    const castId = f.formState!.ultimate!.castId, impact = areaHit(e, f); e.step();
    assert.ok(impact.hitIds.includes(f.id)); assert.equal(f.damage, 8);
    if (definition.id === 'recycler' || definition.id === 'shadow_ronin') {
      assert.equal(f.action, 'none'); assert.equal(f.formState?.ultimate?.phase, 'ready'); noControlReaction(f);
    } else protectedAction(f);
    assert.equal(f.formState?.ultimate?.castId, castId);
    assert.notEqual(f.formState?.ultimate?.phase, 'windup'); product(e, 0);
  });

  for (const definition of enabled) test(`${definition.id} ${definition.id === 'recycler' ? 'ready' : 'recover'} is vulnerable, ${rate}`, () => {
    const e = arena(definition.character, definition.id, rate), [f] = e.fighters; cast(e);
    if (definition.id === 'shadow_ronin') {
      until(e, () => f.formState?.ultimate?.phase === 'ready', 'first whiff opens a continuation');
      press(e); assert.equal(f.formState?.ultimate?.remainingUses, 1);
      tick(e); press(e); assert.equal(f.formState?.ultimate?.remainingUses, 0);
    }
    const detached = definition.id === 'recycler';
    until(e, () => f.formState?.ultimate?.phase === (detached ? 'ready' : 'recover'), 'reach vulnerable phase');
    assert.equal(f.action, detached ? 'none' : 'superSpecial'); const impact = areaHit(e, f); e.step();
    assert.ok(impact.hitIds.includes(f.id));
    assert.equal(f.damage, 8); assert.equal(f.state, 'thrown');
    assert.ok(f.stunMs > 0); assert.ok(f.hitstopMs > 0);
  });

  for (const definition of forms) test(`${definition.character}/${definition.id} forced environmental hit preserves cast, ${rate}`, () => {
    const e = arena(definition.character, definition.id, rate), [f] = e.fighters;
    const impact = areaHit(e, f, true); press(e);
    assert.ok(impact.hitIds.includes(f.id));
    assert.equal(f.damage, definition.id === 'classic' && definition.character === 'trash' ? 0 : 8);
    protectedAction(f);
  });

  const phases: [CharacterId, FormId, SkillPhase][] = [
    ['coffee', 'double_espresso', 'dash'], ['default', 'magnetic_core', 'dash'],
    ['aubergine', 'sword_master', 'release'], ['trash', 'scrap_fortress', 'grab'],
    ['trash', 'scrap_fortress', 'hold'],
  ];
  for (const [character, form, phase] of phases) test(`${form} ${phase} survives area damage and completes output, ${rate}`, () => {
    const e = arena(character, form, rate), [f, other] = e.fighters; cast(e);
    if (phase === 'release') {
      until(e, () => f.formState?.ultimate?.phase === 'ready', 'swords ready'); press(e);
    } else {
      until(e, () => f.formState?.ultimate?.phase === (phase === 'hold' ? 'grab' : phase), 'active phase');
      if (phase === 'hold') {other.x = f.x + 70; until(e, () => f.formState?.ultimate?.phase === 'hold', 'fortress must really capture');}
    }
    assert.equal(f.formState?.ultimate?.phase, phase);
    const castId = f.formState!.ultimate!.castId, x = f.x;
    areaHit(e, f); e.step(); assert.equal(f.damage, 8); protectedAction(f);
    assert.equal(f.formState?.ultimate?.castId, castId);
    if (phase === 'dash') {
      assert.ok(f.x > x); other.x = f.x + 25; e.step();
      assert.ok(other.damage > 0, 'surviving dash must damage an opponent');
    } else if (phase === 'release') {
      until(e, () => e.formEntities.some(v => v.kind === 'flyingSword'), 'paired sword release');
      assert.equal(e.formEntities.filter(v => v.kind === 'flyingSword').length, 2);
      assert.equal(f.formState?.ultimate?.remainingUses, 4);
    } else {
      if (phase === 'grab') {other.x = f.x + 70; until(e, () => f.formState?.ultimate?.phase === 'hold', 'grab survives damage');}
      assert.equal(f.targetId, other.id); assert.equal(other.state, 'grabbed');
      const at = e.timeMs, ownCooldown = f.superSpecialCooldownMs!, targetCooldown = other.superSpecialCooldownMs!;
      until(e, () => other.damage > 0, 'hold must complete its actual throw');
      assert.equal(f.targetId, null); assert.equal(other.state, 'thrown');
      near(f.superSpecialCooldownMs!, ownCooldown - (e.timeMs - at), 'throw gives no dealt recharge');
      near(other.superSpecialCooldownMs!, targetCooldown - (e.timeMs - at), 'throw gives no taken recharge');
    }
  });

  for (const definition of forms) {
    test(`${definition.character}/${definition.id} ordinary grab cannot cancel cast, ${rate}`, () => {
      const e = arena(definition.character, definition.id, rate), [f, attacker] = e.fighters;
      primeGrab(e, 1); attacker.x = f.x + 15; press(e);
      assert.equal(attacker.action, 'punch'); assert.equal(attacker.targetId, null); protectedAction(f);
      assert.equal(f.x, 350);
    });
    test(`${definition.character}/${definition.id} fortress cannot pull or capture cast, ${rate}`, () => {
      const e = arena(definition.character, definition.id, rate, 0, true), [f, attacker] = e.fighters;
      attacker.superSpecialCooldownMs = 0; cast(e, 1);
      until(e, () => attacker.formState?.ultimate?.phase === 'grab', 'enemy fortress grab window');
      attacker.x = f.x - 80; press(e);
      assert.equal(f.x, 350, 'protected cast must not be pulled'); protectedAction(f);
      assert.equal(attacker.targetId, null); assert.equal(attacker.formState?.ultimate?.phase, 'grab');
    });
    test(`${definition.character}/${definition.id} action completion restores normal reactions, ${rate}`, () => {
      const e = arena(definition.character, definition.id, rate), [f] = e.fighters; cast(e);
      until(e, () => f.action === 'none' && (definition.id !== 'shadow_ronin' || !f.formState?.ultimate), 'ultimate must leave its protected action and continuation window');
      if (definition.id === 'thorn_queen') assert.ok(e.formEntities.some(v => v.kind === 'garden'));
      if (definition.id === 'demolition') assert.ok(e.formEntities.some(v => v.kind === 'blastPoint'));
      if (definition.id === 'sword_master') assert.ok(e.formEntities.some(v => v.kind === 'guardSword'));
      if (definition.id === 'classic' && definition.character === 'peach') assert.ok(e.superAttacks.some(v => v.kind === 'rocket'));
      const cooldown = f.superSpecialCooldownMs!, impact = areaHit(e, f); e.step();
      assert.ok(impact.hitIds.includes(f.id)); assert.equal(f.damage, 8);
      assert.equal(f.state, 'thrown'); assert.ok(f.stunMs > 0); assert.ok(f.hitstopMs > 0);
      near(f.superSpecialCooldownMs!, cooldown - rate - 8 * SUPER_TEMPO.takenRechargeMs, 'detached owner takes normal recharge');
    });
  }

  test(`ordinary and fortress grabs still capture an idle opponent, ${rate}`, () => {
    const e = arena('peach', 'classic', rate), [f, attacker] = e.fighters;
    primeGrab(e, 1); attacker.x = f.x + 15; e.step();
    assert.equal(f.state, 'grabbed'); assert.equal(attacker.targetId, f.id);
    const b = arena('peach', 'classic', rate, 0, true), [target, captor] = b.fighters;
    captor.superSpecialCooldownMs = 0; cast(b, 1);
    until(b, () => captor.formState?.ultimate?.phase === 'grab', 'positive fortress window');
    captor.x = target.x - 80; b.step();
    assert.equal(target.state, 'grabbed'); assert.equal(captor.targetId, target.id);
  });

  for (const definition of forms) for (const control of ['root', 'push'] as const) {
    test(`${definition.character}/${definition.id} rejects actual magnetic ${control}, ${rate}`, () => {
      const e = arena(definition.character, definition.id, rate), [f, attacker] = e.fighters;
      attacker.character = 'default'; attacker.form = 'magnetic_core'; attacker.superSpecialCooldownMs = 0;
      if (control === 'root') {
        press(e, 1, true);
        until(e, () => {const s = attacker.formState!.down!; return s.phaseElapsedMs + rate + EPS >= s.durationMs;}, 'magnetic bind boundary');
        attacker.x = f.x - 100;
      } else {
        cast(e, 1); until(e, () => attacker.formState?.ultimate?.phase === 'dash', 'magnetic push window');
        attacker.x = f.x - 35;
      }
      press(e);
      const immuneVoid = definition.id === 'classic' && definition.character === 'trash';
      assert.equal(f.damage, immuneVoid ? 0 : control === 'root' ? 6 : 12);
      protectedAction(f); assert.equal(f.x, 350, 'control must not move the caster');
      const part = control === 'root' ? 'magnetBind' : 'magnetDash';
      assert.ok(e.effects.some(v => v.kind === 'formImpact' && v.owner === attacker.id && v.effectTag === part));
    });
  }

  test(`rocket aim survives area damage and releases the selected arc, ${rate}`, () => {
    const e = arena('peach', 'rocket_rider', rate), [f] = e.fighters;
    const held = {superHeld:true};
    tick(e, 0, {...held, special:true, specialPressed:true, superPressed:true});
    finishCutscene(e, [{...idleInput(), ...held}, idleInput()]);
    for (let n=0; n<Math.ceil(500/rate) && f.formState?.ultimate?.phase!=='stance'; n++) tick(e, 0, held);
    const s=f.formState?.ultimate; assert.equal(s?.phase,'stance'); assert.ok(s);
    const angle=s.aimAngle!; const impact=areaHit(e,f); tick(e,0,{...held,aimUp:true});
    assert.ok(impact.hitIds.includes(f.id)); assert.equal(f.damage,8); protectedAction(f);
    assert.equal(f.formState?.ultimate,s); assert.ok(s.aimAngle!>angle); const selected=s.aimAngle;
    assert.ok(!e.formEntities.some(x=>x.kind==='rideRocket')); tick(e);
    assert.equal(s.phase,'hold'); assert.equal(s.aimAngle,selected);
    const rocket=e.formEntities.find(x=>x.id===s.anchorId&&x.kind==='rideRocket');
    assert.ok(rocket&&rocket.vx>0&&rocket.vy<0);
  });

  for (const [character, form, phase] of [
    ['strawberry', 'aurora', 'release'], ['peach', 'rocket_rider', 'hold'], ['coffee', 'cold_brew', 'hold'],
  ] as const) test(`${form} ${phase} withstands damage and finishes its attack, ${rate}`, () => {
    const e = arena(character, form, rate), [f, target] = e.fighters; cast(e);
    until(e, () => f.formState?.ultimate?.phase === phase, 'reach protected attack phase');
    const s = f.formState!.ultimate!, impact = areaHit(e, f); e.step();
    assert.ok(impact.hitIds.includes(f.id)); assert.equal(f.damage, 8); protectedAction(f);
    assert.equal(f.formState?.ultimate, s); assert.equal(s.phase, phase);
    const tag = form === 'rocket_rider' ? 'rocketBlast' : form === 'cold_brew' ? 'iceberg' : 'auroraRay';
    if (form === 'rocket_rider') {
      const rocket = e.formEntities.find(v => v.id === s.anchorId && v.kind === 'rideRocket');
      assert.ok(rocket);
      // The mounted rocket has already risen; put the target in its actual flight lane.
      Object.assign(target, {x:rocket.x + 55, y:rocket.y + 20, vx:0, vy:0, grounded:false, platformId:null});
    }
    if (form === 'cold_brew') {
      const mountain = e.formEntities.find(v => v.id === s.anchorId && v.kind === 'iceberg');
      assert.ok(mountain); target.x = mountain.x;
    }
    if (form === 'aurora') target.x = f.x + 100;
    until(e, () => s.phase === 'recover', 'active attack must complete');
    assert.ok(target.damage > 0); assert.ok(e.effects.some(v => v.owner === f.id && v.effectTag === tag));
    if (form === 'aurora') assert.ok(e.formEntities.some(v => v.castId === s.castId && v.kind === 'auroraRay' && v.b2Mode === 'main'));
  });

  for (const definition of forms) test(`${definition.character}/${definition.id} KO clears runtime and keeps cooldown, ${rate}`, () => {
    const e = arena(definition.character, definition.id, rate), [f] = e.fighters;
    e.config.rule = 'stock'; cast(e); product(e, 0);
    if (definition.id === 'classic' && definition.character === 'trash')
      until(e, () => (f.voidMs ?? 0) === 0, 'void ends before ringout');
    const cooldown = f.superSpecialCooldownMs!;
    f.x = e.bounds.right + 1000; f.y = e.bounds.bottom + 500;
    if (definition.id === 'rocket_rider') {
      // Mounted movement takes the rider's coordinates from the rocket before the KO check.
      const ride = e.formEntities.find(v => v.kind === 'rideRocket' && v.id === f.formState!.ultimate!.anchorId);
      assert.ok(ride); ride.x = f.x; ride.y = f.y - 20;
    } else if (definition.id === 'classic' && definition.character === 'default') {
      const dash = e.superAttacks.find(v => v.kind === 'electricDash' && v.owner === f.id);
      assert.ok(dash); dash.x = f.x; dash.y = f.y - 20;
    }
    e.step();
    assert.equal(f.deaths, 1); assert.equal(f.stocks, 4); assert.equal(f.form, definition.id);
    assert.equal(f.formState?.ultimate, undefined); assert.equal(f.action, 'none');
    assert.ok(!e.formEntities.some(v => v.owner === f.id)); assert.ok(!e.formCasts.some(v => v.owner === f.id));
    assert.ok(e.events.some(v => v.kind === 'death' && v.player === f.id));
    near(f.superSpecialCooldownMs!, cooldown - rate, 'KO must not refund ultimate');
  });

  test(`espresso ready/recover are vulnerable; resumed dash is protected without extending deadline, ${rate}`, () => {
    const e = arena('coffee', 'double_espresso', rate), [f, other] = e.fighters; cast(e);
    until(e, () => f.formState?.ultimate?.phase === 'recover', 'espresso recovery');
    const s = f.formState!.ultimate!, deadline = s.windowEndMs!;
    assert.ok(Number.isFinite(deadline)); areaHit(e, f); e.step();
    assert.equal(f.state, 'thrown'); assert.ok(f.stunMs > 0); assert.equal(s.phase, 'ready');
    assert.equal(s.windowEndMs, deadline);
    until(e, () => f.action === 'none' && f.stunMs === 0 && f.hitstopMs === 0 && f.grounded && f.state !== 'down', 'recover from punishment', 1200);
    const cooldown = f.superSpecialCooldownMs!, castEvents = e.events.filter(v => v.kind === 'superCast').length;
    press(e); assert.equal(s.stage, 1); assert.equal(s.phase, 'dash');
    assert.equal(s.windowEndMs, deadline); near(f.superSpecialCooldownMs!, cooldown - rate, 'continuation does not pay again');
    assert.equal(e.events.filter(v => v.kind === 'superCast').length, castEvents);
    const damage = f.damage; areaHit(e, f); e.step();
    assert.ok(f.damage > damage); protectedAction(f);
    other.x = 1000;
    until(e, () => f.formState?.ultimate?.phase === 'ready', 'continuation resolves');
    assert.ok(s.windowEndMs! <= deadline);
    until(e, () => !f.formState?.ultimate, 'continuation expires at its bounded deadline');
    press(e); assert.equal(f.action, 'none', 'cooldown rejects a new ultimate');
  });

  test(`classic void alone ignores forced environmental damage, then becomes vulnerable, ${rate}`, () => {
    const e = arena('trash', 'classic', rate), [f] = e.fighters; cast(e);
    areaHit(e, f, true); e.step(); assert.equal(f.damage, 0); assert.ok((f.voidMs ?? 0) > 0);
    until(e, () => f.action === 'none', 'void and flame finish');
    areaHit(e, f, true); e.step(); assert.equal(f.damage, 8); assert.equal(f.state, 'thrown');
  });

  test(`detached classic rocket survives owner damage without ultimate recharge, ${rate}`, () => {
    const e = arena('peach', 'classic', rate), [f, target] = e.fighters; cast(e);
    until(e, () => f.action === 'none', 'rocket detaches');
    const rocket = e.superAttacks.find(v => v.kind === 'rocket')!; assert.ok(rocket);
    areaHit(e, f); e.step(); assert.equal(f.state, 'thrown'); assert.ok(e.superAttacks.includes(rocket));
    target.x = rocket.x + 30; target.y = rocket.y + 20;
    const ownCooldown = f.superSpecialCooldownMs!, targetCooldown = target.superSpecialCooldownMs!, at = e.timeMs;
    until(e, () => target.damage > 0, 'detached rocket still hits');
    near(f.superSpecialCooldownMs!, ownCooldown - (e.timeMs - at), 'rocket grants no dealt recharge');
    near(target.superSpecialCooldownMs!, targetCooldown - (e.timeMs - at), 'rocket grants no taken recharge');
  });
}
