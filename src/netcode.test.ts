import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaEngine, type EngineSnapshot } from './game/engine';
import { idleInput, type ControlInput } from './game/model';
import { HISTORY_FRAMES, MAX_PREDICTION } from './online-protocol';
import { RollbackSession } from './netcode';

function arena(): ArenaEngine {
  const engine = new ArenaEngine({mode:'versus',characters:['peach','aubergine'],stocks:9,seed:71,rule:'time',timeLimitMs:0,itemFrequency:5});
  engine.phase = 'playing';
  engine.fighters.forEach((fighter,seat) => Object.assign(fighter,{x:400+seat*200,y:152.65,grounded:true,platformId:'upper',state:'idle',spawnMs:0,invulnerableMs:0}));
  return engine;
}
const inputs = (frame:number): ControlInput[] => [
  {...idleInput(),right:frame%31<9,jump:frame%41===0,special:frame%37===0,specialPressed:frame%37===0},
  {...idleInput(),left:frame%29<11,punch:frame%19===0,special:frame%43===0,downModifier:frame%43===0,superDirection:frame%43===0?-1:0},
];
const json = (engine:ArenaEngine):EngineSnapshot => JSON.parse(JSON.stringify(engine.exportState()));

test('delayed and reordered confirmations converge with the authoritative engine', () => {
  const server=arena(),client=arena(),session=new RollbackSession(client,0);
  const frames=new Map<number,ControlInput[]>();
  for(let frame=1;frame<=180;frame++){
    const real=inputs(frame);frames.set(frame,real);server.step(real);session.advance(real[0]);
    if(frame%6===0){
      for(const confirmed of [frame-2,frame,frame-4,frame-1,frame-3,frame-5])session.confirm(confirmed,frames.get(confirmed)!);
      assert.equal(session.confirmedFrame,frame);
      assert.equal(client.stateHash(),server.stateHash(),'frame '+frame);
    }
    assert.equal(client.events.length,0);
  }
  assert.ok(session.rollbackCount>0);
  assert.equal(session.frame,180);
  assert.equal(session.needsSync,false);
});

test('confirmation frontier advances only through contiguous inputs and prediction stops at twelve', () => {
  const session=new RollbackSession(arena(),0);
  for(let frame=0;frame<MAX_PREDICTION;frame++)session.advance(idleInput());
  const hash=session.engine.stateHash();
  assert.deepEqual(session.advance({ ...idleInput(), jump:true }),[]);
  assert.equal(session.frame,MAX_PREDICTION);assert.equal(session.engine.stateHash(),hash);
  session.confirm(2,[idleInput(),idleInput()]);assert.equal(session.confirmedFrame,0);
  session.confirm(1,[idleInput(),idleInput()]);assert.equal(session.confirmedFrame,2);
  session.advance(idleInput());assert.equal(session.frame,MAX_PREDICTION+1);
});

test('prediction retains movement and clears pulses; rollback drains replay sound events', () => {
  const engine=arena();engine.fighters[1].superSpecialCooldownMs=10000;
  const session=new RollbackSession(engine,0);
  const remote={...idleInput(),left:true,jump:true,punch:true,special:true,jumpPressed:true,punchPressed:true,specialPressed:true,downModifier:true,superDirection:-1 as const};
  session.confirm(1,[idleInput(),remote]);session.advance(idleInput());session.advance(idleInput());
  const predicted=engine.exportState().memory[1].previous;
  assert.equal(predicted.left,true);
  for(const key of ['jump','punch','special','jumpPressed','punchPressed','specialPressed','downModifier'] as const)assert.ok(!predicted[key],key);
  assert.equal(predicted.superDirection,0);
  const events=session.advance({...idleInput(),jump:true});
  assert.equal(events.filter(event=>event.kind==='jump'&&event.player===0).length,1);
  session.confirm(2,[idleInput(),{...idleInput(),right:true}]);
  assert.deepEqual(engine.events,[]);
  assert.ok(session.rollbackCount>0);
  const next=session.advance(idleInput());
  assert.equal(next.filter(event=>event.kind==='jump'&&event.player===0).length,0);
});

test('snapshot replays local future and retains confirmations beyond its contiguous frontier', () => {
  const server=arena(),client=arena(),session=new RollbackSession(client,0),states=new Map<number,EngineSnapshot>();
  for(let frame=1;frame<=10;frame++){const real=inputs(frame);server.step(real);states.set(frame,json(server));session.advance(real[0]);}
  for(const frame of [8,6,10])session.confirm(frame,inputs(frame));
  assert.equal(session.confirmedFrame,0);
  session.applySnapshot(4,states.get(4)!);
  assert.equal(session.frame,10);assert.equal(session.confirmedFrame,4);
  for(const frame of [5,7,9])session.confirm(frame,inputs(frame));
  assert.equal(session.confirmedFrame,10);
  assert.equal(client.stateHash(),server.stateHash());
  assert.deepEqual(client.events,[]);
  assert.strictEqual(session.engine,client);
});

test('newer snapshot fast forwards and preserves already received future confirmation', () => {
  const server=arena(),client=arena(),session=new RollbackSession(client,1);
  for(let frame=1;frame<=20;frame++)server.step(inputs(frame));
  for(let frame=1;frame<=3;frame++)session.advance(inputs(frame)[1]);
  session.confirm(21,inputs(21));
  session.applySnapshot(20,json(server));
  assert.equal(session.frame,20);assert.equal(session.confirmedFrame,21);
  server.step(inputs(21));session.advance(idleInput());
  assert.equal(client.stateHash(),server.stateHash());
  assert.equal(session.needsSync,false);
});

test('history is bounded; old correction requests synchronization and a fresh snapshot recovers', () => {
  const server=arena(),session=new RollbackSession(arena(),0);
  for(let frame=1;frame<=HISTORY_FRAMES+20;frame++){
    const real=inputs(frame);server.step(real);session.advance(real[0]);session.confirm(frame,real);
  }
  const history=session as unknown as {snapshots:Map<number,EngineSnapshot>;localInputs:Map<number,ControlInput>;actualInputs:Map<number,ControlInput[]>};
  assert.ok(history.snapshots.size<=HISTORY_FRAMES+1);
  assert.ok(history.localInputs.size<=HISTORY_FRAMES);
  assert.ok(history.actualInputs.size<=HISTORY_FRAMES);
  session.confirm(1,[{...idleInput(),left:true},idleInput()]);
  assert.equal(session.needsSync,true);
  const stopped=session.frame;session.advance(idleInput());assert.equal(session.frame,stopped);
  session.applySnapshot(stopped,json(server));
  assert.equal(session.needsSync,false);assert.equal(session.engine.stateHash(),server.stateHash());
});

test('matching periodic snapshots retain live objects and skip replay at 60ms RTT',()=>{
 const server=arena(),client=arena(),session=new RollbackSession(client,0),history=new Map<number,EngineSnapshot>(),frames=new Map<number,ControlInput[]>();
 for(let frame=1;frame<=180;frame++){
  const controls=[idleInput(),idleInput()];frames.set(frame,controls);server.step(controls);history.set(frame,json(server));session.advance(controls[0]);
  const confirmed=frame-8;if(confirmed>0){session.confirm(confirmed,frames.get(confirmed)!);if(confirmed%6===0){const fighter=client.fighters[0],hash=client.stateHash();session.applySnapshot(confirmed,history.get(confirmed)!);assert.equal(client.fighters[0],fighter);assert.equal(client.stateHash(),hash);}}
 }
 assert.ok(session.snapshotsMatched>=25);assert.equal(session.snapshotCorrections,0);assert.equal(session.rollbackCount,0);
 const corrected=structuredClone(history.get(174)!);corrected.fighters[0].damage+=7;session.applySnapshot(174,corrected);assert.equal(session.snapshotCorrections,1);assert.equal(client.fighters[0].damage,7);
});
test('neutral optional input fields do not cause a rollback on every remote frame',()=>{
 const session=new RollbackSession(arena(),0);const remote={...idleInput(),upModifier:false,downModifier:false,superDirection:0 as const,punchPressed:false,specialPressed:false,jumpPressed:false};
 session.advance(idleInput());session.confirm(1,[idleInput(),remote]);const count=session.rollbackCount;
 for(let frame=2;frame<100;frame++){session.advance(idleInput());session.confirm(frame,[idleInput(),remote]);}
 assert.equal(session.rollbackCount,count);
});

test('a burst of mobile confirmations replays only once and keeps authoritative results',()=>{
 const server=arena(),session=new RollbackSession(arena(),1),batch=[];
 for(let frame=1;frame<=10;frame++){const real=inputs(frame);server.step(real);session.advance(real[1]);batch.push({frame,inputs:real});}
 session.confirmBatch(batch);assert.equal(session.rollbackCount,1);assert.equal(session.replayedFrames,10);assert.equal(session.engine.stateHash(),server.stateHash());assert.equal(session.confirmedFrame,10);assert.deepEqual(session.engine.events,[]);
});
test('mobile prediction expands within its bound and stalls without losing input when exhausted',()=>{
 const session=new RollbackSession(arena(),1);session.predictionLimit=20;
 for(let i=0;i<20;i++)session.advance(idleInput());assert.equal(session.frame,20);session.advance({...idleInput(),special:true});assert.equal(session.frame,20);
 session.confirmBatch(Array.from({length:8},(_,i)=>({frame:i+1,inputs:[idleInput(),idleInput()]})));session.advance({...idleInput(),special:true});assert.equal(session.frame,21);
});
test('confirmed visual history survives matching snapshots and stores corrected poses',()=>{
 const server=arena(),session=new RollbackSession(arena(),0);
 for(let frame=1;frame<=180;frame++){const real=inputs(frame);server.step(real);session.advance(real[0]);session.confirm(frame,real);if(frame%6===0)session.applySnapshot(frame,server.exportState());}
 assert.equal(session.visualFrame,180);assert.ok(session.visualState(176));assert.ok(session.visualState(60));assert.equal(session.visualState(59),undefined);
 const changed=server.exportState();changed.fighters[1].damage+=10;session.applySnapshot(180,changed);assert.equal(session.visualState(180)!.fighters[1].damage,changed.fighters[1].damage);assert.ok(session.visualState(176));
});

test('relayed reversals and attack pulses render before authority without confirming outcomes',()=>{
 const server=arena(),session=new RollbackSession(arena(),0),batch=[];
 for(let frame=1;frame<=10;frame++){const real=[idleInput(),{...idleInput(),left:frame<5,right:frame>=5,punch:frame===6,punchPressed:frame===6}];server.step(real);session.advance(real[0]);batch.push({frame,seat:1,input:real[1]});}
 session.confirmBatch([],batch);assert.equal(session.rollbackCount,1);assert.equal(session.confirmedFrame,0);assert.equal(session.visualFrame,10);assert.equal(session.engine.stateHash(),server.stateHash());assert.equal(session.visualState(6)!.memory[1].previous.punch,true);
 const before=session.rollbackCount;session.confirmBatch([],batch);assert.equal(session.rollbackCount,before);
 session.confirmBatch(batch.map(({frame,input})=>({frame,inputs:[idleInput(),input]})));assert.equal(session.confirmedFrame,10);assert.equal(session.rollbackCount,before);
 session.advance(idleInput());assert.equal(session.engine.exportState().memory[1].previous.punch,false);
});
test('authority overrides a relayed input and repairs visual history',()=>{
 const session=new RollbackSession(arena(),0),server=arena();for(let i=0;i<8;i++){session.advance(idleInput());server.step([idleInput(),idleInput()]);}
 session.confirmBatch([],Array.from({length:8},(_,i)=>({frame:i+1,seat:1,input:{...idleInput(),right:true}})));assert.equal(session.visualFrame,8);
 session.confirmBatch(Array.from({length:8},(_,i)=>({frame:i+1,inputs:[idleInput(),idleInput()]})));assert.equal(session.engine.stateHash(),server.stateHash());assert.equal(session.visualState(8)!.fighters[1].x,server.fighters[1].x);
 session.confirmBatch([],[{frame:9,seat:0,input:{...idleInput(),left:true}},{frame:9999,seat:1,input:idleInput()}]);assert.equal(session.relayedFrames,8);
});
test('a missing remote input stalls the visual frontier until authority fills the gap',()=>{
 const s=new RollbackSession(arena(),0);for(let i=0;i<8;i++)s.advance(idleInput());
 s.confirmBatch([],[{frame:1,seat:1,input:idleInput()},{frame:3,seat:1,input:idleInput()}]);assert.equal(s.visualFrame,1);
 s.confirmBatch([{frame:1,inputs:[idleInput(),idleInput()]},{frame:2,inputs:[idleInput(),idleInput()]}]);assert.equal(s.visualFrame,3);
});
test('same-batch authority prevents a superseded relay from causing redundant replay',()=>{
 const s=new RollbackSession(arena(),0);s.advance(idleInput());s.confirmBatch([{frame:1,inputs:[idleInput(),idleInput()]}],[{frame:1,seat:1,input:{...idleInput(),right:true}}]);assert.equal(s.rollbackCount,0);assert.equal(s.relayedFrames,0);
});

for(const key of ['superHeld','aimUp','aimDown'] as const)test('rollback corrects relayed '+key+' changes and predicts its release',()=>{
 const engine=arena(),session=new RollbackSession(engine,0),held={...idleInput(),[key]:true};session.advance(idleInput());session.advance(idleInput());
 session.confirmBatch([],[{frame:1,seat:1,input:held}]);assert.equal(session.rollbackCount,1);assert.equal(engine.exportState().memory[1].previous[key],true);
 session.confirmBatch([],[{frame:2,seat:1,input:idleInput()}]);assert.equal(session.rollbackCount,2);assert.ok(!engine.exportState().memory[1].previous[key]);
 session.advance(idleInput());assert.ok(!engine.exportState().memory[1].previous[key]);
 session.confirm(3,[idleInput(),held]);assert.equal(session.rollbackCount,3);assert.equal(engine.exportState().memory[1].previous[key],true);
});
test('snapshot recovery restores physical holds and replays future local releases without new false fields',()=>{
 const server=arena(),session=new RollbackSession(arena(),0),held={...idleInput(),superHeld:true,aimUp:true,aimDown:true};server.step([held,held]);const state=json(server);
 session.advance(held);session.advance(idleInput());session.applySnapshot(1,state);let previous=session.engine.exportState().memory;
 for(const key of ['superHeld','aimUp','aimDown'] as const){assert.ok(!previous[0].previous[key]);assert.equal(previous[1].previous[key],true);}
 session.confirm(2,[idleInput(),idleInput()]);previous=session.engine.exportState().memory;assert.deepEqual(previous.map(m=>m.previous),[idleInput(),idleInput()]);
});
