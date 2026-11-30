import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {ArenaPresentation} from './presentation';
import {RemotePresentation} from './remote-presentation';
import type {Effect,FormEntity,SkillRuntime} from './model';
import {batchEntity,batchImpact,rocketAimPath} from './batch-b-art';
import {B1_TUNING} from './batch-b1-tuning';
import type {FormVisualEntity} from './form-art';
const arena=()=>new ArenaEngine({mode:'versus',characters:['coffee','peach'],forms:['double_espresso','demolition'],stocks:3,seed:7,ai:[false,false]});
test('form entities interpolate without changing authoritative state',()=>{
 const e=arena(),p=new ArenaPresentation();const entity={id:900,kind:'mine',owner:1,x:100,y:100,ageMs:0,phase:'flying',radius:8,range:0,lifeMs:8000} as FormEntity;e.formEntities.push(entity);p.capture(e);entity.x=120;entity.ageMs=20;const view=p.frame(e,.5);assert.equal(view.formEntities[0].x,110);assert.equal(entity.x,120);assert.notEqual(view.formEntities[0],entity);
});
test('landing entity phase changes snap rather than drift through a platform',()=>{
 const e=arena(),p=new ArenaPresentation();const entity={id:901,kind:'seed',owner:0,x:100,y:100,ageMs:0,phase:'flying',radius:8,range:0,lifeMs:2000} as FormEntity;e.formEntities.push(entity);p.capture(e);entity.kind='flower';entity.phase='growing';entity.y=120;assert.equal(p.frame(e,.2).formEntities[0].y,120);
});
test('short afterimage returns are visually instant',()=>{
 const e=arena(),p=new ArenaPresentation(),f=e.fighters[0];f.spawnMs=0;f.state='air';f.x=100;f.formState={down:{phase:'return'} as SkillRuntime};p.capture(e);f.x=160;f.formState.down!.phase='recover';assert.equal(p.frame(e,.1).fighters[0].x,160);
});
test('remote deployable playback uses confirmed state while local devices stay predicted',()=>{
 const e=arena(),view=new ArenaPresentation(),remote=new RemotePresentation();
 const device=(id:number,owner:number,x:number)=>({id,owner,kind:'mine',x,y:100,ageMs:0,phase:'flying',radius:8,range:0,lifeMs:8000} as FormEntity);
 e.formEntities=[device(900,0,70),device(901,1,400)];const first=e.exportState();e.formEntities[1].x=420;const second=e.exportState();
 remote.use({localSeat:0,visualFrame:11,visualState:frame=>frame===10?first:frame===11?second:undefined});e.formEntities[0].x=90;e.formEntities[1].x=500;view.frame(e,1);remote.apply(view,0);assert.equal(view.formEntities.find(d=>d.owner===0)!.x,90);assert.equal(view.formEntities.find(d=>d.owner===1)!.x,400);assert.equal(e.formEntities[1].x,500);
});
function recorder(){const calls:{name:string;args:number[]}[]=[];const target={globalAlpha:1};const ctx=new Proxy(target,{get:(o,k)=>k in o?Reflect.get(o,k):(...args:number[])=>calls.push({name:String(k),args})}) as CanvasRenderingContext2D;return {ctx,calls};}
test('moving cloud draws both telegraphs at their authoritative world lock points',()=>{
 const e:FormVisualEntity={id:3,kind:'stormCloud',owner:0,x:85,y:42,ageMs:350,lifeMs:3000,phase:'warning',stage:0,radius:55,lockX:200,lockY:120,echoX:470,echoY:160};
 for(const x of [85,115]){e.x=x;const {ctx,calls}=recorder();assert.equal(batchEntity(ctx,e,0,'red'),true);const centers=calls.filter(c=>c.name==='arc'&&c.args[2]===55).map(c=>[e.x+c.args[0],e.y+c.args[1]]);assert.deepEqual(centers,[[200,120],[470,160]]);}
});
test('rainbow beam consumes clipped length, world angle and damage half-width',()=>{
 const {ctx,calls}=recorder();const e:FormVisualEntity={id:1,kind:'auroraRay',owner:0,x:90,y:70,ageMs:16,lifeMs:150,range:68,radius:14,b2Angle:150,b2Mode:'main'};
 assert.equal(batchEntity(ctx,e,0,'red'),true);assert.deepEqual(calls.find(c=>c.name==='fillRect')?.args,[0,-14,68,28]);assert.equal(calls.find(c=>c.name==='rotate')?.args[0],150*Math.PI/180);
});
test('rocket aim uses launch speed, upward degrees, locked facing, stage gravity and the mounted hull',()=>{
 const f={x:400,y:250},dt=.025,a=55*Math.PI/180,v=B1_TUNING.rocket.launchSpeed;
 for(const d of [-1,1])for(const g of [.25,.5]){const pts=rocketAimPath(f,55,d,g,[],25);
  assert.ok(Math.abs(pts[2]-d*v*Math.cos(a)*dt)<1e-6);assert.ok(Math.abs(pts[3]+20+v*Math.sin(a)*dt-g*1600*dt*dt/2)<1e-6);}
 const clipped=rocketAimPath(f,5,1,.5,[{id:'wall',x:470,y:0,width:25,height:300,dx:0,dy:0,oneWay:false}],25);assert.ok(Math.abs(clipped.at(-2)!-56)<1e-6);
});
test('a remote reticle becomes a placed beacon and visual-only followups never draw a projectile',()=>{
 const e:FormVisualEntity={id:1,kind:'beacon',owner:0,x:0,y:0,ageMs:0,lifeMs:2400,phase:'flying',beaconControlled:true};
 const render=(entity:FormVisualEntity)=>{const {ctx,calls}=recorder();batchEntity(ctx,entity,0,'red');return calls;};
 assert.ok(render(e).some(c=>c.name==='ellipse'&&c.args[2]===16&&c.args[3]===16));
 assert.ok(!render({...e,phase:'ready',beaconControlled:false}).some(c=>c.name==='ellipse'&&c.args[2]===16&&c.args[3]===16));
 assert.deepEqual(render({...e,kind:'waveSlash',phase:'active',b1VisualOnly:true}),[]);
});
test('the three actual finisher events animate different cuts and each contact has its own shovel flash',()=>{
 const fx={kind:'formImpact',id:1,x:200,y:120,owner:0,form:'shadow_ronin',size:100,lifeMs:260,facing:1,effectTag:'moonSlash2',ageMs:0,color:0} as Effect;
 const rotations:number[]=[];for(let beat=0;beat<3;beat++){
  const events=Array.from({length:beat+1},(_,i)=>({...fx,id:i+1,ageMs:(beat-i)*B1_TUNING.shadow.finalVisualMs+10})),{ctx,calls}=recorder();
  batchImpact(ctx,events[beat],.05,events);rotations.push(calls.find(c=>c.name==='rotate')!.args[0]);
 }assert.equal(new Set(rotations).size,3);
 const old=recorder();batchImpact(old.ctx,{...fx,ageMs:160},.65);assert.deepEqual(old.calls,[]);
 const hit=recorder();batchImpact(hit.ctx,{...fx,form:'recycler',effectTag:'mechShovel'},.2);assert.ok(hit.calls.some(c=>c.name==='scale'));assert.ok(!hit.calls.some(c=>c.name==='ellipse'));
});
