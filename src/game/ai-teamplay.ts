import type {Fighter, Platform} from './model';

const MELEE_X = 48, MELEE_Y = 34, ENGAGE_X = 88;
const SAFE_MARGIN = 22, OVERLAP = 28, SUPPORT_GAP = 56;

function alive(f: Fighter): boolean {
  return f.stocks > 0 && f.state !== 'eliminated';
}
function ready(f: Fighter): boolean {
  return alive(f) && f.spawnMs <= 0 && f.stunMs <= 0 &&
    !['spawn', 'hurt', 'thrown', 'down', 'grabbed'].includes(f.state);
}
function hittable(f: Fighter): boolean {
  return alive(f) && f.spawnMs <= 0 && f.invulnerableMs <= 0 &&
    (f.starMs ?? 0) <= 0 && (f.voidMs ?? 0) <= 0 &&
    !['spawn', 'dodge', 'grabbed'].includes(f.state);
}
function teamContext(fighter: Fighter, target: Fighter, fighters: readonly Fighter[]) {
  if (fighters.length !== 4 || fighter.team === undefined || target.team === undefined ||
    fighter.team === target.team || fighters.some(f => f.team === undefined || f.id < 0) ||
    new Set(fighters.map(f => f.id)).size !== 4) return null;
  const allies = fighters.filter(f => f.team === fighter.team);
  const enemies = fighters.filter(f => f.team !== fighter.team);
  if (allies.length !== 2 || enemies.length !== 2 || enemies.some(f => f.team !== target.team) ||
    !allies.some(f => f.id === fighter.id) || !enemies.some(f => f.id === target.id)) return null;
  return {ally: allies.find(f => f.id !== fighter.id)!, enemies};
}
function sameGround(a: Fighter, b: Fighter): boolean {
  return a.grounded && b.grounded && a.platformId !== null && a.platformId === b.platformId &&
    Math.abs(a.y - b.y) <= 8;
}
function distance(a: Fighter, b: Fighter): number {
  return Math.hypot(a.x - b.x, (a.y - b.y) * 1.5);
}
function melee(a: Fighter, b: Fighter): boolean {
  return Math.abs(a.x - b.x) <= MELEE_X && Math.abs(a.y - b.y) <= MELEE_Y;
}
// Without a platform graph, only a nearby shared floor proves an alternate reachable.
function reachable(a: Fighter, b: Fighter): boolean {
  return sameGround(a, b) && Math.abs(a.x - b.x) <= 320;
}
function finishOpportunity(fighter: Fighter, target: Fighter): boolean {
  return target.damage >= 120 && hittable(target) && reachable(fighter, target) &&
    Math.abs(fighter.x - target.x) <= 180;
}
function focus(ally: Fighter, enemies: readonly Fighter[]): Fighter | undefined {
  if (ally.aiTargetId != null) return enemies.find(f => f.id === ally.aiTargetId && hittable(f));
  // Human teammates have no AI lock; infer only their nearest available opponent.
  let nearest: Fighter | undefined, best = Infinity;
  for (const enemy of enemies) {
    if (!hittable(enemy)) continue;
    const next = distance(ally, enemy);
    if (!nearest || next < best || next === best && enemy.id < nearest.id) {
      nearest = enemy; best = next;
    }
  }
  return nearest;
}

/** Add to a target score (higher wins); zero preserves ordinary targeting. */
export function teamTargetBias(fighter: Fighter, target: Fighter, fighters: readonly Fighter[]): number {
  const team = teamContext(fighter, target, fighters);
  if (!team || !ready(fighter) || !ready(team.ally) || !hittable(target) ||
    team.enemies.filter(alive).length !== 2) return 0;
  const occupied = focus(team.ally, team.enemies);
  if (!occupied || Math.abs(occupied.x - team.ally.x) > ENGAGE_X ||
    Math.abs(occupied.y - team.ally.y) > MELEE_Y ||
    team.ally.grounded && occupied.grounded && !sameGround(team.ally, occupied)) return 0;
  if (team.enemies.some(enemy => hittable(enemy) && melee(fighter, enemy)) ||
    finishOpportunity(fighter, occupied)) return 0;
  // Keep the closer attacker (lower ID on a tie), so both CPUs never yield together.
  const ownDistance = distance(fighter, occupied), allyDistance = distance(team.ally, occupied);
  if (ownDistance < allyDistance || ownDistance === allyDistance && fighter.id < team.ally.id) return 0;
  const alternate = team.enemies.find(enemy => enemy.id !== occupied.id)!;
  if (!hittable(alternate) || !reachable(fighter, alternate)) return 0;
  return target.id === occupied.id ? -160 : 60;
}

/** A safe support destination, or null to keep normal combat/navigation. */
export function teamSupportX(fighter: Fighter, target: Fighter, fighters: readonly Fighter[], floor: Platform): number | null {
  const team = teamContext(fighter, target, fighters);
  if (!team || fighter.id < team.ally.id || !ready(fighter) || !ready(team.ally) ||
    !hittable(target) || team.enemies.filter(alive).length !== 2 ||
    team.enemies.some(enemy => hittable(enemy) && melee(fighter, enemy)) ||
    finishOpportunity(fighter, target)) return null;
  if (fighter.aiTargetId != null && fighter.aiTargetId !== target.id ||
    focus(team.ally, team.enemies)?.id !== target.id) return null;
  const left = floor.x + SAFE_MARGIN, right = floor.x + floor.width - SAFE_MARGIN;
  const onFloor = (f: Fighter) => f.grounded && f.platformId === floor.id && f.dropMs <= 0 &&
    Math.abs(f.y - floor.y) <= 1 && f.x >= left && f.x <= right;
  if (right - left < SUPPORT_GAP || !onFloor(fighter) || !onFloor(team.ally) ||
    Math.abs(fighter.x - team.ally.x) >= OVERLAP || Math.abs(target.x - fighter.x) > 320) return null;
  let interceptX = target.x;
  if (target.grounded) {
    if (target.platformId !== floor.id || Math.abs(target.y - floor.y) > 1) return null;
  } else {
    if (target.vy < 0 || target.y > floor.y || floor.y - target.y > 120) return null;
    // Six legacy velocity steps lead a descending landing without guessing a jump route.
    interceptX += Math.max(-60, Math.min(60, target.vx * 6));
  }
  if (interceptX < floor.x || interceptX > floor.x + floor.width) return null;
  const direction = Math.abs(target.vx) > 0.5 ? Math.sign(target.vx) :
    Math.sign(target.x - team.ally.x) || target.facing;
  const supportX = Math.max(left, Math.min(right, interceptX + direction * SUPPORT_GAP));
  if (Math.abs(supportX - team.ally.x) < 44 || Math.abs(supportX - fighter.x) < OVERLAP) return null;
  return supportX;
}
