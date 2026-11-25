import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {SUPER_SPECIALS} from './combat-rules';
import {STEP_MS,type CharacterId} from './model';
const characters=Object.keys(SUPER_SPECIALS) as CharacterId[];
function arena(character:CharacterId,rate:number,mode:'versus'|'endurance'|'tutorial'='versus'){
 const e=new ArenaEngine({mode,characters:[character,'peach'],stocks:3,seed:73,itemFrequency:0,ai:[false,false]},rate);e.phase='playing';
 e.fighters.forEach(f=>Object.assign(f,{spawnMs:0,invulnerableMs:0,grounded:true,platformId:'upper',state:'idle',x:550+f.id*80,y:152.65}));return e;
}
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-5,a+' != '+b);
for(const rate of [25,STEP_MS])for(const character of characters)test(character+' cooldown continues across deaths and spawn protection at '+rate,()=>{
 const e=arena(character,rate),f=e.fighters[0];f.downSpecialCooldownMs=3000;f.superSpecialCooldownMs=5000;f.y=e.bounds.bottom+50;e.step();
 assert.equal(f.deaths,1);assert.equal(f.state,'spawn');near(f.downSpecialCooldownMs,3000-rate);near(f.superSpecialCooldownMs!,5000-rate);
 e.paused=true;e.step();near(f.downSpecialCooldownMs,3000-rate);e.paused=false;
 for(let i=0;i<4;i++)e.step();near(f.downSpecialCooldownMs,3000-5*rate);near(f.superSpecialCooldownMs!,5000-5*rate);
 f.y=e.bounds.bottom+50;e.step();assert.equal(f.deaths,2);near(f.downSpecialCooldownMs,3000-6*rate);near(f.superSpecialCooldownMs!,5000-6*rate);
 const restored=new ArenaEngine(e.config,rate);restored.importState(JSON.parse(JSON.stringify(e.exportState())));e.step();restored.step();assert.equal(restored.stateHash(),e.stateHash());assert.deepEqual(JSON.parse(JSON.stringify(restored.exportState())),JSON.parse(JSON.stringify(e.exportState())));
});
test('ready skills stay ready and remaining cooldown can finish during spawn',()=>{const e=arena('coffee',STEP_MS),f=e.fighters[0];f.downSpecialCooldownMs=0;f.superSpecialCooldownMs=100;f.y=e.bounds.bottom+50;e.step();assert.equal(f.downSpecialCooldownMs,0);for(let i=0;i<6;i++)e.step();assert.equal(f.superSpecialCooldownMs,0);assert.equal(f.state,'spawn');});
test('endurance replacement preserves remaining slot cooldown instead of restarting it',()=>{const e=arena('strawberry',STEP_MS,'endurance'),f=e.fighters[1];f.stocks=1;f.downSpecialCooldownMs=3000;f.superSpecialCooldownMs=5000;f.y=e.bounds.bottom+50;e.step();assert.equal(f.stocks,1);near(f.downSpecialCooldownMs,3000-STEP_MS);near(f.superSpecialCooldownMs!,5000-STEP_MS);});
test('tutorial death preserves timers while explicit practice reset refreshes them',()=>{const e=arena('coffee',STEP_MS,'tutorial'),f=e.fighters[0];f.downSpecialCooldownMs=3000;f.superSpecialCooldownMs=5000;f.y=e.bounds.bottom+50;e.step();near(f.downSpecialCooldownMs,3000-STEP_MS);near(f.superSpecialCooldownMs!,5000-STEP_MS);e.resetTutorial();assert.equal(f.downSpecialCooldownMs,0);assert.equal(f.superSpecialCooldownMs,0);});
test('time-match deaths also preserve remaining cooldown',()=>{const e=arena('default',STEP_MS);e.config.rule='time';e.config.timeLimitMs=0;const f=e.fighters[0];f.downSpecialCooldownMs=3000;f.superSpecialCooldownMs=5000;f.y=e.bounds.bottom+50;e.step();assert.equal(f.stocks,3);near(f.downSpecialCooldownMs,3000-STEP_MS);near(f.superSpecialCooldownMs!,5000-STEP_MS);});
