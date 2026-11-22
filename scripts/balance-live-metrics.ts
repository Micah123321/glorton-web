import fs from 'node:fs';
import {ArenaEngine} from '../src/game/engine';
import {CHARACTER,STEP_MS,idleInput,type CharacterId,type Action} from '../src/game/model';
const roster=Object.keys(CHARACTER) as CharacterId[];
const out:any={};
function real(character:CharacterId,dx:number){const e=new ArenaEngine({mode:'versus',characters:[character,'strawberry'],stocks:10,seed:71,itemFrequency:0,ai:[false,false]});e.phase='playing';e.fighters.forEach((f,i)=>Object.assign(f,{x:500+(i?dx:0),y:152.65,vx:0,vy:0,facing:i?-1:1,state:'idle',grounded:true,platformId:'upper',spawnMs:0,invulnerableMs:0}));return e;}
for(const c of roster){out[c]={};for(const action of ['special','upSpecial','downSpecial'] as const){out[c][action]=[];for(const dx of [10,20,30,40,60,80,120,160,200]){
 const e=real(c,dx);let firstMs=null,firstDamage=0,peakDamage=0,maxHitsTick=0;let totalHits=0;
 for(let i=0;i<150;i++){const ctrl={...idleInput(),special:i===0,upModifier:i===0&&action==='upSpecial',down:i===0&&action==='downSpecial'};const before=e.fighters[1].damage;e.step([ctrl,idleInput()]);const hits=e.events.filter(ev=>ev.kind==='hit'&&ev.player===0).length;e.events=[];maxHitsTick=Math.max(maxHitsTick,hits);totalHits+=hits;const damage=e.fighters[1].damage;peakDamage=Math.max(damage,peakDamage);if(firstMs===null&&damage>before){firstMs=Math.round(e.timeMs*100)/100;firstDamage=damage;}}
 out[c][action].push({dx,firstMs,firstDamage,peakDamage,maxHitsTick,totalHits});
}}}
const repeat:any={};for(const c of roster){const e=real(c,400);let maxConcurrent=0,shots=0;for(let i=0;i<180;i++){e.fighters[1].invulnerableMs=10000;const ctrl={...idleInput(),special:i%2===0};e.step([ctrl,idleInput()]);shots+=e.events.filter(ev=>ev.kind==='shoot').length;e.events=[];maxConcurrent=Math.max(maxConcurrent,e.projectiles.length);}repeat[c]={shotsIn3s:shots,maxConcurrent};}
const detail={method:'Actual rooftop; all movement, hitstop, knockback, gravity, platforms and post-hit escape remain active. Neutral target. 2.5s per single cast.',realMap:out,repeat};fs.writeFileSync('artifacts/balance-live-results.json',JSON.stringify(detail,null,2));console.log(JSON.stringify({trashUp:out.trash.upSpecial,repeat},null,2));
