import {B1_TUNING} from './batch-b1-tuning';
import {B2_TUNING} from './batch-b2-tuning';
import type {FormId} from './forms';
import type {ProjectileVolley} from './model';
import {SUPER_KNOCKBACK_SCALE} from './combat-rules';

export type SkillChannel = 'down' | 'ultimate';
export type SkillPhase = 'windup' | 'stance' | 'push' | 'dash' | 'recover' | 'ready' | 'return' | 'confirm' | 'grab' | 'hold' | 'release';
export interface HitMeta {
 source:'basic'|'special'|'downSpecial'|'ultimate'|'item'|'hazard';
 castId?:number; shieldProfile:'normal'|'super'; knockbackScale:number;
 attackerRecharge:boolean; victimRecharge:boolean;
}
export type AttackTag = 'melee'|'projectile'|'beam'|'area'|'grab'|'hazard';
export interface SkillRuntime {
 skillId:FormId; channel:SkillChannel; castId:number; phase:SkillPhase;
 phaseElapsedMs:number; remainingUses:number; lockedFacing:1|-1;
 targetId:number|null; anchorId:number|null; windowEndMs?:number;
 absorbedDamage?:number; reflectedCount?:number; polarity?:'push'|'pull';
 stage:number; durationMs:number; recoveryMs:number; distance:number;
 hitTargets:number[]; platformId:string|null; x:number; y:number;
 lastReleaseMs?:number; lastInterceptMs?:number; endAfterRecovery?:boolean; windowPendingMs?:number; windowPendingStage?:number;
}
export interface FormState {
 down?:SkillRuntime; ultimate?:SkillRuntime;
 seedRechargeAtMs?:number[];
 root?:{untilMs:number;x:number;y:number;owner:number;castId:number;kind?:'flower'|'magnetic'};
 rootImmuneUntilMs?:number;
 displacement?:{castId:number;owner:number;startedMs:number;remainingMs:number;distance:number};
}
export interface FormCast {id:number;owner:number;source:'downSpecial'|'ultimate';volley:ProjectileVolley;parts:Record<string,number[]>;damageHits:Record<string,number>;visualParts?:string[];}
export type FormEntityKind = 'seed'|'flower'|'rootSeed'|'garden'|'mine'|'demolitionBomb'|'blastPoint'|'afterimage'|'pole'|'guardSword'|'flyingSword'|'scrap'|'mirror'|'turret'|'mech'|'iceZone'|'beacon'|'stormCloud'|'waveSlash'|'rideRocket'|'auroraRay'|'iceberg'|'scrapShot';
export interface FormEntity {
 id:number;kind:FormEntityKind;owner:number;team?:number;form:FormId;castId:number;meta:HitMeta;
 x:number;y:number;vx:number;vy:number;facing:1|-1;ageMs:number;lifeMs:number;
 radius:number;range:number;hp:number;phase:'flying'|'growing'|'ready'|'warning'|'active'|'spent';
 phaseMs:number;platformId:string|null;offsetX:number;offsetY:number;
 hitKeys:string[];stage:number;targetId?:number;group?:number;damage?:number;power?:number;
 final?:boolean;distance?:number;count?:number;lastInterceptMs?:number;triggerAtMs?:number;
 orbitHits?:Record<string,{lastMs:number;hits:number}>;
}
export const FORM_TUNING = {
 ...B1_TUNING,...B2_TUNING,
 lid:{reach:150,halfHeight:55,cap:55,stanceMs:1300,absorbFraction:.75},
 flower:{damage:10,rootMs:700,immunityMs:800},
 garden:{width:280,halfHeight:65,wingDamage:10,finalDamage:24,warningMs:450,stagesMs:[0,300,650]},
 demolition:{radius:65,damage:12,finalDamage:24,stages:3,intervalMs:250},
 fortress:{grabRange:150,grabHalfHeight:55,pullRadius:220,pullHalfHeight:70,pullSpeed:240,grabMs:300},
 coffee:{returnWindowMs:3200,returnWindupMs:100,returnRadius:45,returnDamage:8},
 magnetic:{controlRange:250,controlHalfHeight:80,controlDamage:6,rootMs:1400,dashHalfHeight:70,windupMs:200,dashWindupMs:240,dashRange:240,dashMs:300,dashDamage:12,burstRadius:110,burstDamage:24},
 sword:{downSwords:2,orbitRadius:48,orbitDamage:4,orbitInterval:400,maxHits:3,orbitMs:6000,ultimateLifeMs:6000,flightRange:600,flightLifeMs:1500},
} as const;
export const FORM_SKILLS = {
 aurora:FORM_TUNING.aurora,rocket_rider:FORM_TUNING.rocket,
 recycler:FORM_TUNING.recycler,cold_brew:FORM_TUNING.ice,
 storm_core:FORM_TUNING.storm,shadow_ronin:FORM_TUNING.shadow,
 thorn_queen:{downWindup:180,ultimateWindup:450,seedHp:12,growMs:350,flowerLifeMs:10000,rootMs:FORM_TUNING.flower.rootMs,rootImmunityMs:800},
 demolition:{downWindup:180,ultimateWindup:300,mineHp:15,mineLifeMs:8000,mineRadius:100,armMs:300,confirmMs:100,flashMs:180},
 scrap_fortress:{downWindup:100,ultimateWindup:350,stanceMs:FORM_TUNING.lid.stanceMs,capacity:FORM_TUNING.lid.cap,absorbFraction:.75},
 double_espresso:{downWindup:100,ultimateWindup:120,dashMs:180,dashRange:140,ultimateDashMs:145,ultimateDashRange:125},
 magnetic_core:{downWindup:FORM_TUNING.magnetic.windupMs,ultimateWindup:FORM_TUNING.magnetic.dashWindupMs,debounceMs:50,pullWindup:120,poleHp:20},
 sword_master:{downWindup:160,ultimateWindup:400,orbitMs:FORM_TUNING.sword.orbitMs,swords:6,ultimateLifeMs:FORM_TUNING.sword.ultimateLifeMs},
} as const;
export type EnabledForm = keyof typeof FORM_SKILLS;
export function hitMeta(source:HitMeta['source'],castId?:number,final=false):HitMeta {
 return {source,castId,shieldProfile:final?'super':'normal',knockbackScale:final?SUPER_KNOCKBACK_SCALE:1,attackerRecharge:source!=='ultimate',victimRecharge:source!=='ultimate'};
}
export function cloneForm<T>(value:T):T {return value===undefined?value:JSON.parse(JSON.stringify(value)) as T;}
