import {idleInput, type CharacterId, type StageId, type MatchConfig, type ControlInput} from './game/model';
import type {FormId} from './game/forms';
export const ONLINE_VERSION='glorton-online-15';
export const DEFAULT_CPU_LEVEL=5;
export function validCpuLevel(value:unknown):value is number {return Number.isInteger(value)&&Number(value)>=1&&Number(value)<=20;}
export const INPUT_GRACE_MS=100;
export const MAX_PREDICTION=12;
// Include the server grace period and receive-side scheduling jitter, bounded to 500ms.
export function predictionWindow(rttMs:number,receiveDelayMs=0):number {return Math.min(30,Math.max(MAX_PREDICTION,Math.ceil((INPUT_GRACE_MS+Math.max(0,(Number.isFinite(rttMs)?rttMs:0)/2,Number.isFinite(receiveDelayMs)?receiveDelayMs:0)+50)/(1000/60))));}
export function inputLeadFrames(rttMs:number,receiveDelayMs=0):number {return Math.min(6,Math.max(0,Math.ceil((Math.max(0,(Number.isFinite(rttMs)?rttMs:0)/2,Number.isFinite(receiveDelayMs)?receiveDelayMs:0)+50-INPUT_GRACE_MS)/(1000/60))));}
export const HISTORY_FRAMES=120;
export const ROOM_CHARACTERS:CharacterId[]=['strawberry','peach','trash','coffee','default','aubergine'];
export const ROOM_STAGES:StageId[]=['rooftop','mogadishu','b52','space'];
export interface RoomRules {capacity:number;stage:StageId;rule:'stock'|'time';stocks:number;timeLimitMs:number;itemFrequency:number;starItems:boolean;teams:boolean}
export const defaultRoomRules=():RoomRules=>({capacity:4,stage:'rooftop',rule:'stock',stocks:3,timeLimitMs:180000,itemFrequency:3,starItems:false,teams:false});
export interface RoomMember {id:string;name:string;character:CharacterId;form?:FormId;team:number;ready:boolean;connected:boolean;seat:number;cpu?:boolean;aiLevel?:number}
export interface RoomState {code:string;revision:number;hostId:string;phase:'lobby'|'loading'|'playing'|'finished';members:RoomMember[];rules:RoomRules;match:MatchStart|null;message?:string}
export interface MatchStart {id:string;config:MatchConfig;players:RoomMember[];startAt:number}
export interface RoomTicket {code:string;memberId:string;token:string;version:string}
export interface InputFrame {frame:number;input:ControlInput}
export type ClientMessage=
 |{type:'relayMode';enabled:boolean}
 |{type:'hello';token:string;version:string}
 |{type:'ping';sent:number}
 |{type:'member';character?:CharacterId;form?:FormId;team?:number;name?:string}
 |{type:'rules';rules:RoomRules;revision:number}
 |{type:'cpu';action:'add'|'update'|'remove';seat:number;revision:number;character?:CharacterId;form?:FormId;aiLevel?:number;team?:number}
 |{type:'ready';ready:boolean}
 |{type:'start'}|{type:'loaded';matchId:string}|{type:'rematch'}|{type:'leave'}
 |{type:'input';matchId:string;frames:InputFrame[]}
 |{type:'sync';matchId:string};
export type ServerMessage=
 |{type:'relay';matchId:string;seat:number;frames:InputFrame[];serverTime:number}
 |{type:'room';room:RoomState;serverTime:number}
 |{type:'pong';sent:number;serverTime:number}
 |{type:'start';match:MatchStart;serverTime:number}
 |{type:'frame';matchId:string;frame:number;inputs:ControlInput[];serverTime:number}
 |{type:'snapshot';matchId:string;frame:number;state:unknown;serverTime:number;finished:boolean}
 |{type:'error';message:string;fatal?:boolean};
export function cleanName(value:unknown):string|null {if(typeof value!=='string')return null;const name=value.normalize('NFC').trim();return name&&[...name].length<=16&&!/[\p{Cc}\p{Cf}]/u.test(name)?name:null;}
export function validRoomRules(value:unknown):value is RoomRules {if(!value||typeof value!=='object')return false;const r=value as RoomRules;return [2,3,4].includes(r.capacity)&&ROOM_STAGES.includes(r.stage)&&['stock','time'].includes(r.rule)&&Number.isInteger(r.stocks)&&r.stocks>=1&&r.stocks<=9&&Number.isInteger(r.timeLimitMs)&&r.timeLimitMs>=30000&&r.timeLimitMs<=600000&&Number.isInteger(r.itemFrequency)&&r.itemFrequency>=0&&r.itemFrequency<=5&&typeof r.starItems==='boolean'&&typeof r.teams==='boolean';}
const INPUT_KEYS=['left','right','down','shield','jump','punch','special','upModifier','downModifier','punchPressed','specialPressed','jumpPressed','superPressed','superHeld','aimUp','aimDown'] as const;
export function cleanInput(value:unknown):ControlInput|null {if(!value||typeof value!=='object'||Array.isArray(value))return null;const v=value as Record<string,unknown>,out=idleInput();for(const key of INPUT_KEYS){if(v[key]!==undefined&&typeof v[key]!=='boolean')return null;if(v[key]!==undefined)(out as unknown as Record<string,unknown>)[key]=v[key];}if(v.superDirection!==undefined&&![-1,0,1].includes(v.superDirection as number))return null;if(v.superDirection!==undefined)out.superDirection=v.superDirection as -1|0|1;return out;}
export function predictInput(previous:ControlInput):ControlInput {const next={...idleInput(),left:previous.left,right:previous.right,down:previous.down,shield:previous.shield};for(const key of ['superHeld','aimUp','aimDown'] as const)if(previous[key]!==undefined)next[key]=previous[key];for(const key of ['upModifier','downModifier','punchPressed','specialPressed','jumpPressed','superPressed'] as const)if(previous[key]!==undefined)next[key]=false;if(previous.superDirection!==undefined)next.superDirection=0;return next;}
