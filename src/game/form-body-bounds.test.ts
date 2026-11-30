import test,{afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ArenaEngine} from './engine';
import {loadOriginalAssets,releaseOriginalAssets,originalFighterBounds,originalFighterBodyBounds} from './original-assets';
import type {CharacterId} from './model';
const keys=['fetch','Image','createImageBitmap'] as const;
const saved=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
afterEach(()=>{releaseOriginalAssets();for(const k of keys){const d=saved.get(k);if(d)Object.defineProperty(globalThis,k,d);else Reflect.deleteProperty(globalThis,k);}});
async function load(){
 const atlas=JSON.parse(readFileSync(new URL('../../public/original/atlas.json',import.meta.url),'utf8'));
 class ImageStub{onload:(()=>void)|null=null;set src(v:string){if(v)queueMicrotask(()=>this.onload?.());}async decode(){}}
 Object.defineProperty(globalThis,'Image',{configurable:true,value:ImageStub});
 Object.defineProperty(globalThis,'fetch',{configurable:true,value:async()=>({ok:true,json:async()=>atlas})});
 Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:undefined});
 await loadOriginalAssets([],true);
}
test('beam raster grows but body accessory stays on the caster on both sides and in air',async()=>{
 await load();const f=new ArenaEngine({mode:'versus',characters:['strawberry','coffee'],stocks:3,seed:1}).fighters[0];
 for(const grounded of [true,false])for(const facing of [1,-1] as const){Object.assign(f,{x:300,y:200,action:'special',state:'attack',actionMs:400,grounded,facing});const full={...originalFighterBounds(f,1000)},body={...originalFighterBodyBounds(f,1000)};assert.ok(full.right-full.left>200);assert.ok(body.right-body.left<40);assert.ok(Math.abs((body.left+body.right)/2-f.x)<10);assert.ok(Math.abs((full.left+full.right)/2-f.x)>80);const exported={...f};for(const ms of [0,100,250,500]){f.actionMs=ms;assert.deepEqual(originalFighterBodyBounds(f,1000),body);}f.actionMs=400;assert.deepEqual(f,exported);}
});
test('all character attack and electric effects stay outside body bounds; idle bounds remain authored',async()=>{
 await load();for(const character of ['strawberry','peach','trash','coffee','default','aubergine'] as CharacterId[]){const f=new ArenaEngine({mode:'versus',characters:[character,'coffee'],stocks:3,seed:1}).fighters[0];Object.assign(f,{x:300,y:200,state:'idle',action:'none',spawnMs:0});assert.deepEqual(originalFighterBodyBounds(f,1000),originalFighterBounds(f,1000));for(const action of ['special','upSpecial','superSpecial','uppercut'] as const){Object.assign(f,{action,state:'attack',actionMs:500});const body=originalFighterBodyBounds(f,1000);assert.ok(body.right-body.left<40,character+' '+action);assert.ok(body.bottom-body.top<45,character+' '+action);assert.ok(Math.abs((body.left+body.right)/2-f.x)<15);}Object.assign(f,{action:'none',electricMs:100});assert.ok(originalFighterBodyBounds(f,1000).right-originalFighterBodyBounds(f,1000).left<40);}
});
