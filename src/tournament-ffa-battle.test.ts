import assert from 'node:assert/strict';
import test from 'node:test';
import {ArenaEngine} from './game/engine';
import {createCup, cupMembers} from './tournament';
import {makeCupConfig, judgeCupGame, cupRunnerUp, simulateCupGame} from './tournament-battle';

function config(extra=0){
  const cup=createCup(19,7,null,'ffa',false,{size:32});
  return makeCupConfig(cup,cup.matches[0],extra);
}
function playing(){
  const engine=new ArenaEngine({...config(),ai:[false,false,false,false]});
  engine.phase='playing';return engine;
}

test('32 entrant configs preserve member skins and independent teams in seat order',()=>{
  for(const format of ['solo','duos','ffa'] as const){
    const cup=createCup(42,7,null,format,false,{size:32});
    const match=cup.matches[0],members=match.seats.flatMap(id=>cupMembers(cup,id));
    const value=makeCupConfig(cup,match,0);
    assert.deepEqual(value.skins,members.map(e=>e.skin));
    assert.deepEqual(value.teams,format==='ffa'?[0,1,2,3]:format==='duos'?[0,0,1,1]:[0,1]);
  }
});

test('timeout ranks stocks before damage; final ignores ambiguity across second place',()=>{
  const engine=playing();engine.fighters.forEach((f,i)=>Object.assign(f,{stocks:[1,1,2,1][i],damage:[11,9,99,9][i]}));
  assert.equal(judgeCupGame(engine,0,true),null);
  engine.timeMs=300000;
  assert.equal(judgeCupGame(engine,0),2);assert.equal(judgeCupGame(engine,0,true),'tie');assert.equal(cupRunnerUp(engine),null);
  engine.fighters[3].damage=8;
  assert.equal(judgeCupGame(engine,0,true),2);assert.equal(cupRunnerUp(engine),3);
  engine.fighters[3].stocks=2;
  assert.equal(judgeCupGame(engine,0,true),3);assert.equal(cupRunnerUp(engine),2);
  engine.fighters[3].damage=99;assert.equal(judgeCupGame(engine,0),'tie');
});

test('two KOs in the same finishing frame tie for advancement; later single elimination wins second',()=>{
  for(const separate of [false,true]){
    const engine=playing(); engine.fighters.forEach(f=>{f.stocks=1;});
    const ko=(...seats:number[])=>{for(const slot of seats)engine.fighters[slot].x=-10000;engine.step();};
    ko(0); if(separate)ko(1);
    assert.equal(judgeCupGame(engine,1,true),null);
    ko(...(separate?[2]:[1,2]));assert.equal(engine.phase,'finished');engine.winner=0;
    assert.equal(judgeCupGame(engine,1),3);assert.equal(judgeCupGame(engine,1,true),separate?3:'tie');
    assert.equal(cupRunnerUp(engine),separate?2:null);
  }
  const engine=playing();engine.fighters.forEach(f=>Object.assign(f,{stocks:1,x:-10000}));engine.step();
  assert.equal(judgeCupGame(engine,0),'tie');assert.equal(cupRunnerUp(engine),null);
});

test('quick and live share a terminal frame, runner-up and replay hash',async t=>{
  const step=ArenaEngine.prototype.step;
  t.mock.method(ArenaEngine.prototype,'step',function(this:ArenaEngine){
    this.phase='playing';this.timeMs=300000-this.stepMs;
    this.fighters.forEach((f,i)=>Object.assign(f,{stocks:i===3?3:i===2?2:1,damage:0}));step.call(this);
  });
  const value=config(1),live=new ArenaEngine(structuredClone(value));live.step();
  let second:number|undefined,hash:string|undefined;
  const result=await simulateCupGame(value,1,new AbortController().signal,undefined,r=>{assert.equal(r.frames,1);hash=r.hash;},true,i=>{second=i;});
  assert.equal(result,3);assert.equal(result,judgeCupGame(live,1,true));assert.equal(second,2);
  assert.equal(second,cupRunnerUp(live));assert.equal(hash,live.stateHash());
});
