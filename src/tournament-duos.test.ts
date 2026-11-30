import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './game/engine';
import {CupFlow, preferredRound} from './tournament-flow';
import {createCup, cupMembers, cupParents, cupSideName, ENTRANTS, playerSide, recordGame, type Cup} from './tournament';

const SAVE='glorton-form-cup-v1';

// Replace browser persistence completely; these fixtures never access real saves or services.
function memoryStorage(t:TestContext):Map<string,string> {
  const values=new Map<string,string>();
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:(key:string)=>values.get(key)??null,
    setItem:(key:string,value:string)=>{values.set(key,value);},
    removeItem:(key:string)=>{values.delete(key);},
  }});
  t.after(()=>{
    if(original)Object.defineProperty(globalThis,'localStorage',original);
    else Reflect.deleteProperty(globalThis,'localStorage');
  });
  return values;
}
function saved(cup:Cup) {
  return {seed:cup.seed,level:cup.level,player:cup.player,format:cup.format??'solo',games:cup.matches.map(match=>match.games.map(game=>game.winner))};
}
function finishFeeders(cup:Cup):void {
  for(const match of cup.matches.slice(0,-1))recordGame(cup,match.id,match.seats[0]!);
}
function rejectsWithoutMutation(cup:Cup,id:number,winner:string):void {
  const before=structuredClone(cup);
  assert.throws(()=>recordGame(cup,id,winner));
  assert.deepEqual(cup,before);
}
function fastCpuWins(t:TestContext):ArenaEngine[] {
  const engines:ArenaEngine[]=[];
  t.mock.method(ArenaEngine.prototype,'step',function(this:ArenaEngine){
    engines.push(this);
    this.phase='playing';
    this.fighters.forEach(fighter=>{fighter.stocks=fighter.team===0?3:0;});
  });
  return engines;
}

test('legacy solo preserves the original seed-42 bracket, stages and optional metadata',()=>{
  const cup=createCup(42,7,ENTRANTS[0].id,'solo',true);
  assert.equal(cup.format,undefined);
  assert.equal(cup.teams,undefined);
  const draw=['peach:classic','strawberry:classic','trash:scrap_fortress','aubergine:classic','default:magnetic_core','aubergine:sword_master','peach:demolition','strawberry:thorn_queen','coffee:classic','default:classic','trash:classic','coffee:double_espresso'];
  for(let region=0;region<4;region++){
    assert.deepEqual(cup.matches[region].seats,draw.slice(region*3,region*3+2));
    assert.deepEqual(cup.matches[4+region].seats,[null,draw[region*3+2]]);
  }
  assert.deepEqual(cup.matches.map(match=>match.stages),[
    ['mogadishu'],['rooftop'],['b52'],['space'],['b52'],['space'],['mogadishu'],['rooftop'],['mogadishu'],['space'],
    ['b52','mogadishu','rooftop'],
  ]);
  assert.deepEqual(cup.matches.map(match=>cupParents(cup,match.id)),[[],[],[],[],[0],[1],[2],[3],[4,5],[6,7],[8,9]]);
  assert.deepEqual(cupMembers(cup,cup.player),[ENTRANTS[0]]);
  assert.equal(cupSideName(cup,cup.player),ENTRANTS[0].name);
  assert.equal(playerSide(cup),cup.player);
});

test('nine seeded teams cover all eighteen forms exactly once and remain independent of player and level',()=>{
  for(const seed of [0,1,42,2026,-1,4294967295]){
    const cup=createCup(seed,7,null,'duos');
    assert.deepEqual(cup,createCup(seed,7,null,'duos'));
    assert.equal(cup.format,'duos');
    assert.equal(cup.teams!.length,9);
    assert.equal(new Set(cup.teams!.map(team=>team.id)).size,9);
    assert.ok(cup.teams!.every(team=>team.members.length===2&&team.name.length>0));
    assert.deepEqual(cup.teams!.flatMap(team=>team.members).sort(),ENTRANTS.map(entrant=>entrant.id).sort());
    assert.deepEqual(cup.matches.flatMap(match=>match.seats).filter(id=>id!==null).sort(),cup.teams!.map(team=>team.id).sort());
    const joined=createCup(seed,20,ENTRANTS[0].id,'duos');
    assert.deepEqual(joined.teams,cup.teams);
    assert.deepEqual(joined.matches,cup.matches);
    const before=structuredClone(joined);
    recordGame(cup,0,cup.matches[0].seats[0]!);
    assert.deepEqual(joined,before);
  }
  assert.notDeepEqual(createCup(42,7,null,'duos').teams,createCup(43,7,null,'duos').teams);
  assert.throws(()=>createCup(1,7,null,'other' as 'duos'),/format/);
});

test('one qualifier and seven direct seeds fill the quarterfinals without duplicates',()=>{
  const cup=createCup(42,7,null,'duos');
  assert.deepEqual(cup.matches.map(m=>m.round),[0,1,1,1,1,2,2,3]);
  assert.deepEqual(cup.matches.map(m=>cupParents(cup,m.id)),[[],[0],[],[],[],[1,2],[3,4],[5,6]]);
  for(const id of [-1,8,0.5,NaN])assert.deepEqual(cupParents(cup,id),[]);
  assert.equal(cup.matches.slice(1,5).flatMap(m=>m.seats).filter(Boolean).length,7);
  const bye=cup.matches[1].seats[1]!,winner=cup.matches[0].seats[1]!;
  rejectsWithoutMutation(cup,1,bye);
  rejectsWithoutMutation(cup,0,ENTRANTS[0].id);
  recordGame(cup,0,winner);
  assert.deepEqual(cup.matches[1].seats,[winner,bye]);
  recordGame(cup,1,bye);
  assert.deepEqual(cup.matches[5].seats,[bye,null]);
  assert.ok(cup.matches.slice(2).every(m=>!m.games.length));
  const blocked=createCup(1,7,null,'duos');
  blocked.matches[1].seats[0]=blocked.teams![5].id;
  rejectsWithoutMutation(blocked,0,blocked.matches[0].seats[0]!);
});

for(const score of [[0,0],[1,1],[0,1,0],[1,0,1]])test('duos final is first to two with fixed teams: '+score.join('-'),()=>{
  const cup=createCup(99,13,null,'duos'),teams=structuredClone(cup.teams);
  const stages=cup.matches.map(match=>[...match.stages]);
  assert.equal(new Set(stages.slice(0,-1).flat()).size,4);
  assert.equal(new Set(stages.at(-1)).size,3);
  assert.notEqual(stages.at(-1)![0],stages.at(-2)![0]);
  finishFeeders(cup);
  const final=cup.matches.at(-1)!;
  assert.deepEqual(final.seats,[cup.matches[5].winner,cup.matches[6].winner]);
  for(const [index,side] of score.entries()){
    const winner=final.seats[side]!;
    recordGame(cup,final.id,winner);
    assert.equal(final.winner,index===score.length-1?winner:null);
    assert.deepEqual(final.games[index],{winner,stage:final.stages[index]});
  }
  rejectsWithoutMutation(cup,final.id,final.seats[0]!);
  assert.deepEqual(cup.teams,teams);
  assert.deepEqual(cup.matches.map(match=>match.stages),stages);
});

test('both members identify the same player side without accepting form IDs as duos seats',()=>{
  const cup=createCup(17,7,null,'duos');
  assert.equal(playerSide(cup),null);
  for(const team of cup.teams!){
    assert.deepEqual(cupMembers(cup,team.id).map(member=>member.id),team.members);
    assert.equal(cupSideName(cup,team.id),team.name);
    for(const member of team.members){
      cup.player=member;
      assert.equal(playerSide(cup),team.id);
      assert.deepEqual(cupMembers(cup,member),[]);
      assert.equal(preferredRound(cup),cup.matches.find(match=>match.seats.includes(team.id))!.round);
    }
  }
  for(const id of [null,'unknown']){
    assert.deepEqual(cupMembers(cup,id),[]);
    assert.deepEqual(cupMembers(createCup(1,7,null),id),[]);
    assert.equal(cupSideName(cup,id),cupSideName(cup,null));
    cup.player=id;
    assert.equal(playerSide(cup),null);
  }
});

test('mine, final and quick enter either human member without simulating their team',async t=>{
  memoryStorage(t);
  const step=t.mock.method(ArenaEngine.prototype,'step',()=>{throw Error('Human game must stay live');});
  for(const side of [0,1] as const)for(const memberIndex of [0,1] as const){
    const cup=createCup(42,7,null,'duos');
    const team=cup.teams!.find(team=>team.id===cup.matches[0].seats[side])!;
    cup.player=team.members[memberIndex];
    const launched:number[]=[];
    const flow=new CupFlow(()=>{},id=>{launched.push(id);});
    flow.cup=cup;
    for(const action of ['mine','quick','final'] as const)await flow.go(action,0);
    assert.deepEqual(launched,[0,0,0]);
    assert.equal(flow.error,'');
    assert.ok(cup.matches.every(match=>match.games.length===0));
    finishFeeders(cup);
    cup.player=cupMembers(cup,cup.matches.at(-1)!.seats[0])[memberIndex].id;
    await flow.go('quick',cup.matches.at(-1)!.id);
    assert.equal(launched.at(-1),cup.matches.at(-1)!.id);
    assert.equal(cup.matches.at(-1)!.games.length,0);
  }
  assert.equal(step.mock.callCount(),0);
});

test('a player bye simulates only its qualifier, then opens the human quarterfinal',async t=>{
  memoryStorage(t);
  const engines=fastCpuWins(t);
  for(const memberIndex of [0,1] as const){
    const cup=createCup(42,7,null,'duos');
    cup.player=cupMembers(cup,cup.matches[1].seats[1])[memberIndex].id;
    const launched:number[]=[],busy:string[]=[];
    const flow=new CupFlow(()=>{if(flow.busy)busy.push(flow.busy);},id=>{launched.push(id);});
    flow.cup=cup;
    await flow.go('mine');
    assert.deepEqual(launched,[1]);
    assert.equal(flow.error,'');
    assert.equal(cup.matches[0].games.length,1);
    assert.ok(cup.matches.slice(1).every(match=>match.games.length===0));
    assert.ok(busy.some(message=>cup.matches[0].seats.every(id=>message.includes(cupSideName(cup,id)))));
  }
  assert.equal(engines.length,2);
  assert.ok(engines.every(engine=>engine.fighters.length===4&&engine.config.ai!.every(Boolean)));
});

test('spectator final follows the last match and quick records only a single BO3 game',async t=>{
  memoryStorage(t);
  const engines=fastCpuWins(t),launched:number[]=[];
  const flow=new CupFlow(()=>{},id=>{launched.push(id);});
  flow.cup=createCup(42,7,null,'duos');
  await flow.go('final');
  assert.deepEqual(launched,[7]);
  assert.equal(flow.error,'');
  assert.ok(flow.cup.matches.slice(0,-1).every(match=>match.games.length===1));
  assert.equal(flow.cup.matches[7].games.length,0);
  await flow.go('quick',7);
  assert.equal(flow.cup.matches[7].games.length,1);
  assert.equal(flow.cup.matches[7].winner,null);
  await flow.go('quick',7);
  assert.equal(flow.cup.matches[7].games.length,2);
  assert.ok(flow.cup.matches[7].winner);
  assert.equal(engines.length,9);
  assert.deepEqual(launched,[7]);
});

test('refresh restores deterministic duos teams, BO3 progress and setup for a new cup',t=>{
  const storage=memoryStorage(t),flow=new CupFlow(()=>{},()=>{});
  flow.cup=createCup(77,13,ENTRANTS[3].id,'duos');
  for(let id=0;id<flow.cup.matches.length-1;id++)flow.record(id,0);
  flow.record(flow.cup.matches.at(-1)!.id,1);
  const before=structuredClone(flow.cup),data=JSON.parse(storage.get(SAVE)!);
  assert.equal(data.format,'duos');
  assert.equal(data.teams,undefined);
  const restored=new CupFlow(()=>{},()=>{});
  assert.deepEqual(restored.cup,before);
  assert.deepEqual(restored.setup,{level:13,player:ENTRANTS[3].id,format:'duos'});
  restored.reset();
  assert.equal(restored.cup,null);
  assert.equal(storage.has(SAVE),false);
  restored.draw();
  const redrawn:Cup|null=(restored as CupFlow).cup;
  assert.ok(redrawn);
  assert.equal(redrawn.format,'duos');
  assert.equal(redrawn.player,before.player);
  assert.equal(redrawn.level,before.level);
  assert.ok(redrawn.matches.every(match=>match.games.length===0));
});

test('the old save key restores solo saves with missing or explicit format',t=>{
  const storage=memoryStorage(t),cup=createCup(42,7,ENTRANTS[0].id,'solo',true);
  finishFeeders(cup);
  recordGame(cup,cup.matches.at(-1)!.id,cup.matches.at(-1)!.seats[1]!);
  for(const format of [undefined,'solo']){
    storage.set(SAVE,JSON.stringify({...saved(cup),format}));
    const flow=new CupFlow(()=>{},()=>{});
    assert.deepEqual(flow.cup,cup);
    assert.deepEqual(flow.setup,{level:7,player:cup.player,format:'solo'});
    flow.reset();
    assert.equal(flow.setup.format,'solo');
  }
});

test('restore rebuilds forged teams and slots and rejects impossible or malformed results',t=>{
  const storage=memoryStorage(t),cup=createCup(42,7,null,'duos'),data=saved(cup);
  recordGame(cup,0,cup.matches[0].seats[0]!);
  storage.set(SAVE,JSON.stringify({...saved(cup),teams:[{id:'forged',members:['unknown','unknown']}],matches:[{winner:'forged'}]}));
  assert.deepEqual(new CupFlow(()=>{},()=>{}).cup,cup);
  const impossible=structuredClone(data.games);
  impossible[1]=[cup.matches[1].seats[1]!];
  const outsider=structuredClone(data.games);
  outsider[0]=[ENTRANTS[0].id];
  const full=createCup(42,7,null,'duos');
  finishFeeders(full);
  const overlong=saved(full);
  overlong.games[7]=Array(3).fill(full.matches[7].seats[0]);
  const malformed:unknown[]=[
    null,[],{...data,seed:1.5},{...data,seed:Number.MAX_SAFE_INTEGER+1},{...data,level:2},{...data,player:'team-1'},
    ...[null,'other',true,0].map(format=>({...data,format})),
    {...data,format:'solo'},{...data,format:undefined},{...data,games:Array.from({length:11},()=>[])},
    {...data,games:{}},{...data,games:[null,...data.games.slice(1)]},
    {...data,games:impossible},{...data,games:outsider},overlong,
  ];
  for(const value of malformed){
    storage.set(SAVE,JSON.stringify(value));
    assert.equal(new CupFlow(()=>{},()=>{}).cup,null,JSON.stringify(value));
  }
  storage.set(SAVE,'{broken json');
  assert.equal(new CupFlow(()=>{},()=>{}).cup,null);
});

test('legacy six-team save keeps both teammates, player seat and a split final across refresh',t=>{
  const storage=memoryStorage(t);
  const data={seed:42,level:7,format:'duos',player:'strawberry:classic',games:[['team-1'],['team-5'],['team-1'],['team-6'],['team-6','team-1']]};
  storage.set(SAVE,JSON.stringify(data));
  const flow=new CupFlow(()=>{},()=>{}),cup=flow.cup!;
  assert.equal(cup.teams!.length,6);
  assert.deepEqual(cup.teams![0].members,['peach:classic','strawberry:classic']);
  assert.equal(playerSide(cup),'team-1');
  assert.deepEqual(cup.matches.map(m=>m.seats),[['team-1','team-2'],['team-4','team-5'],['team-1','team-3'],['team-5','team-6'],['team-1','team-6']]);
  assert.deepEqual(saved(cup),data);
  flow.record(4,0);
  assert.equal(new CupFlow(()=>{},()=>{}).cup!.matches[4].winner,'team-1');
  flow.reset();flow.draw();
  assert.equal(flow.cup!.teams!.length,16);
  assert.equal(flow.cup!.rosterSize,32);
});
