import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {CHARACTER, STEP_MS, idleInput, type CharacterId, type ControlInput, type Fighter, type Mode, type ProjectileVolley} from './model';
import {COFFEE_SPECIAL, DOWN_SPECIALS, PROJECTILE_RULES, SUPER_SPECIALS, SWORD_RAIN} from './combat-rules';

type Facing = -1 | 1;
type Hit = {
  attacker:Fighter; victim:Fighter; damage:number; power:number; angle:number;
  force?:boolean; knockbackScale?:number; superHit?:boolean; volley?:ProjectileVolley;
};
type Combat = {
  attack(owner:Fighter, hits:Hit[]):void;
  hit(hit:Hit):void;
  actionDuration(owner:Fighter):number;
  updateProjectiles(hits:Hit[]):void;
  updateItems(hits:Hit[]):void;
  updateExplosions(hits:Hit[]):void;
  updateSuperAttacks(hits:Hit[]):void;
  startSwordRain(owner:Fighter, superSkill:boolean):void;
  vortexPull(victim:Fighter):number;
  superSpecialFacing(owner:Fighter, victim:Fighter):Facing|null;
  explode(owner:Fighter, x:number, y:number, size:number, excludeOwner?:boolean):void;
};
const combat = (e:ArenaEngine) => e as unknown as Combat;
const close = (actual:number, expected:number) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

function fixture(character:CharacterId, rate:number, characters:CharacterId[] = [character, 'peach'], teams?:number[], mode:Mode = 'versus') {
  const e = new ArenaEngine({mode, stage:'rooftop', characters, teams, ai:characters.map(() => false), stocks:9, seed:701, itemFrequency:0}, rate);
  e.phase = 'playing';
  // Endurance normally enables CPUs; these fixtures exercise only explicit inputs.
  e.config.ai = characters.map(() => false);
  e.fighters.forEach((fighter, i) => Object.assign(fighter, {
    x:500 + i * 100, y:152.65, vx:0, vy:0, facing:i === 0 ? 1 : -1,
    grounded:true, platformId:'upper', state:'idle', action:'none',
    spawnMs:0, invulnerableMs:0, stunMs:0, hitstopMs:0, damage:0, combo:2,
    downSpecialCooldownMs:0, superSpecialCooldownMs:0,
  }));
  return e;
}

function tick(e:ArenaEngine, input:Partial<ControlInput> = {}) {
  e.step([{...idleInput(), ...input}, ...e.fighters.slice(1).map(() => idleInput())]);
}

function runUntil(e:ArenaEngine, timeMs:number) {
  while (e.timeMs + 1e-6 < timeMs) tick(e);
}

function restored(e:ArenaEngine) {
  const copy = new ArenaEngine(e.config, e.stepMs);
  copy.importState(JSON.parse(JSON.stringify(e.exportState())));
  return copy;
}

function apply(e:ArenaEngine, hits:Hit[]) {
  for (const hit of hits) combat(e).hit(hit);
}

function detonate(e:ArenaEngine, kind:'rocket'|'grenade'|'mine', x:number, facing:Facing) {
  const hits:Hit[] = [];
  if (kind === 'rocket') {
    e.projectiles.push({id:900, kind, owner:0, x:x - 40 * facing, y:180, vx:120 * facing, vy:0, gravity:0, ageMs:0, lifeMs:1000});
    combat(e).updateProjectiles(hits);
  } else {
    e.items.push({
      id:900, kind, owner:0, x:kind === 'mine' ? x : x - 40 * facing, y:180,
      vx:kind === 'mine' ? 0 : 120 * facing, vy:0, ageMs:0,
      armed:kind === 'mine', heldBy:null, state:kind === 'mine' ? 'attached' : 'flying',
      activeMs:1000, platformId:null, hitIds:[],
    });
    combat(e).updateItems(hits);
  }
  assert.equal(e.explosions.length, 1, `${kind} must actually detonate`);
  combat(e).updateExplosions(hits);
  return hits;
}

test('coffee uses the final damage, geometry and authored animation contract', () => {
  assert.equal(COFFEE_SPECIAL.damage, 12);
  assert.equal(COFFEE_SPECIAL.power, 3);
  assert.equal(COFFEE_SPECIAL.hitRadius, 7);
  assert.equal(COFFEE_SPECIAL.splashRadius, 42);
  assert.equal(PROJECTILE_RULES.poop.damage, 12);
  assert.equal(PROJECTILE_RULES.poop.power, 3);
  assert.equal(CHARACTER.coffee.specialFrames, 16);
  assert.equal(SWORD_RAIN.spacing, 28);
  assert.equal((SWORD_RAIN as typeof SWORD_RAIN & {superSpacing:number}).superSpacing, 24);
});

for (const rate of [STEP_MS, 25]) {
  test(`coffee releases the full step action at 500ms, rate=${rate}`, () => {
    const e = fixture('coffee', rate), owner = e.fighters[0];
    e.fighters[1].x = 750;
    tick(e, {special:true});
    close(combat(e).actionDuration(owner), 500);
    runUntil(e, 500 - rate);
    assert.equal(owner.action, 'special');
    tick(e);
    close(e.timeMs, 500);
    assert.equal(owner.action, 'none');
    const x = owner.x;
    tick(e, {right:true});
    assert.ok(owner.x > x);
  });

  for (const facing of [-1, 1] as const) {
    const label = `rate=${rate}, facing=${facing}`;

    test(`ordinary strawberry beam respects solid cover and transmits one-way platforms, ${label}`, () => {
      for (const oneWay of [false, true]) {
        const e = fixture('strawberry', rate), [owner, victim] = e.fighters;
        Object.assign(owner, {x:600 - 80 * facing, y:200, facing, action:'special', actionFrame:9});
        Object.assign(victim, {x:600 + 80 * facing, y:200});
        e.platforms = [{id:'cover', x:595, y:100, width:10, height:160, oneWay, dx:0, dy:0}];
        const hits:Hit[] = [];
        combat(e).attack(owner, hits);
        assert.equal(hits.length, oneWay ? 1 : 0);
        apply(e, hits);
        assert.equal(victim.damage > 0, oneWay);
      }
    });

    test(`coffee cannot directly clip through a wall and splashes only its visible side, ${label}`, () => {
      for (const oneWay of [false, true]) {
        const e = fixture('coffee', rate, ['coffee', 'peach', 'trash']), [owner, behind, sameSide] = e.fighters;
        const surface = facing === 1 ? 600 : 610;
        Object.assign(owner, {x:surface - 100 * facing, y:200, facing});
        // The expanded direct-hit envelope reaches just in front of the wall.
        Object.assign(behind, {x:surface + 20 * facing, y:200});
        Object.assign(sameSide, {x:surface - 25 * facing, y:240});
        e.platforms = [{id:'wall', x:600, y:100, width:10, height:160, oneWay, dx:0, dy:0}];
        e.projectiles.push({id:900, kind:'poop', owner:0, x:surface - 40 * facing, y:180, vx:120 * facing, vy:0, gravity:0, ageMs:0, lifeMs:1000});
        const hits:Hit[] = [];
        combat(e).updateProjectiles(hits);
        assert.equal(e.projectiles.length, 0);
        assert.equal(hits.filter(hit => hit.victim === behind).length, oneWay ? 1 : 0);
        assert.equal(hits.filter(hit => hit.victim === sameSide).length, 1, 'surface contact must splash outward on the visible side');
        for (const hit of hits) { assert.equal(hit.damage, 12); assert.equal(hit.power, 3); }
        apply(e, hits);
        assert.equal(behind.damage, oneWay ? 12 : 0);
        assert.equal(sameSide.damage, 12);
      }
    });

    test(`coffee direct radius is 7 and splash radius is 42 without double contact, ${label}`, () => {
      for (const [gap, expected] of [[6.99, 1], [7.01, 0]] as const) {
        const e = fixture('coffee', rate), [owner, victim] = e.fighters;
        e.platforms = [];
        Object.assign(owner, {x:600 - 150 * facing, y:200, facing});
        Object.assign(victim, {x:600, y:200});
        e.projectiles.push({id:900, kind:'poop', owner:0, x:600 - 50 * facing, y:160 - gap, vx:100 * facing, vy:0, gravity:0, ageMs:0, lifeMs:1000});
        const hits:Hit[] = [];
        combat(e).updateProjectiles(hits);
        assert.equal(hits.length, expected, `direct gap ${gap}`);
      }
      const e = fixture('coffee', rate, ['coffee', 'peach', 'trash', 'default']);
      e.platforms = [];
      e.fighters.forEach((f, i) => Object.assign(f, {x:i === 0 ? 600 - 150 * facing : 600 + [0, 0, 55.99, 56.01][i] * facing, y:200}));
      e.projectiles.push({id:900, kind:'poop', owner:0, x:600, y:180, vx:0, vy:0, gravity:0, ageMs:0, lifeMs:1000});
      const hits:Hit[] = [];
      combat(e).updateProjectiles(hits);
      assert.deepEqual(hits.map(hit => hit.victim.id).sort(), [1, 2]);
      apply(e, hits);
      assert.deepEqual(e.fighters.map(f => f.damage), [0, 12, 12, 0]);
    });

    test(`ordinary peach rocket explodes for 18 at power 4.5 and shields prevent launch, ${label}`, () => {
      for (const shield of [false, true]) {
        const e = fixture('peach', rate), [owner, victim] = e.fighters;
        e.platforms = [];
        Object.assign(owner, {x:600 - 100 * facing, y:200, facing});
        Object.assign(victim, {x:600, y:200, state:shield ? 'shield' : 'idle', shield:100});
        const hits = detonate(e, 'rocket', 600, facing);
        const contact = hits.filter(hit => hit.victim === victim);
        assert.equal(contact.length, 1);
        assert.equal(contact[0].damage, 18);
        assert.equal(contact[0].power, 4.5);
        apply(e, hits);
        if (shield) {
          assert.equal(victim.damage, 0);
          assert.equal(victim.state, 'shield');
          assert.equal(victim.grounded, true);
          assert.equal(victim.vy, 0);
          assert.ok(victim.shield < 100 && victim.shield > 0);
        } else {
          assert.equal(victim.damage, 18);
          assert.equal(victim.state, 'thrown');
          assert.ok(victim.vx * facing > 0 && victim.vy < 0);
        }
      }
    });

    test(`rocket blast damage, shielding and allied immunity survive JSON restore, ${label}`, () => {
      const e = fixture('peach', rate, ['peach', 'coffee', 'trash'], [0, 1, 0]);
      e.platforms = [];
      Object.assign(e.fighters[0], {x:600 - 100 * facing, y:200, facing});
      Object.assign(e.fighters[1], {x:600, y:200, state:'shield', shield:100});
      Object.assign(e.fighters[2], {x:600 + 8 * facing, y:200});
      e.projectiles.push({id:900, kind:'rocket', owner:0, x:600 - 40 * facing, y:180, vx:120 * facing, vy:0, gravity:0, ageMs:0, lifeMs:1000});
      combat(e).updateProjectiles([]);
      assert.equal(e.explosions.length, 1);
      const copy = restored(e);
      for (const engine of [e, copy]) {
        const hits:Hit[] = [];
        combat(engine).updateExplosions(hits);
        const enemyHit = hits.find(hit => hit.victim.id === 1);
        assert.ok(enemyHit);
        assert.equal(enemyHit.damage, 18);
        assert.equal(enemyHit.power, 4.5);
        apply(engine, hits);
        const [, enemy, ally] = engine.fighters;
        assert.equal(enemy.damage, 0);
        assert.equal(enemy.state, 'shield');
        assert.equal(enemy.vy, 0);
        assert.equal(enemy.grounded, true);
        assert.ok(enemy.shield > 0 && enemy.shield < 100);
        assert.equal(ally.damage, 0);
        assert.equal(ally.vx, 0);
        assert.equal(ally.vy, 0);
        const shield = enemy.shield, again:Hit[] = [];
        combat(engine).updateExplosions(again);
        apply(engine, again);
        assert.equal(enemy.shield, shield, 'restored blast cannot hit a shield twice');
      }
      assert.equal(copy.stateHash(), e.stateHash());
    });

    test(`50 percent victims receive stronger ultimate launch than ordinary rockets, ${label}`, () => {
      const launch = (superSkill:boolean) => {
        const e = fixture('peach', rate), [owner, victim] = e.fighters;
        e.platforms = [];
        Object.assign(owner, {x:600 - 100 * facing, y:200, facing});
        Object.assign(victim, {x:600, y:200, damage:50});
        if (superSkill) {
          e.superAttacks.push({id:900, kind:'rocket', character:'peach', owner:0, x:600 - 60 * facing, y:180, vx:150 * facing, vy:0, facing, ageMs:0, lifeMs:1000, radius:SUPER_SPECIALS.peach.radius, range:1500, hitIds:[]});
          const hits:Hit[] = [];
          combat(e).updateSuperAttacks(hits);
          apply(e, hits);
        } else apply(e, detonate(e, 'rocket', 600, facing));
        assert.ok(victim.damage > 50 && victim.vx * facing > 0 && victim.vy < 0);
        return Math.hypot(victim.vx, victim.vy);
      };
      assert.ok(launch(true) > launch(false));
    });

    for (const kind of ['rocket', 'grenade', 'mine'] as const) {
      test(`${kind} detonation damages enemies while sparing teammates from damage and launch, ${label}`, () => {
        const e = fixture('peach', rate, ['peach', 'coffee', 'trash'], [0, 0, 1]);
        e.platforms = [];
        Object.assign(e.fighters[0], {x:600 - 100 * facing, y:200, facing});
        Object.assign(e.fighters[1], {x:600, y:200});
        Object.assign(e.fighters[2], {x:600 + 8 * facing, y:200});
        apply(e, detonate(e, kind, 600, facing));
        const ally = e.fighters[1], enemy = e.fighters[2];
        assert.equal(ally.damage, 0);
        assert.equal(ally.vx, 0);
        assert.equal(ally.vy, 0);
        assert.equal(ally.state, 'idle');
        assert.equal(ally.grounded, true);
        assert.equal(ally.lastAttacker, null);
        assert.equal(enemy.damage, kind === 'rocket' ? 18 : kind === 'grenade' ? 20 : 15);
        assert.equal(enemy.state, 'thrown');
      });

      test(`${kind} preserves its owner damage rule, ${label}`, () => {
        const e = fixture('peach', rate), owner = e.fighters[0];
        e.platforms = [];
        Object.assign(owner, {x:600, y:200, facing});
        Object.assign(e.fighters[1], {x:600 + 30 * facing, y:200});
        // Both owner and enemy are inside the actual projectile/item detonation.
        apply(e, detonate(e, kind, kind === 'mine' ? 600 : 600 + 30 * facing, facing));
        assert.equal(owner.damage, kind === 'rocket' ? 0 : kind === 'grenade' ? 20 : 15);
      });
    }

    for (const character of ['strawberry', 'trash', 'default'] as const) {
      test(`${character} lower skill starts in the air, preserves ascent and spends cooldown, ${label}`, () => {
        const e = fixture(character, rate), owner = e.fighters[0];
        Object.assign(owner, {y:50, facing, vy:-2, grounded:false, platformId:null, state:'air',jumpCount:2,upSpecialReady:false});
        tick(e, {special:true, down:true, downModifier:true, superDirection:0});
        assert.equal(owner.action, 'downSpecial');
        assert.equal(owner.downSpecialCooldownMs, DOWN_SPECIALS[character].cooldownMs);
        assert.ok(owner.vy < 0);
        assert.equal(owner.jumpCount,2);
        assert.equal(owner.upSpecialReady,false);
        assert.equal(e.effects.some(effect => effect.kind === 'downCast'), true);
        const grounded = fixture(character, rate);
        tick(grounded, {special:true, down:true, downModifier:true, superDirection:0});
        assert.equal(grounded.fighters[0].action, 'downSpecial');
        assert.equal(grounded.fighters[0].downSpecialCooldownMs, DOWN_SPECIALS[character].cooldownMs);
      });
    }

    for (const character of ['peach', 'coffee', 'aubergine'] as const) {
      test(`${character} lower skill remains usable in the air, ${label}`, () => {
        const e = fixture(character, rate), owner = e.fighters[0];
        Object.assign(owner, {y:50, facing, vy:-2, grounded:false, platformId:null, state:'air'});
        tick(e, {special:true, down:true, downModifier:true, superDirection:0});
        assert.equal(owner.action, 'downSpecial');
        assert.equal(owner.downSpecialCooldownMs, DOWN_SPECIALS[character].cooldownMs);
        assert.notEqual(owner.vy, 8);
      });
    }

    test(`vortex unlocks at 500ms while suction and its later explosion survive JSON restore, ${label}`, () => {
      const e = fixture('trash', rate), owner = e.fighters[0];
      owner.facing = facing;
      e.fighters[1].x = 750;
      tick(e, {special:true, down:true, downModifier:true, superDirection:0});
      close(combat(e).actionDuration(owner), 500);
      runUntil(e, 500 - rate);
      assert.equal(owner.action, 'downSpecial');
      tick(e);
      close(e.timeMs, 500);
      assert.equal(owner.action, 'none');
      assert.equal(e.specialFields.length, 1);
      assert.equal(e.specialFields[0].kind, 'vortex');
      Object.assign(e.fighters[1], {x:owner.x + 55 * facing, y:owner.y});
      assert.ok(combat(e).vortexPull(e.fighters[1]) * facing < 0);
      const copy = restored(e), x = owner.x;
      const direction = facing === 1 ? {right:true} : {left:true};
      tick(e, direction);
      tick(copy, direction);
      assert.ok((owner.x - x) * facing > 0, 'movement resumes before the field detonates');
      while (e.timeMs + 1e-6 < 1100) {
        tick(e); tick(copy);
        assert.equal(copy.stateHash(), e.stateHash());
      }
      assert.equal(e.fighters[1].damage, 14);
      assert.equal(e.events.filter(event => event.kind === 'explosion').length, 1);
    });

    test(`sword super uses five rows centered at owner.y minus 52 and locks after emission across JSON restore, ${label}`, () => {
      const e = fixture('aubergine', rate), owner = e.fighters[0];
      owner.facing = facing;
      combat(e).startSwordRain(owner, true);
      const attack = e.superAttacks[0], center = owner.y - 52;
      close(attack.y, center);
      combat(e).updateSuperAttacks([]);
      assert.equal(attack.wavesEmitted, 1);
      assert.equal(e.projectiles.length, 5);
      assert.deepEqual(e.projectiles.map(p => p.y).sort((a, b) => a - b), [-48, -24, 0, 24, 48].map(offset => center + offset));
      const origin = {x:attack.x, y:attack.y, facing:attack.facing};
      const ownerOrigin = {x:owner.x, y:owner.y};
      const copy = restored(e);
      for (const engine of [e, copy]) {
        Object.assign(engine.fighters[0], {x:ownerOrigin.x + 100 * facing, y:ownerOrigin.y - 10, grounded:false, platformId:null});
        tick(engine, {left:facing===1, right:facing===-1});
        assert.equal(engine.fighters[0].facing, -facing);
        const firstWave = new Set(engine.projectiles.map(p => p.id));
        engine.timeMs = 500;
        combat(engine).updateSuperAttacks([]);
        const current = engine.superAttacks[0], second = engine.projectiles.filter(p => !firstWave.has(p.id));
        assert.equal(current.wavesEmitted, 2);
        assert.deepEqual({x:current.x, y:current.y, facing:current.facing}, origin);
        assert.equal(second.length, 5);
        assert.ok(second.every(p => p.x === origin.x && p.vx === SWORD_RAIN.speed * facing && p.vy === 0));
        assert.deepEqual(second.map(p => p.y).sort((a, b) => a - b), [-48, -24, 0, 24, 48].map(offset => center + offset));
      }
      assert.equal(copy.stateHash(), e.stateHash());
      for (let i = 0; i < 4; i++) { tick(e); tick(copy); assert.equal(copy.stateHash(), e.stateHash()); }
      const down = fixture('aubergine', rate);
      down.fighters[0].facing = facing;
      combat(down).startSwordRain(down.fighters[0], false);
      combat(down).updateSuperAttacks([]);
      const xs = down.projectiles.map(p => p.x).sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) close(xs[i] - xs[i - 1], 28);
    });

    test(`sword AI checks each real row, including airborne targets and row-specific solid cover, ${label}`, () => {
      for (const offset of [-100, -76, -52, -28, -4]) {
        const e = fixture('aubergine', rate), [owner, target] = e.fighters;
        owner.facing = facing;
        Object.assign(target, {x:owner.x + 180 * facing, y:owner.y + offset + 5, grounded:false, platformId:null});
        const row = owner.y + offset, wallX = owner.x + (facing === 1 ? 80 : -90);
        // Leave one pencil trajectory open; the other four meet solid cover.
        e.platforms = [
          {id:'above-gap', x:wallX, y:-300, width:10, height:row - 8 + 300, oneWay:false, dx:0, dy:0},
          {id:'below-gap', x:wallX, y:row + 8, width:10, height:500 - row - 8, oneWay:false, dx:0, dy:0},
        ];
        assert.equal(combat(e).superSpecialFacing(owner, target), facing, `open row ${offset}`);
        e.platforms.push({id:'close-gap', x:wallX, y:row - 8, width:10, height:16, oneWay:false, dx:0, dy:0});
        assert.equal(combat(e).superSpecialFacing(owner, target), null, `blocked row ${offset}`);
        e.platforms.forEach(p => { p.oneWay = true; });
        assert.equal(combat(e).superSpecialFacing(owner, target), facing, 'one-way cover transmits the row');
      }
      const e = fixture('aubergine', rate), [owner, target] = e.fighters;
      e.platforms = [];
      Object.assign(target, {x:owner.x + 180 * facing, y:owner.y - 90, grounded:false, platformId:null});
      assert.equal(combat(e).superSpecialFacing(owner, target), facing);
      for (const offset of [-104, 40]) {
        target.y = owner.y + offset;
        assert.equal(combat(e).superSpecialFacing(owner, target), null, `outside all rows ${offset}`);
      }
      target.y = owner.y;
      const wallX = owner.x + (facing === 1 ? 80 : -90);
      e.platforms = [
        {id:'above-false-line', x:wallX, y:-300, width:10, height:owner.y - 26 + 300, oneWay:false, dx:0, dy:0},
        {id:'below-false-line', x:wallX, y:owner.y - 14, width:10, height:500 - owner.y + 14, oneWay:false, dx:0, dy:0},
      ];
      assert.equal(combat(e).superSpecialFacing(owner, target), null, 'an open old center line cannot replace an actual sword row');
      const muzzle=owner.x+24*facing;
      e.platforms=[{id:'departing-wall',x:facing===1?muzzle-10:muzzle,y:-300,width:10,height:600,oneWay:false,dx:0,dy:0}];
      assert.equal(combat(e).superSpecialFacing(owner,target),facing,'wall surface allows outward flight');
      owner.facing=facing;
      combat(e).startSwordRain(owner,true);
      combat(e).updateSuperAttacks([]);
      const hits:Hit[]=[];
      for(let frame=0;frame<20;frame++)combat(e).updateProjectiles(hits);
      assert.ok(hits.some(hit=>hit.victim===target),'actual outward swords reach the target');
    });
  }

  test('losing support during lower-skill windup still emits and retains cooldown, rate=' + rate, () => {
    for (const character of ['strawberry', 'trash', 'default'] as const) {
      const e=fixture(character,rate),owner=e.fighters[0];
      tick(e,{special:true,downModifier:true,superDirection:0});
      Object.assign(owner,{y:20,grounded:false,platformId:null,vy:-2});
      runUntil(e,250);
      assert.equal(e.specialFields.length,1);
      assert.equal(owner.action,'downSpecial');
      assert.ok(owner.downSpecialCooldownMs>DOWN_SPECIALS[character].cooldownMs-300);
    }
  });

  test('horizontal sword waves contact two standing rows and share one damage opener, rate=' + rate, () => {
    for (const facing of [-1,1] as const) {
      const e=fixture('aubergine',rate),[owner,target]=e.fighters;
      owner.facing=facing;
      combat(e).startSwordRain(owner,true);
      const volley=e.superAttacks[0].volley!;
      while(e.timeMs<1450){
        Object.assign(target,{x:owner.x+100*facing,y:owner.y,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',action:'none',stunMs:0,hitstopMs:0});
        tick(e);
      }
      assert.equal(volley.targets.find(t=>t.player===target.id)?.hits,6);
      assert.equal(target.damage,121);
      assert.equal(volley.targets.find(t=>t.player===target.id)?.advanced,true);
    }
  });

  for (const mode of ['versus', 'solo', 'endurance'] as const) {
    test(`forced explosion hits retain allied immunity, mode=${mode}, rate=${rate}`, () => {
      const e = fixture('peach', rate, ['peach', 'coffee', 'trash'], [0, 1, 1], mode);
      const [, attacker, victim] = e.fighters;
      combat(e).hit({attacker, victim, damage:20, power:8, angle:45, force:true});
      assert.equal(victim.damage, 0);
      assert.equal(victim.vx, 0);
      assert.equal(victim.vy, 0);
      assert.equal(victim.state, 'idle');
      assert.equal(victim.lastAttacker, null);
    });

    test(`environmental explosions affect every side including the nominal owner, mode=${mode}, rate=${rate}`, () => {
      const e = fixture('peach', rate, ['peach', 'coffee', 'trash'], [0, 1, 1], mode);
      e.platforms = [];
      e.fighters.forEach((f, i) => Object.assign(f, {x:600 + i * 8, y:200}));
      combat(e).explode(e.fighters[1], 608, 200, 4);
      e.explosions[0].environmental = true;
      const hits:Hit[] = [];
      combat(e).updateExplosions(hits);
      apply(e, hits);
      assert.deepEqual(e.fighters.map(f => f.damage), [20, 20, 20]);
      assert.ok(e.fighters.every(f => f.state === 'thrown'));
      assert.ok(e.fighters.every(f => f.lastAttacker === null));
    });
  }
}
