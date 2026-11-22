import {ArenaEngine} from '../src/game/engine';
import {idleInput,type CharacterId} from '../src/game/model';
import {writeFileSync} from 'node:fs';
const chars:CharacterId[]=['strawberry','peach','trash','coffee','default','aubergine'];
const anomalies:any[]=[];let checked=0;
for(const mode of ['endurance','solo'] as const)for(const count of [3,4])for(let seed=1;seed<=12;seed++){
 const e=new ArenaEngine({mode,characters:Array.from({length:count},(_,i)=>chars[(seed+i)%6]),stocks:99,seed,teams:[0,1,1,1].slice(0,count),ai:[false,true,true,true].slice(0,count),aiLevels:[1,10,10,10].slice(0,count),itemFrequency:0});e.phase='playing';
 for(let tick=0;tick<1800;tick++){
  e.step([idleInput()]);checked++;
  for(const f of e.fighters.slice(1)){
   const target=e.fighters[f.aiTargetId??-1],grab=e.fighters[f.targetId??-1];
   if(target&&target.team===f.team)anomalies.push({mode,count,seed,tick,kind:'ally-target',fighter:f.id,target:target.id});
   if(grab&&grab.team===f.team)anomalies.push({mode,count,seed,tick,kind:'ally-grab',fighter:f.id,target:grab.id});
   if(f.state==='grabbed'&&!e.fighters.some(c=>c.action==='backThrow'&&c.targetId===f.id))anomalies.push({mode,count,seed,tick,kind:'orphan-grab',fighter:f.id});
  }
  if(anomalies.length>20)break;
 }
 if(anomalies.length>20)break;
}
writeFileSync('artifacts/team-stall-trace.json',JSON.stringify({checked,anomalies},null,2));console.log(JSON.stringify({checked,anomalies}));
