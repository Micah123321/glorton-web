import type {CharacterId, StageId} from './game/model';
import type {FormId} from './game/forms';

export const BOARD_VERSION = 'endurance-v3';
export const CHARACTERS: readonly CharacterId[] = ['strawberry','peach','trash','coffee','default','aubergine'];
export const STAGES: readonly StageId[] = ['rooftop','mogadishu','b52','space'];
export interface BoardRules {opponents:number;stage:StageId;stocks:number;itemFrequency:number;starItems:boolean}
export interface ScoreEntry {id:string;name:string;character:CharacterId;form?:FormId;kills:number;durationMs:number;createdAt:number}
export function validRules(value: unknown): value is BoardRules {
 if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
 const r=value as BoardRules;
 return Number.isInteger(r.opponents)&&r.opponents>=1&&r.opponents<=3&&STAGES.includes(r.stage)&&Number.isInteger(r.stocks)&&r.stocks>=1&&r.stocks<=99&&Number.isInteger(r.itemFrequency)&&r.itemFrequency>=0&&r.itemFrequency<=5&&typeof r.starItems==='boolean';
}
export const boardKey=(r:BoardRules)=>[BOARD_VERSION,r.opponents,r.stage,r.stocks,r.itemFrequency,Number(r.starItems)].join(':');

export const SCORE_VERSION = 'global-v2';
export const RANKED_ITEM_FREQUENCY = 3;
export const OPPONENT_WEIGHTS = [0,100,135,165] as const;
export interface ScoreBreakdown {base:number;opponentMultiplier:number;stockMultiplier:number;efficiencyMultiplier:number;total:number}
export interface GlobalScoreEntry extends ScoreEntry {score:number;rank:number;rules:BoardRules;isMine:boolean;breakdown:ScoreBreakdown}
export interface GlobalLeaderboard {entries:GlobalScoreEntry[];personalBest:GlobalScoreEntry|null;gapToPrevious:number|null;totalPlayers:number;rulesVersion:string;verified:false}
export function rankedRules(rules:BoardRules):BoardRules {return {...rules,itemFrequency:RANKED_ITEM_FREQUENCY,starItems:false};}
export function isRankedRules(rules:BoardRules):boolean {return validRules(rules)&&rules.itemFrequency===RANKED_ITEM_FREQUENCY&&!rules.starItems;}
export function validScore(kills:number,durationMs:number):boolean {return Number.isSafeInteger(kills)&&kills>=0&&kills<=100000&&Number.isSafeInteger(durationMs)&&durationMs>=1&&durationMs<=43200000;}
export function scoreBreakdown(kills:number,durationMs:number,rules:BoardRules):ScoreBreakdown {
 if(!validRules(rules)||!validScore(kills,durationMs))throw new RangeError('Invalid score input');
 const bonusTime=Math.max(0,20000*kills-durationMs),stockDivisor=Math.max(12,5*rules.stocks),denominator=stockDivisor*200000;
 // Cap low-stock rewards at 1.25x; retain normalization for extra lives.
 // Integer arithmetic matches the SQL projection, including half-up rounding.
 const numerator=OPPONENT_WEIGHTS[rules.opponents]*15*(200000*kills+bonusTime);
 return {base:kills*100,opponentMultiplier:OPPONENT_WEIGHTS[rules.opponents]/100,stockMultiplier:15/stockDivisor,efficiencyMultiplier:kills?1+bonusTime/(200000*kills):1,total:kills?Math.floor((numerator+denominator/2)/denominator):0};
}
export function compositeScore(kills:number,durationMs:number,rules:BoardRules):number {return scoreBreakdown(kills,durationMs,rules).total;}
