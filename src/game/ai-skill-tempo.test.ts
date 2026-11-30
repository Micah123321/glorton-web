import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {getForm,type FormId} from './forms';
import {idleInput,type CharacterId} from './model';
import type {FormRuntime} from './skill-runtime';

const cases:[CharacterId,FormId][]=[
 ['strawberry','thorn_queen'],['peach','demolition'],['trash','scrap_fortress'],
 ['coffee','double_espresso'],['default','magnetic_core'],['aubergine','sword_master'],
 ['aubergine','shadow_ronin'],['peach','rocket_rider'],['default','storm_core'],
 ['strawberry','aurora'],['coffee','cold_brew'],['trash','recycler'],
];
function match(character:CharacterId,form:FormId,dx:number){
 const e=new ArenaEngine({mode:'versus',characters:[character,'peach'],forms:[form,'classic'],ai:[false,false],aiLevels:[5,1],stocks:5,seed:71,itemFrequency:0,rule:'time',timeLimitMs:0},25);
 e.phase='playing';e.platforms=[{id:'floor',x:100,y:250,width:1000,height:30,dx:0,dy:0,oneWay:false}];
 (e as unknown as {updatePlatforms():void}).updatePlatforms=()=>{};
 e.fighters.forEach((f,i)=>Object.assign(f,{x:400+i*dx,y:250,vx:0,vy:0,state:'idle',grounded:true,platformId:'floor',spawnMs:0,invulnerableMs:0}));
 return e;
}
function ready(e:ArenaEngine){
 const f=e.fighters[0];assert.ok(f.superSpecialCooldownMs!>0);
 const steps=Math.ceil(f.superSpecialCooldownMs!/e.stepMs)+1;
 for(let i=0;i<steps&&f.superSpecialCooldownMs!>0;i++)e.step();
 assert.equal(f.superSpecialCooldownMs,0);
}
for(const [character,form] of cases)test(form+' spends its real Q and R despite ordinary attack pacing',()=>{
 const e=match(character,form,form==='rocket_rider'?65:150),f=e.fighters[0];
 const definition=getForm(character,form),range=e.fighters[1].x-f.x;
 f.aiCooldownMs=800;e.config.ai![0]=true;e.step();
 assert.equal(f.action,'downSpecial');assert.equal(f.downSpecialCooldownMs,form==='thorn_queen'?0:definition.downCooldownMs);
 assert.ok(e.formCasts.some(c=>c.owner===f.id&&c.source==='downSpecial'));
 const duel=match(character,form,range),a=duel.fighters[0];ready(duel);
 a.aiCooldownMs=800;duel.config.ai![0]=true;duel.step();
 const setup=['aurora','cold_brew','recycler'].includes(form);
 assert.equal(a.action,setup?'downSpecial':'superSpecial');
 for(let n=0;n<80&&!a.formState?.ultimate;n++)duel.step();
 assert.ok(a.formState?.ultimate,'the first device must not starve R');
 assert.equal(a.superSpecialCooldownMs,definition.ultimateCooldownMs);
 assert.ok(duel.formCasts.some(c=>c.owner===a.id&&c.source==='ultimate'));
});
test('a veto on a new R leaves Q available to the real input handler',()=>{
 const e=match('default','magnetic_core',110),[f,target]=e.fighters;ready(e);
 const rt=(e as unknown as {formRuntime:FormRuntime}).formRuntime;
 const input=rt.ai(f,target,5,false,false);assert.ok(input?.downModifier);
 e.step([input,idleInput()]);assert.equal(f.action,'downSpecial');assert.equal(f.superSpecialCooldownMs,0);
 assert.equal(f.formState?.down?.skillId,'magnetic_core');
});
test('unsupported coffee dashes leave the frame available for other decisions',()=>{
 const e=match('coffee','double_espresso',80),[f,target]=e.fighters;ready(e);
 e.platforms[0].width=385;
 const rt=(e as unknown as {formRuntime:FormRuntime}).formRuntime;
 assert.equal(rt.ai(f,target,20),null);assert.equal(e.formCasts.length,0);
});
test('a spent Q and charging R leave a real basic attack available',()=>{
 const e=match('default','magnetic_core',50),[f,target]=e.fighters;
 const rt=(e as unknown as {formRuntime:FormRuntime}).formRuntime;
 e.config.ai![0]=true;e.step();assert.equal(f.action,'downSpecial');
 e.config.ai![0]=false;
 for(let i=0;i<45;i++)e.step();
 assert.equal(f.action,'none');assert.ok(f.downSpecialCooldownMs>0&&f.superSpecialCooldownMs!>0);
 assert.equal(rt.ai(f,target,5),null);
 e.step([{...idleInput(),punch:true,punchPressed:true},idleInput()]);assert.equal(f.action,'punch');
});
