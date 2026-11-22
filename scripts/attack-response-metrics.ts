import fs from 'node:fs';
import {ArenaEngine} from '../src/game/engine';
import {InputBuffer} from '../src/input';
import {STEP_MS,idleInput,type Action,type CharacterId,type ControlInput} from '../src/game/model';
const ctrl=(p:Partial<ControlInput>={})=>({...idleInput(),...p});
function make(character:CharacterId='peach',targetX=800){const e=new ArenaEngine({mode:'versus',characters:[character,'trash'],stocks:20,seed:17,itemFrequency:0});e.phase='playing';e.fighters.forEach((f,i)=>Object.assign(f,{x:i?targetX:500,y:152.65,vx:0,vy:0,grounded:true,platformId:'upper',state:'idle',action:'none',spawnMs:0,invulnerableMs:0}));return e;}
function duration(action:Action,target=false,character:CharacterId='peach'){const e=make(character,target?530:800),a=e.fighters[0];(e as any).start(a,action);let steps=0;while(a.action!=='none'&&steps<200){e.step([]);steps++;}return {ms:steps*STEP_MS,targetDamage:e.fighters[1].damage};}
function jumpTap(){const e=make(),a=e.fighters[0];(e as any).start(a,'punch');while(a.actionMs<150)e.step([]);e.step([ctrl({jump:true}),idleInput()]);for(let i=0;i<15;i++)e.step([]);return {jumps:e.events.filter(ev=>ev.kind==='jump').length,y:a.y};}
function airSteer(){const e=make(),a=e.fighters[0];Object.assign(a,{y:20,grounded:false,platformId:null,state:'air',vy:0});e.step([ctrl({punch:true,right:true}),idleInput()]);const old=a.x;for(let i=0;i<6;i++)e.step([ctrl({left:true}),idleInput()]);return {startX:old,endX:a.x,vx:a.vx,action:a.action};}
function bufferedBurst(){const e=make(),buffer=new InputBuffer(),a=e.fighters[0];(e as any).start(a,'punch');for(let i=0;i<10;i++)e.step([]);const begin=e.timeMs;for(const at of [begin+2,begin+20]){buffer.feed('KeyJ',true,at);buffer.feed('KeyJ',false,at+2);}for(let i=0;i<35;i++)e.step(buffer.sample(begin+(i+1)*STEP_MS));return e.events.filter(ev=>ev.kind==='punch').length;}
const result={stepMs:STEP_MS,emptyPunch:duration('punch'),hitPunch:duration('punch',true),emptySpecial:Object.fromEntries((['strawberry','peach','trash','coffee','default','aubergine'] as CharacterId[]).map(c=>[c,duration('special',false,c)])),jumpTap:jumpTap(),airSteer:airSteer(),rapidBufferedTaps:bufferedBurst()};
fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/response-metrics.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
