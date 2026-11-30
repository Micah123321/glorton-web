export const B2_TUNING = {
 aurora: {
  downWindup: 120, ultimateWindup: 240, mirrorOffset: 80, mirrorHp: 40, mirrorLifeMs: 6000,
  relayRange: 340, relayCone: 50, relayDamage: 6, relayPower: 3,
  shatterRange: 320, shatterRadius: 22, shatterDamage: 16, shatterPower: 4,
  rayLifeMs: 150, fanIntervalMs: 90, fanRange: 360, fanDamage: 8, fanPower: 2,
  fanMaxHits: 2, fanAngles: [-50, 50, -30, 30, -10, 10],
  mainRange: 420, mainDamage: 26, mainPower: 5.5, mainRadius: 14, absorbedRadius: 28, refractAngle: -18,
 },
 ice: {
  downWindup: 120, ultimateWindup: 180, waveRange: 160, waveSpeed: 400, waveDamage: 10,
  wavePower: 2.5, zoneWidth: 150, zoneLifeMs: 3500, frostMs: 2500, moveScale: .7,
  detonateDamage: 8, rootMs: 1400, rootImmunityMs: 800, comboHits: 2,
  mountainOffset: 200, mountainWidth: 260, warningMs: 400, riseMs: 200,
  centerDamage: 30, centerPower: 6, wingDamage: 22, wingPower: 5, frostBonus: 6,
 },
 recycler: {
  downWindup: 150, ultimateWindup: 260, turretHp: 35, turretLifeMs: 10000,
  turretIntervalMs: 750, turretRange: 320, tossVx: 3.5, tossVy: -3, overheatMs: 1000,
  shotSpeed: 480, shotDamage: 8, shotPower: 3, shotSplash: 30, shotRadius: 4, spread: 12,
  mechHp: 100, mechSpeed: 130, mechRange: 380, mechLifeMs: 3200,
  shovelDamage: 10, shovelRepeatDamage: 4, shovelIntervalMs: 300, shovelPush: 14,
  hammerRadius: 110, hammerDamage: 28, hammerPower: 6,
 },
} as const;
