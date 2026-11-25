import test from 'node:test';
import assert from 'node:assert/strict';
import {InputBuffer,DEFAULT_BINDINGS,validateBindings,LAPTOP_BINDINGS,loadBindings} from './input';
test('classic combination uses event timestamps even when sampled late',()=>{const b=new InputBuffer();b.feed('KeyW',true,100);b.feed('KeyK',true,149);const v=b.sample(175)[0];assert.equal(v.special,true);assert.equal(v.upModifier,true);assert.equal(v.jump,false);assert.equal(b.sample(200)[0].jump,true);});
test('held jump repeats after the classic window and release emits one last request',()=>{const b=new InputBuffer();b.feed('KeyW',true,0);assert.equal(b.sample(50)[0].jump,false);assert.equal(b.sample(75)[0].jump,true);assert.equal(b.sample(100)[0].jump,true);b.feed('KeyW',false,105);assert.equal(b.sample(125)[0].jump,true);assert.equal(b.sample(150)[0].jump,false);});
test('short tap release jumps and key repeats do not attack repeatedly',()=>{const b=new InputBuffer();b.feed('KeyW',true,0);b.feed('KeyW',false,20);b.feed('KeyJ',true,22);assert.equal(b.sample(25)[0].jump,true);b.feed('KeyJ',true,40);assert.equal(b.sample(50)[0].punch,false);});
test('players are independent and reset clears held controls',()=>{const b=new InputBuffer();b.feed('KeyD',true,0);b.feed('Numpad1',true,0);let v=b.sample(25);assert.equal(v[0].right,true);assert.equal(v[0].special,false);assert.equal(v[1].special,true);b.reset();v=b.sample(50);assert.equal(v[0].right,false);assert.equal(v[1].special,false);});
test('50ms combinations remain directional while later attacks are ordinary and jump stays held',()=>{
 for(const key of ['KeyJ','KeyK'])for(const delay of [50,51]){
  const b=new InputBuffer();b.feed('KeyW',true,0);b.feed(key,true,delay);
  const v=b.sample(75)[0];assert.equal(v.upModifier,delay===50);assert.equal(v.jump,key==='KeyJ'||delay===51);
  assert.equal(key==='KeyJ'?v.punch:v.special,true);
  b.feed(key,true,90);const held=b.sample(100)[0];assert.equal(held.jump,true);assert.equal(held.punch,false);assert.equal(held.special,false);
 }
});
test('reset cancels pending and held jump requests for every player',()=>{
 const b=new InputBuffer();for(const binding of DEFAULT_BINDINGS)b.feed(binding.up,true,0);
 assert.ok(b.sample(75).every(v=>v.jump));assert.ok(b.sample(100).every(v=>v.jump));
 b.reset();assert.ok(b.sample(125).every(v=>!v.jump));
});
test('bindings reject duplicates and reserved pause keys',()=>{assert.ok(validateBindings(DEFAULT_BINDINGS));assert.ok(validateBindings([DEFAULT_BINDINGS[0],LAPTOP_BINDINGS]));assert.equal(validateBindings([DEFAULT_BINDINGS[0],DEFAULT_BINDINGS[0]]),false);assert.equal(validateBindings([DEFAULT_BINDINGS[0],{...LAPTOP_BINDINGS,punch:'KeyP'}]),false);});

test('legacy custom keys survive migration even when P3/P4 defaults collide',()=>{
 const legacy=[{...DEFAULT_BINDINGS[0],punch:'KeyV'},{...LAPTOP_BINDINGS,shield:'Digit8'}];
 const migrated=loadBindings(legacy);assert.deepEqual(migrated.slice(0,2),legacy);assert.notEqual(migrated[2].left,'KeyV');assert.notEqual(migrated[3].up,'Digit8');assert.ok(validateBindings(migrated));assert.deepEqual(loadBindings(migrated),migrated);
});
test('four simultaneous controls preserve per-seat edge and modifier state',()=>{
 const b=new InputBuffer();['KeyD','ArrowLeft','KeyG','Digit8'].forEach(k=>b.feed(k,true,0));b.feed('KeyY',true,35);b.feed('Digit8',false,42);
 const v=b.sample(60);assert.equal(v.length,4);assert.ok(v[0].right&&v[1].left&&v[2].special&&v[2].upModifier&&v[3].jump);assert.equal(v[2].jump,false);assert.equal(v[3].upModifier,false);
 b.reset();assert.ok(b.sample(100).every(p=>Object.values(p).every(v=>!v)));
});
test('invalid or partial storage resets all four profiles without aliasing defaults',()=>{
 const bad=structuredClone(DEFAULT_BINDINGS);bad[3].up=bad[0].up;assert.equal(validateBindings(bad),false);assert.equal(validateBindings(Array(4)),false);
 const fixed=loadBindings(bad);assert.deepEqual(fixed,DEFAULT_BINDINGS);fixed[3].up='KeyX';assert.notEqual(DEFAULT_BINDINGS[3].up,'KeyX');
});
