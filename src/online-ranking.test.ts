import {test} from 'node:test';
import assert from 'node:assert/strict';
import {STEP_MS} from './game/model';
import {reconcileOnlineEliminations,confirmedRankingHistory,stockRankingOrder,type ConfirmedRankingSnapshot} from './online-ranking';

const ms=(frame:number)=>frame*STEP_MS;

const snapshot=(frame:number,stocks:number[]):ConfirmedRankingSnapshot=>({frame,fighters:stocks.map(stocks=>({stocks}))});
const ranks=(stocks:number[],eliminations:readonly (number|undefined)[])=>stocks.map((stocks,seat)=>({seat,order:stockRankingOrder(stocks,eliminations[seat])})).sort((a,b)=>b.order-a.order||a.seat-b.seat).map(row=>row.seat);

test('three-player confirmed knockout order survives a later snapshot and yields first, second, third',()=>{
  const first=reconcileOnlineEliminations([], [snapshot(0,[1,1,1]),snapshot(20,[1,0,1])]);
  const final=reconcileOnlineEliminations(first,[snapshot(30,[1,0,0]),snapshot(40,[1,0,0])]);
  assert.deepEqual(final,[undefined,ms(20),ms(30)]);
  assert.deepEqual(ranks([1,0,0],final),[0,2,1]);
  assert.deepEqual(first,[undefined,ms(20),undefined]);
});

test('a correcting snapshot resurrects a fighter and replay rebuilds the reversed knockout order',()=>{
  const original=reconcileOnlineEliminations([],[snapshot(20,[1,0,1]),snapshot(30,[1,0,0])]);
  const restored=reconcileOnlineEliminations(original,[snapshot(10,[1,1,1])]);
  assert.deepEqual(restored,[undefined,undefined,undefined]);
  const corrected=reconcileOnlineEliminations(restored,[snapshot(20,[1,1,0]),snapshot(30,[1,0,0])]);
  assert.deepEqual(corrected,[undefined,ms(30),ms(20)]);
  assert.deepEqual(ranks([1,0,0],corrected),[0,1,2]);
});

test('same-frame correction clears a false elimination and a rejoined dead fighter stays below survivors',()=>{
  const initial=reconcileOnlineEliminations([],[snapshot(50,[0,1,0])]);
  const corrected=reconcileOnlineEliminations(initial,[snapshot(50,[1,1,0])]);
  assert.deepEqual(corrected,[undefined,undefined,ms(50)]);
  assert.deepEqual(ranks([0,1,0],[]),[1,0,2]);
  assert.deepEqual(ranks([0,1,0],initial),[1,0,2]);
});

test('replaying the retained confirmed window corrects historical order without moving older knockouts',()=>{
  const original=reconcileOnlineEliminations([],[snapshot(5,[0,1,1]),snapshot(25,[0,0,1])]);
  const corrected=reconcileOnlineEliminations(original,[snapshot(10,[0,1,1]),snapshot(20,[0,1,0]),snapshot(30,[0,0,0])]);
  assert.deepEqual(corrected,[ms(5),ms(30),ms(20)]);
  assert.deepEqual(ranks([0,0,0],corrected),[1,2,0]);
});

test('relay predictions beyond the server frontier and history awaiting sync do not record knockouts',()=>{
  const states=new Map([snapshot(4,[1,1,1]),snapshot(5,[1,0,1]),snapshot(6,[1,0,0])].map(state=>[state.frame,state]));
  const session={confirmedFrame:4,visualFrame:6,needsSync:false,visualState:(frame:number)=>states.get(frame)};
  assert.deepEqual(reconcileOnlineEliminations([],confirmedRankingHistory(session,0,120)),[undefined,undefined,undefined]);
  session.confirmedFrame=5;
  assert.deepEqual(reconcileOnlineEliminations([],confirmedRankingHistory(session,0,120)),[undefined,ms(5),undefined]);
  session.needsSync=true;
  assert.deepEqual(confirmedRankingHistory(session,0,120),[]);
});

test('corrected confirmed history removes an earlier predicted death and excludes pre-snapshot states',()=>{
  const states=new Map([snapshot(4,[1,1,1]),snapshot(5,[1,1,1]),snapshot(6,[1,1,0])].map(state=>[state.frame,state]));
  const session={confirmedFrame:6,visualFrame:8,needsSync:false,visualState:(frame:number)=>states.get(frame)};
  const corrected=reconcileOnlineEliminations([undefined,ms(5),undefined],confirmedRankingHistory(session,4,120));
  assert.deepEqual(corrected,[undefined,undefined,ms(6)]);
  assert.deepEqual(confirmedRankingHistory(session,6,120).map(state=>state.frame),[6]);
});

test('a first reconnect snapshot carries distinct authoritative knockouts and is idempotent',()=>{
  const final:ConfirmedRankingSnapshot={frame:900,fighters:[{stocks:1},{stocks:0,eliminatedAtMs:750.25},{stocks:0,eliminatedAtMs:125.5}]};
  const expected=[undefined,750.25,125.5];
  const first=reconcileOnlineEliminations([],[final]);
  assert.deepEqual(first,expected);
  assert.deepEqual(ranks([1,0,0],first),[0,1,2]);
  assert.deepEqual(reconcileOnlineEliminations(first,[final,final]),expected);
  assert.deepEqual(reconcileOnlineEliminations([undefined,ms(800),ms(850)],[final]),expected);
});

test('authoritative corrections replace timestamps and resurrection clears them before replay',()=>{
  const initial:ConfirmedRankingSnapshot={frame:80,fighters:[{stocks:1},{stocks:0,eliminatedAtMs:400},{stocks:0,eliminatedAtMs:300}]};
  const original=reconcileOnlineEliminations([],[initial]);
  const correction:ConfirmedRankingSnapshot={frame:80,fighters:[{stocks:1},{stocks:1,eliminatedAtMs:400},{stocks:0,eliminatedAtMs:200}]};
  const restored=reconcileOnlineEliminations(original,[correction]);
  assert.deepEqual(restored,[undefined,undefined,200]);
  const replay:ConfirmedRankingSnapshot={frame:90,fighters:[{stocks:1},{stocks:0,eliminatedAtMs:250},{stocks:0,eliminatedAtMs:200}]};
  assert.deepEqual(reconcileOnlineEliminations(restored,[replay]),[undefined,250,200]);
});

test('legacy observations and authoritative times share milliseconds, including zero and invalid fallback',()=>{
  const mixed:ConfirmedRankingSnapshot={frame:60,fighters:[{stocks:0},{stocks:0,eliminatedAtMs:300},{stocks:1}]};
  const times=reconcileOnlineEliminations([],[mixed]);
  assert.deepEqual(times,[ms(60),300,undefined]);
  assert.deepEqual(ranks([0,0,1],times),[2,0,1]);
  const invalid:ConfirmedRankingSnapshot={frame:70,fighters:[{stocks:0,eliminatedAtMs:NaN},{stocks:0,eliminatedAtMs:-1},{stocks:0,eliminatedAtMs:0}]};
  assert.deepEqual(reconcileOnlineEliminations([],[invalid]),[ms(70),ms(70),0]);
});
