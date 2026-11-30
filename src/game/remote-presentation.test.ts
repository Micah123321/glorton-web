import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine,type EngineSnapshot} from './engine';
import {ArenaPresentation} from './presentation';
import {RemotePresentation,type RemoteHistory} from './remote-presentation';
import {STEP_MS} from './model';
import {platformsAt} from './stage';
function fixture(){
 const engine=new ArenaEngine({mode:'versus',characters:['strawberry','peach'],stocks:3,seed:1});
 const history=new Map<number,EngineSnapshot>();
 for(let frame=0;frame<100;frame++){engine.timeMs=frame*STEP_MS;Object.assign(engine.fighters[1],{x:400+(frame%16<8?frame%8:8-frame%8)*3,y:100,state:'run',grounded:false,action:frame>=20&&frame<40?'punch':'none',actionMs:frame>=20&&frame<40?(frame-20)*STEP_MS:0});history.set(frame,engine.exportState());}
 const source:RemoteHistory&{visualFrame:number}={localSeat:0,visualFrame:4,visualState:frame=>history.get(frame)},remote=new RemotePresentation(),view=new ArenaPresentation();remote.use(source);
 return {engine,history,source,remote,view};
}
test('confirmed reversals interpolate without prediction overshoot, preserving local rendering and physics',()=>{
 const {engine,source,remote,view}=fixture();const hash=engine.stateHash();let previous:number|undefined;
 for(let frame=4;frame<80;frame++){source.visualFrame=frame;view.frame(engine,1);const local=view.fighters[0].x;remote.apply(view,STEP_MS);assert.equal(view.fighters[0].x,local);if(previous!==undefined)assert.ok(Math.abs(view.fighters[1].x-previous)<=3.01);previous=view.fighters[1].x;}
 assert.equal(engine.stateHash(),hash);assert.equal(remote.stalls,0);
});
test('whole remote punch timeline survives batched confirmations',()=>{
 const {engine,source,remote,view}=fixture();const times:number[]=[];
 for(let frame=4;frame<60;frame++){source.visualFrame=4+Math.floor((frame-4)/3)*3;view.frame(engine,1);remote.apply(view,STEP_MS);if(view.fighters[1].action==='punch')times.push(view.fighters[1].actionMs);}
 assert.ok(times.length>=19);assert.ok(times[0]<STEP_MS);assert.ok(times.at(-1)!>280);assert.ok(remote.stalls<=1);assert.equal(remote.diagnostics.bufferFrames,2);
});
test('death and teleport boundaries stay discrete, missing history and a new session reset cleanly',()=>{
 const {engine,source,history,remote,view}=fixture();source.visualFrame=11;history.get(11)!.fighters[1].x=1000;history.get(11)!.fighters[1].deaths++;
 view.frame(engine,1);remote.apply(view,0);const before=view.fighters[1].x;view.frame(engine,1);remote.apply(view,STEP_MS/2);assert.equal(view.fighters[1].x,before);
 view.frame(engine,1);remote.apply(view,STEP_MS*.6);assert.equal(view.fighters[1].x,1000);
 for(const k of history.keys())if(k<60)history.delete(k);source.visualFrame=70;view.frame(engine,1);remote.apply(view,STEP_MS);assert.ok(remote.resets>0);assert.ok(remote.diagnostics.frame!>=68);
 remote.use({...source,visualFrame:62});view.frame(engine,1);remote.apply(view,0);assert.equal(remote.diagnostics.frame,61);
});
test('remote grounded fighter remains attached to current moving platform',()=>{
 const {engine,source,history,remote,view}=fixture();engine.config.stage='b52';source.visualFrame=10;
 for(const state of history.values()){state.config.stage='b52';const p=platformsAt(state.timeMs,'b52').find(p=>p.id==='moving2')!;Object.assign(state.fighters[1],{grounded:true,platformId:p.id,x:p.x+20,y:p.y});}
 view.frame(engine,1);remote.apply(view,0);const p=platformsAt(view.timeMs,'b52').find(p=>p.id==='moving2')!;assert.ok(Math.abs(view.fighters[1].x-p.x-20)<1e-7);assert.ok(Math.abs(view.fighters[1].y-p.y)<1e-7);
});
test('remote animation identity and owned projectiles follow confirmed time without mutating snapshots',()=>{
 const {engine,history,source,remote,view}=fixture();source.visualFrame=11;
 const shot={id:99,kind:'bullet' as const,owner:1,x:400,y:90,vx:8,vy:0,ageMs:0,lifeMs:300};history.get(10)!.projectiles=[shot];history.get(11)!.projectiles=[{...shot,x:408,ageMs:STEP_MS}];engine.projectiles=[{...shot,x:500},{...shot,id:100,owner:0,x:700}];
 const before=JSON.stringify(history.get(10));view.frame(engine,1);remote.apply(view,0);const actor=view.fighters[1];assert.equal(view.projectiles.find(p=>p.id===99)!.x,400);assert.equal(view.projectiles.find(p=>p.id===100)!.x,700);
 view.frame(engine,1);remote.apply(view,STEP_MS/2);assert.equal(view.fighters[1],actor);assert.ok(view.projectiles.find(p=>p.id===99)!.x>400);assert.ok(view.projectiles.find(p=>p.id===99)!.x<408);assert.equal(JSON.stringify(history.get(10)),before);assert.equal(engine.projectiles[0].x,500);
});
test('authoritative revision corrects rendered history continuously and converges without touching physics',()=>{
 const {engine,source,history,remote,view}=fixture();source.visualFrame=11;view.frame(engine,1);remote.apply(view,0);const before=view.fighters[1].x,hash=engine.stateHash();
 for(const state of history.values())state.fighters[1].x+=30;
 view.frame(engine,1);remote.apply(view,0);assert.equal(view.fighters[1].x,before);
 let previous=before;for(let i=0;i<30;i++){view.frame(engine,1);remote.apply(view,16);assert.ok(view.fighters[1].x>=previous-3.1);previous=view.fighters[1].x;}
 assert.equal(engine.stateHash(),hash);assert.ok(Math.abs(view.fighters[1].x-history.get(11)!.fighters[1].x)<.1);
});

test('actor identity is stable from frame zero across buffer maturity, pause and restored simulation objects',()=>{
 const {engine,source,remote,view}=fixture();source.visualFrame=0;view.frame(engine,1);const local=view.fighters[0];remote.apply(view,0);const actor=view.fighters[1];
 for(const frame of [0,1,2,3]){source.visualFrame=frame;engine.importState(engine.exportState());view.frame(engine,1);remote.apply(view,0);assert.equal(view.fighters[1],actor);}
 view.frame(engine,1);const predictedLocal=view.fighters[0];remote.apply(view,0,true);assert.equal(view.fighters[1],actor);assert.equal(view.fighters[0],predictedLocal);assert.notEqual(actor,engine.fighters[1]);assert.equal(local.id,predictedLocal.id);
});
test('remote and unowned items use confirmed time while local predicted items retain ownership and identity',()=>{
 const {engine,source,history,remote,view}=fixture();source.visualFrame=11;
 const item={id:100,kind:'grenade' as const,owner:1,heldBy:null,state:'flying' as const,x:100,y:100,vx:8,vy:0,ageMs:20,armed:false,rotation:350};
 history.get(10)!.items=[item,{...item,id:101,owner:null},{...item,id:102},{...item,id:103,state:'held',heldBy:1}];
 history.get(11)!.items=history.get(10)!.items.map(o=>({...o,x:o.x+10,ageMs:o.ageMs+STEP_MS,rotation:10}));
 history.get(11)!.items[3].state='flying';history.get(11)!.items[3].heldBy=null;
 engine.items=[{...item,x:900},{...item,id:102,owner:0,x:700}];const before=structuredClone(history.get(10));
 view.frame(engine,1);const local=view.items[1];remote.apply(view,0);const copy=view.items.find(o=>o.id===100)!;
 view.frame(engine,1);remote.apply(view,STEP_MS/2);
 assert.equal(view.items.find(o=>o.id===100),copy);assert.equal(copy.x,105);assert.equal(copy.rotation,360);
 assert.equal(view.items.find(o=>o.id===101)!.x,105);assert.equal(view.items.find(o=>o.id===102),local);assert.equal(local.x,700);assert.equal(view.items.filter(o=>o.id===102).length,1);
 assert.equal(view.items.find(o=>o.id===103)!.state,'held');assert.equal(view.items.find(o=>o.id===103)!.rotation,350);assert.deepEqual(history.get(10),before);assert.equal(engine.items[0].x,900);
});
test('remote clocks interpolate and spawn, void activation and teleport boundaries stay discrete',()=>{
 for(const boundary of ['continuous','spawn','void','teleport'] as const){
  const {engine,source,history,remote,view}=fixture();source.visualFrame=11;
  const old=history.get(10)!.fighters[1],next=history.get(11)!.fighters[1];Object.assign(old,{x:400,state:'spawn',spawnMs:500,voidMs:100});Object.assign(next,{x:410,state:'spawn',spawnMs:400,voidMs:80});
  if(boundary==='spawn'){next.state='air';next.spawnMs=0;}if(boundary==='void')next.voidMs=1000;if(boundary==='teleport')next.x=530;
  view.frame(engine,1);remote.apply(view,0);view.frame(engine,1);remote.apply(view,STEP_MS/2);
  assert.equal(view.fighters[1].x,boundary==='continuous'?405:400);assert.equal(view.fighters[1].spawnMs,boundary==='continuous'?450:500);assert.equal(view.fighters[1].voidMs,boundary==='continuous'?90:100);
  view.frame(engine,1);remote.apply(view,STEP_MS*.6);assert.equal(view.fighters[1].state,next.state);
 }
});
test('remote entity matching scales by indexed identity and preserves lifecycle discontinuities',()=>{
 const {engine,source,history,remote,view}=fixture();source.visualFrame=11;const a=history.get(10)!,b=history.get(11)!;
 for(let id=100;id<600;id++){const p={id,kind:'pencil' as const,owner:1,x:id,y:100,vx:0,vy:0,ageMs:50,lifeMs:500,rotation:350};a.projectiles.push(p);b.projectiles.unshift({...p,x:id+10,ageMs:60,rotation:10});}
 const attack={id:900,kind:'rocket' as const,owner:1,character:'peach' as const,x:200,y:100,vx:0,vy:0,facing:1 as const,ageMs:50,lifeMs:500,radius:10,range:500,hitIds:[]};a.superAttacks=[attack];b.superAttacks=[{...attack,kind:'electricBurst',x:210,ageMs:0,exploded:true}];
 a.effects=[{id:901,kind:'shot',owner:1,x:200,y:100,ageMs:50,lifeMs:100,color:0}];b.effects=[{...a.effects[0],x:210,ageMs:60}];
 a.specialFields=[{id:902,kind:'electric',owner:1,x:200,y:100,ageMs:50,lifeMs:100,facing:1,hitIds:[],platformId:null,offsetX:0,offsetY:0,vx:0,vy:0}];b.specialFields=[{...a.specialFields[0],x:210,ageMs:60}];
 for(const group of [b.projectiles,b.superAttacks,b.effects,b.specialFields,b.items])Object.defineProperty(group,'find',{value:()=>{throw Error('quadratic history lookup');}});
 view.frame(engine,1);remote.apply(view,0);view.frame(engine,1);remote.apply(view,STEP_MS/2);
 assert.equal(view.projectiles.length,500);assert.equal(view.projectiles[0].x,105);assert.equal(view.projectiles[499].x,604);assert.equal(view.projectiles[0].rotation,360);
 assert.equal(view.effects[0].x,205);assert.equal(view.specialFields[0].x,205);assert.equal(view.superAttacks[0].x,200);assert.equal(view.superAttacks[0].ageMs,50);
});
for(const stage of ['rooftop','mogadishu','b52','space'] as const)test('cached platform sampling follows authored gaps and wraps: '+stage,()=>{
 const {engine,source,history,remote,view}=fixture();engine.config.stage=stage;
 for(const time of [0,1100,13550,13600,40800]){
  const a=history.get(0)!,b=history.get(1)!;a.config.stage=b.config.stage=stage;a.timeMs=time;b.timeMs=time+STEP_MS;
  for(const state of [a,b]){const platform=platformsAt(state.timeMs,stage).find(p=>p.id.startsWith('moving'))??platformsAt(state.timeMs,stage)[0];Object.assign(state.fighters[1],{grounded:true,platformId:platform.id,x:platform.x+20,y:platform.y});}
  engine.timeMs=time+173;remote.use({...source,visualFrame:1});view.frame(engine,1);remote.apply(view,0);
  const p=platformsAt(engine.timeMs,stage).find(p=>p.id===a.fighters[1].platformId)!;assert.ok(Math.abs(view.fighters[1].x-p.x-20)<1e-7);assert.ok(Math.abs(view.fighters[1].y-p.y)<1e-7);
 }
});

test('v4 remote history is ignored and current history resumes without changing physics or snapshots',()=>{
 const {engine,source,history,remote,view}=fixture();source.visualFrame=11;const current=new Map([...history].map(([frame,state])=>[frame,structuredClone(state)]));
 for(const state of history.values())Object.assign(state,{version:4});const before=JSON.stringify([...history]),hash=engine.stateHash();
 view.frame(engine,1);const predicted=view.fighters[1].x,local=view.fighters[0];remote.apply(view,STEP_MS);assert.equal(view.fighters[1].x,predicted);assert.equal(view.fighters[0],local);assert.equal(remote.diagnostics.frame,null);assert.equal(JSON.stringify([...history]),before);
 for(const [frame,state] of current)history.set(frame,state);view.frame(engine,1);remote.apply(view,0);assert.equal(view.fighters[1].x,current.get(10)!.fighters[1].x);assert.equal(remote.diagnostics.frame,10);assert.equal(engine.stateHash(),hash);
});
test('v4 interpolation neighbours and revised prior history never affect current remote poses',()=>{
 const {engine,source,history,remote,view}=fixture();source.visualFrame=11;Object.assign(history.get(10)!.fighters[1],{x:400});Object.assign(history.get(11)!.fighters[1],{x:410});const current=structuredClone(history.get(11)!);Object.assign(history.get(11)!,{version:4});history.get(11)!.fighters[1].x=490;
 view.frame(engine,1);remote.apply(view,0);view.frame(engine,1);remote.apply(view,STEP_MS/2);assert.equal(view.fighters[1].x,400);
 history.set(11,current);Object.assign(history.get(10)!,{version:4});history.get(10)!.fighters[1].x=490;view.frame(engine,1);remote.apply(view,0);assert.equal(view.fighters[1].x,410);assert.equal(remote.diagnostics.frame,11);
});
test('batch B form entities share confirmed playback, preserve local copies and snap lifecycle changes',()=>{
 const {engine,source,history,remote,view}=fixture();source.visualFrame=11;const a=history.get(10)!,b=history.get(11)!;
 const entity:EngineSnapshot['formEntities'][number]={id:900,kind:'beacon',owner:1,form:'storm_core',castId:77,meta:{source:'downSpecial',castId:77,shieldProfile:'normal',knockbackScale:1,attackerRecharge:true,victimRecharge:true},x:200,y:100,vx:0,vy:0,facing:1,ageMs:50,lifeMs:1000,radius:20,range:100,hp:10,phase:'ready',phaseMs:50,platformId:null,offsetX:0,offsetY:0,hitKeys:['1:0'],stage:0};
 a.formEntities=[entity,{...entity,id:901}];b.formEntities=[{...entity,x:210,ageMs:50+STEP_MS},{...entity,id:901,x:280,phase:'spent',ageMs:0}];engine.formEntities=[{...entity,x:700},{...entity,id:902,owner:0,x:800}];
 const before=JSON.stringify([a,b]),hash=engine.stateHash();view.frame(engine,1);const local=view.formEntities[1];remote.apply(view,0);const copy=view.formEntities.find(e=>e.id===900)!;view.frame(engine,1);remote.apply(view,STEP_MS/2);
 assert.equal(view.formEntities.find(e=>e.id===900),copy);assert.equal(copy.x,205);assert.equal(copy.ageMs,50+STEP_MS/2);assert.equal(view.formEntities.find(e=>e.id===902),local);assert.equal(local.x,800);assert.equal(view.formEntities.find(e=>e.id===901)!.phase,'ready');assert.equal(view.formEntities.find(e=>e.id===901)!.x,200);
 view.frame(engine,1);remote.apply(view,STEP_MS*.6);assert.equal(view.formEntities.find(e=>e.id===901)!.phase,'spent');assert.equal(view.formEntities.find(e=>e.id===901)!.x,280);assert.equal(JSON.stringify([a,b]),before);assert.equal(engine.stateHash(),hash);
});
