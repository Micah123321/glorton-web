import test from 'node:test';
import assert from 'node:assert/strict';
import {InputBuffer,DEFAULT_BINDINGS} from './input';
import {TouchInput,mergeControls} from './touch-input';
import {idleInput} from './game/model';
for(const mode of ['classic','modern'] as const)for(const direction of ['left','right'] as const)test(mode+' '+direction+' super chord keeps attack-time direction after all keys release',()=>{
 const input=new InputBuffer(),b=DEFAULT_BINDINGS[0];input.feed(b.down,true,0);input.feed(b[direction],true,1);input.feed(b.special,true,2);
 input.feed(b.special,false,3);input.feed(b[direction],false,4);input.feed(b.down,false,5);
 const c=input.sample(16,mode)[0];assert.equal(c.specialPressed,true);assert.equal(c.downModifier,true);assert.equal(c.superDirection,direction==='left'?-1:1);assert.equal(c.down,mode==='modern');assert.equal(c.left,false);assert.equal(c.right,false);assert.deepEqual(input.sample(32)[0],idleInput());
});
for(const mode of ['classic','modern'] as const)test(mode+' all four seats and remapped directions produce independent super chords',()=>{
 const bindings=structuredClone(DEFAULT_BINDINGS);bindings[0].right='KeyX';const input=new InputBuffer(bindings);
 bindings.forEach((b,i)=>{input.feed(b.down,true,0);input.feed(b[i%2?'left':'right'],true,1);input.feed(b.special,true,2);});
 input.sample(16,mode).forEach((c,i)=>{assert.equal(c.superDirection,i%2?-1:1);assert.equal(c.downModifier,true);});
});
for(const mode of ['classic','modern'] as const)test(mode+' opposing or later direction keys do not rewrite the attack snapshot',()=>{
 const b=DEFAULT_BINDINGS[0],input=new InputBuffer();input.feed(b.down,true,0);input.feed(b.special,true,1);input.feed(b.right,true,2);assert.equal(input.sample(16,mode)[0].superDirection,0);
 input.feed(b.special,false,20);input.feed(b.left,true,21);input.feed(b.special,true,22);assert.equal(input.sample(32,mode)[0].superDirection,0);
 input.feed(b.special,true,40);assert.equal(input.sample(48)[0].special,false);input.reset();assert.deepEqual(input.sample(64)[0],idleInput());
});
test('touch directional specials and the ultimate shortcut snapshot direction',()=>{
 const touch=new TouchInput();touch.press(1,0,'down',0);touch.press(2,0,'left',1);touch.press(3,0,'special',2);const remote=touch.sample(16)[0];assert.equal(remote.superDirection,-1);assert.equal(remote.downModifier,true);assert.equal(remote.down,true);
 touch.press(4,0,'superSpecial',20);const ultimate=touch.sample(32)[0];assert.equal(ultimate.superPressed,true);assert.equal(mergeControls(idleInput(),ultimate).superDirection,-1);
 touch.press(5,0,'downSpecial',33);const down=touch.sample(48)[0];assert.equal(down.superDirection,0);assert.equal(down.superPressed,false);
});
test('keyboard and touch merging preserves the source attack direction rather than later movement',()=>{
 const keyboard={...idleInput(),special:true,specialPressed:true,downModifier:true,superDirection:-1 as const};const touch={...idleInput(),right:true};assert.equal(mergeControls(keyboard,touch).superDirection,-1);
 assert.equal(mergeControls(touch,keyboard).superDirection,-1);
});
test('late down press stays outside an earlier attack chord after touch merge',()=>{
 const input=new InputBuffer(),b=DEFAULT_BINDINGS[0];input.feed(b.right,true,0);input.feed(b.special,true,1);input.feed(b.down,true,2);input.feed(b.down,false,3);const c=mergeControls(input.sample(16)[0],idleInput());assert.equal(c.downModifier,false);assert.equal(c.superDirection,1);
});
for(const keyboardFirst of [true,false])test('simultaneous source attacks retain the selected modifiers '+keyboardFirst,()=>{
 const down={...idleInput(),special:true,specialPressed:true,downModifier:true,upModifier:false,superDirection:0 as const};
 const up={...idleInput(),special:true,specialPressed:true,downModifier:false,upModifier:true,superDirection:0 as const};
 const result=mergeControls(keyboardFirst?down:up,keyboardFirst?up:down);assert.equal(result.upModifier,!keyboardFirst);assert.equal(result.downModifier,keyboardFirst);
});

test('the last dedicated touch skill owns every modifier in the same sample',()=>{
 const touch=new TouchInput();touch.press(1,0,'superSpecial',0);touch.press(2,0,'downSpecial',1);const c=touch.sample(16)[0];assert.equal(c.specialPressed,true);assert.equal(c.superPressed,false);assert.equal(c.superDirection,0);assert.equal(c.downModifier,true);assert.equal(c.upModifier,false);
});
test('a fresh punch keeps its source modifier while the other source holds an old attack',()=>{
 const old={...idleInput(),special:true,upModifier:false},upper={...idleInput(),punch:true,punchPressed:true,upModifier:true};
 assert.equal(mergeControls(old,upper).upModifier,true);assert.equal(mergeControls(upper,old).upModifier,true);
 const held={...idleInput(),punch:true,upModifier:false};assert.equal(mergeControls(held,upper).upModifier,true);
});
