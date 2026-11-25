import test from 'node:test';
import assert from 'node:assert/strict';
import {ACTIONS,DEFAULT_BINDINGS,InputBuffer,LAPTOP_BINDINGS,loadBindings,loadInputMode,validateBindings} from './input';

const baseActions=['left','right','up','down','punch','special','shield'] as const;
const b=DEFAULT_BINDINGS[0];
test('modern jump and fast fall respond on the press without chord waits',()=>{
 const input=new InputBuffer();input.feed(b.up,true,0);input.feed(b.down,true,0);
 const first=input.sample(0,'modern')[0];assert.equal(first.jump,true);assert.equal(first.jumpPressed,true);assert.equal(first.down,true);
 const held=input.sample(16,'modern')[0];assert.equal(held.jump,true);assert.equal(held.jumpPressed,undefined);assert.equal(held.down,true);
 input.feed(b.up,false,17);input.feed(b.down,false,17);const released=input.sample(17,'modern')[0];assert.equal(released.jump,false);assert.equal(released.down,false);
});
test('modern short taps survive sampling and releases never create another jump',()=>{
 const input=new InputBuffer();input.feed(b.up,true,0);input.feed(b.up,false,1);input.feed(b.down,true,2);input.feed(b.down,false,3);
 const tap=input.sample(16,'modern')[0];assert.equal(tap.jumpPressed,true);assert.equal(tap.jump,true);assert.equal(tap.down,true);assert.equal(input.sample(32,'modern')[0].jump,false);
});
test('opposing modern directions give down priority for specials and keep punches neutral',()=>{
 for(const attack of ['punch','special'] as const){const input=new InputBuffer();[b.up,b.down,b.right,b[attack]].forEach((key,i)=>input.feed(key,true,i));
 const c=input.sample(16,'modern')[0];assert.equal(c[attack],true);assert.equal(c.upModifier,false);assert.equal(!!c.downModifier,attack==='special');assert.ok(!c.superPressed);if(attack==='special')assert.equal(c.superDirection,1);}
});
test('dedicated upper and lower shortcuts override held direction chords in either mode',()=>{
 for(const mode of ['modern','classic'] as const)for(const action of ['upSpecial','downSpecial'] as const){
  const input=new InputBuffer();[b.down,b.right,b[action]].forEach((key,i)=>input.feed(key,true,i));
  const c=input.sample(16,mode)[0];assert.equal(c.specialPressed,true);assert.equal(c.upModifier,action==='upSpecial');assert.equal(c.downModifier,action==='downSpecial');assert.equal(c.superDirection,0);assert.equal(c.superPressed,false);
 }
});
test('super shortcut snapshots direction and supports facing fallback without a down chord',()=>{
 for(const direction of ['left','right',null] as const){const input=new InputBuffer();if(direction)input.feed(b[direction],true,0);input.feed(b.superSpecial,true,1);input.feed(b.superSpecial,false,2);if(direction)input.feed(b[direction],false,3);
 const c=input.sample(16,'modern')[0];assert.equal(c.specialPressed,true);assert.equal(c.superPressed,true);assert.equal(c.superDirection,direction==='left'?-1:direction==='right'?1:0);assert.equal(c.downModifier,false);assert.equal(c.upModifier,false);assert.ok(!input.sample(32,'modern')[0].superPressed);}
});
test('four seats and remapped shortcuts keep independent attack edges and ignore key repeats',()=>{
 const bindings=structuredClone(DEFAULT_BINDINGS);bindings[0].downSpecial='Semicolon';const input=new InputBuffer(bindings);
 bindings.forEach((binding,i)=>input.feed(binding.downSpecial,true,i));const first=input.sample(8,'modern');assert.ok(first.every(c=>c.specialPressed&&c.downModifier&&c.superDirection===0));
 bindings.forEach((binding,i)=>input.feed(binding.downSpecial,true,9+i));assert.ok(input.sample(16,'modern').every(c=>!c.specialPressed));
 input.reset();assert.ok(input.sample(32,'modern').every(c=>!c.special));
});
test('cancel removes pending skill taps and reset clears immediate held directions',()=>{
 const input=new InputBuffer();input.feed(b.superSpecial,true,0);input.cancel(b.superSpecial);assert.ok(!input.sample(16,'modern')[0].superPressed);
 input.feed(b.up,true,17);input.feed(b.down,true,18);input.reset();assert.ok(input.sample(32,'modern').every(c=>!c.jump&&!c.down&&!c.special));
});
test('classic mode still reserves 50ms for jump and 100ms for down chords',()=>{
 const input=new InputBuffer();input.feed(b.up,true,0);input.feed(b.down,true,0);let c=input.sample(0,'classic')[0];assert.equal(c.jump,false);assert.equal(c.down,false);
 c=input.sample(51,'classic')[0];assert.equal(c.jump,true);assert.equal(c.down,false);assert.equal(input.sample(100,'classic')[0].down,true);
});
test('two and four legacy profiles preserve every stored key while filling nonconflicting shortcuts',()=>{
 for(const count of [2,4]){const legacy=DEFAULT_BINDINGS.slice(0,count).map(binding=>Object.fromEntries(baseActions.map(action=>[action,binding[action]])));
 legacy[0].punch='KeyE';legacy[1].shield='KeyQ';const migrated=loadBindings(legacy);assert.ok(validateBindings(migrated));
 legacy.forEach((binding,i)=>baseActions.forEach(action=>assert.equal(migrated[i][action],binding[action])));
 assert.notEqual(migrated[0].upSpecial,'KeyE');assert.notEqual(migrated[0].downSpecial,'KeyQ');assert.deepEqual(loadBindings(migrated),migrated);assert.equal(new Set(migrated.flatMap(binding=>ACTIONS.map(a=>binding[a]))).size,40);}
});
test('four-seat validation covers shortcut collisions, malformed upgrades and pause keys',()=>{
 for(const code of [DEFAULT_BINDINGS[0].superSpecial,'KeyP','Escape']){const bindings=structuredClone(DEFAULT_BINDINGS);bindings[3].upSpecial=code;assert.equal(validateBindings(bindings),false);assert.deepEqual(loadBindings(bindings),DEFAULT_BINDINGS);}
 const partial=structuredClone(DEFAULT_BINDINGS) as Partial<typeof b>[];delete partial[0].upSpecial;assert.deepEqual(loadBindings(partial),DEFAULT_BINDINGS);
 const laptop=structuredClone(DEFAULT_BINDINGS);laptop[1]=structuredClone(LAPTOP_BINDINGS);assert.ok(validateBindings(laptop));assert.ok(Object.values(LAPTOP_BINDINGS).every(key=>!key.startsWith('Numpad')));
 assert.equal(loadInputMode(undefined),'modern');assert.equal(loadInputMode('invalid'),'modern');assert.equal(loadInputMode('classic'),'classic');
});
test('modern up and punch select an uppercut without delaying standalone jump and supports up special after jumping',()=>{
 const input=new InputBuffer();input.feed(b.up,true,0);input.feed(b.punch,true,1);const upper=input.sample(16,'modern')[0];assert.equal(upper.punchPressed,true);assert.equal(upper.upModifier,true);assert.equal(upper.jumpPressed,true);
 input.reset();input.feed(b.up,true,20);assert.equal(input.sample(20,'modern')[0].jumpPressed,true);input.feed(b.special,true,21);const remote=input.sample(22,'modern')[0];assert.equal(remote.specialPressed,true);assert.equal(remote.upModifier,true);assert.equal(remote.jump,false);assert.equal(remote.jumpPressed,false);
});

test('modern special snapshots survive releases and later opposing direction presses',()=>{
 for(const direction of ['up','down'] as const){
  const input=new InputBuffer();input.feed(b[direction],true,0);input.feed(b.special,true,1);input.feed(b.special,false,2);input.feed(b[direction],false,3);input.feed(b[direction==='up'?'down':'up'],true,4);
  const c=input.sample(16,'modern')[0];assert.equal(c.upModifier,direction==='up');assert.equal(c.downModifier,direction==='down');assert.equal(c.specialPressed,true);if(direction==='up'){assert.equal(c.jump,false);assert.equal(c.jumpPressed,false);}
  assert.equal(input.sample(32,'modern')[0].special,false);
 }
});
test('an up-special clears a later same-sample jump edge without changing its snapshot',()=>{
 const input=new InputBuffer();input.feed(b.up,true,0);input.feed(b.special,true,1);input.feed(b.up,false,2);input.feed(b.up,true,3);const c=input.sample(16,'modern')[0];assert.equal(c.upModifier,true);assert.equal(c.jump,false);assert.equal(c.jumpPressed,false);
});
