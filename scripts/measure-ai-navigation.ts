import fs from 'node:fs';
import {ArenaEngine} from '../src/game/engine';
import {CHARACTER,STEP_MS,type CharacterId,type StageId} from '../src/game/model';
const cases:[StageId,string,number,string,number][]=[['mogadishu','fixed4',40,'fixed3',-120],['mogadishu','fixed4',0,'fixed3',-160],['mogadishu','fixed4',146,'fixed6',390],['mogadishu','fixed7',610,'fixed8',710],['rooftop','upper',600,'roof',600],['b52','fixed2',305,'moving1',120],['space','moving1',-520,'fixed5',-500]];
const results=[];
for(const [stage,from,startX,to,targetX]of cases)for(const character of Object.keys(CHARACTER) as CharacterId[])for(const stepMs of [STEP_MS,25])for(const offset of [-8,0,8]){
 const e=new ArenaEngine({mode:'versus',stage,characters:['peach',character],ai:[false,true],aiLevels:[5,5],stocks:99,itemFrequency:0,seed:41},stepMs);e.phase='playing';
 const a=e.fighters[1],b=e.fighters[0],p=e.platforms.find(p=>p.id===from)!,q=e.platforms.find(p=>p.id===to)!;
 for(const f of [a,b])Object.assign(f,{vx:0,vy:0,grounded:true,state:'idle',action:'none',spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,aiCooldownMs:0});
 Object.assign(a,{x:startX+offset,y:p.y,platformId:p.id});Object.assign(b,{x:targetX,y:q.y,platformId:q.id});
 let previous=0,lastTurn=-Infinity,rapidTurns=0,turns=0,arrived=false;const trace:any[]=[];
 for(let i=0;i<Math.ceil(6000/stepMs);i++){
  e.step();const d=Math.sign(a.vx);if(d&&previous&&d!==previous){turns++;if(e.timeMs-lastTurn<200)rapidTurns++;lastTurn=e.timeMs;}if(d)previous=d;
  const mem=(e as any).memory[1];trace.push({t:e.timeMs,x:a.x,y:a.y,vx:a.vx,p:a.platformId,action:a.action,route:mem.navigation?{from:mem.navigation.leg.from,to:mem.navigation.leg.to,kind:mem.navigation.leg.kind,launched:mem.navigation.launched,departing:mem.navigation.departing}:null});
  if(a.platformId===to){arrived=true;break;}
 }
 results.push({stage,from,startX:startX+offset,to,targetX,character,stepMs,arrived,ms:e.timeMs,turns,rapidTurns,deaths:a.deaths,trace});
}
fs.mkdirSync('artifacts',{recursive:true});
for(const r of results.filter(r=>r.stage==='b52'&&r.character==='coffee'&&r.startX===305&&r.stepMs===STEP_MS||r.stage==='mogadishu'&&r.character==='trash'&&r.startX===40&&r.stepMs===STEP_MS)){fs.writeFileSync('artifacts/jitter-trace-'+r.stage+'.json',JSON.stringify(r,null,2));}fs.writeFileSync('artifacts/navigation-jitter.json',JSON.stringify(results,null,2));
fs.writeFileSync('artifacts/navigation-jitter-summary.json',JSON.stringify({cases:results.length,arrived:results.filter(r=>r.arrived).length,deaths:results.reduce((s,r)=>s+r.deaths,0),rapidTurns:results.reduce((s,r)=>s+r.rapidTurns,0),maxArrivalMs:Math.max(...results.map(r=>r.ms))},null,2));
console.log(JSON.stringify({cases:results.length,arrived:results.filter(r=>r.arrived).length,rapidTurns:results.reduce((s,r)=>s+r.rapidTurns,0),worst:[...results].sort((a,b)=>b.rapidTurns-a.rapidTurns||b.ms-a.ms).slice(0,16).map(({trace,...r})=>r)},null,2));
