import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {SUPER_SPECIALS,SUPER_KNOCKBACK_SCALE,DOWN_SPECIALS} from './combat-rules';
import {CHARACTER,STEP_MS,idleInput,type CharacterId} from './model';
const roster=Object.keys(SUPER_SPECIALS) as CharacterId[];
const old:Record<CharacterId,number>={strawberry:30,peach:35,default:30,trash:30,coffee:35,aubergine:36};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
test('all six super damage values and launch scale gain 15 percent over current balance',()=>{for(const id of roster)close(SUPER_SPECIALS[id].damage,old[id]*1.15);close(SUPER_SPECIALS.aubergine.followupDamage!,14*1.15);close(SUPER_KNOCKBACK_SCALE,1.15*1.15);assert.equal(DOWN_SPECIALS.aubergine.damage,28);});
for(const rate of [25,STEP_MS])for(const attacker of roster)for(const victim of roster)test(attacker+' buff hits and fresh '+victim+' survives center at '+rate,()=>{
 const e=new ArenaEngine({mode:'versus',stage:'rooftop',characters:[attacker,victim],stocks:3,itemFrequency:0,ai:[false,false],seed:11},rate);e.phase='playing';
 e.fighters.forEach((f,i)=>Object.assign(f,{x:440+i*180,y:attacker==='coffee'?152.65:254.05,platformId:attacker==='coffee'?'upper':'roof',grounded:true,vx:0,vy:0,spawnMs:0,invulnerableMs:0,state:'idle',combo:2}));
 e.step([{...idleInput(),special:true,downModifier:true,superDirection:1},idleInput()]);let first=false,peak=0;
 for(let n=0;n<Math.ceil(6000/rate);n++){
  const f=e.fighters[1];
  if(!first&&f.damage>0){first=true;const rule=SUPER_SPECIALS[attacker];assert.equal(f.damage,Math.floor(rule.damage));
   const base=Math.max(0,rule.power+rule.power*CHARACTER[attacker].weight-rule.power*CHARACTER[victim].weight+f.damage/100*Math.log(rule.power)*rule.power+f.combo/4);
   close(Math.hypot(f.vx,f.vy),base*SUPER_KNOCKBACK_SCALE);
  }
  peak=Math.max(peak,f.damage);e.step();
 }
 assert.ok(first,'real cast must hit');assert.equal(e.fighters[1].deaths,0,'fresh central target survives; peak damage='+peak);assert.equal(e.fighters[1].stocks,3);
});
