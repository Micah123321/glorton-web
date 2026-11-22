import type {CharacterId, StageId} from './game/model';

export const BOARD_VERSION = 'endurance-v2';
export const CHARACTERS: readonly CharacterId[] = ['strawberry','peach','trash','coffee','default','aubergine'];
export const STAGES: readonly StageId[] = ['rooftop','mogadishu','b52','space'];
export interface BoardRules {opponents:number;stage:StageId;stocks:number;itemFrequency:number;starItems:boolean}
export interface ScoreEntry {id:string;name:string;character:CharacterId;kills:number;durationMs:number;createdAt:number}
export function validRules(value: unknown): value is BoardRules {
 if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
 const r=value as BoardRules;
 return Number.isInteger(r.opponents)&&r.opponents>=1&&r.opponents<=3&&STAGES.includes(r.stage)&&Number.isInteger(r.stocks)&&r.stocks>=1&&r.stocks<=99&&Number.isInteger(r.itemFrequency)&&r.itemFrequency>=0&&r.itemFrequency<=5&&typeof r.starItems==='boolean';
}
export const boardKey=(r:BoardRules)=>[BOARD_VERSION,r.opponents,r.stage,r.stocks,r.itemFrequency,Number(r.starItems)].join(':');
