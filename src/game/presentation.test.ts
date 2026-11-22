import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {ArenaPresentation} from './presentation';
import {STEP_MS} from './model';
import {platformsAt} from './stage';
const match=()=>{const e=new ArenaEngine({mode:'versus',characters:['trash','peach'],stocks:3,seed:1});for(const f of e.fighters)f.state='idle';return e;};
for(const rate of [60,120,144])test('uniform movement has no duplicate / uneven positions at '+rate+'Hz',()=>{
 const e=match(),p=new ArenaPresentation(),xs:number[]=[];let accumulated=0;
 for(let i=0;i<rate;i++){
  accumulated+=1000/rate;
  while(accumulated+1e-8>=STEP_MS){p.capture(e);e.fighters[0].x+=3;e.timeMs+=STEP_MS;accumulated=Math.max(0,accumulated-STEP_MS);}
  xs.push(p.frame(e,accumulated/STEP_MS).fighters[0].x);
 }
 const steps=xs.slice(3).map((x,i)=>x-xs[i+2]);assert.ok(steps.every(v=>v>0));assert.ok(Math.max(...steps)-Math.min(...steps)<1e-7);
});
test('moving platform and standing fighter share the same presentation time',()=>{
 const e=match(),p=new ArenaPresentation();e.config.stage='b52';e.timeMs=1100;const before=platformsAt(e.timeMs,'b52').find(v=>v.id==='moving2')!;
 const f=e.fighters[0];Object.assign(f,{x:before.x+20,y:before.y});p.capture(e);e.timeMs+=STEP_MS;const after=platformsAt(e.timeMs,'b52').find(v=>v.id===before.id)!;Object.assign(f,{x:after.x+20,y:after.y});
 for(const alpha of [.1,.4,.7]){const frame=p.frame(e,alpha),platform=platformsAt(frame.timeMs,'b52').find(v=>v.id===before.id)!;assert.ok(Math.abs(frame.fighters[0].x-platform.x-20)<1e-7);assert.ok(Math.abs(frame.fighters[0].y-platform.y)<1e-7);}
});
test('render copies preserve animation identity and never mutate simulation',()=>{
 const e=match(),p=new ArenaPresentation();p.capture(e);const f=e.fighters[0];f.x+=10;e.timeMs+=STEP_MS;const x=f.x,copy=p.frame(e,.25).fighters[0];assert.equal(f.x,x);assert.equal(copy.x,x-7.5);assert.equal(p.frame(e,.75).fighters[0],copy);
});
test('rebirths / teleports snap, pause renders current state, removed objects disappear',()=>{
 const e=match(),p=new ArenaPresentation();p.capture(e);e.fighters[0].x+=1000;e.fighters[0].deaths++;e.timeMs+=STEP_MS;assert.equal(p.frame(e,.2).fighters[0].x,e.fighters[0].x);
 p.capture(e);e.fighters[0].x+=10;e.timeMs+=STEP_MS;e.paused=true;assert.equal(p.frame(e,.1).fighters[0].x,e.fighters[0].x);assert.equal(p.timeMs,e.timeMs);
 e.paused=false;assert.equal(p.frame(e,.1).fighters[0].x,e.fighters[0].x);assert.equal(p.timeMs,e.timeMs);
 e.projectiles=[];assert.equal(p.frame(e,.1).projectiles.length,0);
});
