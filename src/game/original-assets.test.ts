import test,{afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {Fighter} from './model';
import {assetId,drawOriginal,drawOriginalFighter,loadOriginalAssets,originalAssetStatus,originalFighterAnimation,originalFighterBounds,originalFrameCount,releaseOriginalAssets,suspendOriginalAssets,warmOriginalAssets} from './original-assets';
const globals=['fetch','Image','createImageBitmap'] as const;
const descriptors=new Map(globals.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
afterEach(()=>{releaseOriginalAssets();for(const key of globals){const descriptor=descriptors.get(key);if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);}});
function deferred<T>(){let resolve!:(value:T)=>void,reject!:(reason:unknown)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
const matrix={sx:.9,sy:1.1,r0:.2,r1:-.3,tx:2,ty:-4};
const frame=(file:string)=>({file,x:0,y:0,w:12,h:18,width:4,height:6,ox:1.25,oy:2.5});
function manifest(){
 const exports={BoomStar:1,Shield:2,Spawn1:3,Spawn2:4,Star:5,MineVisible:6,GrenadeVisible:7,ItemIndicator:8,Bullet:9,Rocket:10,Garbage:11,EnergyBall:12,Poop:13,Pencil:14,PeachUpperFired:35};
 const sprites:Record<string,ReturnType<typeof frame>[]>={};for(const [name,id] of Object.entries(exports))sprites['red:'+id]=[frame(name==='Star'?'star.webp':['Bullet','Rocket'].includes(name)?'projectile-peach.webp':name==='Garbage'?'projectile-trash.webp':['Poop','Pencil','EnergyBall'].includes(name)?'projectile-'+name+'.webp':'common.webp')];
 const characters:Record<string,{pose:number;actions:Record<string,{id:number;matrix:typeof matrix;frames:number;hands?:null[]}>}>=Object.fromEntries(['strawberry','peach','trash','coffee','default','aubergine'].map((name,i)=>{const id=20+i;sprites['red:'+id]=[frame(name+'-red.webp'),frame(name+'-red.webp')];sprites['blue:'+id]=[frame(name+'-blue.webp'),frame(name+'-blue.webp')];return [name,{pose:0,actions:{stil:{id,matrix,frames:2,hands:[null,null]},specialUp:{id,matrix,frames:2,hands:[null,null]}}}];}));
 sprites['red:35']=[frame('peach-red.webp'),frame('peach-fired-red.webp')];sprites['blue:35']=[frame('peach-blue.webp'),frame('peach-fired-blue.webp')];
 return {exports,sprites,characters};
}
function fixture(atlas=manifest()){
 releaseOriginalAssets();const requested:string[]=[],bitmaps:{file:string;closed:number;close:()=>void}[]=[],imageElements:ImageStub[]=[],decodeGates=new Map<string,Promise<void>>(),failures=new Set<string>();let metadataAttempts=0,metadataFailure=false,metadataGate:Promise<unknown>|undefined,bitmapGate:Promise<void>|undefined;
 class ImageStub {
  onload:(()=>void)|null=null;onerror:(()=>void)|null=null;file='';url='';cleared=0;width=12;height=18;
  constructor(){imageElements.push(this);}
  get src(){return this.url;}
  set src(value:string){this.url=value;if(!value){this.cleared++;return;}this.file=value.replace('/original/','');requested.push(this.file);queueMicrotask(()=>this.onload?.());}
  async decode(){await decodeGates.get(this.file);if(failures.delete(this.file))throw Error('decode failed');}
 }
 Object.defineProperty(globalThis,'Image',{configurable:true,writable:true,value:ImageStub});
 Object.defineProperty(globalThis,'fetch',{configurable:true,writable:true,value:async()=>{metadataAttempts++;if(metadataFailure){metadataFailure=false;return {ok:false,status:503};}if(metadataGate)await metadataGate;return {ok:true,json:async()=>atlas};}});
 Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,writable:true,value:async(image:ImageStub)=>{if(bitmapGate)await bitmapGate;const bitmap={file:image.file,width:12,height:18,closed:0,close(){this.closed++;}};bitmaps.push(bitmap);return bitmap;}});
 return {atlas,requested,bitmaps,imageElements,decodeGates,failures,get metadataAttempts(){return metadataAttempts;},failMetadata(){metadataFailure=true;},gateMetadata(promise:Promise<unknown>){metadataGate=promise;},gateBitmaps(promise:Promise<void>){bitmapGate=promise;}};
}
function context(){const draws:unknown[][]=[],fills:number[][]=[];const c={drawImage(...args:unknown[]){draws.push(args);},fillRect(...args:number[]){fills.push(args);},save(){},restore(){},resetTransform(){},translate(){},scale(){},transform(){},globalAlpha:1,globalCompositeOperation:'source-over',fillStyle:'',set shadowBlur(_value:number){throw Error('Blur on hot path');}};return {c:c as unknown as CanvasRenderingContext2D,draws,fills};}
function fighter():Fighter{return {id:0,character:'strawberry',skin:'red',x:100,y:200,vx:0,vy:0,facing:1,grounded:true,jumpCount:0,state:'idle',action:'none',actionMs:0,actionFrame:0,damage:0,combo:0,stocks:3,shield:100,invulnerableMs:0,stunMs:0,hitstopMs:0,spawnMs:0,downSpecialCooldownMs:0,upSpecialReady:true,lastAttacker:null,kills:0,deaths:0,actionHit:[],fired:false,aiCooldownMs:0,platformId:null,dropMs:0,targetId:null};}
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
test('roster selects common, skin and owner projectiles; star is opt-in',async()=>{
 const f=fixture();await loadOriginalAssets([{character:'strawberry',skin:'red'},{character:'peach',skin:'blue'}]);
 assert.deepEqual(new Set(f.requested),new Set(['common.webp','strawberry-red.webp','peach-blue.webp','peach-fired-blue.webp','projectile-peach.webp']));
 assert.equal(originalFrameCount(assetId('Star'),'orange'),1);assert.equal(originalFrameCount(999),0);
 await loadOriginalAssets([{character:'peach',skin:'blue'}],false,true);assert.ok(f.requested.includes('star.webp'));
 const {c}=context();assert.ok(drawOriginal(c,assetId('Star')));
});
test('skin-invariant actions load and draw through the owner shared page',async()=>{
 const f=fixture(),id=90;f.atlas.characters.strawberry.actions.electrocuted={id,matrix,frames:2};f.atlas.sprites['red:'+id]=[frame('projectile-strawberry.webp'),frame('projectile-strawberry.webp')];
 await loadOriginalAssets([{character:'strawberry',skin:'blue'}]);assert.deepEqual(new Set(f.requested),new Set(['common.webp','strawberry-blue.webp','projectile-strawberry.webp']));assert.equal(originalFrameCount(id,'blue'),2);
 const player=fighter(),c=context();player.skin='blue';player.electricMs=100;assert.equal(drawOriginalFighter(c.c,player,0),true);assert.equal((c.draws.at(-1)![0] as {file:string}).file,'projectile-strawberry.webp');
});
test('actual manifest keeps unselected fighter pages out of non-red and mixed rosters',async(t)=>{
 const atlas=JSON.parse(readFileSync(new URL('../../public/original/atlas.json',import.meta.url),'utf8')) as ReturnType<typeof manifest>,characters=Object.keys(atlas.characters) as Fighter['character'][];
 const nonRed=['blue','green','orange'],team=characters.map((character,i)=>({character,skin:nonRed[i%nonRed.length]}));
 const scenarios:{name:string;fighters:Pick<Fighter,'character'|'skin'>[]}[]=characters.flatMap(character=>nonRed.map(skin=>({name:character+'-'+skin,fighters:[{character,skin}]})));
 scenarios.push({name:'non-red-team',fighters:team},{name:'mixed-red-team',fighters:team.map((f,i)=>i===0?{...f,skin:'red'}:f)});
 for(const {name,fighters} of scenarios)await t.test(name,async()=>{
  const f=fixture(atlas);await loadOriginalAssets(fighters);const selected=new Set(fighters.map(f=>'fighter-'+f.character+'-'+f.skin));
  for(const file of f.requested)if(file.startsWith('fighter-'))assert.ok(selected.has(file.replace(/-\d+\.webp$/,'')),name+' loaded unselected page '+file);
  for(const selectedGroup of selected)assert.ok(f.requested.some(file=>file.startsWith(selectedGroup+'-')),name+' missing '+selectedGroup);
  for(const selectedFighter of fighters){const player={...fighter(),...selectedFighter,electricMs:100},c=context(),clip=atlas.characters[player.character].actions.electrocuted;assert.ok(clip);const frames=atlas.sprites[player.skin+':'+clip.id]??atlas.sprites['red:'+clip.id];assert.ok(frames?.length);assert.equal(drawOriginalFighter(c.c,player,0),true);assert.equal((c.draws.at(-1)![0] as {file:string}).file,frames[0].file);}
 });
});
test('omitted skins follow the fighter slot used by drawing',async()=>{
 const f=fixture();await loadOriginalAssets([{character:'strawberry'},{character:'peach'}]);assert.ok(f.requested.includes('strawberry-red.webp'));assert.ok(f.requested.includes('peach-blue.webp'));assert.ok(!f.requested.includes('peach-red.webp'));
});
test('identical overlapping rosters share their load promise',async()=>{
 const f=fixture(),gate=deferred<void>();f.decodeGates.set('strawberry-red.webp',gate.promise);const a=loadOriginalAssets([{character:'strawberry'}]),b=loadOriginalAssets([{character:'strawberry'}]);assert.equal(a,b);gate.resolve();await Promise.all([a,b]);assert.equal(f.requested.filter(file=>file==='strawberry-red.webp').length,1);
});
test('endurance includes every character in selected skins and Peach fired frames',async()=>{
 const f=fixture();await loadOriginalAssets([{character:'strawberry',skin:'blue'}],true);
 for(const character of Object.keys(f.atlas.characters))assert.ok(f.requested.includes(character+'-blue.webp'));
 assert.ok(f.requested.includes('peach-fired-blue.webp'));assert.ok(f.requested.includes('projectile-trash.webp'));assert.ok(!f.requested.includes('star.webp'));
});
test('metadata and decode failures retry with a clean pending slot',async()=>{
 const f=fixture();f.failMetadata();await assert.rejects(loadOriginalAssets(),/503/);await loadOriginalAssets();assert.equal(f.metadataAttempts,2);
 releaseOriginalAssets();f.failures.add('strawberry-red.webp');await assert.rejects(loadOriginalAssets([{character:'strawberry'}]),/decode failed/);assert.equal(originalAssetStatus().decoded,false);
 await loadOriginalAssets([{character:'strawberry'}]);assert.equal(originalAssetStatus().pending,0);assert.equal(originalAssetStatus().decoded,true);assert.equal(f.requested.filter(file=>file==='strawberry-red.webp').length,2);
});
test('decode readiness is shared across every drawing context',async()=>{
 const f=fixture(),gate=deferred<void>(),a=context(),b=context();f.decodeGates.set('strawberry-red.webp',gate.promise);
 const loading=loadOriginalAssets([{character:'strawberry'}]);await flush();assert.equal(warmOriginalAssets(a.c),false);assert.equal(a.draws.length,0);
 gate.resolve();await loading;assert.equal(warmOriginalAssets(a.c),true);assert.equal(warmOriginalAssets(b.c),true);assert.equal(warmOriginalAssets(),true);assert.equal(a.draws.length,0);assert.equal(b.draws.length,0);
});
test('bitmap conversion clears temporary image sources and retains the cached bitmaps',async()=>{
 const f=fixture();await loadOriginalAssets([{character:'strawberry'}]);assert.ok(f.imageElements.length>0);assert.ok(f.imageElements.every(image=>image.src===''&&image.cleared===1));assert.ok(f.bitmaps.every(bitmap=>bitmap.closed===0));
 const c=context();assert.equal(drawOriginal(c.c,20),true);assert.equal((c.draws.at(-1)![0] as {file:string}).file,'strawberry-red.webp');releaseOriginalAssets();assert.ok(f.bitmaps.every(bitmap=>bitmap.closed===1));
});
test('HTML image fallbacks retain active sources and clear them on eviction and release',async()=>{
 for(const bitmapFailure of [false,true]){
  const f=fixture();Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,writable:true,value:bitmapFailure?async()=>{throw Error('bitmap unsupported');}:undefined});
  await loadOriginalAssets([{character:'strawberry'}]);const old=f.imageElements.find(image=>image.file==='strawberry-red.webp')!,common=f.imageElements.find(image=>image.file==='common.webp')!;
  assert.ok(f.imageElements.every(image=>image.src!==''));const c=context();assert.equal(drawOriginal(c.c,20),true);assert.equal(c.draws.at(-1)![0],old);
  await loadOriginalAssets([{character:'peach',skin:'blue'}]);assert.equal(old.src,'');assert.equal(common.src,'/original/common.webp');assert.equal(f.requested.filter(file=>file==='common.webp').length,1);assert.equal(drawOriginal(c.c,21,'blue'),true);
  releaseOriginalAssets();assert.ok(f.imageElements.every(image=>image.src===''));assert.equal(originalAssetStatus().textures,0);
 }
});
test('overlapping fallback rosters preserve shared images while cancelling stale loads',async()=>{
 const f=fixture(),gate=deferred<void>();Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,writable:true,value:undefined});f.decodeGates.set('strawberry-red.webp',gate.promise);
 const old=loadOriginalAssets([{character:'strawberry'}]),rejected=assert.rejects(old,{name:'AbortError'});await flush();await loadOriginalAssets([{character:'peach',skin:'blue'}]);gate.resolve();await rejected;await flush();
 assert.equal(f.imageElements.find(image=>image.file==='strawberry-red.webp')!.src,'');assert.equal(f.imageElements.find(image=>image.file==='common.webp')!.src,'/original/common.webp');assert.equal(f.requested.filter(file=>file==='common.webp').length,1);assert.equal(originalAssetStatus().decoded,true);const c=context();assert.equal(drawOriginal(c.c,21,'blue'),true);
});
test('release closes cached bitmaps and drops old lastFrame references',async()=>{
 const f=fixture(),c=context(),player=fighter();await loadOriginalAssets([{character:'strawberry'}]);assert.equal(drawOriginalFighter(c.c,player,0),true);const old=f.bitmaps.slice();releaseOriginalAssets();for(const bitmap of old)assert.equal(bitmap.closed,1);assert.equal(drawOriginalFighter(c.c,player,10),false);
 const gate=deferred<void>();f.decodeGates.set('strawberry-red.webp',gate.promise);const pending=loadOriginalAssets([{character:'strawberry'}]);await flush();assert.equal(drawOriginalFighter(c.c,player,20),false);gate.resolve();await pending;assert.equal(drawOriginalFighter(c.c,player,30),true);assert.ok(!old.includes(c.draws.at(-1)![0] as typeof old[number]));
});
test('release during bitmap conversion closes late results without repopulating cache',async()=>{
 const f=fixture(),gate=deferred<void>();f.gateBitmaps(gate.promise);const loading=loadOriginalAssets([{character:'strawberry'}]);const rejected=assert.rejects(loading,{name:'AbortError'});await flush();releaseOriginalAssets();gate.resolve();await rejected;await flush();assert.equal(originalAssetStatus().textures,0);assert.equal(originalAssetStatus().pending,0);assert.equal(originalAssetStatus().loaded,false);assert.ok(f.bitmaps.length>0);assert.ok(f.bitmaps.every(bitmap=>bitmap.closed===1));assert.ok(f.imageElements.every(image=>image.src===''));
});
test('release during metadata fetch cannot install a stale manifest',async()=>{
 const f=fixture(),gate=deferred<void>();f.gateMetadata(gate.promise);const loading=loadOriginalAssets();const rejected=assert.rejects(loading,{name:'AbortError'});releaseOriginalAssets();gate.resolve();await rejected;assert.equal(originalAssetStatus().loaded,false);assert.equal(originalFrameCount(20),0);
});
test('a newer roster wins without cancellation closing a shared texture',async()=>{
 const f=fixture(),gate=deferred<void>();f.decodeGates.set('strawberry-red.webp',gate.promise);const old=loadOriginalAssets([{character:'strawberry'}]);const rejected=assert.rejects(old,{name:'AbortError'});await flush();await loadOriginalAssets([{character:'peach',skin:'blue'}]);gate.resolve();await rejected;assert.equal(originalAssetStatus().decoded,true);const c=context();assert.equal(drawOriginal(c.c,21,'blue'),true);assert.ok(f.bitmaps.filter(bitmap=>bitmap.file==='common.webp').every(bitmap=>bitmap.closed===0));
});
test('drawing reuses animation/bounds results and bounds match transformed corners',async()=>{
 const f=fixture();await loadOriginalAssets([{character:'strawberry'}]);const player=fighter(),c=context(),animation=originalFighterAnimation(player,0),bounds=originalFighterBounds(player,0);assert.equal(originalFighterAnimation(player,10),animation);assert.equal(originalFighterBounds(player,10),bounds);
 for(const facing of [1,-1] as const){player.facing=facing;const actual=originalFighterBounds(player,0),fr=f.atlas.sprites['red:20'][0];const points=[[-fr.ox,-fr.oy],[fr.width-fr.ox,-fr.oy],[-fr.ox,fr.height-fr.oy],[fr.width-fr.ox,fr.height-fr.oy]].map(([x,y])=>({x:player.x+(x*matrix.sx+y*matrix.r0+matrix.tx)*facing,y:player.y+x*matrix.r1+y*matrix.sy+matrix.ty}));assert.deepEqual(actual,{left:Math.min(...points.map(p=>p.x)),right:Math.max(...points.map(p=>p.x)),top:Math.min(...points.map(p=>p.y)),bottom:Math.max(...points.map(p=>p.y))});}
 player.starMs=100;for(let i=0;i<100;i++)assert.equal(drawOriginalFighter(c.c,player,i),true);assert.equal(c.fills.length,300);
});

test('menu suspend reuses decoded textures and metadata, with expiry and bounded eviction',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=fixture();await loadOriginalAssets([{character:'strawberry'}]);
 const requests=f.requested.length;suspendOriginalAssets();await loadOriginalAssets([{character:'strawberry'}]);
 assert.equal(f.requested.length,requests);assert.equal(f.metadataAttempts,1);
 const huge=f.bitmaps.find(b=>b.file==='strawberry-red.webp')! as typeof f.bitmaps[number]&{width:number;height:number};
 huge.width=4096;huge.height=4096;suspendOriginalAssets();assert.equal(huge.closed,1);
 await loadOriginalAssets([{character:'peach',skin:'blue'}]);suspendOriginalAssets();
 t.mock.timers.tick(60000);assert.equal(originalAssetStatus().textures,0);assert.equal(originalAssetStatus().loaded,false);
});

test('invulnerability flashing composes with the outer fighter opacity',async()=>{
 fixture();await loadOriginalAssets([{character:'strawberry'}]);const player=fighter(),view=context();player.invulnerableMs=100;view.c.globalAlpha=.5;
 assert.equal(drawOriginalFighter(view.c,player,80),true);assert.equal(view.c.globalAlpha,.2);
});
