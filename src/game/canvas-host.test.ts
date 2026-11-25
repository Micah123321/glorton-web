import test from 'node:test';
import assert from 'node:assert/strict';
import {PaintClock,type FrameLimit} from './canvas-host';
test('paint cadence leaves fixed simulation steps identical at every cap',()=>{
 const results=[];
 for(const limit of [0,30,60,120] as FrameLimit[]){
  const clock=new PaintClock();let paints=0,steps=0,accumulator=0;
  for(let i=0;i<1440;i++){accumulator+=1000/144;while(accumulator+1e-8>=1000/60){steps++;accumulator-=1000/60;}if(clock.due(i*1000/144,limit))paints++;}
  results.push({limit,steps,paints});assert.equal(steps,600);assert.ok(Math.abs(paints-(limit||144)*10)<=1);
 }
 assert.equal(results[0].paints,1440);
});
test('paint deadlines recover immediately from visibility and setting changes',()=>{
 const clock=new PaintClock();assert.equal(clock.due(1,30),true);assert.equal(clock.due(2,30),false);assert.equal(clock.due(3,60),true);
 assert.equal(clock.due(10000,60),true);assert.equal(clock.due(10001,60),false);clock.reset();assert.equal(clock.due(10002,60),true);
});
