import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createCup,cupMembers,ENTRANTS,playerSide,recordGame,type Cup,type CupFormat} from './tournament';

const formats:CupFormat[]=['solo','duos','ffa'];
function withoutNames(cup:Cup):unknown {
  const {nameVersion,roster,teams,...rest}=cup;
  return {...rest,roster:roster?.map(({name,...entry})=>entry),teams:teams?.map(({name,...team})=>team)};
}

test('unversioned seed-only saves retain the complete pre-expansion cup objects',()=>{
  // Captured from the original implementation before adding the versioned pools.
  const hashes={
    solo:'9ec8ee8e309dccef53994e405ffae5f0f936e41a9a8ce8009651215d6bbfda89',
    duos:'6c11d18372dab213b7f24464684dc211eb6b141227fe7b675fe4ccc45512beeb',
    ffa:'1956395432cd9b6e9c07de008897e356af4c2eb60061c3031476711c0c6de3eb',
  };
  for(const format of formats){
    const cup=createCup(42,7,ENTRANTS[0].id,format,false,{size:32});
    assert.equal('nameVersion' in cup,false);
    assert.equal(createHash('sha256').update(JSON.stringify(cup)).digest('hex'),hashes[format]);
    assert.deepEqual(createCup(42,7,ENTRANTS[0].id,format,false,{size:32,nameVersion:undefined}),cup);
  }
});

test('version two changes only display names and preserves deterministic draws and progress',()=>{
  const originals=JSON.stringify(ENTRANTS);
  for(const format of formats)for(const seed of [0,1,42,-1,4294967295,Number.MAX_SAFE_INTEGER]){
    const options={size:32 as const,nameVersion:2 as const};
    const previous=createCup(seed,7,ENTRANTS[0].id,format,false,{size:32});
    const current=createCup(seed,7,ENTRANTS[0].id,format,false,options);
    assert.equal(current.nameVersion,2);
    assert.deepEqual(current,createCup(seed,7,ENTRANTS[0].id,format,false,options));
    assert.deepEqual(withoutNames(current),withoutNames(previous));
    assert.notDeepEqual(current.roster!.map(entry=>entry.name),previous.roster!.map(entry=>entry.name));
    for(const match of previous.matches){
      while(match.winner===null){
        const winner=match.seats[0]!,runnerUp=format==='ffa'?match.seats[1]!:undefined;
        recordGame(previous,match.id,winner,runnerUp);
        recordGame(current,match.id,winner,runnerUp);
      }
    }
    assert.deepEqual(withoutNames(current),withoutNames(previous));
  }
  assert.equal(JSON.stringify(ENTRANTS),originals);
});

test('each pool supplies at least 1024 distinct short Chinese names across seeds',()=>{
  const nicknames=new Set<string>(),teamNames=new Set<string>();
  for(let seed=0;seed<2048;seed++){
    const cup=createCup(seed,7,null,'duos',false,{size:32,nameVersion:2});
    const names=cup.roster!.map(entry=>entry.name),teams=cup.teams!.map(team=>team.name);
    assert.equal(new Set(names).size,32);
    assert.equal(new Set(teams).size,16);
    for(const name of names){assert.match(name,/^[\u4e00-\u9fff]{4,7}$/u);nicknames.add(name);}
    for(const name of teams){assert.match(name,/^[\u4e00-\u9fff]{4,7}$/u);teamNames.add(name);}
  }
  assert.ok(nicknames.size>=1024,'nickname coverage: '+nicknames.size);
  assert.ok(teamNames.size>=1024,'team name coverage: '+teamNames.size);
});

test('versioned naming preserves same-template teammate identities and skins',()=>{
  for(const seed of [0,1,42,2026])for(const entrant of ENTRANTS){
    const options={size:32 as const,teammate:entrant.id};
    const previous=createCup(seed,13,entrant.id,'duos',false,options);
    const current=createCup(seed,13,entrant.id,'duos',false,{...options,nameVersion:2});
    assert.deepEqual(withoutNames(current),withoutNames(previous));
    const members=cupMembers(current,playerSide(current));
    assert.equal(members.length,2);
    assert.notEqual(members[0].id,members[1].id);
    assert.notEqual(members[0].skin,members[1].skin);
    assert.ok(members.every(member=>member.templateId===entrant.id));
  }
});

test('naming version leaves older 12 and 18 entrant formats unchanged',()=>{
  for(const format of ['solo','duos'] as const)for(const legacy of [true,false]){
    const previous=createCup(42,7,null,format,legacy);
    assert.deepEqual(createCup(42,7,null,format,legacy,{nameVersion:2}),previous);
    assert.equal('nameVersion' in previous,false);
  }
});
