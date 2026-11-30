import test from 'node:test';
import assert from 'node:assert/strict';
import {FORMS} from './game/forms';
import {CHARACTER} from './game/model';
import {createCup,recordGame,cupParents,ENTRANTS,type Cup} from './tournament';

function finishToFinal(cup:Cup):void {
  for(let id=0;id<cup.matches.length-1;id++){
    const match=cup.matches[id],winner=match.seats[id%2]!;
    assert.ok(match.seats.every(seat=>typeof seat==='string'));
    assert.equal(recordGame(cup,id,winner),undefined);
    assert.equal(match.winner,winner);
    assert.deepEqual(match.games,[{winner,stage:match.stages[0]}]);
    const destinations=cup.matches.filter(m=>cupParents(cup,m.id).includes(id));
    assert.equal(destinations.length,1);
    assert.ok(destinations[0].seats.includes(winner));
  }
}
function rejectsWithoutMutation(cup:Cup,id:number,winner:string):void {
  const before=structuredClone(cup);
  assert.throws(()=>recordGame(cup,id,winner));
  assert.deepEqual(cup,before);
}

test('roster contains every enabled form with unique IDs and classic character names',()=>{
  assert.equal(ENTRANTS.length,18);
  assert.equal(new Set(ENTRANTS.map(entrant=>entrant.id)).size,18);
  assert.deepEqual(ENTRANTS.map(entrant=>[entrant.character,entrant.form]),FORMS.filter(form=>form.availability==='enabled').map(form=>[form.character,form.id]));
  for(const entrant of ENTRANTS){
    const form=FORMS.find(form=>form.character===entrant.character&&form.id===entrant.form)!;
    assert.equal(entrant.name,entrant.form==='classic'?CHARACTER[entrant.character].name:form.name);
  }
});

test('18 entrants draw two qualifiers in opposite halves and fourteen direct seeds',()=>{
  const cup=createCup(42,7,ENTRANTS[0].id);
  assert.deepEqual(cup.matches.map(match=>match.id),Array.from({length:17},(_,id)=>id));
  assert.deepEqual(cup.matches.map(match=>match.round),[0,0,4,4,4,4,4,4,4,4,1,1,1,1,2,2,3]);
  const occupied=cup.matches.flatMap(match=>match.seats).filter(seat=>seat!==null);
  assert.equal(occupied.length,18);
  assert.deepEqual([...occupied].sort(),ENTRANTS.map(entrant=>entrant.id).sort());
  const main=cup.matches.filter(m=>m.round===4);
  assert.equal(main.flatMap(m=>m.seats).filter(Boolean).length,14);
  assert.deepEqual(main.map(m=>cupParents(cup,m.id)),[[0],[],[],[],[1],[],[],[]]);
  assert.ok(cup.matches.slice(0,2).every(m=>m.seats.every(Boolean)));
  assert.ok(cup.matches.every(match=>match.winner===null&&match.games.length===0));
  assert.deepEqual([cup.seed,cup.level,cup.player],[42,7,ENTRANTS[0].id]);
});

test('seed reproduces draws and maps without shared mutable match data',()=>{
  const first=createCup(42,7,null),second=createCup(42,7,null);
  assert.deepEqual(first,second);
  assert.notDeepEqual(first.matches,createCup(43,7,null).matches);
  const unchanged=structuredClone(second);
  recordGame(first,0,first.matches[0].seats[0]!);
  assert.deepEqual(second,unchanged);
  assert.deepEqual(createCup(42,20,ENTRANTS[3].id).matches,second.matches);
});

test('map bags cover all maps without consecutive repeats and finals have three distinct maps',()=>{
  for(let seed=0;seed<256;seed++){
    const cup=createCup(seed,1,null),stages=cup.matches.slice(0,-1).map(match=>match.stages[0]);
    assert.ok(cup.matches.slice(0,-1).every(match=>match.stages.length===1));
    for(let i=1;i<stages.length;i++)assert.notEqual(stages[i],stages[i-1]);
    assert.equal(new Set(stages.slice(0,4)).size,4);
    assert.equal(new Set(stages.slice(4,8)).size,4);
    assert.equal(cup.matches.at(-1)!.stages.length,3);
    assert.equal(new Set(cup.matches.at(-1)!.stages).size,3);
    assert.notEqual(cup.matches.at(-1)!.stages[0],stages.at(-1));
  }
});

for(const seed of [0,1,42,2026,-1,4294967295])test('complete deterministic rounds for seed '+seed,()=>{
  const first=createCup(seed,13,null),replay=createCup(seed,13,null);
  const stages=first.matches.map(match=>[...match.stages]);
  finishToFinal(first);
  finishToFinal(replay);
  assert.deepEqual(first,replay);
  assert.deepEqual(first.matches.map(match=>match.stages),stages);
  assert.equal(first.matches.at(-1)!.winner,null);
  assert.equal(first.matches.reduce((sum,match)=>sum+match.games.length,0),16);
});

for(const scores of [[0,0],[1,1],[0,1,0],[1,0,1]])test('final first to two: '+scores.join('-'),()=>{
  const cup=createCup(99,20,null);
  finishToFinal(cup);
  const final=cup.matches.at(-1)!;
  for(let i=0;i<scores.length;i++){
    const winner=final.seats[scores[i]]!;
    recordGame(cup,final.id,winner);
    assert.deepEqual(final.games[i],{winner,stage:final.stages[i]});
    assert.equal(final.winner,i===scores.length-1?winner:null);
  }
  assert.equal(final.games.length,scores.length);
  rejectsWithoutMutation(cup,final.id,final.seats[0]!);
  rejectsWithoutMutation(cup,final.id,final.seats[1]!);
});

test('out-of-order independent matches retain predetermined stages and route seats',()=>{
  const cup=createCup(314,7,null),planned=cup.matches.map(match=>[...match.stages]);
  for(const round of [0,4,1,2])for(const match of cup.matches.filter(m=>m.round===round).reverse())recordGame(cup,match.id,match.seats[0]!);
  assert.deepEqual(cup.matches.map(match=>match.stages),planned);
  assert.deepEqual(cup.matches.at(-1)!.seats,[cup.matches[14].winner,cup.matches[15].winner]);
});

test('invalid creation inputs fail explicitly',()=>{
  for(const seed of [NaN,Infinity,-Infinity,1.5,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>createCup(seed,7,null));
  for(const level of [0,-1,21,7.5,NaN,Infinity])assert.throws(()=>createCup(1,level,null));
  for(const player of ['', 'unknown', 'peach:aurora'])assert.throws(()=>createCup(1,7,player));
});

test('invalid IDs, unready matches, outsiders and finished matches do not mutate the cup',()=>{
  const cup=createCup(1,7,null),winner=cup.matches[0].seats[0]!;
  for(const id of [-1,17,0.5,NaN,Infinity])rejectsWithoutMutation(cup,id,winner);
  for(const match of cup.matches.filter(m=>m.seats.includes(null)))rejectsWithoutMutation(cup,match.id,match.seats[1]??winner);
  rejectsWithoutMutation(cup,0,'unknown');
  rejectsWithoutMutation(cup,0,cup.matches[1].seats[0]!);
  recordGame(cup,0,winner);
  rejectsWithoutMutation(cup,0,winner);
  rejectsWithoutMutation(cup,0,cup.matches[0].seats[1]!);
});

test('occupied destination rejects progression atomically',()=>{
  const cup=createCup(1,7,null);
  cup.matches[2].seats[0]=ENTRANTS[0].id;
  rejectsWithoutMutation(cup,0,cup.matches[0].seats[0]!);
});
