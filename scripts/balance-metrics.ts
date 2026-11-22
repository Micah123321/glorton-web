import fs from 'node:fs';
import assert from 'node:assert/strict';
import {ArenaEngine} from '../src/game/engine';
import {CHARACTER,STEP_MS,idleInput,type CharacterId,type ControlInput,type Action,type Fighter} from '../src/game/model';
import {DOWN_SPECIALS} from '../src/game/combat-rules';
const roster=Object.keys(CHARACTER) as CharacterId[];
const floor={id:'research-floor',x:-5000,y:200,width:10000,height:20,oneWay:true,dx:0,dy:0};
function arena(character:CharacterId,dx=120,dy=0,freeze=true){
 const e=new ArenaEngine({mode:'versus',characters:[character,'strawberry'],stocks:99,seed:71,itemFrequency:0,ai:[false,false]},STEP_MS);
 e.phase='playing';
 Object.defineProperty(e,'bounds',{get:()=>({left:-10000,right:10000,top:-10000,bottom:10000})});
 (e as any).updatePlatforms=()=>{e.platforms=[{...floor}];};
 for(const [id,f]of e.fighters.entries())Object.assign(f,{x:500+(id?dx:0),y:200+(id?dy:0),vx:0,vy:0,facing:id?-1:1,state:'idle',action:'none',grounded:true,platformId:floor.id,spawnMs:0,invulnerableMs:0,hitstopMs:id&&freeze?100000:0,stunMs:0,damage:0,combo:2});
 return e;
}
function input(action:Action):ControlInput{return {...idleInput(),special:true,upModifier:action==='upSpecial',down:action==='downSpecial'};}
const round=(v:number)=>Math.round(v*100)/100;
function firstContact(character:CharacterId,action:Action,dx:number,dy:number){
 const e=arena(character,dx,dy),f=e.fighters[0],v=e.fighters[1],ctrl=input(action);
 let startMs=0,emitMs:number|null=null,actionEndMs:number|null=null;
 for(let i=0;i<210;i++){
  e.step([i===0?ctrl:idleInput(),idleInput()]);
  if(i===0)startMs=e.timeMs-STEP_MS;
  if(emitMs===null&&e.events.some(ev=>ev.kind==='shoot'&&ev.player===0))emitMs=e.timeMs-startMs;
  if(actionEndMs===null&&f.action==='none')actionEndMs=e.timeMs-startMs;
  if(v.damage>0)return {damage:v.damage,contactMs:round(e.timeMs-startMs),emitMs:emitMs===null?null:round(emitMs),vx:round(v.vx),vy:round(v.vy),stunMs:round(v.stunMs)};
 }
 return {damage:0,contactMs:null,emitMs:emitMs===null?null:round(emitMs),actionEndMs:actionEndMs===null?null:round(actionEndMs)};
}
const distances=[0,10,20,30,40,60,80,100,120,160,180,200,240,320,400,600];
const verticals=[-100,-60,-40,-20,0,20,40,60,100];
const matrix:any={};
for(const c of roster){matrix[c]={};for(const action of ['special','upSpecial','downSpecial'] as const){matrix[c][action]=distances.flatMap(dx=>verticals.map(dy=>({dx,dy,...firstContact(c,action,dx,dy)})));}}
function whiff(character:CharacterId,action:Action){const e=arena(character,4000),a=e.fighters[0];let emitMs:null|number=null;for(let i=0;i<240;i++){e.step([i===0?input(action):idleInput(),idleInput()]);if(emitMs===null&&e.events.some(ev=>ev.kind==='shoot'&&ev.player===0))emitMs=e.timeMs;if(a.action==='none')return {durationMs:round(e.timeMs),emitMs:emitMs===null?null:round(emitMs)};}return null;}
function recovery(character:CharacterId,initialVy:number){const e=arena(character,4000),a=e.fighters[0];(e as any).updatePlatforms=()=>{e.platforms=[];};Object.assign(a,{grounded:false,platformId:null,jumpCount:2,vy:initialVy});let minY=a.y,peakMs=0,endMs=0;const startY=a.y;for(let i=0;i<120;i++){e.step([i===0?input('upSpecial'):idleInput(),idleInput()]);if(a.y<minY){minY=a.y;peakMs=e.timeMs;}if(!endMs&&a.action==='none')endMs=e.timeMs;}return {rise:round(startY-minY),peakMs:round(peakMs),actionEndMs:round(endMs)};}
function escape(character:CharacterId,action:Action,dx:number,kind:'still'|'away'|'toward'|'jump'|'shield'){
 const e=arena(character,dx,0,false),a=e.fighters[0],v=e.fighters[1];let firstMs=null;let peakDamage=0;
 for(let i=0;i<210;i++){const b={...idleInput(),right:kind==='away',left:kind==='toward',jump:kind==='jump'&&i<24,shield:kind==='shield'};e.step([i===0?input(action):idleInput(),b]);if(firstMs===null&&v.damage>0)firstMs=round(e.timeMs);peakDamage=Math.max(peakDamage,v.damage);}
 return {damage:peakDamage,firstMs,finalDx:round(v.x-a.x)};
}
const timings=Object.fromEntries(roster.map(c=>[c,Object.fromEntries((['special','upSpecial','downSpecial'] as const).map(action=>[action,whiff(c,action)]))]));
const recoveries=Object.fromEntries(roster.map(c=>[c,{neutral:recovery(c,0),falling:recovery(c,6)}]));
const escapeCases:any={};for(const c of roster){escapeCases[c]={};for(const action of ['special','downSpecial'] as const)escapeCases[c][action]=[40,80,120,160,240].flatMap(dx=>(['still','away','toward','jump','shield'] as const).map(kind=>({dx,kind,...escape(c,action,dx,kind)})));}
// Fixed incoming hit isolates weight from a fighter's offensive kit.
const weightDefence=Object.fromEntries(roster.map(c=>{const e=arena('strawberry',100,0,false),v=e.fighters[1];v.character=c;v.damage=100;(e as any).hit({attacker:e.fighters[0],victim:v,damage:10,power:5,angle:45});return [c,{speed:round(Math.hypot(v.vx,v.vy)),stunMs:round(v.stunMs)}];}));
assert.equal((matrix.coffee.special as any[]).find(v=>v.dx===120&&v.dy===0).damage,24);
assert.equal((matrix.strawberry.special as any[]).find(v=>v.dx===120&&v.dy===0).damage,8);
assert.equal((matrix.strawberry.special as any[]).find(v=>v.dx===200&&v.dy===0).damage,6);
const result={method:{stepMs:STEP_MS,target:'fixed strawberry, 0 percent, combo 2; freeze only until first contact in grid',terrain:'synthetic uninterrupted one-way floor; no hazards, AI, items or network',matrixCases:roster.length*3*distances.length*verticals.length,escapeCases:roster.length*2*5*5,limits:'Contact grid is a hitbox measurement, not human win rates. Escape cases use live movement. All production source stays unchanged.'},timings,recoveries,weightDefence,matrix,escapeCases,parameters:CHARACTER,downSpecials:DOWN_SPECIALS};
fs.writeFileSync('artifacts/balance-results.json',JSON.stringify(result,null,2));
console.log(JSON.stringify({method:result.method,timings,recoveries,weightDefence,flatSpecial:Object.fromEntries(roster.map(c=>[c,matrix[c].special.filter((v:any)=>v.dy===0).map((v:any)=>({dx:v.dx,damage:v.damage,ms:v.contactMs}))])),flatDown:Object.fromEntries(roster.map(c=>[c,matrix[c].downSpecial.filter((v:any)=>v.dy===0&&[40,80,120,160,240].includes(v.dx))]))},null,2));
