import test from 'node:test';
import assert from 'node:assert/strict';
import {ComfortableCamera} from './camera';
import {ArenaEngine} from './engine';
import {getStage} from './stage';
const actors=()=>{const e=new ArenaEngine({mode:'versus',characters:['trash','peach'],stocks:3,seed:1});for(const [i,f] of e.fighters.entries())Object.assign(f,{x:480+i*160,y:152.65,state:'idle',spawnMs:0});return e.fighters;};
const bounds=getStage().cameraBounds;
test('attacks and ordinary small movements do not pump camera zoom',()=>{
 const f=actors(),c=new ComfortableCamera();c.update(f,bounds,16);const start={...c.camera};
 for(let i=0;i<300;i++){f[0].action=i%2?'upSpecial':'punch';f[0].actionMs=i*16;f[0].x=480+Math.sin(i)*12;c.update(f,bounds,1000/144);}
 assert.deepEqual(c.camera,start);
});
test('zoom stays broad briefly after fighters regroup and ignores eliminated / spawn outliers',()=>{
 const f=actors(),c=new ComfortableCamera();f[0].x=150;f[1].x=1000;c.update(f,bounds,16);const wide=c.view.width;
 f[0].x=480;f[1].x=640;for(let i=0;i<30;i++)c.update(f,bounds,16);assert.equal(c.view.width,wide);
 for(let i=0;i<240;i++)c.update(f,bounds,16);assert.ok(c.view.width<wide-70);
 const second=new ComfortableCamera();f[1].state='spawn';f[1].x=1e6;second.update(f,bounds,16);assert.ok(second.view.width<=640);
});
test('an in-bounds fighter returning from spawn remains inside the view immediately',()=>{
 const f=actors(),c=new ComfortableCamera();f[0].x=200;f[1].x=900;f[1].state='spawn';c.update(f,bounds,16);f[1].state='idle';c.update(f,bounds,16);assert.ok(c.view.x<=f[0].x-22+1e-7);assert.ok(c.view.x+c.view.width>=f[1].x+22-1e-7);
});
for(const rate of [60,120,144])test('camera stays finite and in stage bounds through exits / respawns at '+rate+'Hz',()=>{
 const f=actors(),c=new ComfortableCamera();for(let i=0;i<rate*3;i++){f[0].x=480+Math.sin(i/rate*3)*300;f[1].y=152-Math.sin(i/rate*5)*180;c.update(f,bounds,1000/rate);assert.ok(Number.isFinite(c.camera.z));assert.ok(c.camera.z<=600/620);assert.ok(c.view.width<=Math.max(bounds.right-bounds.left,(bounds.bottom-bounds.top)*1.5));}
 f[0].x=1e6;f[0].state='eliminated';c.update(f,bounds,16);assert.ok(Number.isFinite(c.camera.x));
});
for(const viewport of [{width:600,height:900,minimumWidth:440},{width:600,height:240,minimumWidth:440},{width:600,height:450,minimumWidth:440}])test('responsive camera preserves projection and both fighters at '+viewport.width+'x'+viewport.height,()=>{
 const f=actors(),camera=new ComfortableCamera();camera.update(f,bounds,16,viewport);assert.ok(Math.abs(camera.view.width/camera.view.height-viewport.width/viewport.height)<1e-9);assert.ok(camera.view.width<=640);for(const actor of f){const x=(actor.x-camera.camera.x)*camera.camera.z+viewport.width/2,y=(actor.y-23-camera.camera.y)*camera.camera.z+viewport.height/2;assert.ok(x>=0&&x<=viewport.width);assert.ok(y>=0&&y<=viewport.height);}
 for(let i=0;i<120;i++){f[0].x=420+Math.sin(i/20)*180;f[1].x=720;camera.update(f,bounds,16,viewport);assert.ok(Number.isFinite(camera.camera.z));assert.ok(Math.abs(camera.view.width/camera.view.height-viewport.width/viewport.height)<1e-9);}
});
test('mobile closer framing increases fighter size without changing the desktop camera',()=>{
 const f=actors(),desktop=new ComfortableCamera(),mobile=new ComfortableCamera();desktop.update(f,bounds,16);mobile.update(f,bounds,16,{width:600,height:900,minimumWidth:440});assert.ok(mobile.camera.z>desktop.camera.z*1.2);assert.equal(desktop.view.width/desktop.view.height,1.5);
});
test('orientation changes reframe immediately at zero delta while paused',()=>{
 const f=actors(),camera=new ComfortableCamera();camera.update(f,bounds,16,{width:600,height:900,minimumWidth:440});camera.update(f,bounds,0,{width:600,height:240,minimumWidth:440});assert.equal(camera.view.width/camera.view.height,2.5);assert.ok(Number.isFinite(camera.camera.z));for(const actor of f){const y=(actor.y-23-camera.camera.y)*camera.camera.z+120;assert.ok(y>=0&&y<=240);}
});

