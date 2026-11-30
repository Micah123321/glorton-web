import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './game/engine';
import {readCombatStats} from './game/combat-stats';
import {idleInput} from './game/model';
import {createCup} from './tournament';
import {makeCupConfig} from './tournament-battle';
import {CupFlow} from './tournament-flow';
import {newReplayRound, readCupReplay, recordReplayInput, type CupReplay} from './tournament-replay';

const replay = ():CupReplay=>({v:1,rounds:[{...newReplayRound(),frames:2,hash:'1234abcd'}]});
function memory(t:TestContext){
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const disk={value:'',limit:Infinity};
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:()=>disk.value||null,
    setItem:(_key:string,value:string)=>{if(value.length>disk.limit)throw Error('quota');disk.value=value;},
    removeItem:()=>{disk.value='';},
  }});
  t.after(()=>{if(original)Object.defineProperty(globalThis,'localStorage',original);else Reflect.deleteProperty(globalThis,'localStorage');});
  return disk;
}

test('sparse input retains false versus absent, copies controls and survives a JSON round trip',()=>{
  const round=newReplayRound(), input=idleInput();
  for(const value of [undefined,undefined,false,false,true,undefined]){
    input.jumpPressed=value; recordReplayInput(round,input);round.frames++;
  }
  input.jump=true;round.hash='1234abcd';round.pauses.push(1,4);
  const decoded=readCupReplay(JSON.parse(JSON.stringify({v:1,rounds:[round]})))!.rounds[0];
  assert.deepEqual(decoded.inputs.map(([frame,input])=>[frame,input.jumpPressed]),[[0,undefined],[2,false],[4,true],[5,undefined]]);
  assert.equal(decoded.inputs[0][1].jump,false);
  assert.deepEqual(decoded.pauses,[1,4]);
});

test('decoder rejects oversized, unordered and ill-typed records',()=>{
  for(const patch of [{frames:1e9},{frames:0},{hash:'x'},{inputs:[[2,idleInput()]]},{inputs:[[0,idleInput()],[0,idleInput()]]},
    {inputs:[[0,{...idleInput(),specialPressed:null}]]},{inputs:[[0,{...idleInput(),superDirection:2}]]},{pauses:[1,0]},{pauses:[2]}]){
    assert.equal(readCupReplay({v:1,rounds:[{...replay().rounds[0],...patch}]}),undefined);
  }
  assert.equal(readCupReplay({v:1,rounds:Array(100).fill(replay().rounds[0])}),undefined);
});

test('quick stores tied and deciding rounds in order, with real terminal hashes and step counts',async t=>{
  memory(t);
  const flow=new CupFlow(()=>{},()=>{}),cup=flow.cup=createCup(42,7,null),m=cup.matches[0];
  const initial=makeCupConfig(cup,m,0),terminal=new Map<ArenaEngine,number>();
  t.mock.method(ArenaEngine.prototype,'step',function(this:ArenaEngine){
    const steps=(terminal.get(this)??0)+1;terminal.set(this,steps);
    if(steps!==2)return;
    this.phase='playing';this.fighters[1].stocks=0;
    if(this.config.stocks===3)this.fighters[0].stocks=0;
  });
  await flow.go('quick',0);
  const saved=m.games[0].replay!;
  assert.equal(terminal.size,2);
  assert.deepEqual(saved.rounds,Array.from(terminal,([e,frames])=>({hash:e.stateHash(),frames,inputs:[],pauses:[],stats:readCombatStats(e)})));
  assert.deepEqual(makeCupConfig(cup,m,0,0),initial);
  assert.deepEqual(new CupFlow(()=>{},()=>{}).cup,cup);
});

test('a bad game recording or failed replay write preserves winners and other recordings',t=>{
  const disk=memory(t), flow=new CupFlow(()=>{},()=>{}),cup=flow.cup=createCup(42,7,null);
  flow.record(0,0,replay());flow.record(1,1,replay());
  const data=JSON.parse(disk.value);
  assert.deepEqual(data.games.slice(0,2),[[cup.matches[0].winner],[cup.matches[1].winner]]);
  data.replays[0][0].rounds[0].pauses=[100];disk.value=JSON.stringify(data);
  const restored=new CupFlow(()=>{},()=>{}),matches=restored.cup!.matches;
  assert.equal(matches[0].games[0].replay,undefined);
  assert.equal(matches[0].winner,cup.matches[0].winner);
  assert.deepEqual(matches[1].games[0].replay,replay());
  const big=replay();big.rounds[0].frames=1024;big.rounds[0].pauses=Array.from({length:1024},(_,i)=>i);
  disk.limit=disk.value.length+128;restored.record(2,0,big);
  const fresh=new CupFlow(()=>{},()=>{}).cup!;
  assert.deepEqual(fresh.matches[1].games[0].replay,replay());
  assert.equal(fresh.matches[2].winner,matches[2].seats[0]);
  assert.equal(fresh.matches[2].games[0].replay,undefined);
});
