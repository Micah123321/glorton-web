import test from 'node:test';
import assert from 'node:assert/strict';
import {renderResolution} from './render-resolution';
test('balanced 2K rendering uses the display pixel dimensions instead of a fixed small canvas',()=>{
 assert.deepEqual(renderResolution(2560,1360,1,'balanced'),{width:2560,height:1360});
 assert.deepEqual(renderResolution(1280,680,2,'balanced'),{width:2560,height:1360});
 assert.deepEqual(renderResolution(2048,1088,1.25,'balanced'),{width:2560,height:1360});
});
test('sharp supersamples while performance reduces pixels and both preserve the viewport aspect',()=>{
 const balanced=renderResolution(2560,1360,1,'balanced'),sharp=renderResolution(2560,1360,1,'sharp'),low=renderResolution(2560,1360,1,'performance');
 assert.deepEqual(sharp,{width:3200,height:1700});assert.ok(low.width*low.height<balanced.width*balanced.height/2);assert.ok(Math.abs(low.width/low.height-2560/1360)<.003);
});
test('high density phones respect the density and total pixel budget',()=>{
 for(const quality of ['performance','balanced','sharp'] as const)for(const [w,h,dpr]of [[390,622,3],[1024,732,2],[2560,1360,2],[7680,4320,4]]){
  const out=renderResolution(w,h,dpr,quality),budget=quality==='performance'?2_000_000:quality==='sharp'?12_000_000:8_000_000;
  assert.ok(out.width*out.height<=budget);assert.ok(Math.abs(out.width/out.height-w/h)<.01);
 }
 assert.deepEqual(renderResolution(390,622,3,'balanced'),{width:780,height:1244});
});
test('fractional CSS sizes and device densities remain stable and invalid values stay finite',()=>{
 assert.deepEqual(renderResolution(900,600,1,'balanced'),{width:900,height:600});
 assert.deepEqual(renderResolution(900,600,1.5,'balanced'),{width:1350,height:900});
 for(const [w,h,dpr]of [[NaN,Infinity,NaN],[0,0,0],[-10,20,-3]]){const out=renderResolution(w,h,dpr,'balanced');assert.ok(Number.isInteger(out.width)&&out.width>0);assert.ok(Number.isInteger(out.height)&&out.height>0);}
});
