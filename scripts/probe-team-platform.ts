import {ArenaEngine} from '../src/game/engine';
import {writeFileSync} from 'node:fs';
const results=[];
for(const stepMs of [25,1000/60]){
 const e=new ArenaEngine({mode:'endurance',stage:'mogadishu',characters:['peach','coffee','coffee'],stocks:99,seed:1,itemFrequency:0},stepMs);e.phase='playing';
 e.fighters.forEach((f,i)=>Object.assign(f,{x:i===0?164:140,y:i===0?180.55:98,vx:0,vy:0,grounded:true,platformId:i===0?'fixed5':'fixed4',state:'idle',spawnMs:0,invulnerableMs:0}));
 const before=e.fighters.map(f=>({id:f.id,x:f.x,y:f.y}));for(let n=0;n<Math.ceil(3000/stepMs);n++)e.step();results.push({stepMs,before,after:e.fighters.map(f=>({id:f.id,x:f.x,y:f.y,aiTargetId:f.aiTargetId,targetId:f.targetId,state:f.state,action:f.action,platformId:f.platformId})),platforms:e.platforms.filter(p=>p.id==='fixed4'||p.id==='fixed5')});
}
writeFileSync('artifacts/team-platform-probe.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
