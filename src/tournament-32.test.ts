import test from 'node:test';
import assert from 'node:assert/strict';
import {createCup,cupEntrants,cupMembers,cupParents,cupSideName,ENTRANTS,playerSide,recordGame,roundNames,type Cup,type CupFormat} from './tournament';

const formats:CupFormat[]=['solo','duos','ffa'];
function newCup(format:CupFormat,seed=42):Cup {return createCup(seed,7,ENTRANTS[0].id,format,false,{size:32});}
function finishFeeders(cup:Cup):void {
  for(const match of cup.matches.slice(0,-1)){
    assert.ok(match.seats.every(seat=>typeof seat==='string'));
    const winner=match.seats.at(-1)!,runnerUp=match.seats[0]!;
    recordGame(cup,match.id,winner,cup.format==='ffa'?runnerUp:undefined);
    assert.equal(match.winner,winner);
    if(cup.format==='ffa')assert.deepEqual(match.qualified,[winner,runnerUp]);
  }
}
function rejectsWithoutMutation(cup:Cup,id:number,winner:string,runnerUp?:string):void {
  const before=structuredClone(cup);
  assert.throws(()=>recordGame(cup,id,winner,runnerUp));
  assert.deepEqual(cup,before);
}

test('32 entrant rosters retain every template and use stable unique IDs and nicknames',()=>{
  const original=structuredClone(ENTRANTS);
  for(const format of formats)for(const seed of [0,1,42,-1,4294967295]){
    const cup=newCup(format,seed),roster=cupEntrants(cup);
    assert.equal(cup.rosterSize,32);
    assert.equal(roster.length,32);
    assert.deepEqual(cup,newCup(format,seed));
    assert.deepEqual(roster.slice(0,18).map(entrant=>entrant.id),ENTRANTS.map(entrant=>entrant.id));
    assert.equal(new Set(roster.map(entrant=>entrant.id)).size,32);
    assert.equal(new Set(roster.map(entrant=>entrant.name)).size,32);
    assert.equal(roster.filter(entrant=>!ENTRANTS.some(template=>template.id===entrant.id)).length,14);
    for(const template of ENTRANTS){
      const group=roster.filter(entrant=>entrant.templateId===template.id);
      assert.ok(group.length>=1);
      assert.equal(new Set(group.map(entrant=>entrant.skin)).size,group.length);
      for(const entrant of group){
        assert.equal(entrant.character,template.character);
        assert.equal(entrant.form,template.form);
        assert.ok(['red','blue','green','orange'].includes(entrant.skin!));
        assert.notEqual(entrant.name,template.name);
      }
    }
  }
  assert.deepEqual(ENTRANTS,original);
  assert.notDeepEqual(newCup('solo',42).roster,newCup('solo',43).roster);
  const cup=newCup('solo'),copy=cupEntrants(cup)[18];
  assert.deepEqual(cupMembers(cup,copy.id),[copy]);
  assert.equal(cupSideName(cup,copy.id),copy.name);
  assert.equal(playerSide(cup),ENTRANTS[0].id);
  assert.equal(cupEntrants(createCup(42,7,null)),ENTRANTS);
});

test('each template can be its own requested AI teammate without merging entrant identities',()=>{
  for(const seed of [0,1,42,2026])for(const template of ENTRANTS){
    const options={size:32 as const,teammate:template.id};
    const cup=createCup(seed,13,template.id,'duos',false,options);
    const members=cupMembers(cup,playerSide(cup));
    assert.equal(cup.teammate,template.id);
    assert.equal(members.length,2);
    assert.notEqual(members[0].id,members[1].id);
    assert.ok(members.some(member=>member.id===template.id));
    assert.ok(members.every(member=>member.templateId===template.id));
    assert.notEqual(members[0].skin,members[1].skin);
    assert.deepEqual(cup,createCup(seed,13,template.id,'duos',false,options));
    assert.equal(new Set(cup.teams!.flatMap(team=>team.members)).size,32);
  }
});

test('a different requested teammate is paired with the original player ID',()=>{
  for(const player of ENTRANTS)for(const teammate of ENTRANTS){
    const cup=createCup(19,7,player.id,'duos',false,{size:32,teammate:teammate.id});
    const members=cupMembers(cup,playerSide(cup));
    assert.ok(members.some(member=>member.id===player.id));
    assert.ok(members.some(member=>member.id!==player.id&&member.templateId===teammate.id));
    assert.equal(cup.teams!.flatMap(team=>team.members).length,32);
  }
});

test('duos have sixteen fixed teams with distinct seeded Chinese names',()=>{
  const cup=newCup('duos'),teams=structuredClone(cup.teams);
  assert.equal(cup.teams!.length,16);
  assert.equal(new Set(cup.teams!.map(team=>team.id)).size,16);
  assert.equal(new Set(cup.teams!.map(team=>team.name)).size,16);
  assert.ok(cup.teams!.every(team=>/^[\u4e00-\u9fff]+$/.test(team.name)&&!team.name.includes('+')));
  assert.equal(new Set(cup.teams!.flatMap(team=>team.members)).size,32);
  assert.deepEqual(newCup('duos').teams,teams);
  assert.notDeepEqual(newCup('duos',43).teams,teams);
  for(const team of cup.teams!){
    assert.deepEqual(cupMembers(cup,team.id).map(member=>member.id),team.members);
    assert.equal(cupSideName(cup,team.id),team.name);
  }
  finishFeeders(cup);
  assert.deepEqual(cup.teams,teams);
});

for(const format of formats)test(format+' has the expected 32 entrant bracket and a complete playable path',()=>{
  const cup=newCup(format),ffa=format==='ffa';
  const count=format==='solo'?31:15;
  assert.equal(cup.matches.length,count);
  assert.deepEqual(cup.matches.map(match=>match.id),Array.from({length:count},(_,id)=>id));
  assert.deepEqual(cup.matches.map(match=>match.round),format==='solo'?
    [...Array(16).fill(5),...Array(8).fill(4),...Array(4).fill(1),2,2,3]:ffa?
      [...Array(8).fill(5),...Array(4).fill(4),1,1,3]:[...Array(8).fill(4),...Array(4).fill(1),2,2,3]);
  assert.ok(cup.matches.every(match=>match.seats.length===(ffa?4:2)));
  const occupied=cup.matches.flatMap(match=>match.seats).filter(seat=>seat!==null);
  assert.equal(occupied.length,format==='duos'?16:32);
  assert.equal(new Set(occupied).size,occupied.length);
  const stages=cup.matches.map(match=>[...match.stages]);
  finishFeeders(cup);
  const final=cup.matches.at(-1)!;
  assert.ok(final.seats.every(Boolean));
  assert.equal(new Set(final.seats).size,ffa?4:2);
  const scores=ffa?[0,1,2,3,2]:[0,1,0];
  for(const [index,side] of scores.entries()){
    recordGame(cup,final.id,final.seats[side]!);
    assert.equal(final.winner,index===scores.length-1?final.seats[side]:null);
  }
  assert.equal(final.games.length,scores.length);
  assert.equal(cup.matches.reduce((sum,match)=>sum+match.games.length,0),count-1+scores.length);
  assert.deepEqual(cup.matches.map(match=>match.stages),stages);
  rejectsWithoutMutation(cup,final.id,final.seats[0]!);
});

test('FFA sends first and second into distinct seats and exposes each parent once',()=>{
  const cup=newCup('ffa');
  assert.deepEqual(cupParents(cup,8),[0,1]);
  assert.deepEqual(cupParents(cup,12),[8,9]);
  assert.deepEqual(cupParents(cup,14),[12,13]);
  for(const id of [-1,15,0.5,NaN,Infinity])assert.deepEqual(cupParents(cup,id),[]);
  const first=cup.matches[0],second=cup.matches[1];
  recordGame(cup,1,second.seats[2]!,second.seats[3]!);
  assert.deepEqual(cup.matches[8].seats,[null,null,second.seats[2],second.seats[3]]);
  recordGame(cup,0,first.seats[3]!,first.seats[1]!);
  assert.deepEqual(first.qualified,[first.seats[3],first.seats[1]]);
  assert.deepEqual(first.games,[{winner:first.seats[3],runnerUp:first.seats[1],stage:first.stages[0]}]);
  assert.deepEqual(cup.matches[8].seats,[first.seats[3],first.seats[1],second.seats[2],second.seats[3]]);
  for(const match of cup.matches.slice(2,-1))recordGame(cup,match.id,match.seats[0]!,match.seats[1]!);
  assert.deepEqual(cup.matches[14].seats,[...cup.matches[12].qualified!,...cup.matches[13].qualified!]);
});

test('FFA final clinches on wins only, supports five games and accepts an optional runner-up',()=>{
  const cup=newCup('ffa');
  finishFeeders(cup);
  const final=cup.matches.at(-1)!;
  for(const [index,side] of [0,1,2,3,3].entries()){
    recordGame(cup,final.id,final.seats[side]!,final.seats[(side+1)%4]!);
    assert.equal(final.winner,index===4?final.seats[3]:null);
    assert.equal(final.games[index].runnerUp,final.seats[(side+1)%4]);
  }
  assert.deepEqual(final.qualified,[final.seats[3]]);
  const quick=newCup('ffa');
  finishFeeders(quick);
  const quickFinal=quick.matches.at(-1)!;
  recordGame(quick,quickFinal.id,quickFinal.seats[1]!);
  recordGame(quick,quickFinal.id,quickFinal.seats[1]!);
  assert.equal(quickFinal.winner,quickFinal.seats[1]);
  assert.equal(quickFinal.games.length,2);
});

test('all new schedules avoid adjacent map repeats through the final series',()=>{
  for(let seed=0;seed<128;seed++)for(const format of formats){
    const cup=newCup(format,seed),maps=cup.matches.flatMap(match=>match.stages);
    for(let i=1;i<maps.length;i++)assert.notEqual(maps[i],maps[i-1]);
    assert.ok(cup.matches.slice(0,-1).every(match=>match.stages.length===1));
    const final=cup.matches.at(-1)!;
    assert.equal(final.stages.length,format==='ffa'?5:3);
    assert.equal(new Set(final.stages.slice(0,4)).size,format==='ffa'?4:3);
  }
  assert.equal(roundNames[3],'决赛');
  assert.equal(roundNames[4],'十六强赛');
  assert.equal(roundNames[1],'八强赛');
  assert.equal(roundNames[5],'三十二强赛');
});

test('invalid FFA results and unavailable destination seats leave the cup untouched',()=>{
  const cup=newCup('ffa'),match=cup.matches[0],winner=match.seats[0]!;
  for(const id of [-1,15,NaN,0.5])rejectsWithoutMutation(cup,id,winner,match.seats[1]!);
  for(const runnerUp of [undefined,winner,'unknown',cup.matches[1].seats[0]!])rejectsWithoutMutation(cup,0,winner,runnerUp);
  rejectsWithoutMutation(cup,0,'unknown',match.seats[1]!);
  rejectsWithoutMutation(cup,8,winner,match.seats[1]!);
  for(const seat of [0,1]){
    const blocked=newCup('ffa');
    blocked.matches[8].seats[seat]=blocked.matches[1].seats[0];
    rejectsWithoutMutation(blocked,0,blocked.matches[0].seats[0]!,blocked.matches[0].seats[1]!);
  }
  const invalidStage=newCup('ffa');
  invalidStage.matches[0].stages=[];
  rejectsWithoutMutation(invalidStage,0,invalidStage.matches[0].seats[0]!,invalidStage.matches[0].seats[1]!);
  recordGame(cup,0,winner,match.seats[1]!);
  rejectsWithoutMutation(cup,0,winner,match.seats[1]!);
  const finalists=newCup('ffa');
  finishFeeders(finalists);
  const final=finalists.matches.at(-1)!;
  rejectsWithoutMutation(finalists,final.id,final.seats[0]!,final.seats[0]!);
  rejectsWithoutMutation(finalists,final.id,final.seats[0]!,'unknown');
});

test('legacy calls retain 18 or 12 entrants and the original seed-42 draw and maps',()=>{
  for(const format of ['solo','duos'] as const)for(const legacy of [false,true]){
    const cup=createCup(42,7,ENTRANTS[0].id,format,legacy);
    assert.equal(cup.matches.length,(legacy?12:18)/(format==='duos'?2:1)-1);
    assert.equal(cup.roster,undefined);
    assert.equal(cup.rosterSize,undefined);
    assert.deepEqual(cup,createCup(42,7,ENTRANTS[0].id,format,legacy,{}));
    finishFeeders(cup);
    const final=cup.matches.at(-1)!;
    recordGame(cup,final.id,final.seats[0]!);
    recordGame(cup,final.id,final.seats[1]!);
    recordGame(cup,final.id,final.seats[0]!);
    assert.equal(final.winner,final.seats[0]);
    assert.ok(cup.matches.every(match=>match.games.every(game=>!('runnerUp' in game))));
  }
  const legacy=createCup(42,7,ENTRANTS[0].id,'solo',true);
  assert.deepEqual(legacy.matches.slice(0,4).map(match=>match.seats),[
    ['peach:classic','strawberry:classic'],['aubergine:classic','default:magnetic_core'],
    ['peach:demolition','strawberry:thorn_queen'],['default:classic','trash:classic'],
  ]);
  assert.deepEqual(legacy.matches.map(match=>match.stages),[
    ['mogadishu'],['rooftop'],['b52'],['space'],['b52'],['space'],['mogadishu'],['rooftop'],['mogadishu'],['space'],
    ['b52','mogadishu','rooftop'],
  ]);
});

test('creation validates player, teammate, format and explicit roster size',()=>{
  assert.throws(()=>createCup(1,7,'unknown','solo',false,{size:32}));
  assert.throws(()=>createCup(1,7,ENTRANTS[0].id,'duos',false,{size:32,teammate:'unknown'}));
  assert.throws(()=>createCup(1,7,null,'solo',false,{size:16 as 32}));
  assert.throws(()=>createCup(1,7,null,'other' as CupFormat,false,{size:32}));
  assert.throws(()=>createCup(1,7,null,'ffa'));
  const spectator=createCup(1,7,null,'duos',false,{size:32,teammate:ENTRANTS[0].id});
  assert.equal(playerSide(spectator),null);
  assert.equal(cupEntrants(spectator).length,32);
});
