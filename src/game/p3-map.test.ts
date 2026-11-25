import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {getStage} from './stage';
import {idleInput,STEP_MS,type CharacterId} from './model';

for(const stepMs of [25,STEP_MS])for(const character of ['default','trash'] as CharacterId[])test('Space high island is reachable with recovery: '+character+' at '+stepMs,()=>{
 const e=new ArenaEngine({mode:'versus',characters:[character,'coffee'],stage:'space',stocks:9,seed:41,ai:[false,false],itemFrequency:0},stepMs);
 e.phase='playing';const f=e.fighters[0],from=e.platforms.find(p=>p.id==='moving1')!,to=e.platforms.find(p=>p.id==='fixed3')!;
 Object.assign(f,{x:-430,y:from.y,grounded:true,platformId:from.id,spawnMs:0,invulnerableMs:0,state:'idle'});
 let jumped=false,doubled=false,cast=false,landed=false,minY=f.y;
 for(let frame=0;frame<600;frame++){
  const input=idleInput();
  if(!jumped){input.jump=input.jumpPressed=true;jumped=true;}
  else if(!doubled&&!f.grounded&&f.vy>=-1){input.jump=input.jumpPressed=true;doubled=true;}
  else if(doubled&&!cast&&f.vy>=-1){input.special=input.specialPressed=input.upModifier=true;cast=true;}
  if(f.y<to.y-5&&f.x<to.x+45)input.right=true;
  e.step([input,idleInput()]);minY=Math.min(minY,f.y);
  if(f.grounded&&f.platformId===to.id){landed=true;break;}
 }
 assert.ok(landed,JSON.stringify({character,stepMs,minY,x:f.x,y:f.y,platform:f.platformId}));assert.equal(f.deaths,0);
});
test('Mogadishu opening seats are central, distinct and supported',()=>{
 const e=new ArenaEngine({mode:'versus',characters:['default','trash','coffee','peach'],stage:'mogadishu',stocks:3,seed:1,itemFrequency:0});
 const {spawns}=getStage('mogadishu');assert.ok(Math.max(...spawns.map(p=>p.x))-Math.min(...spawns.map(p=>p.x))>=600);
 for(const s of spawns){assert.ok(s.x>150&&s.x<1000);assert.ok(e.platforms.some(p=>s.x>p.x+14&&s.x<p.x+p.width-14&&p.y>=s.y&&p.y-s.y<2));}
 for(let i=0;i<300;i++)e.step();assert.ok(e.fighters.every(f=>f.deaths===0));
});
