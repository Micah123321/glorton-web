import test from 'node:test';
import assert from 'node:assert/strict';
import type {Platform,StageId} from './model';
import {getStage,platformsAt,SPAWNS,STAGES} from './stage';

// Independent fixtures transcribed from SWF display-list matrices and shape bounds.
// Bounds are from root frame 51's Rectangle constructors, also in as10b.as:337-353.
type Geometry = readonly [string,number,number,number,number,boolean];
const GEOMETRY:Record<StageId,readonly Geometry[]> = {
 rooftop:[
  ['roof',214.3,254.05,747.07,538.93,false],
  ['upper',354.05,152.65,465.69,11.85,true],
  ['left',148.7,300.75,73.3,10.23,true],
  ['right',953.25,300.75,73.3,12.08,true],
  ['right-block',876.6,229.5,47.61,24.54,false],
  ['left-block',308.7,230.05,47.61,24.54,false],
  ['moving',524.1,89.75,36.5,7.1,true],
 ],
 mogadishu:[
  ['fixed2',-401.4,122.1,156,257,false],
  ['fixed3',-245.4,149.1,244.84,230.08,false],
  ['fixed4',-0.55,98,154.85,281.02,false],
  ['fixed5',154.3,180.55,134.88,198.65,false],
  ['fixed6',331.3,180.25,134.88,243.5,false],
  ['fixed7',463.5,124.1,157.84,253.94,false],
  ['fixed8',662.1,188.55,132.25,203.15,false],
  ['fixed9',793.9,154.55,153.78,222.26,false],
  ['fixed10',947.7,238.95,242.8,137.86,false],
  ['fixed11',1190.5,186.15,156.84,190.54,false],
  ['fixed1',-1157.5,376.7,3048.91,127.58,false],
  ['moving1',-127.9,98,127.33,7.46,true],
  ['moving2',467.4,-31.65,147.35,7.46,true],
  ['moving3',1064.2,186.15,126.28,7.46,true],
  ['fixed12',288.7,301.7,42.59,76.67,false],
  ['fixed13',621.35,302.55,40.86,76.67,false],
 ],
 b52:[
  ['fixed3',741.3,11.2,162.12,29.92,false],
  ['moving2',815.85,211.55,209.42,9.52,true],
  ['fixed1',332.25,11.2,409.04,43.16,false],
  ['fixed2',281.6,24.45,50.66,29.92,false],
  ['moving1',20.25,194.65,209.42,9.52,true],
 ],
 space:[
  ['fixed1',-237.55,156.5,509.68,70.29,false],
  ['fixed2',411.7,-84.85,314.36,42.92,false],
  ['moving1',-674.2,20.8,300.67,8.29,true],
  ['fixed5',-602.3,273.15,168.18,172.66,false],
  ['fixed6',462.25,340.7,222.4,166.75,false],
  ['fixed3',-384.25,-224.7,142.61,27.31,false],
  ['fixed4',449.1,-41.95,242.85,89.89,false],
  ['fixed7',-364.4,-197.4,98.78,39.16,false],
  ['fixed8',-143.85,226.8,313.96,175.09,false],
 ],
};
const SPAWN_FIXTURES:Record<StageId,readonly (readonly [number,number])[]> = {
 rooftop:[[528.65,152.5],[585.3,152.5],[472,152.5],[641.95,152.5]],
 mogadishu:[[-159.85,148.6],[-103.2,96.75],[-216.5,148.6],[-46.55,96.75]],
 b52:[[495.15,9.75],[619.2,9.75],[371.05,9.75],[743.45,9.75]],
 space:[[208.25,154.95],[-164.15,154.95],[84,154.95],[-40.05,154.95]],
};
const BOUND_FIXTURES:Record<StageId,readonly (readonly [number,number,number,number])[]> = {
 rooftop:[[-50,1150,-200,500],[100,1050,-100,350]],
 mogadishu:[[-1000,1700,-200,500],[-900,1700,-100,400]],
 b52:[[-50,1150,-300,400],[50,1000,-200,350]],
 space:[[-900,800,-500,700],[-800,700,-400,600]],
};
const IDS:StageId[]=['rooftop','mogadishu','b52','space'];
const close=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`);
const platform=(ms:number,stage:StageId,id:string)=>platformsAt(ms,stage).find(p=>p.id===id)!;
const moving=(ms:number)=>platform(ms,'rooftop','moving');
const geometry=(p:Platform):Geometry=>[p.id,p.x,p.y,p.width,p.height,p.oneWay];

for(const stage of IDS){
 test(`${stage}: every authored Fixed/Moving collider has the original geometry`,()=>{
  assert.deepEqual(platformsAt(0,stage).map(geometry),GEOMETRY[stage]);
  for(const ms of [0,1000/60,2833,5566,13600]){
   const platforms=platformsAt(ms,stage);
   assert.equal(new Set(platforms.map(p=>p.id)).size,platforms.length);
   for(const p of platforms){
    assert.ok([p.x,p.y,p.width,p.height,p.dx,p.dy].every(Number.isFinite));
    assert.ok(p.width>0&&p.height>0);
   }
  }
 });
 test(`${stage}: all four SpawnP markers remain over a nearby platform`,()=>{
  const {spawns,bounds}=getStage(stage),platforms=platformsAt(0,stage);
  assert.equal(spawns.length,4);
  assert.deepEqual(spawns.map(p=>[p.x,p.y]),SPAWN_FIXTURES[stage]);
  assert.equal(new Set(spawns.map(p=>p.x)).size,4);
  for(const spawn of spawns){
   assert.ok(spawn.x>bounds.left&&spawn.x<bounds.right&&spawn.y>bounds.top&&spawn.y<bounds.bottom);
   assert.ok(platforms.some(p=>spawn.x>=p.x&&spawn.x<=p.x+p.width&&p.y>=spawn.y&&p.y-spawn.y<2),
    `${stage} spawn ${spawn.x},${spawn.y} has no support below its feet`);
  }
 });
 test(`${stage}: blast and camera bounds use the original Rectangle extents`,()=>{
  const definition=getStage(stage);
  assert.strictEqual(definition,STAGES[stage]);
  assert.ok(definition.name.length&&definition.description.length);
  assert.deepEqual([definition.bounds,definition.cameraBounds].map(b=>[b.left,b.right,b.top,b.bottom]),BOUND_FIXTURES[stage]);
 });
}

test('default rooftop API and its original two spawn slots stay compatible',()=>{
 assert.deepEqual(platformsAt(1234),platformsAt(1234,'rooftop'));
 assert.deepEqual(SPAWNS,[{x:528.65,y:152.5},{x:585.3,y:152.5}]);
 assert.deepEqual(getStage().spawns.slice(0,2),SPAWNS);
 assert.equal(new Set(IDS.map(stage=>JSON.stringify(platformsAt(0,stage).map(geometry)))).size,4);
});

test('moving platform interpolates authored positions at sixty hertz',()=>{
 const a=moving(0),mid=moving(1000/60),b=moving(1000/30);
 close(mid.x,(a.x+b.x)/2);assert.notEqual(mid.x,a.x);
 close(mid.x,524.075);close(mid.y,89.75);
 assert.equal(getStage('rooftop').platforms.find(p=>p.id==='moving')!.track!.length,350);
});

test('rooftop holds offstage through frame 167 and jumps only at authored frame 168',()=>{
 for(const frame of [112,113,150,167,167.999]){
  const p=moving((frame-1)*1000/30);close(p.x,-222.85);close(p.y,34.8);
 }
 const destination=moving(167*1000/30);close(destination.x,1169.8);close(destination.y,-9.2);
 const mid=moving(167.5*1000/30);close(mid.x,1166.45);close(mid.y,-9.05);
});

test('B52 preserves both authored trajectories and interpolates their independent motion',()=>{
 const left=platform(85*1000/30,'b52','moving1'),right=platform(85*1000/30,'b52','moving2');
 close(left.x,-15.1);close(left.y,140.15);close(right.x,829.25);close(right.y,183.75);
 const mid=platform(84.5*1000/30,'b52','moving2');close(mid.x,829.725);close(mid.y,183.7);
 close(platform(1000/60,'b52','moving1').y,194.625);
 assert.equal(getStage('b52').platforms.find(p=>p.id==='moving1')!.track!.length,170);
 assert.equal(getStage('b52').platforms.find(p=>p.id==='moving2')!.track!.length,167);
});

for(const [stage,frames] of [['rooftop',408],['b52',170]] as const){
 test(`${stage}: authored period wraps in both time directions without changing geometry`,()=>{
  assert.equal(getStage(stage).frameCount,frames);
  const period=frames*1000/30;
  for(const time of [0,1000/60,1234.5,period-1000/60]){
   const base=platformsAt(time,stage);
   for(const offset of [-2*period,-period,period,3*period]){
    const next=platformsAt(time+offset,stage);
    assert.deepEqual(next.map(p=>[p.id,p.width,p.height,p.oneWay]),base.map(p=>[p.id,p.width,p.height,p.oneWay]));
    for(let i=0;i<base.length;i++){close(next[i].x,base[i].x);close(next[i].y,base[i].y);}
   }
  }
  const before=platformsAt(period-0.001,stage),after=platformsAt(period,stage);
  for(let i=0;i<before.length;i++){close(before[i].x,after[i].x);close(before[i].y,after[i].y);}
 });
}

test('Mogadishu and Space retain their static collision geometry at arbitrary times',()=>{
 for(const stage of ['mogadishu','space'] as const)for(const time of [-10000,1000/60,5666.7,99999])
  assert.deepEqual(platformsAt(time,stage),platformsAt(0,stage));
});

test('returned platform instances can be updated by the engine without corrupting stage data',()=>{
 const platforms=platformsAt(0,'b52');platforms[0].x=-999;platforms[0].dx=123;platforms.pop();
 assert.deepEqual(platformsAt(0,'b52').map(geometry),GEOMETRY.b52);
 assert.equal(platformsAt(0,'b52')[0].dx,0);
});
