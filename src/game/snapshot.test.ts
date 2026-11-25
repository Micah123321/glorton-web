import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaEngine, type EngineSnapshot } from './engine';
import { idleInput, type CharacterId, type ControlInput, type StageId } from './model';

// Synthetic match state only; the parent owns the isolated test process.
function arena(character: CharacterId = 'aubergine', stage: StageId = 'rooftop', ai = false): ArenaEngine {
  const engine = new ArenaEngine({mode:'versus', characters:[character, 'peach'], stocks:9, seed:71, stage, ai:[false,ai], itemFrequency:5, starItems:true, rule:'time', timeLimitMs:0});
  engine.phase = 'playing';
  const platform = engine.platforms.find(p => p.width > 150)!;
  engine.fighters.forEach((fighter, seat) => Object.assign(fighter, {
    x:platform.x + 35 + seat * 90, y:platform.y, grounded:true, platformId:platform.id,
    state:'idle', spawnMs:0, invulnerableMs:0, superSpecialCooldownMs:0,
  }));
  return engine;
}
const json = (engine: ArenaEngine): EngineSnapshot => JSON.parse(JSON.stringify(engine.exportState()));
const controls = (frame: number): ControlInput[] => [
  {...idleInput(), right:frame % 90 < 25, left:frame % 90 > 65, jump:frame % 61 === 0, special:frame % 47 === 0, down:frame % 47 === 0},
  {...idleInput(), left:frame % 70 < 20, punch:frame % 43 === 0, shield:frame % 31 < 3},
];

for (const stage of ['rooftop','mogadishu','b52','space'] as const) test('JSON snapshot resumes moving stage, AI, RNG and item state: ' + stage, () => {
  const original = arena('coffee', stage, true);
  for (let frame = 1; frame <= 123; frame++) original.step(controls(frame));
  const platform = original.platforms[0];
  original.items.push({id:9000, kind:'mine', x:platform.x+20, y:platform.y, vx:0, vy:0, owner:0, ageMs:0, armed:false, heldBy:null, state:'attached', activeMs:500, platformId:platform.id, offsetX:20, offsetY:0, hitIds:[]});
  const state = json(original), restored = arena();
  restored.importState(state);
  assert.equal(restored.stateHash(), original.stateHash());
  assert.deepEqual(json(restored), state);
  for (let frame = 124; frame <= 310; frame++) {
    original.step(controls(frame)); restored.step(controls(frame));
    assert.equal(restored.stateHash(), original.stateHash(), 'frame ' + frame);
  }
  const restoredHash = restored.stateHash();
  state.fighters[0].damage += 99;
  assert.equal(restored.stateHash(), restoredHash);
});

for (const character of ['strawberry','peach','trash','coffee','default','aubergine'] as const) test('live super attack survives JSON: ' + character, () => {
  const original = arena(character);
  original.fighters[1].x = original.fighters[0].x - 100;
  original.step([{...idleInput(),special:true,downModifier:true,superDirection:1},idleInput()]);
  assert.ok(original.superAttacks.length);
  const restored = arena(); restored.importState(json(original));
  for (let frame = 1; frame <= 100; frame++) {
    const input = [idleInput(),idleInput()];
    original.step(input); restored.step(input);
    assert.equal(restored.stateHash(), original.stateHash(), character + ' frame ' + frame);
  }
});

test('JSON restores shared volley identity across projectiles and super attacks and limits damage', () => {
  const original = arena();
  original.fighters.forEach((fighter, seat) => Object.assign(fighter, {x:seat ? 560:500, y:100, grounded:false, platformId:null}));
  const volley = {maxHits:2, targets:[]};
  for (let id=100; id<104; id++) original.projectiles.push({id,kind:'pencil',owner:0,x:540,y:80,vx:40,vy:0,ageMs:0,lifeMs:2000,damage:16,power:1,gravity:0,volley});
  original.superAttacks.push({id:200,kind:'sword',owner:0,character:'aubergine',x:200,y:80,vx:0,vy:0,facing:1,ageMs:0,lifeMs:1000,radius:5,range:1000,hitIds:[],volley});
  const state = json(original), restored = arena(); restored.importState(state);
  assert.equal(state.volleys.length,1);
  assert.strictEqual(restored.projectiles[0].volley,restored.projectiles[3].volley);
  assert.strictEqual(restored.projectiles[0].volley,restored.superAttacks[0].volley);
  assert.notStrictEqual(restored.projectiles[0].volley,volley);
  original.step(); restored.step();
  assert.equal(original.fighters[1].damage,32);
  assert.equal(restored.fighters[1].damage,32);
  assert.equal(restored.stateHash(),original.stateHash());
});

test('memory, map entries and paused buffered taps restore without retaining transient references', () => {
  const original = arena(), state = json(original);
  state.paused = true;
  state.memory[0].buffered = {punch:true,special:false,jump:false,upModifier:false,downModifier:false,superDirection:0,expiresMs:100};
  state.previousPositions = [[0,{x:100,y:120}]];
  state.muzzleOrigins = [[900,{x:123,y:456}]];
  const restored = arena();
  const internals = restored as unknown as {pendingGrabs:unknown[];previousPositions:Map<number,{x:number;y:number}>;muzzleOrigins:Map<number,{x:number;y:number}>};
  internals.pendingGrabs.push({attacker:restored.fighters[0],victim:restored.fighters[1]});
  restored.events.push({kind:'shoot'});
  restored.importState(state);
  assert.deepEqual(restored.exportState(),state);
  assert.equal(internals.pendingGrabs.length,0);
  assert.equal(restored.events.length,0);
  assert.deepEqual(internals.previousPositions.get(0),{x:100,y:120});
  assert.deepEqual(internals.muzzleOrigins.get(900),{x:123,y:456});
  restored.paused = false;
  restored.step();
  assert.equal(restored.fighters[0].action,'punch');
  assert.throws(() => new ArenaEngine(state.config,25).importState(state), /Incompatible/);
});

test('snapshot APIs reject calls from inside an active step', () => {
  const engine = arena(), state = json(engine);
  const internal = engine as unknown as {updatePlatforms:()=>void};
  internal.updatePlatforms = () => {
    assert.throws(() => engine.exportState(), /frame boundary/);
    assert.throws(() => engine.importState(state), /frame boundary/);
  };
  engine.step();
  assert.doesNotThrow(() => engine.exportState());
});

function richState(): EngineSnapshot {
 const engine=arena('coffee','b52',true),state=engine.exportState();
 Object.assign(state.config,{skins:['blue','red'],teams:[0,1]});
 state.fighters[0].actionHit=[1];state.fighters[0].hitAtMs=undefined;delete state.fighters[1].hitAtMs;
 state.memory[0].previous.jumpPressed=undefined;state.memory[1].navigation=undefined;
 state.memory[0].buffered={punch:true,special:false,jump:false,upModifier:false,downModifier:false,superDirection:0,expiresMs:100};
 state.memory[0].navigation={leg:{from:'main',to:'moving2',kind:'jump',takeoffX:400,landingX:500,direction:1,durationMs:500},startedMs:0,launched:false,departing:undefined,targetId:1,targetPlatformId:'moving2',takeoffOffset:10,landingOffset:20};
 state.volleys=[{maxHits:5,firstHitDamage:20,followupDamage:8,aggregateImpact:true,targets:[{player:1,hits:1,combo:2,advanced:false,firstHitConsumed:undefined,impactDamage:20}]}];
 state.projectiles=[{id:800,kind:'pencil',owner:0,x:100,y:0,vx:2,vy:0,ageMs:0,lifeMs:500,volleyId:0,rotation:undefined},{id:801,kind:'bullet',owner:1,x:100,y:0,vx:2,vy:0,ageMs:0,lifeMs:500}];
 state.superAttacks=[{id:802,kind:'sword',owner:0,character:'aubergine',x:100,y:0,vx:0,vy:0,facing:1,ageMs:0,lifeMs:500,radius:10,range:500,hitIds:[1],volleyId:0,charging:undefined}];
 state.specialFields=[{id:803,kind:'electric',owner:0,x:100,y:0,facing:1,ageMs:0,lifeMs:500,hitIds:[1],platformId:null,offsetX:0,offsetY:0,vx:0,vy:0}];
 state.explosions=[{id:804,owner:0,x:100,y:0,size:5,ageMs:0,activeMs:100,lifeMs:500,hitIds:[1],environmental:undefined}];
 state.effects=[{id:805,kind:'shot',x:100,y:0,ageMs:0,lifeMs:500,color:0,owner:undefined}];
 state.items=[{id:806,kind:'mine',x:100,y:0,vx:0,vy:0,owner:0,ageMs:0,armed:false,heldBy:null,hitIds:[1]},{id:807,kind:'star',x:100,y:0,vx:0,vy:0,owner:null,ageMs:0,armed:false,heldBy:null,hitIds:undefined}];
 state.winners=[0];state.previousPositions=[[0,{x:100,y:120}]];state.muzzleOrigins=[[800,{x:110,y:130}]];
 return state;
}
function changeLeaves(value:unknown):unknown {
 if(value&&typeof value==='object'){const object=value as Record<string,unknown>;for(const key of Object.keys(object))object[key]=changeLeaves(object[key]);return value;}
 return typeof value==='number'?value+1:typeof value==='boolean'?!value:typeof value==='string'?value+'!':null;
}
function freezeTree(value:unknown):void {
 if(value&&typeof value==='object'){for(const child of Object.values(value))freezeTree(child);Object.freeze(value);}
}
test('snapshot export and import isolate every mutable branch and preserve optional undefined keys',()=>{
 const state=richState(),engine=arena();engine.importState(state);const snapshot=engine.exportState(),baseline=structuredClone(snapshot);
 assert.equal(Object.hasOwn(snapshot.fighters[0],'hitAtMs'),true);assert.equal(Object.hasOwn(snapshot.fighters[1],'hitAtMs'),false);
 assert.equal(Object.hasOwn(snapshot.memory[0].previous,'jumpPressed'),true);assert.equal(Object.hasOwn(snapshot.memory[1],'navigation'),true);
 assert.equal(Object.hasOwn(snapshot.memory[0].navigation!,'departing'),true);assert.equal(Object.hasOwn(snapshot.items[1],'hitIds'),true);
 assert.equal(Object.hasOwn(snapshot.projectiles[0],'rotation'),true);assert.equal(snapshot.projectiles[0].rotation,undefined);
 assert.equal(Object.hasOwn(snapshot.effects[0],'owner'),true);assert.equal(Object.hasOwn(snapshot.volleys[0].targets[0],'firstHitConsumed'),true);
 assert.equal(engine.projectiles[0].volley,engine.superAttacks[0].volley);assert.notEqual(engine.projectiles[0].volley,state.volleys[0]);
 changeLeaves(state);assert.deepEqual(engine.exportState(),baseline,'import retained an input branch');
 changeLeaves(snapshot);assert.deepEqual(engine.exportState(),baseline,'export retained a live branch');
});
test('frozen in-memory checkpoints replay RNG, navigation, buffered input and shared volleys deterministically',()=>{
 const engine=arena('coffee','b52',true);for(let frame=1;frame<=80;frame++)engine.step(controls(frame));
 const checkpoint=engine.exportState();checkpoint.memory[0].previous.jumpPressed=undefined;
 checkpoint.memory[0].buffered={punch:true,special:false,jump:false,upModifier:false,downModifier:false,superDirection:0,expiresMs:checkpoint.timeMs+100};
 checkpoint.volleys=[{maxHits:2,targets:[]}];
 for(let id=4000;id<=4001;id++)checkpoint.projectiles.push({id,kind:'pencil',owner:0,x:100,y:-150,vx:1,vy:0,ageMs:0,lifeMs:2000,volleyId:0,rotation:undefined});
 checkpoint.serial=4001;
 freezeTree(checkpoint);engine.importState(checkpoint);
 for(let frame=81;frame<=220;frame++)engine.step(controls(frame));const expected=engine.exportState(),hash=engine.stateHash();
 for(let run=0;run<2;run++){engine.importState(checkpoint);for(let frame=81;frame<=220;frame++)engine.step(controls(frame));assert.equal(engine.stateHash(),hash);assert.deepEqual(engine.exportState(),expected);}
});
