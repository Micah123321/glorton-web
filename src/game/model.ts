import type {FormId} from './forms';
import type {FormState, HitMeta} from './skill-definitions';
export type {FormState, SkillRuntime, FormEntity, FormCast, HitMeta} from './skill-definitions';
export type CharacterId = 'strawberry' | 'peach' | 'trash' | 'coffee' | 'default' | 'aubergine';
export type StageId = 'rooftop' | 'mogadishu' | 'b52' | 'space';
export type Mode = 'solo' | 'versus' | 'tutorial' | 'endurance';
export type Action = 'none' | 'punch' | 'runPunch' | 'airPunch' | 'uppercut' | 'special' | 'upSpecial' | 'downSpecial' | 'superSpecial' | 'backThrow' | 'getup' | 'dodge';
export type FighterState = 'spawn' | 'idle' | 'run' | 'crouch' | 'air' | 'attack' | 'hurt' | 'thrown' | 'down' | 'shield' | 'dodge' | 'grabbed' | 'eliminated';
export type ItemKind = 'mine' | 'grenade' | 'star';
export interface Fighter {
 form?:FormId; formState?:FormState;
 id:number; character:CharacterId; x:number; y:number; vx:number; vy:number; facing:1|-1;
 grounded:boolean; jumpCount:number; state:FighterState; action:Action; actionMs:number; actionFrame:number;
 damage:number; combo:number; stocks:number; shield:number; invulnerableMs:number; stunMs:number; hitstopMs:number; spawnMs:number;
 downSpecialCooldownMs:number; upSpecialReady:boolean; lastAttacker:number|null; kills:number; deaths:number; actionHit:number[]; fired:boolean;
 aiCooldownMs:number; platformId:string|null; dropMs:number; targetId:number|null;
 hitAtMs?:number; eliminatedAtMs?:number;
 superSpecialCooldownMs?:number; voidMs?:number;
 skin?:string; team?:number; score?:number; heldItem?:ItemKind|null; starMs?:number; electricMs?:number; aiTargetId?:number|null;
}
export interface ControlInput {left:boolean;right:boolean;down:boolean;shield:boolean;jump:boolean;punch:boolean;special:boolean;upModifier:boolean;downModifier?:boolean;superDirection?:-1|0|1;superPressed?:boolean;superHeld?:boolean;aimUp?:boolean;aimDown?:boolean;punchPressed?:boolean;specialPressed?:boolean;jumpPressed?:boolean;}
export const idleInput = ():ControlInput => ({left:false,right:false,down:false,shield:false,jump:false,punch:false,special:false,upModifier:false});
export interface MatchConfig {
 mode:Mode; characters:CharacterId[]; stocks:number; seed:number; stage?:StageId;
 forms?:FormId[]; ai?:boolean[]; aiLevels?:number[]; skins?:string[]; teams?:number[];
 rule?:'stock'|'time'; timeLimitMs?:number; itemFrequency?:number; starItems?:boolean;
}
export interface Platform {id:string;x:number;y:number;width:number;height:number;oneWay:boolean;dx:number;dy:number;}
export interface ProjectileVolley {
 maxHits:number; firstHitDamage?:number; followupDamage?:number; aggregateImpact?:boolean;
 targets:{player:number;hits:number;combo:number;advanced:boolean;firstHitConsumed?:boolean;shieldContacts?:number;impactDamage?:number}[];
}
export interface Projectile {
 meta?:HitMeta;
 id:number;kind:'bullet'|'rocket'|'energy'|'poop'|'pencil'|'garbage';owner:number;x:number;y:number;vx:number;vy:number;ageMs:number;lifeMs:number;
 damage?:number;power?:number;gravity?:number;angle?:number;electricMs?:number;rotation?:number;downSpecial?:boolean;volley?:ProjectileVolley;expiresAtMs?:number;knockbackScale?:number;rainSuper?:boolean;
}
export interface SuperAttack {
 id:number;kind:'beam'|'rocket'|'electricDash'|'electricBurst'|'void'|'flame'|'coffeeBomb'|'coffeeBurst'|'sword'|'swordRain';
 owner:number;character:CharacterId;x:number;y:number;vx:number;vy:number;facing:1|-1;
 ageMs:number;lifeMs:number;radius:number;range:number;hitIds:number[];
 volley?:ProjectileVolley;exploded?:boolean;charging?:boolean;resolved?:boolean;rainSuper?:boolean;wavesEmitted?:number;startedAtMs?:number;
 distance?:number;platformId?:string|null;offsetX?:number;offsetY?:number;
}
export interface Explosion {
 meta?:HitMeta;
 id:number;owner:number;x:number;y:number;size:number;ageMs:number;activeMs:number;lifeMs:number;hitIds:number[];environmental?:boolean;excludeOwner?:boolean;damage?:number;power?:number;blockable?:boolean;
}
export interface Item {
 id:number;kind:ItemKind;x:number;y:number;vx:number;vy:number;owner:number|null;ageMs:number;armed:boolean;heldBy:number|null;
 state?:'waiting'|'flying'|'held'|'attached';lifeMs?:number;activeMs?:number;platformId?:string|null;offsetX?:number;offsetY?:number;hitIds?:number[];rotation?:number;
}
export interface SpecialField {
 id:number;kind:'thorns'|'peachBomb'|'vortex'|'electric';owner:number;x:number;y:number;facing:1|-1;ageMs:number;lifeMs:number;hitIds:number[];platformId:string|null;offsetX:number;offsetY:number;vx:number;vy:number;
}
export interface Effect {id:number;kind:'hit'|'burst'|'coffeeBurst'|'ringout'|'jump'|'shot'|'beam'|'downCast'|'coffeeDash'|'pencilRain'|'superCast'|'formImpact';x:number;y:number;ageMs:number;lifeMs:number;color:number;form?:FormId;effectTag?:string;facing?:number;size?:number;character?:CharacterId;owner?:number;skin?:string;castAtMs?:number;}
export interface CombatEvent {kind:'hit'|'jump'|'punch'|'shoot'|'explosion'|'death'|'shield'|'win'|'pickup'|'throw'|'itemSpawn'|'endurance'|'enduranceStage'|'suddenDeath'|'superCast';player?:number;x?:number;y?:number;character?:CharacterId;}
export interface SuddenDeathState {participants:number[];remainingMs:number;startedAtMs:number;}
export interface Ranking {player:number;score:number;rank:number;team?:number;}
// Velocities remain in legacy 25ms units; the default simulation runs at 60Hz.
export const STEP_MS=1000/60;
// Weight/Speed from each Player constructor; lengths from the exported SWF sprite timelines.
export const CHARACTER = {
 strawberry:{name:'草莓',english:'STRAWBERRY LOCK',weight:0.5,speed:0.5,color:0xe85d4a,specialFrames:15,upFrames:10},
 peach:{name:'蜜桃',english:'PEACH LOCK',weight:0.4,speed:0.5,color:0xf1b582,specialFrames:12,upFrames:20},
 trash:{name:'垃圾桶',english:'TRASH LOCK',weight:0.6,speed:0.4,color:0x7d8a80,specialFrames:13,upFrames:20},
 coffee:{name:'咖啡',english:'COFFEE LOCK',weight:0.4,speed:0.625,color:0xb88b62,specialFrames:16,upFrames:10},
 default:{name:'圆球',english:'BALL LOCK',weight:0.5,speed:0.5,color:0x70bde1,specialFrames:9,upFrames:19},
 aubergine:{name:'茄子',english:'AUBERGINE LOCK',weight:0.5,speed:0.6,color:0x9762b6,specialFrames:10,upFrames:15},
} as const;
export const BOUNDS={left:-50,right:1150,top:-200,bottom:500};
export const CAMERA_BOUNDS={left:100,right:1050,top:-100,bottom:350};
