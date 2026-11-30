import test from 'node:test';
import assert from 'node:assert/strict';
import {TouchInput,detectsTouchDevice,mergeControls} from './touch-input';
import {InputBuffer} from './input';
import {idleInput} from './game/model';

test('touch detection supports phones, coarse pointers and iPad desktop mode without enabling a desktop browser',()=>{
 assert.equal(detectsTouchDevice(false,0,'Mozilla Windows Chrome','Win32'),false);
 assert.equal(detectsTouchDevice(true,1,'Mozilla Android','Linux'),true);
 assert.equal(detectsTouchDevice(false,5,'Mozilla iPhone','iPhone'),true);
 assert.equal(detectsTouchDevice(false,5,'Mozilla Macintosh','MacIntel'),true);
 assert.equal(detectsTouchDevice(false,0,'Mozilla Macintosh','MacIntel'),false);
});
test('independent fingers combine movement, shielding and attack without releasing each other',()=>{
 const input=new TouchInput();input.press(1,0,'right',10);input.press(2,0,'shield',11);input.press(3,0,'punch',12);
 let controls=input.sample(20)[0];assert.equal(controls.right,true);assert.equal(controls.shield,true);assert.equal(controls.punch,true);
 input.release(3,21);controls=input.sample(30)[0];assert.equal(controls.punch,false);assert.equal(controls.right,true);assert.equal(controls.shield,true);
 input.release(1,31);assert.equal(input.sample(40)[0].right,false);assert.equal(input.sample(40)[0].shield,true);
});
test('two fingers on the same movement key keep it held until the final release',()=>{
 const input=new TouchInput();input.press(1,0,'left',1);input.press(2,0,'left',2);input.release(1,3);assert.equal(input.sample(10)[0].left,true);input.release(2,11);assert.equal(input.sample(20)[0].left,false);
});
test('short touch taps survive between simulation frames and fire only once',()=>{
 const input=new TouchInput();input.press(1,0,'punch',1);input.release(1,2);assert.equal(input.sample(16)[0].punch,true);assert.equal(input.sample(32)[0].punch,false);
 input.press(2,0,'special',33);assert.equal(input.sample(48)[0].special,true);assert.equal(input.sample(64)[0].special,false);
});
for(const action of ['upSpecial','downSpecial'] as const)test(action+' is a single attack pulse with no lingering jump or drop',()=>{
 const input=new TouchInput();input.press(1,0,action,5);input.release(1,6);const first=input.sample(16)[0];assert.equal(first.special,true);assert.equal(first.upModifier,action==='upSpecial');assert.equal(first.downModifier,action==='downSpecial');assert.equal(first.jump,false);assert.equal(first.down,false);assert.deepEqual(input.sample(32)[0],idleInput());
});
test('touch movement responds immediately without classic attack chord delays',()=>{
 const input=new TouchInput();input.press(1,0,'down',0);assert.equal(input.sample(1)[0].down,true);input.press(2,0,'special',2);const c=input.sample(3)[0];assert.equal(c.special,true);assert.equal(c.downModifier,true);assert.equal(c.down,true);
 input.reset();input.press(1,0,'up',0);const jump=input.sample(1)[0];assert.equal(jump.jump,true);assert.equal(jump.jumpPressed,true);
});
test('up taps jump and holding jump retains the existing delayed second-jump behavior',()=>{
 const input=new TouchInput();input.press(1,0,'up',0);input.release(1,10);assert.equal(input.sample(16)[0].jump,true);assert.equal(input.sample(32)[0].jump,false);input.press(2,0,'up',33);assert.equal(input.sample(100)[0].jump,true);assert.equal(input.sample(120)[0].jump,true);
});
test('reset discards all touch state and queued skills while unknown releases are harmless',()=>{
 const input=new TouchInput();input.press(1,0,'right',0);input.press(2,0,'downSpecial',1);input.reset();input.release(1,2);input.release(999,3);assert.deepEqual(input.sample(16),[idleInput(),idleInput(),idleInput(),idleInput()]);
});
test('virtual controls target the chosen human seat without changing keyboard state',()=>{
 const touch=new TouchInput(),keyboard=new InputBuffer();keyboard.feed('KeyD',true,0);touch.press(1,2,'punch',1);const physical=keyboard.sample(16),virtual=touch.sample(16);assert.equal(virtual[0].punch,false);assert.equal(mergeControls(physical[2],virtual[2]).punch,true);assert.equal(mergeControls(physical[0],virtual[0]).right,true);touch.reset();assert.equal(keyboard.sample(32)[0].right,true);
});
test('pointer transfer releases the original direction before holding the next',()=>{
 const input=new TouchInput();input.press(1,0,'left',0);input.cancel(1);input.press(1,0,'right',20);const out=input.sample(32)[0];assert.equal(out.left,false);assert.equal(out.right,true);
});
for(const action of ['left','right','shield'] as const)test('a very short '+action+' tap survives a single frame and then releases',()=>{
 const input=new TouchInput();input.press(1,0,action,1);input.release(1,2);assert.equal(input.sample(16)[0][action],true);assert.equal(input.sample(32)[0][action],false);
});
test('cancelled pointers discard buffered shortcuts and movement without cancelling another finger',()=>{
 const input=new TouchInput();input.press(1,0,'upSpecial',1);input.press(2,0,'left',2);input.press(3,0,'shield',3);input.cancel(1);input.cancel(2);const out=input.sample(16)[0];assert.equal(out.special,false);assert.equal(out.left,false);assert.equal(out.shield,true);input.cancel(3);assert.equal(input.sample(32)[0].shield,false);
});

for(const facing of [-1,1] as const)test('ultimate shortcut snapshots facing '+facing+' and emits one pulse without movement',()=>{
 const input=new TouchInput();input.press(1,0,'superSpecial',1,facing);input.release(1,2);const c=input.sample(16)[0];assert.equal(c.special,true);assert.equal(c.specialPressed,true);assert.equal(c.downModifier,true);assert.equal(c.superDirection,facing);assert.equal(c.left,false);assert.equal(c.right,false);assert.equal(c.down,false);assert.equal(c.jump,false);assert.deepEqual(input.sample(32)[0],idleInput());
});
for(const direction of ['left','right'] as const)test('ultimate snapshots held '+direction+' before release or direction changes',()=>{
 const input=new TouchInput();input.press(1,2,direction,1);input.press(2,2,'superSpecial',2,direction==='left'?1:-1);input.release(1,3);input.press(3,2,direction==='left'?'right':'left',4);const c=input.sample(16)[2];assert.equal(c.superDirection,direction==='left'?-1:1);assert.equal(c.specialPressed,true);assert.equal(input.sample(32)[2].special,false);
});
test('ultimate hold does not repeat and simultaneous directional holds use facing',()=>{
 const input=new TouchInput();input.press(1,0,'left',1);input.press(2,0,'right',2);input.press(3,0,'superSpecial',3,-1);assert.equal(input.sample(16)[0].superDirection,-1);assert.equal(input.sample(32)[0].special,false);input.release(3,33);input.press(4,0,'superSpecial',34,1);assert.equal(input.sample(48)[0].superDirection,1);
});
test('cancel and reset discard queued ultimate without releasing another finger',()=>{
 const input=new TouchInput();input.press(1,0,'right',1);input.press(2,0,'superSpecial',2);input.cancel(2);let c=input.sample(16)[0];assert.equal(c.special,false);assert.equal(c.right,true);input.press(3,0,'superSpecial',17);input.reset();assert.deepEqual(input.sample(32)[0],idleInput());
});
test('ultimate shortcut preserves its direction when merged with physical movement',()=>{
 const input=new TouchInput();input.press(1,0,'superSpecial',1,-1);const c=mergeControls({...idleInput(),right:true},input.sample(16)[0]);assert.equal(c.superDirection,-1);assert.equal(c.downModifier,true);assert.equal(c.specialPressed,true);
});

test('ultimate touch holds track every pointer through release, cancellation and reset',()=>{
 const input=new TouchInput();input.press(1,0,'superSpecial',1);input.press(2,0,'superSpecial',2);let c=input.sample(16)[0];assert.equal(c.superHeld,true);assert.equal(c.superPressed,true);
 input.release(1,17);c=input.sample(32)[0];assert.equal(c.superHeld,true);assert.equal(c.special,false);input.cancel(2);assert.deepEqual(input.sample(48)[0],idleInput());
 input.press(3,0,'superSpecial',49);input.cancel(3);assert.deepEqual(input.sample(64)[0],idleInput());
 input.press(4,0,'superSpecial',65);input.release(4,66);c=input.sample(80)[0];assert.equal(c.superPressed,true);assert.equal(c.superHeld,false);assert.equal(mergeControls(idleInput(),c).superHeld,false);
 input.press(5,2,'superSpecial',100);assert.deepEqual(input.sample(96)[2],idleInput());assert.equal(input.sample(112)[2].superHeld,true);input.reset();assert.deepEqual(input.sample(128),Array.from({length:4},idleInput));
});
test('touch physical aim and ultimate chord holds use final pointer state rather than buffered taps',()=>{
 const input=new TouchInput();input.press(1,0,'down',1);input.press(2,0,'right',2);input.press(3,0,'special',3);let c=input.sample(16)[0];assert.equal(c.aimDown,true);assert.equal(c.superHeld,true);assert.equal(c.superDirection,1);
 input.release(3,17);input.press(4,0,'up',18);c=input.sample(32)[0];assert.equal(c.aimUp,true);assert.equal(c.aimDown,true);assert.ok(!c.superHeld);
 input.cancel(1);input.cancel(4);c=input.sample(48)[0];assert.ok(!c.aimUp);assert.ok(!c.aimDown);assert.equal(c.right,true);
 input.reset();input.press(5,0,'up',49);input.release(5,50);input.press(6,0,'down',51);input.release(6,52);c=input.sample(64)[0];assert.equal(c.jumpPressed,true);assert.equal(c.down,true);assert.ok(!c.aimUp);assert.ok(!c.aimDown);
 input.reset();input.press(7,0,'downSpecial',65);c=input.sample(80)[0];assert.equal(c.downModifier,true);assert.ok(!c.superHeld);assert.ok(!c.aimDown);
});
