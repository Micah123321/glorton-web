import {
 BOARD_VERSION, SCORE_VERSION, isRankedRules, scoreBreakdown,
 type BoardRules, type GlobalLeaderboard, type GlobalScoreEntry, type ScoreEntry,
} from '../src/leaderboard-rules';
import type {Database} from './index';

export interface FrozenRun {
 rules_version:string;opponents:number;stage:BoardRules['stage'];stocks:number;
 item_frequency:number;star_items:number;kills:number|null;duration_ms:number|null;
 completed_at:number|null;
}
const rulesOf=(run:FrozenRun):BoardRules=>({
 opponents:run.opponents,stage:run.stage,stocks:run.stocks,
 itemFrequency:run.item_frequency,starItems:run.star_items===1,
});

export function frozenScore(run:FrozenRun){
 const rules=rulesOf(run),breakdown=scoreBreakdown(run.kills!,run.duration_ms!,rules);
 return {
  score:breakdown.total,
  eligible:run.completed_at!==null&&run.rules_version===BOARD_VERSION&&isRankedRules(rules)&&run.kills!>0,
  breakdown,rulesVersion:SCORE_VERSION,verified:false as const,
 };
}

interface RankedRow extends FrozenRun {
 id:string|null;player_id:string|null;name:string;character:ScoreEntry['character'];form?:ScoreEntry['form'];
 score:number;rank:number;previous_score:number|null;total_players:number;
}

// All ranks, the preceding score, and the selected rows share one SQLite snapshot.
const GLOBAL_BOARD_SQL = `WITH personal AS (
 SELECT c.*, ROW_NUMBER() OVER (
  PARTITION BY player_id
  ORDER BY score DESC,kills DESC,duration_ms ASC,completed_at ASC,id ASC
 ) AS personal_order
 FROM endurance_global_candidates c
), ranked AS (
 SELECT personal.*,
  ROW_NUMBER() OVER (ORDER BY score DESC,kills DESC,duration_ms ASC,completed_at ASC,id ASC) AS rank,
  LAG(score) OVER (ORDER BY score DESC,kills DESC,duration_ms ASC,completed_at ASC,id ASC) AS previous_score
 FROM personal WHERE personal_order=1
), totals AS (SELECT COUNT(*) AS total_players FROM ranked)
SELECT ranked.*,r.form,totals.total_players
FROM totals LEFT JOIN ranked ON ranked.rank<=50 OR ranked.player_id=?
LEFT JOIN endurance_runs r ON r.id=ranked.id
ORDER BY ranked.rank ASC`;

export async function globalLeaderboard(db:Database,playerId:string|null):Promise<GlobalLeaderboard>{
 const {results}=await db.prepare(GLOBAL_BOARD_SQL).bind(playerId).all<RankedRow>();
 const entries:GlobalScoreEntry[]=[];
 let personalBest:GlobalScoreEntry|null=null,gapToPrevious:number|null=null;
 for(const row of results){
  if(row.id===null)continue;
  const value:GlobalScoreEntry={
   id:row.id,name:row.name,character:row.character,form:row.form??'classic',kills:row.kills!,durationMs:row.duration_ms!,
   createdAt:row.completed_at!,score:row.score,rank:row.rank,rules:rulesOf(row),
   isMine:playerId!==null&&row.player_id===playerId,
   breakdown:scoreBreakdown(row.kills!,row.duration_ms!,rulesOf(row)),
  };
  if(row.rank<=50)entries.push(value);
  if(value.isMine){personalBest=value;gapToPrevious=row.previous_score===null?null:row.previous_score-row.score+1;}
 }
 return {entries,personalBest,gapToPrevious,totalPlayers:results[0]?.total_players??0,rulesVersion:SCORE_VERSION,verified:false};
}
