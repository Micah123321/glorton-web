import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {ArenaEngine} from './game/engine';
import {createCup, ENTRANTS, cupMembers, playerSide} from './tournament';
import {CupFlow, preferredRound} from './tournament-flow';
import type {CupSeat} from './tournament-battle';

const key='glorton-form-cup-v1';
function fixture(t:TestContext){
  const store=new Map<string,string>();
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>store.get(k)??null,
    setItem:(k:string,v:string)=>store.set(k,v),removeItem:(k:string)=>store.delete(k)}});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else Reflect.deleteProperty(globalThis,'localStorage');});
  const launched:number[]=[];const open=()=>new CupFlow(()=>{},id=>launched.push(id));return {store,open,launched};
}

test('draw and restore a 16-team cup with the same template as the human partner',t=>{
  const {open}=fixture(t),flow=open(),player=ENTRANTS[0].id;
  flow.setup={format:'duos',level:7,player,teammate:player};flow.draw();
  const cup=flow.cup!;assert.equal(cup.teams!.length,16);
  const pair=cupMembers(cup,playerSide(cup));assert.ok(pair.every(e=>e.templateId===player));
  assert.notEqual(pair[0].id,pair[1].id);assert.ok(pair.some(e=>e.id.startsWith('copy-')));
  const restored=open();assert.deepEqual(restored.cup,cup);assert.equal(restored.setup.teammate,player);
});

test('saved runner-up remains on the human route; fifth final game and replay round-trip',async t=>{
  const {store,open,launched}=fixture(t),flow=open();
  const seed=81,draw=createCup(seed,7,null,'ffa',false,{size:32});
  const first=draw.matches.find(m=>m.seats.includes(ENTRANTS[0].id))!;
  const cup=flow.cup=createCup(seed,7,ENTRANTS[0].id,'ffa',false,{size:32});
  const second=first.seats.indexOf(cup.player) as CupSeat, winner=((second+1)%4) as CupSeat;
  flow.record(first.id,winner,undefined,second);assert.equal(preferredRound(cup),4);
  for(const match of cup.matches.filter(m=>m.round===5 && !m.winner))flow.record(match.id,2,undefined,3);
  const restored=open();assert.deepEqual(restored.cup,cup);await restored.go('mine');
  assert.deepEqual(launched,[cup.matches.find(m=>m.round===4 && m.seats.includes(cup.player))!.id]);
  for(const match of cup.matches.filter(m=>m.round!==3 && !m.winner))flow.record(match.id,2,undefined,3);
  const final=cup.matches.at(-1)!;
  for(const slot of [0,1,2,3] as const)flow.record(final.id,slot);
  const replay={v:1 as const,rounds:[{hash:'1234abcd',frames:5,inputs:[],pauses:[]}]};
  flow.record(final.id,3,replay);assert.deepEqual(final.games[4].replay,replay);assert.deepEqual(open().cup,cup);
  const saved=JSON.parse(store.get(key)!);
  for(const bad of [null,first.seats[winner],'not-a-seat']){
    const forged=structuredClone(saved);forged.runnerUps[first.id][0]=bad;
    store.set(key,JSON.stringify(forged));assert.equal(open().cup,null);
  }
});

test('quick repeats at one stock for an ambiguous runner-up then persists both places',async t=>{
  const {open}=fixture(t),flow=open(),cup=flow.cup=createCup(72,7,null,'ffa',false,{size:32});
  const stocks:number[]=[];
  t.mock.method(ArenaEngine.prototype,'step',function(this:ArenaEngine){
    stocks.push(this.config.stocks);this.phase='finished';this.timeMs=300000;
    this.fighters.forEach((f,i)=>Object.assign(f,{stocks:i===3?1:0,eliminatedAtMs:i===0?10:this.config.stocks===3?20:20+i}));
  });
  await flow.go('quick',0);assert.equal(flow.error,'');assert.deepEqual(stocks,[3,1]);
  const m=cup.matches[0];assert.deepEqual(m.qualified,[m.seats[3],m.seats[2]]);
  assert.equal(m.games[0].replay?.rounds.length,2);assert.deepEqual(open().cup,cup);
});
