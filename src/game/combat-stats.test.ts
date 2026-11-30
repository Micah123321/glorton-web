import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {attachCombatStats,readCombatStats,type CombatObserver} from './combat-stats';
import {idleInput,STEP_MS,type ControlInput,type MatchConfig,type Projectile} from './model';
import {hitMeta} from './skill-definitions';

// In-memory match fixtures only; the parent owns the isolated test process.
function arena(patch:Partial<MatchConfig>={},rate=25,attach=true):ArenaEngine {
  const e=new ArenaEngine({mode:'versus',characters:['peach','peach','peach','peach'],
    stocks:3,seed:87,stage:'rooftop',ai:[false,false,false,false],itemFrequency:0,
    rule:'time',timeLimitMs:0,...patch},rate);
  e.phase='playing';
  e.fighters.forEach(f=>stand(e,f.id));
  if(attach)attachCombatStats(e);
  return e;
}
function stand(e:ArenaEngine,seat:number,x?:number):void {
  const floor=e.platforms.find(p=>p.id==='roof')!;
  Object.assign(e.fighters[seat],{x:x??floor.x+floor.width*(seat+1)/(e.fighters.length+1),
    y:floor.y,vx:0,vy:0,grounded:true,platformId:floor.id,state:'idle',action:'none',
    actionMs:0,actionFrame:0,actionHit:[],fired:false,targetId:null,stunMs:0,hitstopMs:0,
    spawnMs:0,invulnerableMs:0,voidMs:0,starMs:0,electricMs:0,facing:1});
}
function shot(e:ArenaEngine,attacker:number,victim:number,damage=8,patch:Partial<Projectile>={}):void {
  const f=e.fighters[victim];
  e.projectiles.push({id:900000+Math.round(e.timeMs)*10+e.projectiles.length,kind:'bullet',
    owner:attacker,x:f.x,y:f.y-20,vx:0,vy:0,gravity:0,ageMs:0,lifeMs:1000,
    damage,power:2,meta:hitMeta('special'),...patch});
}
function blast(e:ArenaEngine,owner:number,victim:number,environmental=false):void {
  const f=e.fighters[victim];
  e.explosions.push({id:800000+Math.round(e.timeMs),owner,x:f.x,y:f.y,size:1,ageMs:0,
    activeMs:100,lifeMs:200,hitIds:[],damage:8,power:2,blockable:true,environmental});
}
function markOut(e:ArenaEngine,...seats:number[]):void {
  for(const seat of seats)Object.assign(e.fighters[seat],{x:e.bounds.right+1000,y:100,
    vx:0,vy:0,grounded:false,platformId:null,state:'air',action:'none',hitstopMs:0,
    stunMs:0,spawnMs:0,invulnerableMs:0,voidMs:0});
}
function knockOut(e:ArenaEngine,...seats:number[]):void {markOut(e,...seats);e.step();}
function input(e:ArenaEngine,seat:number,patch:Partial<ControlInput>):void {
  const inputs=e.fighters.map(()=>idleInput());inputs[seat]={...idleInput(),...patch};e.step(inputs);
}
function until(e:ArenaEngine,predicate:()=>boolean,label:string,maxMs=2000):void {
  for(let frame=0;!predicate();frame++){
    assert.ok(frame<Math.ceil(maxMs/e.stepMs),label);e.step();
  }
}
function recorder(e:ArenaEngine){
  const damage:number[][]=[],deaths:[number,number|null,number][]=[];
  const previous=e.combatObserver;
  e.combatObserver={
    onDamage(...args){damage.push(args);previous?.onDamage(...args);},
    onDeath(...args){deaths.push(args);previous?.onDeath(...args);},
  };
  return {damage,deaths};
}

test('unattached reads preserve fighter K/D; attachment is idempotent and reads are deep copies',()=>{
  const e=arena({},25,false),unrelated=arena();
  e.fighters[0].kills=2;e.fighters[1].deaths=3;
  const initial=readCombatStats(e);
  assert.deepEqual(initial[0],{kills:2,deaths:0,damage:0,assists:0});
  assert.equal(initial[1].deaths,3);assert.equal(e.combatObserver,undefined);
  const calls=recorder(e);attachCombatStats(e);const observer=e.combatObserver;
  shot(e,0,3);e.step();attachCombatStats(e);
  assert.strictEqual(e.combatObserver,observer);assert.equal(calls.damage.length,1);
  assert.equal(readCombatStats(e)[0].damage,8);
  const first=readCombatStats(e),second=readCombatStats(e);
  assert.notStrictEqual(first,second);assert.notStrictEqual(first[0],second[0]);
  first[0].damage=999;first[0].kills=999;first[0].assists=999;first.length=0;
  assert.deepEqual(readCombatStats(e),second);
  assert.deepEqual(readCombatStats(unrelated)[0],{kills:0,deaths:0,damage:0,assists:0});
});

for(const rate of [25,STEP_MS]){
  test('real projectile contacts report idle combo reset, saturation and positive increments only / '+rate,()=>{
    const e=arena({},rate),f=e.fighters[3],calls=recorder(e);f.damage=990;f.combo=3;
    shot(e,0,3,5);shot(e,0,3,5);shot(e,1,3,5);e.step();
    assert.equal(f.damage,999);assert.equal(readCombatStats(e)[0].damage,9);
    assert.equal(readCombatStats(e)[1].damage,0);
    assert.deepEqual(calls.damage,[[0,3,5,e.timeMs],[0,3,4,e.timeMs]]);
    assert.ok(e.events.some(v=>v.kind==='hit'));
    knockOut(e,3);assert.equal(readCombatStats(e)[1].assists,0);
  });

  for(const backwards of [false,true])test('real '+(backwards?'back throw':'melee hit')+' enters the common damage observer / '+rate,()=>{
    const e=arena({characters:['peach','peach']},rate),f=e.fighters[0],victim=e.fighters[1];
    stand(e,0,500);stand(e,1,backwards?485:520);
    input(e,0,{punch:true,punchPressed:true});
    if(backwards){
      until(e,()=>victim.state==='grabbed','punch must acquire a real grab');
      assert.equal(f.action,'backThrow');
    }
    until(e,()=>victim.damage>0,'attack must really deal damage');
    assert.equal(victim.damage,backwards?15:5);
    assert.equal(readCombatStats(e)[0].damage,victim.damage);
    knockOut(e,1);assert.equal(readCombatStats(e)[0].kills,1);
    assert.equal(readCombatStats(e)[1].deaths,1);
  });

  for(const protection of ['shield','invulnerable','spawn','star','void','dodge'] as const)
  test('blocked '+protection+' damage grants neither damage nor an assist / '+rate,()=>{
    const e=arena({},rate),victim=e.fighters[3];
    if(protection==='invulnerable')victim.invulnerableMs=500;
    if(protection==='spawn'){victim.state='spawn';victim.spawnMs=500;}
    if(protection==='star')victim.starMs=500;
    if(protection==='void')victim.voidMs=500;
    if(protection==='dodge'){victim.state='dodge';victim.action='dodge';victim.actionMs=0;}
    blast(e,0,3);input(e,3,protection==='shield'?{shield:true}:{});
    assert.equal(victim.damage,0);assert.equal(readCombatStats(e)[0].damage,0);
    e.explosions=[];stand(e,3);shot(e,1,3);e.step();knockOut(e,3);
    assert.equal(readCombatStats(e)[0].assists,0);assert.equal(readCombatStats(e)[1].kills,1);
  });

  test('real ultimate armor takes and reports damage without interrupting the cast / '+rate,()=>{
    const e=arena({characters:['peach','peach']},rate),victim=e.fighters[1];
    victim.superSpecialCooldownMs=0;shot(e,0,1);
    input(e,1,{special:true,specialPressed:true,superPressed:true,superDirection:1});
    assert.equal(victim.action,'superSpecial');assert.equal(victim.state,'attack');
    assert.equal(victim.damage,8);assert.equal(victim.stunMs,0);assert.equal(victim.hitstopMs,0);
    assert.equal(readCombatStats(e)[0].damage,8);
  });

  test('FFA simultaneous hits award each helper once; simultaneous deaths retain killer attribution / '+rate,()=>{
    const e=arena({},rate);
    shot(e,2,0);shot(e,2,1);shot(e,2,0);shot(e,0,1);shot(e,1,0);e.step();
    const calls=recorder(e);knockOut(e,0,1);
    const rows=readCombatStats(e);
    assert.equal(rows[0].kills,1);assert.equal(rows[1].kills,1);
    assert.equal(rows[0].deaths,1);assert.equal(rows[1].deaths,1);
    assert.equal(rows[2].assists,2);assert.equal(rows[0].assists,0);assert.equal(rows[1].assists,0);
    assert.deepEqual(calls.deaths,[[0,1,e.timeMs],[1,0,e.timeMs]]);
    e.step();assert.equal(readCombatStats(e)[2].assists,2);
  });
}

test('multiple FFA contributors and a real KO in the same frame award each helper once',()=>{
  const e=arena(),calls=recorder(e);markOut(e,3);
  shot(e,0,3);shot(e,1,3);shot(e,0,3);shot(e,2,3);e.step();
  assert.equal(calls.damage.length,4);assert.deepEqual(calls.deaths,[[3,2,e.timeMs]]);
  assert.deepEqual(readCombatStats(e).map(v=>v.assists),[1,1,0,0]);
  assert.equal(readCombatStats(e)[2].kills,1);assert.equal(readCombatStats(e)[3].deaths,1);
});

test('endurance hostility matches engine sides even when multiple enemies assist against the player',()=>{
  const e=arena({mode:'endurance'});e.config.ai=e.fighters.map(()=>false);
  shot(e,1,2);shot(e,1,0);shot(e,2,0);e.step();
  assert.equal(e.fighters[2].damage,0);e.projectiles=[];knockOut(e,0);
  assert.equal(readCombatStats(e)[1].damage,8);assert.equal(readCombatStats(e)[1].assists,1);
  assert.equal(readCombatStats(e)[2].kills,1);
});

test('device HP damage is excluded, while a real armed and confirmed mine records fighter damage',()=>{
  const e=arena({characters:['peach','peach'],forms:['demolition','classic']});
  input(e,0,{special:true,specialPressed:true,downModifier:true});
  until(e,()=>e.formEntities.some(v=>v.kind==='mine'&&v.phase==='ready'),'mine must arm');
  const mine=e.formEntities.find(v=>v.kind==='mine')!,hp=mine.hp;
  shot(e,1,0,8,{x:mine.x,y:mine.y});e.step();
  assert.ok(mine.hp<hp);assert.equal(readCombatStats(e)[1].damage,0);
  stand(e,1,mine.x);
  input(e,0,{special:true,specialPressed:true,downModifier:true});
  until(e,()=>e.fighters[1].damage>0,'confirmed mine must damage a fighter');
  assert.equal(readCombatStats(e)[0].damage,e.fighters[1].damage);
  assert.ok(readCombatStats(e)[0].damage>0);
});

test('teams filter friendly fire, forced friendly hits and helpers on the victim side',()=>{
  const e=arena({teams:[0,0,1,1]});
  blast(e,0,1);e.explosions[0].blockable=false;e.step();
  assert.equal(e.fighters[1].damage,0);e.explosions=[];
  shot(e,0,1);shot(e,3,2);e.step();
  assert.equal(e.fighters[1].damage,0);assert.equal(e.fighters[2].damage,0);
  e.projectiles=[];shot(e,0,2);shot(e,1,2);e.step();knockOut(e,2);
  const rows=readCombatStats(e);
  assert.equal(rows[0].assists,1);assert.equal(rows[1].kills,1);
  assert.equal(rows[1].assists,0);assert.equal(rows[3].assists,0);assert.equal(rows[3].damage,0);
});

test('helper must remain hostile at death, using the same fighter/config team fallback',()=>{
  const e=arena({teams:[0,0,1,1]});
  e.fighters[0].team=undefined;shot(e,0,3);shot(e,1,3);e.step();
  assert.equal(readCombatStats(e)[0].damage,8);
  e.config.teams![0]=1;knockOut(e,3);
  assert.equal(readCombatStats(e)[0].assists,0);assert.equal(readCombatStats(e)[1].kills,1);
});

test('self damage and environmental damage change combat but never collected damage or assists',()=>{
  const e=arena(),calls=recorder(e);
  blast(e,0,0);blast(e,0,3,true);e.step();
  assert.equal(e.fighters[0].damage,8);assert.equal(e.fighters[3].damage,8);
  assert.equal(calls.damage.length,0);assert.ok(readCombatStats(e).every(v=>v.damage===0));
  e.explosions=[];shot(e,1,3);e.step();knockOut(e,3);
  assert.equal(readCombatStats(e)[0].assists,0);
});

for(const lastAttacker of [null,-1,3,2])test('death without a valid enemy killer grants no assists: '+lastAttacker,()=>{
  const e=arena({teams:[0,0,1,1]}),calls=recorder(e);
  shot(e,0,3);e.step();e.fighters[3].lastAttacker=lastAttacker;knockOut(e,3);
  assert.deepEqual(calls.deaths,[[3,null,e.timeMs]]);
  assert.equal(readCombatStats(e)[3].deaths,1);
  assert.ok(readCombatStats(e).every(v=>v.assists===0&&v.kills===0));
});

for(const ageMs of [9975,10000,10025])test('assist uses event time and includes exactly the 10-second boundary: '+ageMs,()=>{
  const e=arena();shot(e,0,3);e.step();const hitAt=e.timeMs,deathAt=hitAt+ageMs;
  e.timeMs=deathAt-2*e.stepMs;stand(e,3);shot(e,1,3);e.step();knockOut(e,3);
  assert.equal(e.timeMs,deathAt);assert.equal(readCombatStats(e)[0].assists,ageMs<=10000?1:0);
});

test('a later positive hit refreshes the helper window and repeated hits still award one assist',()=>{
  const e=arena();shot(e,0,3);e.step();
  e.timeMs=9975;stand(e,3);shot(e,0,3);shot(e,0,3);e.step();
  e.timeMs=19950;stand(e,3);shot(e,1,3);e.step();knockOut(e,3);
  assert.equal(e.timeMs,20000);assert.equal(readCombatStats(e)[0].assists,1);
});

test('zero-damage knockback cannot create or refresh an assist contribution',()=>{
  for(const earlierHit of [false,true]){
    const e=arena();
    if(earlierHit){shot(e,0,3);e.step();}
    e.timeMs=10025;stand(e,3);shot(e,0,3,0);e.step();
    assert.ok(e.fighters[3].stunMs>0);
    stand(e,3);shot(e,1,3);e.step();knockOut(e,3);
    assert.equal(readCombatStats(e)[0].damage,earlierHit?8:0);
    assert.equal(readCombatStats(e)[0].assists,0);
  }
});

for(const firstKiller of [null,1])test('every death clears old-life contributors, including uncredited deaths: '+firstKiller,()=>{
  const e=arena();shot(e,0,3);e.step();
  if(firstKiller!==null){shot(e,firstKiller,3);e.step();}else e.fighters[3].lastAttacker=null;
  knockOut(e,3);const previous=readCombatStats(e)[0].assists;
  assert.equal(previous,firstKiller===null?0:1);
  stand(e,3);shot(e,1,3);e.step();knockOut(e,3);
  assert.equal(readCombatStats(e)[0].assists,previous);assert.equal(readCombatStats(e)[3].deaths,2);
});

test('observer and collected data leave every snapshot, hash, event and final outcome unchanged',()=>{
  const patch:Partial<MatchConfig>={stocks:1,rule:'stock'};
  const baseline=arena(patch,STEP_MS,false),observed=arena(patch,STEP_MS);
  assert.deepEqual(observed.exportState(),baseline.exportState());
  for(let frame=0;frame<40;frame++){
    for(const e of [baseline,observed]){
      if(frame===0)shot(e,0,3);if(frame===1)markOut(e,3);
      if(frame===9)shot(e,0,2);if(frame===10)markOut(e,2);
      if(frame===19)shot(e,0,1);if(frame===20)markOut(e,1);
      e.step();
    }
    assert.equal(observed.stateHash(),baseline.stateHash(),'frame '+frame);
    assert.deepEqual(observed.exportState(),baseline.exportState(),'frame '+frame);
    assert.deepEqual(observed.events,baseline.events,'frame '+frame);
  }
  assert.equal(observed.phase,'finished');assert.equal(observed.winner,0);
  assert.equal(readCombatStats(observed)[0].kills,3);assert.ok(readCombatStats(observed)[0].damage>0);
  const restored=arena(patch,STEP_MS);restored.importState(JSON.parse(JSON.stringify(observed.exportState())));
  assert.equal(restored.stateHash(),observed.stateHash());
  assert.equal(readCombatStats(restored)[0].kills,3);assert.equal(readCombatStats(restored)[0].damage,0);
});

test('throwing observers cannot interrupt hits or stock resolution, including chained collectors',()=>{
  const baseline=arena({},25,false),observed=arena({},25,false);
  const throwing:CombatObserver={onDamage(){throw new Error('observer');},onDeath(){throw new Error('observer');}};
  observed.combatObserver=throwing;attachCombatStats(observed);
  for(const e of [baseline,observed]){shot(e,0,3);assert.doesNotThrow(()=>e.step());knockOut(e,3);}
  assert.deepEqual(observed.exportState(),baseline.exportState());assert.deepEqual(observed.events,baseline.events);
  assert.deepEqual(readCombatStats(observed)[0],{kills:1,deaths:0,damage:8,assists:0});
});
