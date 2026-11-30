import type {ArenaEngine} from './engine';
import type {Fighter} from './model';

export interface CombatObserver {
  onDamage(attackerId:number,victimId:number,dealt:number,timeMs:number):void;
  onDeath(victimId:number,killerId:number|null,timeMs:number):void;
}

export type CombatStatsRow = {kills:number;deaths:number;damage:number;assists:number};

type CollectedStats = {damage:number;assists:number};
interface Collector {
  rows:Map<number,CollectedStats>;
  contributions:Map<number,Map<number,number>>;
}

const ASSIST_WINDOW_MS = 10000;
const collectors = new WeakMap<ArenaEngine,Collector>();

function opponents(engine:ArenaEngine,a:Fighter,b:Fighter):boolean {
  if(a.id===b.id)return false;
  if(engine.config.mode==='endurance')return (a.id===0)!==(b.id===0);
  const teamA=a.team??engine.config.teams?.[a.id],teamB=b.team??engine.config.teams?.[b.id];
  return teamA===undefined||teamB===undefined||teamA!==teamB;
}

function row(collector:Collector,id:number):CollectedStats {
  let stats=collector.rows.get(id);
  if(!stats){stats={damage:0,assists:0};collector.rows.set(id,stats);}
  return stats;
}

/** Install once per match engine; statistics never enter simulation snapshots. */
export function attachCombatStats(engine:ArenaEngine):void {
  if(collectors.has(engine))return;
  const collector:Collector={rows:new Map(),contributions:new Map()};
  collectors.set(engine,collector);
  const previous=engine.combatObserver;
  engine.combatObserver={
    onDamage(attackerId,victimId,dealt,timeMs){
      const attacker=engine.fighters[attackerId],victim=engine.fighters[victimId];
      if(dealt>0&&attacker&&victim&&opponents(engine,attacker,victim)){
        row(collector,attackerId).damage+=dealt;
        let contributors=collector.contributions.get(victimId);
        if(!contributors){contributors=new Map();collector.contributions.set(victimId,contributors);}
        // Only the latest positive hit matters for a once-per-death assist.
        contributors.set(attackerId,timeMs);
      }
      previous?.onDamage(attackerId,victimId,dealt,timeMs);
    },
    onDeath(victimId,killerId,timeMs){
      const contributors=collector.contributions.get(victimId);
      collector.contributions.delete(victimId);
      const victim=engine.fighters[victimId],killer=killerId===null?undefined:engine.fighters[killerId];
      if(contributors&&victim&&killer&&opponents(engine,killer,victim)){
        for(const [attackerId,lastHitMs] of contributors){
          const attacker=engine.fighters[attackerId],elapsed=timeMs-lastHitMs;
          if(attackerId!==killerId&&attacker&&opponents(engine,attacker,victim)&&elapsed>=0&&elapsed<=ASSIST_WINDOW_MS)row(collector,attackerId).assists++;
        }
      }
      previous?.onDeath(victimId,killerId,timeMs);
    },
  };
}

/** Unattached engines expose their existing K/D and zero collected damage/assists. */
export function readCombatStats(engine:ArenaEngine):CombatStatsRow[] {
  const collector=collectors.get(engine);
  return engine.fighters.map(fighter=>({
    kills:fighter.kills,deaths:fighter.deaths,
    damage:collector?.rows.get(fighter.id)?.damage??0,
    assists:collector?.rows.get(fighter.id)?.assists??0,
  }));
}
