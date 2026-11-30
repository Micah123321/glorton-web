import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {writeFile,mkdtemp,cp,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createServer} from 'vite';
const scratch=await realpath(await mkdtemp(path.join(tmpdir(),'arena-perf-')));
for(const name of ['src','public','index.html','package.json'])await cp(name,path.join(scratch,name),{recursive:true});
const server=await createServer({root:scratch,configFile:false,envFile:false,cacheDir:path.join(scratch,'.cache'),server:{host:'127.0.0.1',port:5199,strictPort:true,hmr:false,fs:{allow:[scratch,path.resolve('node_modules')]}},logLevel:'error'});await server.listen();
const origin='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin&&r.request().method()==='GET'&&!/^\/(api|rpc)/.test(u.pathname)?r.continue():r.abort();});
 await context.routeWebSocket('**/*',()=>{});
 const page=await context.newPage();await page.goto(origin);
 const result=await page.evaluate(async()=>{
  const {ArenaEngine}=await import('/src/game/engine.ts');
  const {createCup}=await import('/src/tournament.ts');
  const {makeCupConfig,simulateCupGame}=await import('/src/tournament-battle.ts');
  const {CupFlow}=await import('/src/tournament-flow.ts');
  const {idleInput}=await import('/src/game/model.ts');
  const rows=[];
  const percentile=(a,p)=>a.toSorted((x,y)=>x-y)[Math.floor((a.length-1)*p)];
  for(const format of ['solo','duos','ffa']){
   const cup=createCup(42,7,null,format,false,{size:32,nameVersion:2}),config=makeCupConfig(cup,cup.matches[0],0);
   for(let pass=0;pass<3;pass++){
    const original=ArenaEngine.prototype.step;let total=0,chunk=0,chunks=[],steps=0,snapshotMs=0,snapshotBytes=0;
    ArenaEngine.prototype.step=function(...args){const t=performance.now();const out=original.apply(this,args);const dt=performance.now()-t;total+=dt;chunk+=dt;steps++;if(steps%120===0){chunks.push(chunk);chunk=0;}return out;};
    const start=performance.now();let round;try{await simulateCupGame(config,0,new AbortController().signal,r=>round=r,undefined,format==='ffa');}finally{ArenaEngine.prototype.step=original;}
    const elapsed=performance.now()-start;if(chunk)chunks.push(chunk);
    const engine=new ArenaEngine({...config,rule:'time',timeLimitMs:0});engine.phase='playing';
    const snapTimes=[],stepTimes=[];for(let i=0;i<1800;i++){let t=performance.now();engine.step();stepTimes.push(performance.now()-t);t=performance.now();const snapshot=engine.exportState();const ms=performance.now()-t;snapshotMs+=ms;snapTimes.push(ms);if(i===1799)snapshotBytes=JSON.stringify(snapshot).length;}
    rows.push({format,pass,simulation:{frames:steps,elapsedMs:elapsed,engineMs:total,chunkP95Ms:percentile(chunks,.95),chunkMaxMs:Math.max(...chunks),hash:round.hash},snapshot:{steps:1800,totalMs:snapshotMs,p95Ms:percentile(snapTimes,.95),averageMs:snapshotMs/1800,stepAverageMs:stepTimes.reduce((a,b)=>a+b,0)/1800,jsonChars:snapshotBytes}});
   }
  }
  const storage=[];
  for(const changes of [0,1800,12000]){
   localStorage.clear();const flow=new CupFlow(()=>{},()=>{});flow.cup=createCup(42,7,null,'solo',false,{size:32,nameVersion:2});
   const replay={v:1,rounds:[{hash:'1234abcd',frames:18000,inputs:Array.from({length:changes},(_,i)=>[i,{...idleInput(),left:i%2===0}]),pauses:[],stats:Array.from({length:2},()=>({kills:1,deaths:1,damage:100,assists:0}))}]};
   const times=[];for(let id=0;id<8;id++){const t=performance.now();flow.record(id,0,replay);times.push(performance.now()-t);}
   await flow.flushReplays();
   const size=(localStorage.getItem('glorton-form-cup-v1')??'').length,t=performance.now();const restored=new CupFlow(()=>{},()=>{});storage.push({changesPerGame:changes,games:8,writeMs:times,chars:size,restoreMs:performance.now()-t,restored:!!restored.cup});
  }
  const checks={};
  const cup=createCup(99,7,null,'solo',false,{size:32,nameVersion:2});
  const replay={v:1,rounds:[{hash:'1234abcd',frames:1000,inputs:Array.from({length:300},(_,i)=>[i,{...idleInput(),left:i%2===0}]),pauses:[],stats:[{kills:1,deaths:0,damage:25,assists:0},{kills:0,deaths:1,damage:5,assists:0}]}]};
  localStorage.clear();const flow=new CupFlow(()=>{},()=>{});flow.cup=cup;flow.record(0,0,replay);await flow.flushReplays();
  const raw=localStorage.getItem('glorton-form-cup-v1'),saved=JSON.parse(raw),key=saved.replayKeys[0][0];
  if(!key||saved.replays?.[0]?.[0])throw Error('Large replay was not split');
  const restored=new CupFlow(()=>{},()=>{});if(restored.cup.matches[0].games[0].replay)throw Error('Eager replay read');
  if(!await restored.replay(0,0)||JSON.stringify(restored.cup.matches[0].games[0].replay)!==JSON.stringify(replay))throw Error('Replay restore mismatch');
  if(localStorage.getItem('glorton-form-cup-v1')!==raw)throw Error('Replay read rewrote save');checks.asyncRoundtrip=true;
  const lazy=new CupFlow(()=>{},()=>{},true);if(lazy.cup!==null)throw Error('Eager cup restore');lazy.load();if(!lazy.cup)throw Error('Lazy restore failed');checks.lazyRestore=true;
  const store=await import('/src/tournament-replay-store.ts');await store.deleteReplay(key);
  const missing=new CupFlow(()=>{},()=>{});if(await missing.replay(0,0)||!missing.error||!missing.cup.matches[0].winner)throw Error('Missing replay lost result');checks.missingReplay=true;
  const legacy=JSON.parse(raw);delete legacy.replayKeys;legacy.replays=[[replay]];localStorage.setItem('glorton-form-cup-v1',JSON.stringify(legacy));
  const migrated=new CupFlow(()=>{},()=>{});await migrated.flushReplays();const migratedRaw=JSON.parse(localStorage.getItem('glorton-form-cup-v1'));if(!migratedRaw.replayKeys[0][0]||migratedRaw.replays?.[0]?.[0])throw Error('Migration failed');checks.legacyMigration=true;
  const abandoned=new CupFlow(()=>{},()=>{});abandoned.cup=createCup(100,7,null,'solo',false,{size:32});abandoned.record(0,0,replay);abandoned.reset();await abandoned.flushReplays();if(localStorage.getItem('glorton-form-cup-v1')!==null)throw Error('Late write resurrected cup');checks.cancelledWrite=true;
  const originalOpen=IDBFactory.prototype.open;IDBFactory.prototype.open=function(){throw Error('synthetic storage denial');};
  try{
   const denied=new CupFlow(()=>{},()=>{});denied.cup=createCup(110,7,null,'solo',false,{size:32});denied.record(0,0,replay);await denied.flushReplays();
   if(!denied.error||!new CupFlow(()=>{},()=>{}).cup.matches[0].winner)throw Error('Denied storage lost results');
   localStorage.setItem('glorton-form-cup-v1',JSON.stringify(legacy));const retained=new CupFlow(()=>{},()=>{});await retained.flushReplays();
   if(!JSON.parse(localStorage.getItem('glorton-form-cup-v1')).replays?.[0]?.[0])throw Error('Failed migration deleted original');
   checks.storageFailure=true;
  }finally{IDBFactory.prototype.open=originalOpen;}

  const assets=await import('/src/game/original-assets.ts'),scenes=await import('/src/game/original-scenes.ts');
  const roster=[{character:'peach',skin:'red'}];let t=performance.now();await assets.loadOriginalAssets(roster);await scenes.loadOriginalScenes('rooftop');const coldMs=performance.now()-t,decodes=assets.originalAssetStatus();
  assets.suspendOriginalAssets();scenes.suspendOriginalScenes();t=performance.now();await assets.loadOriginalAssets(roster);await scenes.loadOriginalScenes('rooftop');const warmMs=performance.now()-t;
  checks.cache={coldMs,warmMs,before:decodes,after:assets.originalAssetStatus(),scene:scenes.originalSceneCacheStats()};assets.releaseOriginalAssets();scenes.releaseOriginalScenes();
  return {checks,environment:{userAgent:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency},rows,storage};
 });
 await writeFile('artifacts/performance-optimized-20261130.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await browser.close();await server.close();}