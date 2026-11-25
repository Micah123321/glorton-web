import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
// Only the renderer is imported; its model import is type-only. No app, worker or storage starts.
import {ensureOriginalSceneResolution,loadOriginalScenes,releaseOriginalScenes,originalSceneCacheStats,drawOriginalBackground,drawOriginalScene} from './original-scenes';
class Context {
 calls:{name:string;args:unknown[]}[]=[];fillStyle='';
 save(){this.calls.push({name:'save',args:[]});}restore(){this.calls.push({name:'restore',args:[]});}
 scale(...args:number[]){this.calls.push({name:'scale',args});}translate(...args:number[]){this.calls.push({name:'translate',args});}
 transform(...args:number[]){this.calls.push({name:'transform',args});}
 drawImage(...args:unknown[]){this.calls.push({name:'drawImage',args});}
 fillRect(...args:number[]){this.calls.push({name:'fillRect',args});}
 createPattern(...args:unknown[]){this.calls.push({name:'createPattern',args});return {};}
 beginPath(){}rect(...args:number[]){this.calls.push({name:'rect',args});}clip(){}
 asCanvas(){return this as unknown as CanvasRenderingContext2D;}
}
class Canvas {context=new Context();constructor(public width:number,public height:number){}getContext(){return this.context;}}
const identity={sx:1,sy:1,r0:0,r1:0,tx:0,ty:0};
const frame=(file:string,width=100,height=50)=>({file,width,height,ox:10,oy:5,opaque:true});
function fixture(){return {symbols:{1:[frame('background')],2:[frame('first')],3:[frame('second')],4:[frame('moving')]},stages:{rooftop:{frames:2,background:1,placements:[{frame:1,depth:1,id:2,matrix:identity},{frame:1,depth:2,id:3,matrix:{...identity,tx:50}},{frame:1,depth:3,id:4,matrix:{...identity,ty:70}},{frame:2,depth:3,matrix:{...identity,tx:20,ty:70}}]},space:{frames:1,background:1,placements:[]},b52:{frames:2,background:1,placements:[] as {frame:number;depth:number;id:number;matrix:typeof identity}[]}}};}
function setup(t:TestContext,source=fixture()){
 releaseOriginalScenes();let fail=false,hold=false;const created:FakeImage[]=[];
 class FakeImage {
  width=200;height=100;naturalWidth=200;naturalHeight=100;onload:(()=>unknown)|null=null;onerror:(()=>unknown)|null=null;value='';
  constructor(){created.push(this);}
  get src(){return this.value;}set src(value:string){this.value=value;if(value)queueMicrotask(()=>{if(fail)this.onerror?.();else if(!hold)this.onload?.();});}
  async decode(){}
 }
 t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>source} as Response));
 for(const [name,value] of Object.entries({Image:FakeImage,OffscreenCanvas:Canvas})){const original=Object.getOwnPropertyDescriptor(globalThis,name);Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});t.after(()=>{if(original)Object.defineProperty(globalThis,name,original);else Reflect.deleteProperty(globalThis,name);});}
 t.after(()=>releaseOriginalScenes());
 return {created,setFail(value:boolean){fail=value;},setHold(value:boolean){hold=value;},source};
}
test('failed fetch and image promises can retry',async t=>{
 const env=setup(t);env.setFail(true);await assert.rejects(loadOriginalScenes());assert.equal(originalSceneCacheStats().stageLoads,0);assert.equal(originalSceneCacheStats().imageLoads,0);
 env.setFail(false);await loadOriginalScenes();assert.equal(originalSceneCacheStats().bakes,1);
 releaseOriginalScenes();let attempts=0;t.mock.method(globalThis,'fetch',async()=>{if(++attempts===1)throw Error('offline');return {ok:true,json:async()=>env.source} as Response;});
 await assert.rejects(loadOriginalScenes());await loadOriginalScenes();assert.equal(attempts,2);
});
test('release while manifest is pending cannot overwrite a new load',async t=>{
 const env=setup(t);let complete!:(value:Response)=>void;t.mock.method(globalThis,'fetch',()=>new Promise<Response>(r=>{complete=r;}));
 const old=loadOriginalScenes();const rejection=assert.rejects(old,{name:'AbortError'});releaseOriginalScenes();
 t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>env.source} as Response));await loadOriginalScenes('space');complete({ok:true,json:async()=>fixture()} as Response);await rejection;
 assert.equal(originalSceneCacheStats().stages,1);assert.equal(originalSceneCacheStats().images,1);
});
test('release cancels pending images and late onload cannot repopulate cache',async t=>{
 const env=setup(t);env.setHold(true);const task=loadOriginalScenes();const rejection=assert.rejects(task,{name:'AbortError'});
 for(let i=0;i<5;i++)await Promise.resolve();const callback=env.created[0].onload;releaseOriginalScenes();await rejection;await callback?.();
 assert.deepEqual(originalSceneCacheStats(),{images:0,imageLoads:0,stages:0,stageLoads:0,bakes:0,imagePixels:0,bakedPixels:0,decodedBytes:0});
});
test('continuous bottom layers preserve geometry, order, density and release sources',async t=>{
 const env=setup(t);await loadOriginalScenes();const c=new Context();drawOriginalScene(c.asCanvas(),'rooftop',0);
 const draws=c.calls.filter(call=>call.name==='drawImage');assert.equal(draws.length,2);
 const [bake,x,y,w,h]=draws[0].args as [Canvas,number,number,number,number];assert.deepEqual([x,y,w,h],[-10,-5,150,50]);assert.deepEqual([bake.width,bake.height],[300,100]);
 assert.deepEqual(bake.context.calls.filter(call=>call.name==='transform').map(call=>call.args),[[1,0,0,1,0,0],[1,0,0,1,50,0]]);
 assert.equal(originalSceneCacheStats().images,2);assert.ok(env.created.filter(image=>image.src==='').length>=2);
 releaseOriginalScenes();assert.equal(bake.width,0);assert.equal(originalSceneCacheStats().decodedBytes,0);
});
test('dynamic lower layer prevents static layers being moved underneath it',async t=>{
 const source=fixture();source.stages.rooftop.placements.push({frame:2,depth:1,id:2,matrix:{...identity,tx:2}});setup(t,source);await loadOriginalScenes();assert.equal(originalSceneCacheStats().bakes,0);
});
test('background clips source using nine arguments and fills uncovered strips',async t=>{
 setup(t);await loadOriginalScenes();const c=new Context();drawOriginalBackground(c.asCanvas(),'rooftop',{x:0,y:0,z:1},600,400);
 const draw=c.calls.find(call=>call.name==='drawImage')!;assert.equal(draw.args.length,9);assert.deepEqual(draw.args.slice(1),[0,0,200,100,130,90,200,100]);
 const fills=c.calls.filter(call=>call.name==='fillRect');assert.equal(fills.length,4);assert.equal(fills.reduce((sum,call)=>sum+Number(call.args[2])*Number(call.args[3]),0),600*400-200*100);
 const clipped=new Context();drawOriginalBackground(clipped.asCanvas(),'rooftop',{x:300,y:200,z:1},100,60);const args=clipped.calls.find(call=>call.name==='drawImage')!.args.map(Number);assert.ok(args[1]>0&&args[2]>0);assert.ok(args[3]<=200&&args[4]<=100);
});
test('Space stores only resized surface and stage switches release previous memory',async t=>{
 const env=setup(t);env.setHold(true);const task=loadOriginalScenes('space',.5);for(let i=0;i<5;i++)await Promise.resolve();
 const image=env.created[0];image.width=image.naturalWidth=4096;image.height=image.naturalHeight=4096;await image.onload?.();await task;
 assert.equal(image.src,'');assert.equal(originalSceneCacheStats().imagePixels,512*512);
 env.setHold(false);await loadOriginalScenes('rooftop');assert.equal(originalSceneCacheStats().stages,1);assert.ok(originalSceneCacheStats().decodedBytes>0);
});
test('animation handles negative time and authored loop seam',async t=>{
 const source=fixture();source.symbols[2]=[frame('a'),frame('b')];setup(t,source);await loadOriginalScenes();
 for(const [time,file] of [[-1,'b'],[0,'a'],[599.9,'b'],[600,'a']] as const){const c=new Context();drawOriginalScene(c.asCanvas(),'rooftop',time);const image=c.calls.find(call=>call.name==='drawImage')!.args[0] as {src:string};assert.ok(image.src.endsWith(file));}
});

test('resolution reload keeps old background and bakes until the latest decode commits',async t=>{
 const env=setup(t);await loadOriginalScenes('space',.5);
 const old=new Context();drawOriginalBackground(old.asCanvas(),'space',{x:0,y:0,z:1},600,400);
 const previous=old.calls.find(c=>c.name==='drawImage')!.args[0];
 env.setHold(true);const first=ensureOriginalSceneResolution('space',2);for(let i=0;i<5;i++)await Promise.resolve();
 const superseded=env.created.at(-1)!;
 const second=ensureOriginalSceneResolution('space',3);for(let i=0;i<5;i++)await Promise.resolve();const latest=env.created.at(-1)!;
 assert.notEqual(latest,superseded);
 const during=new Context();drawOriginalBackground(during.asCanvas(),'space',{x:0,y:0,z:1},600,400);assert.equal(during.calls.find(c=>c.name==='drawImage')!.args[0],previous);
 latest.width=latest.naturalWidth=4096;latest.height=latest.naturalHeight=4096;await latest.onload?.();await second;
 superseded.width=superseded.naturalWidth=4096;superseded.height=superseded.naturalHeight=4096;await superseded.onload?.();await first;
 assert.equal(originalSceneCacheStats().imagePixels,3072*3072);assert.equal(originalSceneCacheStats().images,1);
 const count=env.created.length;await ensureOriginalSceneResolution('space',3);assert.equal(env.created.length,count);
});
test('failed background replacement retains old pixels and retries same resolution',async t=>{
 const env=setup(t);await loadOriginalScenes('space',.5);const pixels=originalSceneCacheStats().imagePixels;
 env.setFail(true);await assert.rejects(ensureOriginalSceneResolution('space',2));assert.equal(originalSceneCacheStats().imagePixels,pixels);
 env.setFail(false);await ensureOriginalSceneResolution('space',2);assert.equal(originalSceneCacheStats().images,1);
});
test('same-stage resize does not recompile or rebake foreground',async t=>{
 const env=setup(t);await loadOriginalScenes('rooftop',1);const before=new Context();drawOriginalScene(before.asCanvas(),'rooftop',0);
 const bake=before.calls.find(c=>c.name==='drawImage')!.args[0],count=env.created.length;
 await ensureOriginalSceneResolution('rooftop',2);const after=new Context();drawOriginalScene(after.asCanvas(),'rooftop',0);
 assert.equal(after.calls.find(c=>c.name==='drawImage')!.args[0],bake);assert.equal(env.created.length,count);
});
test('three real child layers scroll independently across authored reset and negative time',async t=>{
 const source={...fixture(),composites:{99:{clip:{x:0,y:0,width:100,height:50},layers:[{id:2,matrix:identity,period:0,velocity:0},{id:3,matrix:identity,period:40,velocity:2},{id:4,matrix:identity,period:80,velocity:4}]}}};
 source.symbols[4]=[frame('moving',200)];source.stages.b52.placements=[{frame:1,depth:1,id:99,matrix:identity}];setup(t,source);await loadOriginalScenes('b52');
 assert.equal(originalSceneCacheStats().images,4);assert.equal(originalSceneCacheStats().bakes,0);
 const at=(time:number)=>{const c=new Context();drawOriginalScene(c.asCanvas(),'b52',time);return c.calls.filter(c=>c.name==='drawImage'||c.name==='translate'||c.name==='fillRect');};
 const zero=at(0),half=at(1000/60),next=at(1000/30);assert.equal(zero[0].args.length,5);assert.equal(half[1].name,'translate');
 assert.notDeepEqual(half[1].args,zero[1].args);assert.notDeepEqual(half[1].args,next[1].args);
 // No frame-18 reset: the source coordinate changes by a subpixel amount across 600 ms.
 const before=at(599.99),after=at(600.01);assert.ok(Math.abs(Number(before[1].args[0])-Number(after[1].args[0]))<.01);
 const negative=at(-1000/30),positive=at(19000/30);for(let i=1;i<negative.length;i++)for(let j=0;j<negative[i].args.length;j++)assert.ok(Math.abs(Number(negative[i].args[j])-Number(positive[i].args[j]))<1e-9);
});
test('sparse static layers stay unbaked when their union wastes pixels',async t=>{
 const source=fixture();source.stages.rooftop.placements[1].matrix={...identity,tx:5000};setup(t,source);await loadOriginalScenes();assert.equal(originalSceneCacheStats().bakes,0);
});
test('affine center culling preserves mirrored skewed geometry',async t=>{
 const source=fixture();source.stages.b52.placements=[{frame:1,depth:1,id:2,matrix:{sx:-1,sy:1,r0:2,r1:.5,tx:100,ty:100}}];setup(t,source);await loadOriginalScenes('b52');
 const near=new Context();drawOriginalScene(near.asCanvas(),'b52',0,{x:20,y:100,width:30,height:30});assert.equal(near.calls.filter(c=>c.name==='drawImage').length,1);
 const far=new Context();drawOriginalScene(far.asCanvas(),'b52',0,{x:-1000,y:-1000,width:10,height:10});assert.equal(far.calls.length,0);
});

test('large sparse scenes cache stationary visible pixels and invalidate on view or density change',async t=>{
 const source=fixture();source.stages.rooftop.frames=1;
 source.stages.rooftop.placements=Array.from({length:9},(_,i)=>({frame:1,depth:i+1,id:2,matrix:{...identity,tx:i*1000}}));setup(t,source);await loadOriginalScenes();
 const view={x:-10,y:-5,width:180,height:90};const first=new Context();drawOriginalScene(first.asCanvas(),'rooftop',0,view,2);assert.equal(originalSceneCacheStats().bakes,0);
 const second=new Context();drawOriginalScene(second.asCanvas(),'rooftop',0,view,2);const image=second.calls.find(c=>c.name==='drawImage')!.args[0] as Canvas;assert.equal(image.width,360);assert.equal(image.height,180);assert.equal(originalSceneCacheStats().bakedPixels,64800);
 const third=new Context();drawOriginalScene(third.asCanvas(),'rooftop',33,view,2);assert.strictEqual(third.calls.find(c=>c.name==='drawImage')!.args[0],image);
 drawOriginalScene(new Context().asCanvas(),'rooftop',50,{...view,x:1000},2);assert.equal(image.width,0);assert.equal(originalSceneCacheStats().bakedPixels,0);
 drawOriginalScene(new Context().asCanvas(),'rooftop',67,view,100);assert.equal(originalSceneCacheStats().bakedPixels,0);
 drawOriginalScene(new Context().asCanvas(),'rooftop',80,view,1);drawOriginalScene(new Context().asCanvas(),'rooftop',90,view,1);assert.equal(originalSceneCacheStats().bakedPixels,16200);releaseOriginalScenes();assert.equal(originalSceneCacheStats().bakedPixels,0);
});
