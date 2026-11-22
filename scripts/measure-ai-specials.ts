import fs from 'node:fs';
import {ArenaEngine} from '../src/game/engine';
import {CHARACTER,STEP_MS,type CharacterId} from '../src/game/model';
const rows=[];
for(const character of Object.keys(CHARACTER) as CharacterId[])for(const scenario of ['duel','pursuit'] as const){
 let casts=0,releases=0,firstMs=0,damage=0,missedBusy=0;
 for(let seed=1;seed<=10;seed++){
  const e=new ArenaEngine({mode:'versus',characters:[character,'peach'],ai:[true,scenario==='duel'],aiLevels:[5,5],stocks:99,seed,itemFrequency:0});e.phase='playing';
  e.fighters.forEach((f,i)=>Object.assign(f,{x:500+i*(scenario==='duel'?80:220),y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',spawnMs:0,invulnerableMs:0}));
  let first=0;
  for(let t=0;t<45000;t+=STEP_MS){const a=e.fighters[0],before=a.action;const wasBusy=before!=='none'||a.hitstopMs>0||a.stunMs>0;const cooldown=a.aiCooldownMs;
   e.step();if(before!=='downSpecial'&&a.action==='downSpecial'){casts++;if(!first)first=e.timeMs;}
   if(wasBusy&&cooldown<=STEP_MS&&a.aiCooldownMs>STEP_MS)missedBusy++;
   for(const event of e.events.splice(0))if(event.player===0&&event.kind==='shoot'&&a.action==='downSpecial')releases++;
  }
  firstMs+=first||45000;damage+=e.fighters[1].damage;
 }
 rows.push({character,scenario,seconds:450,seeds:10,casts,releases,castsPerMinute:+(casts/7.5).toFixed(2),firstCastMeanMs:Math.round(firstMs/10),wastedBusyDecisions:missedBusy});
}
const result={durationMs:45000,level:5,stepMs:STEP_MS,seeds:10,rows};
fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/ai-special-frequency.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
