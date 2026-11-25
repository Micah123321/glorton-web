import assert from 'node:assert/strict';
import type {ArenaEngine} from './engine';
import {idleInput,type ControlInput} from './model';

// Ability fixtures opt into a ready meter; opening cooldown has separate coverage.
export function readySupers(e:ArenaEngine):void {for(const f of e.fighters)f.superSpecialCooldownMs=0;}
export function finishCutscene(e:ArenaEngine,inputs:ControlInput[]=[]):void {
 const time=e.timeMs;let frames=0;
 while(e.effects.some(effect=>effect.kind==='superCast')){assert.ok(frames++<Math.ceil(500/e.stepMs)+1);e.step(inputs);assert.equal(e.timeMs,time);}
}
export function castReadySuper(e:ArenaEngine,direction:1|-1=1,victim:Partial<ControlInput>={}):void {
 const inputs=[{...idleInput(),special:true,downModifier:true,superDirection:direction},{...idleInput(),...victim}];
 e.step(inputs);assert.equal(e.fighters[0].action,'superSpecial','fixture must actually cast');
 assert.ok(e.effects.some(effect=>effect.kind==='superCast'));
 finishCutscene(e,inputs);e.step([idleInput(),{...idleInput(),...victim}]);
}
