import test from 'node:test';
import assert from 'node:assert/strict';
import {CanvasHost,PaintClock,type FrameLimit,type CanvasScene} from './canvas-host';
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

test('host measures painted frames, idles at zero, and redraws resized paused canvases',t=>{
 const names=['document','requestAnimationFrame','cancelAnimationFrame'] as const,descriptors=names.map(name=>Object.getOwnPropertyDescriptor(globalThis,name));
 let tick:FrameRequestCallback=()=>{},renders=0,updates=0,paint=true,width=600,height=400,cleared=false;
 const canvas={style:{},get width(){return width;},set width(value:number){width=value;cleared=true;},get height(){return height;},set height(value:number){height=value;cleared=true;},getContext:()=>({}),remove(){}};
 const scene:CanvasScene={create(){},update(){updates++;},render(){renders++;if(!paint)return false;cleared=false;return true;},resize(){paint=true;},destroy(){}};
 Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>canvas,addEventListener(){},removeEventListener(){}}});
 Object.defineProperty(globalThis,'requestAnimationFrame',{configurable:true,value:(callback:FrameRequestCallback)=>{tick=callback;return 1;}});
 Object.defineProperty(globalThis,'cancelAnimationFrame',{configurable:true,value:()=>{}});
 t.after(()=>names.forEach((name,i)=>{if(descriptors[i])Object.defineProperty(globalThis,name,descriptors[i]!);else Reflect.deleteProperty(globalThis,name);}));
 const host=new CanvasHost(scene,{append(){}} as unknown as HTMLElement,600,400,()=>30);t.after(()=>host.destroy());
 for(let i=0;i<=288;i++)tick(i*1000/144);
 assert.ok(Math.abs(host.loop.actualFps-30)<3);assert.equal(updates,289);assert.ok(renders>=60&&renders<=61);
 paint=false;for(let i=289;i<=576;i++)tick(i*1000/144);assert.equal(host.loop.actualFps,0);
 const before=renders;host.resize(900,600);assert.equal(renders,before+1);assert.equal(cleared,false);
 host.destroy();const stopped=updates;tick(5000);assert.equal(updates,stopped);
});
