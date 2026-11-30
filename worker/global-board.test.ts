import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {handleApi,type Database} from './index';
import {globalLeaderboard} from './global-board';
import {
 BOARD_VERSION,SCORE_VERSION,STAGES,boardKey,compositeScore,scoreBreakdown,
 type BoardRules,type GlobalLeaderboard,type ScoreEntry,
} from '../src/leaderboard-rules';

const rules:BoardRules={opponents:2,stage:'rooftop',stocks:3,itemFrequency:3,starItems:false};
const identity={'X-Player-ID':'00000000-0000-4000-8000-000000000001'};
const playerId=(browser=identity['X-Player-ID'],ip='local')=>createHash('sha256').update(browser+'|'+ip).digest('hex');
const migrationDirectory=new URL('../migrations/',import.meta.url);
interface SeedRun {
 id:string;playerId:string|null;rules?:Partial<BoardRules>;rulesVersion?:string;
 kills?:number|null;durationMs?:number|null;startedAt?:number;completedAt?:number|null;
}
function addPlayer(sqlite:DatabaseSync,id:string,name='Player '+id){
 sqlite.prepare('INSERT INTO endurance_players(id,name,created_at,updated_at) VALUES(?,?,1,1)').run(id,name);
}
function addRun(sqlite:DatabaseSync,input:SeedRun){
 const r={...rules,...input.rules},kills=input.kills===undefined?3:input.kills;
 const duration=input.durationMs===undefined?60000:input.durationMs,started=input.startedAt??1000;
 const completed=input.completedAt===undefined?started+(duration??60000):input.completedAt;
 sqlite.prepare(
  'INSERT INTO endurance_runs(id,token_hash,client_hash,rules_version,opponents,stage,stocks,item_frequency,star_items,character,started_at,completed_at,name,kills,duration_ms,player_id,board_key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
 ).run(input.id,'token-'+input.id,'client',input.rulesVersion??BOARD_VERSION,r.opponents,r.stage,r.stocks,
  r.itemFrequency,Number(r.starItems),'coffee',started,completed,'Raw name',kills,duration,input.playerId,boardKey(r));
}
function fixture(beforeGlobal?:(sqlite:DatabaseSync)=>void,beforeFormMetadata?:(sqlite:DatabaseSync)=>void){
 const sqlite=new DatabaseSync(':memory:');
 // Never open a persisted database; every fixture applies the complete migration chain.
 try{
  for(const name of readdirSync(migrationDirectory).filter(name=>/^\d+.*\.sql$/.test(name)).sort()){
   if(name==='0003_global_scores.sql')beforeGlobal?.(sqlite);
   if(name==='0005_form_metadata.sql')beforeFormMetadata?.(sqlite);
   sqlite.exec(readFileSync(new URL(name,migrationDirectory),'utf8'));
  }
 }catch(error){sqlite.close();throw error;}
 const reads:{sql:string;rows:number}[]=[];
 const DB:Database={prepare(sql){let params:unknown[]=[];return {
  bind(...values){params=values;return this;},
  async first<T>(){return (sqlite.prepare(sql).get(...params as never[])??null) as T|null;},
  async all<T>(){const results=sqlite.prepare(sql).all(...params as never[]) as T[];reads.push({sql,rows:results.length});return {results};},
  async run(){return sqlite.prepare(sql).run(...params as never[]);},
 };}};
 const call=(path:string,data?:unknown,headers:Record<string,string>={})=>handleApi(new Request('https://game.test'+path,{
  method:data===undefined?'GET':'POST',
  headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...headers},
  body:data===undefined?undefined:JSON.stringify(data),
 }),{DB});
 const start=async(overrides:Partial<BoardRules>={},headers:Record<string,string>=identity)=>{
  const response=await call('/api/endurance/start',{...rules,character:'coffee',...overrides},headers);
  assert.equal(response.status,201);return (await response.json() as {runToken:string}).runToken;
 };
 const finish=(runToken:string,kills=3,durationMs=1000,name='Player',headers:Record<string,string>=identity)=>
  call('/api/endurance/finish',{runToken,kills,durationMs,name},headers);
 const board=async(headers:Record<string,string>={})=>{
  const response=await call('/api/leaderboard',undefined,headers);assert.equal(response.status,200);
  return await response.json() as GlobalLeaderboard;
 };
 const legacy=async(overrides:Partial<BoardRules>={})=>{
  const query=new URLSearchParams(Object.entries({...rules,...overrides}).map(([key,value])=>[key,String(value)]));
  const response=await call('/api/leaderboard?'+query);assert.equal(response.status,200);
  return await response.json() as {entries:ScoreEntry[];rulesVersion:string;verified:false};
 };
 return {sqlite,DB,reads,call,start,finish,board,legacy};
}

test('global migration preserves raw data and chooses the best score from all historical runs',async()=>{
 let raw:unknown,players:unknown,legacyScores:unknown;
 const f=fixture(sqlite=>{
  addPlayer(sqlite,'history','Current name');addPlayer(sqlite,'rival');
  addRun(sqlite,{id:'old-ko-best',playerId:'history',kills:12,durationMs:240000});
  addRun(sqlite,{id:'old-score-best',playerId:'history',kills:11,durationMs:1100});
  addRun(sqlite,{id:'rival-best',playerId:'rival',kills:12,durationMs:240000});
  sqlite.prepare('INSERT INTO endurance_scores(player_id,board_key,run_id,kills,duration_ms,created_at) SELECT player_id,board_key,id,kills,duration_ms,completed_at FROM endurance_runs WHERE id=?').run('old-ko-best');
  raw=sqlite.prepare('SELECT * FROM endurance_runs ORDER BY id').all().map(row=>({...row}));
  players=sqlite.prepare('SELECT * FROM endurance_players ORDER BY id').all();
  legacyScores=sqlite.prepare('SELECT * FROM endurance_scores').all();
 });
 try{
  const migrated=f.sqlite.prepare('SELECT * FROM endurance_runs ORDER BY id').all();
  assert.deepEqual(migrated.map(({form,...run})=>run),raw);assert.ok(migrated.every(row=>row.form==='classic'));
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM endurance_players ORDER BY id').all(),players);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM endurance_scores').all(),legacyScores);
  const result=await f.board();
  assert.equal(result.totalPlayers,2);assert.equal(result.entries[0].id,'old-score-best');
  assert.equal(result.entries[0].name,'Current name');assert.equal(result.entries[0].kills,11);
  assert.ok(result.entries[0].score>result.entries[1].score);
  assert.equal((await f.legacy()).entries[0].id,'old-ko-best');
  assert.equal(result.rulesVersion,SCORE_VERSION);assert.equal(result.verified,false);
 }finally{f.sqlite.close();}
});

test('only valid completed standard runs with an existing player enter the global projection',async()=>{
 const f=fixture();try{
  addPlayer(f.sqlite,'valid');addRun(f.sqlite,{id:'valid',playerId:'valid'});
  const excluded:Omit<SeedRun,'id'|'playerId'>[]=[
   {rules:{itemFrequency:0}},{rules:{starItems:true}},{kills:0},{completedAt:null},
   {rulesVersion:'endurance-v1'},{rulesVersion:SCORE_VERSION},{kills:100001},
   {durationMs:43200001},{durationMs:0},{durationMs:null},{kills:null},{kills:1000,durationMs:1},
   {startedAt:9000000000000000,completedAt:9000000000060000},{startedAt:-1000,completedAt:59000},{kills:1.5},{durationMs:1000.5},{completedAt:86402000},{completedAt:1001,durationMs:60000},
  ];
  excluded.forEach((value,i)=>addRun(f.sqlite,{id:'excluded-'+i,playerId:'valid',...value}));
  for(const [id,owner] of [['no-owner',null],['empty-owner',''],['missing-player','absent']] as const)
   addRun(f.sqlite,{id,playerId:owner});
  const raw=f.sqlite.prepare('SELECT * FROM endurance_runs ORDER BY id').all();
  const result=await f.board();assert.equal(result.totalPlayers,1);assert.deepEqual(result.entries.map(row=>row.id),['valid']);
  assert.deepEqual(f.sqlite.prepare('SELECT id FROM endurance_global_candidates').all().map(row=>row.id),['valid']);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM endurance_runs ORDER BY id').all(),raw);
 }finally{f.sqlite.close();}
});

test('anonymous reads and empty or unranked identities have no personal score',async()=>{
 const f=fixture();try{
  for(const headers of [{},identity]){
   const result=await f.board(headers);assert.deepEqual(result.entries,[]);assert.equal(result.totalPlayers,0);
   assert.equal(result.personalBest,null);assert.equal(result.gapToPrevious,null);
  }
  assert.equal((await f.call('/api/leaderboard',undefined,{'X-Player-ID':'bad'})).status,400);
 }finally{f.sqlite.close();}
});

test('one snapshot returns top fifty and an outside personal rank without exposing identity data',async()=>{
 const f=fixture();try{
  const mine=playerId();
  for(let i=0;i<52;i++){
   const owner=i===51?mine:'player-'+i;addPlayer(f.sqlite,owner,'P'+i);
   addRun(f.sqlite,{id:'run-'+i,playerId:owner,rules:{opponents:1},kills:52-i});
  }
  const anonymous=await f.board();assert.equal(anonymous.entries.length,50);assert.equal(anonymous.totalPlayers,52);
  assert.equal(anonymous.personalBest,null);assert.equal(anonymous.gapToPrevious,null);
  assert.ok(anonymous.entries.every(row=>!row.isMine));
  f.sqlite.prepare('UPDATE endurance_runs SET form=? WHERE id=?').run('double_espresso','run-51');
  const previousReads=f.reads.length,result=await f.board(identity);
  assert.equal(f.reads.length-previousReads,1);assert.equal(f.reads.at(-1)?.rows,51);
  assert.equal(result.entries.length,50);assert.equal(result.personalBest?.rank,52);
  assert.equal(result.personalBest?.isMine,true);assert.equal(result.gapToPrevious,101);
  assert.equal(result.personalBest?.form,'double_espresso');assert.ok(result.entries.every(row=>row.form==='classic'));
  assert.ok(result.entries.every(row=>row.rank<=50&&!row.isMine));
  const serialized=JSON.stringify(result);
  for(const secret of [mine,identity['X-Player-ID'],'player_id','token_hash','client_hash','CF-Connecting-IP'])assert.equal(serialized.includes(secret),false);
  assert.equal((await f.board({...identity,'CF-Connecting-IP':'192.0.2.5'})).personalBest,null);
  const otherBrowser={'X-Player-ID':'00000000-0000-4000-8000-000000000002'};
  assert.equal((await f.board(otherBrowser)).personalBest,null);
 }finally{f.sqlite.close();}
});

test('equal scores use kills, duration, completion and id for both per-player and global order',async()=>{
 const f=fixture();try{
  for(const id of ['a','b','c','d','e'])addPlayer(f.sqlite,id);
  // Every run scores 100; fewer kills must lose even with the shortest duration.
  for(const [id,duration,completed] of [['b',60000,80000],['a',60000,80000],['c',60000,90000],['d',70000,90000]] as const)
   addRun(f.sqlite,{id,playerId:id,rules:{opponents:1,stocks:6},kills:2,durationMs:duration,completedAt:completed});
  addRun(f.sqlite,{id:'e',playerId:'e',rules:{opponents:1,stocks:3},kills:1,durationMs:20000});
  addRun(f.sqlite,{id:'a-worse',playerId:'a',rules:{opponents:1,stocks:6},kills:2,durationMs:80000});
  f.sqlite.prepare('UPDATE endurance_runs SET form=? WHERE id IN (?,?)').run('double_espresso','b','a-worse');
  const result=await globalLeaderboard(f.DB,'b');
  assert.deepEqual(result.entries.map(row=>row.id),['a','b','c','d','e']);
  assert.deepEqual(result.entries.map(row=>row.form),['classic','double_espresso','classic','classic','classic']);
  assert.equal(result.personalBest?.form,'double_espresso');
  assert.ok(result.entries.every(row=>row.score===100));assert.equal(result.totalPlayers,5);
  assert.equal(result.personalBest?.rank,2);assert.equal(result.gapToPrevious,1);
  assert.equal((await globalLeaderboard(f.DB,'a')).gapToPrevious,null);
 }finally{f.sqlite.close();}
});

test('renaming a player updates historical global and legacy entries without rewriting run names',async(t)=>{
 const f=fixture();let now=1700000000000;t.mock.method(Date,'now',()=>now);
 try{
  const token=await f.start();now+=1000;assert.equal((await f.finish(token,3,1000,'Original')).status,200);
  now+=1000;assert.equal((await f.call('/api/player',{name:'Renamed'},identity)).status,200);
  assert.equal((await f.board(identity)).personalBest?.name,'Renamed');
  assert.equal((await f.legacy()).entries[0].name,'Renamed');
  assert.equal((await f.finish(token,3,1000,'Original')).status,200);
  assert.equal((await f.board()).entries[0].name,'Renamed');
  assert.equal(f.sqlite.prepare('SELECT name FROM endurance_runs').get()?.name,'Original');
 }finally{f.sqlite.close();}
});

test('finish derives score only from frozen rules and results while keeping legacy entry compatibility',async()=>{
 const f=fixture();try{
  const frozenRules={...rules,opponents:3,stocks:1,form:'double_espresso' as const},token=await f.start(frozenRules);
  const response=await f.call('/api/endurance/finish',{
   runToken:token,kills:3,durationMs:1000,name:'Player',score:999999999,
   rulesVersion:'invented',rules:{...rules,opponents:1,stocks:99},opponents:1,stocks:99,character:'peach',form:'classic',
  },identity);
  assert.equal(response.status,200);const saved=await response.json() as any;
  assert.equal(saved.entry.kills,3);assert.equal(saved.entry.character,'coffee');assert.equal(saved.entry.form,'double_espresso');
  assert.equal(saved.score,compositeScore(3,1000,frozenRules));
  assert.deepEqual(saved.breakdown,scoreBreakdown(3,1000,frozenRules));
  assert.equal(saved.eligible,true);assert.equal(saved.verified,false);assert.equal(saved.rulesVersion,SCORE_VERSION);
  assert.equal(f.sqlite.prepare('SELECT rules_version FROM endurance_runs').get()?.rules_version,BOARD_VERSION);
  assert.equal((await f.legacy(frozenRules)).entries[0].id,saved.entry.id);
  assert.equal((await f.legacy(frozenRules)).entries[0].form,'double_espresso');
  const global=await f.board(identity);assert.equal(global.personalBest?.score,saved.score);
  assert.equal(global.personalBest?.form,'double_espresso');assert.equal(global.entries[0].form,'double_espresso');
  const retry=await f.finish(token);assert.equal(retry.status,200);assert.deepEqual(await retry.json(),saved);
  const conflict=await f.finish(token,4);assert.equal(conflict.status,409);
  const conflicting=await conflict.json() as any;assert.equal(conflicting.score,saved.score);assert.equal(conflicting.entry.kills,3);
 }finally{f.sqlite.close();}
});

test('zero kills and nonstandard rules stay raw and legacy-visible but never enter the global board',async()=>{
 const f=fixture();try{
  const zero=await f.start(),zeroResponse=await f.finish(zero,0);assert.equal(zeroResponse.status,200);
  const zeroScore=await zeroResponse.json() as any;
  assert.equal(zeroScore.score,0);assert.equal(zeroScore.eligible,false);assert.equal(zeroScore.breakdown.total,0);
  assert.equal((await f.legacy()).entries[0].kills,0);
  for(const overrides of [{itemFrequency:0},{starItems:true}]){
   const token=await f.start(overrides),response=await f.finish(token);assert.equal(response.status,200);
   const result=await response.json() as any;assert.equal(result.eligible,false);assert.ok(result.score>0);
   assert.equal((await f.legacy(overrides)).entries.length,1);
  }
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM endurance_runs WHERE completed_at IS NOT NULL').get()?.n,3);
  const result=await f.board(identity);assert.equal(result.totalPlayers,0);assert.equal(result.personalBest,null);
  assert.equal(result.gapToPrevious,null);
 }finally{f.sqlite.close();}
});

test('parallel finishes and retries freeze one result and retain one personal best',async()=>{
 const f=fixture();try{
  const token=await f.start();const replies=await Promise.all(Array.from({length:8},()=>f.finish(token)));
  assert.ok(replies.every(response=>response.status===200));
  const payloads=await Promise.all(replies.map(response=>response.json()));
  for(const payload of payloads)assert.deepEqual(payload,payloads[0]);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM endurance_runs WHERE completed_at IS NOT NULL').get()?.n,1);
  const left=await f.start(),right=await f.start();
  assert.deepEqual((await Promise.all([f.finish(left,2),f.finish(right,5)])).map(response=>response.status),[200,200]);
  const disputed=await f.start();const conflicts=await Promise.all([f.finish(disputed,3),f.finish(disputed,4)]);
  assert.deepEqual(conflicts.map(response=>response.status).sort(),[200,409]);
  const conflictingBodies=await Promise.all(conflicts.map(response=>response.json() as Promise<any>));
  assert.equal(conflictingBodies[0].score,conflictingBodies[1].score);
  assert.equal(conflictingBodies[0].entry.kills,conflictingBodies[1].entry.kills);
  const result=await f.board(identity);assert.equal(result.totalPlayers,1);assert.equal(result.entries.length,1);
  assert.equal(result.personalBest?.kills,5);assert.equal(result.personalBest?.rank,1);assert.equal(result.gapToPrevious,null);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM endurance_scores').get()?.n,1);
 }finally{f.sqlite.close();}
});

test('global SQL and TypeScript integer scores agree for seeded random inputs and rounding boundaries',()=>{
 const f=fixture();try{
  addPlayer(f.sqlite,'formula');let seed=0x7b1d2a3c;
  const random=(limit:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%limit;};
  const samples:{kills:number;duration:number;rules:BoardRules}[]=[];
  for(const opponents of [1,2,3])for(const stocks of [1,2,3,99])for(const kills of [1,3,100000]){
   const minimum=Math.max(1,(kills-3)*100);
   for(const duration of [minimum,Math.max(minimum,20000*kills),43200000].filter(value=>value<=43200000))
    samples.push({kills,duration,rules:{...rules,opponents,stocks}});
  }
  samples.push({kills:1,duration:1000,rules:{...rules,opponents:1,stocks:3}});
  for(let i=0;i<600;i++){
   const kills=1+random(100000),minimum=Math.max(1,(kills-3)*100);
   samples.push({kills,duration:minimum+random(43200001-minimum),rules:{...rules,opponents:1+random(3),stocks:1+random(99),stage:STAGES[random(STAGES.length)]}});
  }
  const expected=new Map<string,number>();
  samples.forEach((sample,i)=>{
   const id='formula-'+i;addRun(f.sqlite,{id,playerId:'formula',rules:sample.rules,kills:sample.kills,durationMs:sample.duration});
   expected.set(id,compositeScore(sample.kills,sample.duration,sample.rules));
  });
  const rows=f.sqlite.prepare('SELECT id,score,typeof(score) AS score_type FROM endurance_global_candidates').all();
  assert.equal(rows.length,samples.length);
  for(const row of rows){assert.equal(row.score,expected.get(row.id as string),String(row.id));assert.equal(row.score_type,'integer');assert.ok(Number(row.score)>=0);}
  assert.equal(compositeScore(1,1000,{...rules,opponents:1,stocks:3}),110);
  assert.equal(compositeScore(0,1,rules),0);
 }finally{f.sqlite.close();}
});

test('balance season excludes old scores without deleting historical runs',async()=>{
 const f=fixture();try{
  addPlayer(f.sqlite,'old');addPlayer(f.sqlite,'new');
  addRun(f.sqlite,{id:'old-v2',playerId:'old',rulesVersion:'endurance-v2',kills:99});
  addRun(f.sqlite,{id:'new-v3',playerId:'new',kills:5,durationMs:25000,rules:{opponents:1,stocks:1}});
  const board=await f.board();assert.deepEqual(board.entries.map(e=>e.id),['new-v3']);assert.equal(board.entries[0].score,672);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM endurance_runs').get()?.n,2);
 }finally{f.sqlite.close();}
});

test('form metadata migration defaults old rows to classic without changing the candidate projection',async()=>{
 let raw:unknown,candidates:unknown,view:unknown,legacyScores:unknown;
 const f=fixture(undefined,sqlite=>{
  addPlayer(sqlite,'old-player');addPlayer(sqlite,'rival');
  addRun(sqlite,{id:'old-run',playerId:'old-player',kills:4});
  addRun(sqlite,{id:'rival-run',playerId:'rival',kills:3});
  addRun(sqlite,{id:'pending-run',playerId:'old-player',completedAt:null});
  sqlite.prepare('INSERT INTO endurance_scores(player_id,board_key,run_id,kills,duration_ms,created_at) SELECT player_id,board_key,id,kills,duration_ms,completed_at FROM endurance_runs WHERE id=?').run('old-run');
  raw=sqlite.prepare('SELECT * FROM endurance_runs ORDER BY id').all().map(row=>({...row}));
  candidates=sqlite.prepare('SELECT * FROM endurance_global_candidates ORDER BY id').all();
  view=sqlite.prepare("SELECT sql FROM sqlite_master WHERE type='view' AND name='endurance_global_candidates'").get();
  legacyScores=sqlite.prepare('SELECT * FROM endurance_scores').all();
 });
 try{
  const migrated=f.sqlite.prepare('SELECT * FROM endurance_runs ORDER BY id').all();
  assert.ok(migrated.every(row=>row.form==='classic'));
  assert.deepEqual(migrated.map(({form,...run})=>run),raw);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM endurance_global_candidates ORDER BY id').all(),candidates);
  assert.deepEqual(f.sqlite.prepare("SELECT sql FROM sqlite_master WHERE type='view' AND name='endurance_global_candidates'").get(),view);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM endurance_scores').all(),legacyScores);
  const result=await globalLeaderboard(f.DB,'old-player');
  assert.deepEqual(result.entries.map(row=>row.id),['old-run','rival-run']);
  assert.ok(result.entries.every(row=>row.form==='classic'));assert.equal(result.personalBest?.form,'classic');
  assert.equal(result.rulesVersion,SCORE_VERSION);assert.equal((await f.legacy()).entries[0].form,'classic');
 }finally{f.sqlite.close();}
});

test('all batch B forms remain frozen across finish retries and both leaderboard projections',async()=>{
 const f=fixture();try{
  const pairs=[['strawberry','aurora'],['peach','rocket_rider'],['trash','recycler'],['coffee','cold_brew'],['default','storm_core'],['aubergine','shadow_ronin']] as const;
  for(let i=0;i<pairs.length;i++){
   const [character,form]=pairs[i],headers={'X-Player-ID':'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')};
   const response=await f.call('/api/endurance/start',{...rules,character,form},headers);assert.equal(response.status,201);const {runToken}=await response.json() as {runToken:string};
   const finish=await f.call('/api/endurance/finish',{runToken,kills:3,durationMs:1000,name:'Batch B '+i,character:'coffee',form:'classic'},headers);assert.equal(finish.status,200);const result=await finish.json() as {entry:ScoreEntry};assert.equal(result.entry.form,form);assert.equal(result.entry.character,character);
   const retry=await f.finish(runToken,3,1000,'Batch B '+i,headers);assert.equal(retry.status,200);assert.deepEqual(await retry.json(),result);
   const personal=(await f.board(headers)).personalBest;assert.equal(personal?.form,form);assert.equal(personal?.character,character);
  }
  const expected=pairs.map(([character,form])=>({character,form})).sort((a,b)=>a.form.localeCompare(b.form));
  for(const entries of [(await f.board()).entries,(await f.legacy()).entries])assert.deepEqual(entries.map(({character,form})=>{assert.ok(form);return {character,form};}).sort((a,b)=>a.form.localeCompare(b.form)),expected);
  assert.deepEqual(f.sqlite.prepare('SELECT character,form FROM endurance_runs ORDER BY form').all().map(row=>({...row})),expected);
 }finally{f.sqlite.close();}
});
