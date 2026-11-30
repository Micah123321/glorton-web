import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {CPU_DIFFICULTIES,cpuDifficulty,cpuDecisionMs} from './difficulty';
import {STEP_MS} from './model';

function duel(level:number,rate:number,form:'classic'|'magnetic_core'='classic'){
  const e=new ArenaEngine({mode:'versus',characters:['default','peach'],forms:[form,'classic'],ai:[true,false],aiLevels:[level,1],stocks:5,seed:17,itemFrequency:0},rate);
  e.phase='playing';const floor=e.platforms.find(p=>p.id==='upper')!;
  e.fighters.forEach((f,i)=>Object.assign(f,{x:520+i*40,y:floor.y,vx:0,vy:0,facing:i?-1:1,grounded:true,platformId:floor.id,state:'idle',action:'none',spawnMs:0,invulnerableMs:0,aiCooldownMs:0}));return e;
}

test('four presets cover every old numeric strength and the five-KO stage boundaries',()=>{
  assert.deepEqual(CPU_DIFFICULTIES.map(t=>t.label),['简单','普通','困难','噩梦']);
  for(let strength=1;strength<=20;strength++)assert.equal(cpuDifficulty(strength),CPU_DIFFICULTIES[Math.floor((strength-1)/5)]);
  assert.deepEqual(CPU_DIFFICULTIES.map(t=>cpuDifficulty(t.level)),CPU_DIFFICULTIES);
});

for(const rate of [STEP_MS,25]){
  test('incoming projectile separates easy pursuit from normal defense at '+rate,()=>{
    for(const tier of CPU_DIFFICULTIES){const e=duel(tier.level,rate),[cpu,enemy]=e.fighters;
      enemy.x=cpu.x+220;e.projectiles.push({id:999,kind:'bullet',owner:1,x:cpu.x+90,y:cpu.y-20,vx:-8,vy:0,ageMs:0,lifeMs:2000});
      e.step();assert.equal(cpu.state==='shield',tier!==CPU_DIFFICULTIES[0],tier.label);
    }
  });
  test('hard reads a visible windup while nightmare also punishes a spent melee swing at '+rate,()=>{
    for(const frame of [1,6])for(const tier of CPU_DIFFICULTIES.slice(1)){
      const e=duel(tier.level,rate,'magnetic_core'),[cpu,enemy]=e.fighters;
      Object.assign(enemy,{action:'punch',state:'attack',actionFrame:frame,actionMs:(frame-1)*1000/30});
      e.step();const actual=cpu.state==='shield'?'shield':cpu.action;
      assert.equal(actual,frame===1&&tier.minLevel>=11?'shield':frame===6&&tier.minLevel===16?'punch':'downSpecial',tier.label+' frame '+frame);
    }
  });
}

test('all surviving endurance CPUs progress with KOs; late decisions keep improving at capped wire strength',()=>{
  const e=new ArenaEngine({mode:'endurance',characters:['peach','default','trash'],stocks:5,seed:33,itemFrequency:0});e.phase='playing';
  let previous=Infinity;
  for(let kos=0;kos<=35;kos++){
    assert.equal(e.enduranceKills,kos);const strength=Math.min(20,1+kos);
    assert.deepEqual(e.config.aiLevels!.slice(1),[strength,strength]);
    assert.equal(cpuDifficulty(strength),CPU_DIFFICULTIES[Math.min(3,Math.floor(kos/5))]);
    const interval=cpuDecisionMs(strength,0.5,e.enduranceLevel);assert.ok(interval<previous&&interval>35);previous=interval;
    const f=e.fighters[1];Object.assign(f,{x:e.bounds.right+500,hitstopMs:1000,voidMs:0,lastAttacker:0});e.step();
  }
  const copy=new ArenaEngine(e.config);copy.importState(JSON.parse(JSON.stringify(e.exportState())));e.step();copy.step();assert.equal(copy.stateHash(),e.stateHash());
});
