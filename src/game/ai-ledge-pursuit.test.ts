import assert from 'node:assert/strict';
import test from 'node:test';
import {ArenaEngine} from './engine';
import {STEP_MS, type StageId, type CharacterId} from './model';

const cases: [StageId,string,number,string,number][]=[
 ['space','fixed5',-454,'fixed1',-210], ['space','fixed1',-215,'fixed5',-459],
 ['mogadishu','fixed6',431,'fixed8',694], ['mogadishu','fixed8',686,'fixed6',428],
 ['mogadishu','fixed3',-38,'fixed5',195], ['mogadishu','fixed5',177,'fixed3',-34],
 ['mogadishu','fixed13',642,'fixed7',535], ['mogadishu','fixed12',310,'fixed4',120],
];
function arena(stage:StageId,character:CharacterId,step:number){
 const e=new ArenaEngine({stage,mode:'versus',seed:813,characters:[character,'strawberry'],forms:['classic','thorn_queen'],ai:[true,false],aiLevels:[7,7],stocks:3,itemFrequency:0},step);
 e.phase='playing';e.fighters.forEach(f=>Object.assign(f,{vx:0,vy:0,state:'idle',spawnMs:0,invulnerableMs:0,aiCooldownMs:0}));return e;
}
function place(e:ArenaEngine,seat:number,id:string,x:number){const p=e.platforms.find(p=>p.id===id)!;Object.assign(e.fighters[seat],{x,y:p.y,platformId:id,grounded:true});}
function reaches(e:ArenaEngine,goal:string,maxMs=6500){const f=e.fighters[0],trail:string[]=[];let last='';
 for(let i=0;i<Math.ceil(maxMs/e.stepMs);i++){e.step();if(f.deaths)break;if(f.platformId===goal)return;
  const state=[f.platformId??'air',Math.round(f.x),Math.round(f.y)].join(':');if(i%16===0&&state!==last){trail.push(state);last=state;}}
 assert.fail('no clean landing on '+goal+' deaths='+f.deaths+' trail='+trail.join(' '));
}
for(const rate of [STEP_MS,25])for(const char of ['peach','default','coffee'] as const)for(const [stage,from,x,to,tx] of cases){
 test(stage+' '+char+' '+from+' to '+to+' at '+rate,()=>{const e=arena(stage,char,rate);place(e,0,from,x);place(e,1,to,tx);e.fighters[1].invulnerableMs=10000;reaches(e,to);});
}
for(const step of [STEP_MS,25])test('recover to exposed main island lip instead of unreachable overhead rock at '+step,()=>{
 const e=arena('space','default',step);place(e,1,'fixed1',-200);e.fighters[1].invulnerableMs=10000;
 Object.assign(e.fighters[0],{x:-300,y:166,vy:2,jumpCount:1,upSpecialReady:true,grounded:false,platformId:null});
 reaches(e,'fixed1',3000);
});

for(const level of [1,7,13,20])for(const rate of [STEP_MS,25])for(const pair of [
 ['fixed6',428,'fixed8',683],['fixed3',-32,'fixed5',183],['fixed6',428,'gap',642],['fixed7',605,'gap',642],
] as const)test('Mogadishu CPU duel connects from '+pair[0]+' to '+pair[2]+' at level '+level+' step '+rate,()=>{
 const e=arena('mogadishu','default',rate);e.config.ai=[true,true];e.config.aiLevels=[level,level];
 place(e,0,pair[0],pair[1]);if(pair[2]==='gap')Object.assign(e.fighters[1],{x:pair[3],y:145,grounded:false,platformId:null,vy:1,jumpCount:1});else place(e,1,pair[2],pair[3]);
 const trail:string[]=[];
 for(let i=0;i<Math.ceil(10000/rate);i++){e.step();if(e.fighters.some(f=>f.damage>0))return;
  if(i%30===0)trail.push(e.fighters.map(f=>[f.platformId??'air',Math.round(f.x),Math.round(f.y)].join(':')).join('/'));}
 assert.fail('no exchanges: '+trail.join(' '));
});

// A first hit does not prove the fight will resume after knockback into the roof gap.
for(const level of [1,7,13,20])for(const seed of [1,2,3,4,5,6,7,8])test('city rematch after knockback: '+seed+' difficulty '+level,()=>{
 const e=new ArenaEngine({mode:'versus',stage:'mogadishu',seed,characters:['default','strawberry'],forms:['classic','thorn_queen'],ai:[true,true],aiLevels:[level,level],stocks:9,itemFrequency:0});
 const [a,b]=e.fighters;let start=0,mark='',min=[0,0],max=[0,0];
 for(let i=0;i<5400;i++){e.step();if(e.phase==='finished')break;
  const key=[a.damage,b.damage,a.stocks,b.stocks].join('/');
  if(key!==mark||Math.abs(a.x-b.x)<80||a.spawnMs||b.spawnMs||a.x< -300||b.x< -300||a.x>1350||b.x>1350||[a,b].some((f,j)=>Math.max(max[j],f.x)-Math.min(min[j],f.x)>55)){
   mark=key;start=e.timeMs;min=[a.x,b.x];max=[a.x,b.x];continue;}
  for(const [j,f] of e.fighters.entries()){min[j]=Math.min(min[j],f.x);max[j]=Math.max(max[j],f.x);}
  if(e.timeMs-start>6500)assert.fail('standoff at '+Math.round(e.timeMs)+'ms '+e.fighters.map(f=>[Math.round(f.x),Math.round(f.y),f.platformId,f.action,f.jumpCount].join(':')).join('/'));
 }
});
