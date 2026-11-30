import test from 'node:test';
import assert from 'node:assert/strict';
import {createCup} from './tournament';
import {CupFlow} from './tournament-flow';
import {readCupReplay,newReplayRound,readRoundStats} from './tournament-replay';
import {cupStatsTable,cupGameStats} from './tournament-stats-view';

const stats=Array.from({length:4},(_,slot)=>({kills:slot,deaths:3-slot,damage:123.45+slot,assists:slot%2}));
const recording=()=>({v:1 as const,rounds:[{...newReplayRound(),hash:'1234abcd',frames:100,stats:structuredClone(stats)}]});

test('statistics decode as detached finite values; malformed stats do not discard a replay',()=>{
  const input=recording(),decoded=readCupReplay(input)!;
  assert.deepEqual(decoded.rounds[0].stats,stats);input.rounds[0].stats[0].damage=0;
  assert.equal(decoded.rounds[0].stats![0].damage,123.45);
  for(const patch of [{kills:-1},{deaths:0.5},{assists:Infinity},{damage:NaN},{damage:-2},{damage:'15'}]){
    const bad=recording();Object.assign(bad.rounds[0].stats[0],patch);
    assert.equal(readCupReplay(bad)!.rounds[0].stats,undefined);
  }
  assert.equal(readRoundStats([stats[0]]),undefined);
  assert.deepEqual(readRoundStats(stats.slice(0,2)),stats.slice(0,2));
});

test('versioned names and each overtime statistics survive cup save restore',t=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),disk=new Map<string,string>();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>disk.get(key)??null,setItem:(key:string,value:string)=>disk.set(key,value),removeItem:(key:string)=>disk.delete(key)}});
  t.after(()=>{if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else Reflect.deleteProperty(globalThis,'localStorage');});
  const flow=new CupFlow(()=>{},()=>{});flow.setup={format:'ffa',level:7,player:null};flow.draw();
  assert.equal(flow.cup!.nameVersion,2);
  const replay=recording();replay.rounds.push({...newReplayRound(),hash:'abcdef01',frames:20,stats:structuredClone(stats)});
  flow.record(0,2,replay,3);
  const restored=new CupFlow(()=>{},()=>{}).cup!;assert.deepEqual(restored,flow.cup);
  const markup=cupGameStats(restored,restored.matches[0],0);
  assert.ok(markup.includes('加赛 1 数据'));assert.equal((markup.match(/data-stats-seat/g)??[]).length,8);
});

test('quota fallback retains compact statistics then persists results when even summaries exceed quota',t=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');let saved='',limit=Infinity;
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>saved||null,setItem:(_key:string,value:string)=>{if(value.length>limit)throw Error('quota');saved=value;},removeItem:()=>{saved='';}}});
  t.after(()=>{if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else Reflect.deleteProperty(globalThis,'localStorage');});
  const flow=new CupFlow(()=>{},()=>{});flow.cup=createCup(2,7,null,'ffa',false,{size:32,nameVersion:2});
  const large=recording();large.rounds[0].frames=2000;large.rounds[0].pauses=Array.from({length:2000},(_,i)=>i);
  limit=3000;flow.record(0,0,large,1);
  let restored=new CupFlow(()=>{},()=>{}).cup!;
  assert.ok(restored);assert.deepEqual(restored.matches[0].games[0].stats,[stats]);assert.equal(restored.matches[0].games[0].replay,undefined);
  const compact=JSON.parse(saved);delete compact.stats;limit=JSON.stringify(compact).length+100;
  flow.record(1,0,large,1);restored=new CupFlow(()=>{},()=>{}).cup!;
  assert.equal(restored.matches[0].winner,flow.cup.matches[0].winner);assert.equal(restored.matches[1].winner,flow.cup.matches[1].winner);
});

test('stats table keeps individual slots, escapes names and distinguishes absent historical data',()=>{
  const cup=createCup(2,7,null,'duos',false,{size:32,nameVersion:2}),match=cup.matches[0];
  cup.roster![0].name='<script>bad</script>';
  const rows=match.seats.flatMap(id=>cup.teams!.find(team=>team.id===id)!.members);
  const entrant=cup.roster!.find(e=>e.id===rows[0])!;entrant.name='<img onerror=x>';
  const html=cupStatsTable(cup,match,stats);
  assert.equal((html.match(/data-stats-seat/g)??[]).length,4);
  assert.ok(html.includes('&lt;img onerror=x&gt;'));assert.ok(!html.includes('<img onerror=x>'));
  assert.ok(html.includes('123.5'));assert.ok(html.includes('助攻'));
  assert.ok(cupStatsTable(cup,match,undefined).includes('尚未记录'));
  assert.ok(cupStatsTable(cup,match,stats.slice(0,2)).includes('尚未记录'));
});
