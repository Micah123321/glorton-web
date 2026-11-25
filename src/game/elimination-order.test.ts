import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {STEP_MS,type MatchConfig} from './model';
import {reconcileOnlineEliminations,stockRankingOrder} from '../online-ranking';

const config:MatchConfig={mode:'versus',characters:['default','coffee','peach'],ai:[false,false,false],stocks:1,seed:82,itemFrequency:0};
function playing(stepMs=STEP_MS,patch:Partial<MatchConfig>={}){
  const engine=new ArenaEngine({...config,...patch},stepMs);
  engine.phase='playing';engine.countdownMs=0;
  return engine;
}
function ringout(engine:ArenaEngine,seat:number){
  engine.fighters[seat].x=engine.bounds.right+1000;engine.step();
}

for(const stepMs of [STEP_MS,25])test('authoritative knockout times survive JSON, repeated snapshots and rollback / '+stepMs,()=>{
  const engine=playing(stepMs),before=engine.exportState();
  ringout(engine,2);
  const firstTime=engine.timeMs,first=engine.exportState();
  assert.equal(first.fighters[2].eliminatedAtMs,firstTime);
  assert.equal(first.fighters[1].eliminatedAtMs,undefined);
  const replica=playing(stepMs);
  replica.importState(JSON.parse(JSON.stringify(first)));
  assert.equal(replica.stateHash(),engine.stateHash());
  replica.importState(first);replica.importState(first);
  assert.equal(replica.fighters[2].eliminatedAtMs,firstTime);
  engine.importState(before);
  assert.equal(engine.fighters[2].eliminatedAtMs,undefined);
  ringout(engine,2);
  assert.equal(engine.stateHash(),replica.stateHash());
  engine.step();ringout(engine,1);
  assert.equal(engine.phase,'finished');
  assert.equal(engine.fighters[1].eliminatedAtMs,engine.timeMs);
  assert.ok(engine.fighters[1].eliminatedAtMs!>firstTime);
  const times=reconcileOnlineEliminations([],[{frame:9999,fighters:engine.fighters}]);
  const seats=engine.fighters.map((f,i)=>({seat:i,order:stockRankingOrder(f.stocks,times[i])})).sort((a,b)=>b.order-a.order).map(row=>row.seat);
  assert.deepEqual(seats,[0,1,2]);
  first.fighters[2].eliminatedAtMs=999;
  assert.equal(replica.fighters[2].eliminatedAtMs,firstTime);
});

test('nonterminal stock loss and living timed, tutorial and endurance respawns clear stale elimination times',()=>{
  for(const [patch,seat] of [[{stocks:2},1],[{rule:'time'},1],[{mode:'tutorial'},1],[{mode:'endurance'},2]] as const){
    const engine=playing(STEP_MS,patch);
    engine.fighters[seat].eliminatedAtMs=10;
    ringout(engine,seat);
    assert.ok(engine.fighters[seat].stocks>0);
    assert.equal(engine.fighters[seat].eliminatedAtMs,undefined);
  }
});
