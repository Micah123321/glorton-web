import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleApi,type Database} from './index';
import {boardKey,type BoardRules} from '../src/leaderboard-rules';
import {escapeHtml} from '../src/leaderboard';

const rules:BoardRules={opponents:2,stage:'rooftop',stocks:3,itemFrequency:3,starItems:false};
export function fixture(){
 const sqlite=new DatabaseSync(':memory:');for(const name of ['0001_endurance.sql','0002_players.sql','0003_global_scores.sql','0004_endurance_balance.sql','0005_form_metadata.sql'])sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 const DB:Database={prepare(sql){let params:unknown[]=[];return {bind(...values){params=values;return this;},async first<T>(){return (sqlite.prepare(sql).get(...params as never[])??null) as T|null;},async all<T>(){return {results:sqlite.prepare(sql).all(...params as never[]) as T[]};},async run(){return sqlite.prepare(sql).run(...params as never[]);}};}};
 const call=(path:string,data?:unknown,headers:Record<string,string>={})=>handleApi(new Request('https://game.test'+path,{method:data===undefined?'GET':'POST',headers:{'X-Player-ID':'00000000-0000-4000-8000-000000000001',...(data===undefined?{}:{'Content-Type':'application/json'}),...headers},body:data===undefined?undefined:JSON.stringify(data)}),{DB});
 const start=async(overrides={},headers:Record<string,string>={})=>{const response=await call('/api/endurance/start',{...rules,character:'coffee',...overrides},headers);assert.equal(response.status,201);return (await response.json() as {runToken:string}).runToken;};
 const finish=(runToken:string,kills=3,durationMs=1000,name='玩家',headers:Record<string,string>={})=>call('/api/endurance/finish',{runToken,kills,durationMs,name},headers);
 const board=(overrides={})=>call('/api/leaderboard?'+new URLSearchParams(Object.entries({...rules,...overrides}).map(([k,v])=>[k,String(v)])));
 return {sqlite,call,start,finish,board};
}
test('leaderboard stores immutable run rules and excludes pending challenges',async()=>{
 const f=fixture();try{const token=await f.start();assert.equal((await f.board()).status,200);assert.deepEqual((await (await f.board()).json() as any).entries,[]);const response=await f.finish(token);assert.equal(response.status,200);const result=await response.json() as any;assert.equal(result.entry.kills,3);assert.equal(result.entry.character,'coffee');assert.equal((await (await f.board()).json() as any).entries.length,1);for(const overrides of [{opponents:1},{opponents:3},{stage:'b52'},{stocks:4},{itemFrequency:0},{starItems:true}])assert.equal((await (await f.board(overrides)).json() as any).entries.length,0);assert.equal(f.sqlite.prepare('SELECT token_hash FROM endurance_runs').get()?.token_hash===token,false);}finally{f.sqlite.close();}
});
test('simultaneous retries create one score and conflicting edits stay rejected',async()=>{
 const f=fixture();try{const token=await f.start();const replies=await Promise.all([f.finish(token),f.finish(token)]);assert.deepEqual(replies.map(r=>r.status),[200,200]);assert.deepEqual(await replies[0].json(),await replies[1].json());assert.equal((await f.finish(token,4)).status,409);assert.equal((await f.finish(token,3,1000,'另一个人')).status,409);assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM endurance_runs WHERE completed_at IS NOT NULL').get()?.n,1);}finally{f.sqlite.close();}
});
test('ranking uses kills then duration and only exposes the best twenty results',async()=>{
 const f=fixture();try{for(let i=0;i<23;i++){const headers={'X-Player-ID':'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')};const token=await f.start({},headers);assert.equal((await f.finish(token,i%2?4:3,1000+i,'P'+i,headers)).status,200);}const entries=(await (await f.board()).json() as any).entries;assert.equal(entries.length,20);assert.equal(entries[0].name,'P1');assert.equal(entries[10].name,'P21');assert.equal(entries[11].name,'P0');for(let i=1;i<entries.length;i++)assert.ok(entries[i-1].kills>entries[i].kills||entries[i-1].kills===entries[i].kills&&entries[i-1].durationMs<=entries[i].durationMs);}finally{f.sqlite.close();}
});
test('malformed rules, scores, cross-origin requests and oversized input never enter the board',async()=>{
 const f=fixture();try{for(const overrides of [{opponents:4},{opponents:1.2},{stocks:0},{stage:'unknown'},{starItems:1},{character:'other'},{itemFrequency:6}])assert.equal((await f.call('/api/endurance/start',{...rules,character:'coffee',...overrides})).status,400);assert.equal((await f.call('/api/endurance/start',null)).status,400);assert.equal((await f.call('/api/endurance/start',{...rules,character:'coffee'},{Origin:'https://other.test'})).status,403);assert.equal((await f.call('/api/endurance/start',{padding:'x'.repeat(2100)})).status,413);assert.equal((await f.call('/api/leaderboard')).status,200);assert.equal((await f.call('/api/missing')).status,404);const token=await f.start();for(const args of [[-1,1000,'玩家'],[1.5,1000,'玩家'],[100,10,'玩家'],[3,1000,''],[3,1000,'x'.repeat(17)],[3,1000,'a\nb']] as const)assert.equal((await f.finish(token,args[0],args[1],args[2])).status,400);assert.equal((await f.finish(token,3,1000000)).status,400);assert.equal((await f.finish('00000000-0000-4000-8000-000000000001')).status,404);}finally{f.sqlite.close();}
});
test('expired starts are cleaned without deleting completed scores; frequent starts are limited',async()=>{
 const f=fixture();try{const saved=await f.start(),expired=await f.start();await f.finish(saved);f.sqlite.prepare('UPDATE endurance_runs SET started_at=? WHERE completed_at IS NULL').run(Date.now()-90000000);assert.equal((await f.finish(expired)).status,400);await f.start();assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM endurance_runs').get()?.n,2);f.sqlite.prepare('INSERT INTO endurance_runs SELECT id||?,token_hash||?,client_hash,rules_version,opponents,stage,stocks,item_frequency,star_items,character,started_at,completed_at,name,kills,duration_ms,player_id,board_key,form FROM endurance_runs WHERE completed_at IS NULL').run('copy','copy');for(let i=0;i<57;i++)await f.start();assert.equal((await f.call('/api/endurance/start',{...rules,character:'coffee'})).status,429);assert.equal((await (await f.board()).json() as any).entries.length,1);}finally{f.sqlite.close();}
});
test('rule keys partition local records and nickname markup is escaped',()=>{
 assert.notEqual(boardKey(rules),boardKey({...rules,opponents:3}));assert.notEqual(boardKey(rules),boardKey({...rules,starItems:true}));assert.equal(escapeHtml('<img src=x onerror=1>"&'),'&lt;img src=x onerror=1&gt;&quot;&amp;');
});

test('same browser and IP persist a name and keep only its best result per bracket',async()=>{
 const f=fixture();try{
  const a=await f.start();await f.finish(a,5,1000,'初始玩家');
  const startResponse=await f.call('/api/endurance/start',{...rules,character:'coffee'});assert.equal((await startResponse.json() as any).playerName,'初始玩家');
  const lower=await f.start();await f.finish(lower,4,900,'初始玩家');let rows=(await (await f.board()).json() as any).entries;assert.equal(rows.length,1);assert.equal(rows[0].kills,5);assert.equal(rows[0].durationMs,1000);
  const faster=await f.start();await f.finish(faster,5,800,'初始玩家');rows=(await (await f.board()).json() as any).entries;assert.equal(rows.length,1);assert.equal(rows[0].durationMs,800);
  assert.equal((await f.call('/api/player',{name:'新名字'})).status,200);assert.equal((await (await f.board()).json() as any).entries[0].name,'新名字');await f.finish(a,5,1000,'初始玩家');assert.equal((await (await f.board()).json() as any).entries[0].name,'新名字');
  const other=await f.start({opponents:3});await f.finish(other,2,700,'新名字');assert.equal((await (await f.board({opponents:3})).json() as any).entries.length,1);
 }finally{f.sqlite.close();}
});
test('changing browser or IP yields a separate user and cannot submit another identity run',async()=>{
 const f=fixture();try{
  const first=await f.start();await f.finish(first,2,1000,'同一浏览器');
  for(const headers of [{'X-Player-ID':'00000000-0000-4000-8000-000000000002'},{'CF-Connecting-IP':'192.0.2.2'}] as Record<string,string>[] ){
   const response=await f.call('/api/endurance/start',{...rules,character:'coffee'},headers);const run=await response.json() as any;assert.equal(run.playerName,'');assert.equal((await f.finish(first,2,1000,'同一浏览器',headers)).status,403);assert.equal((await f.finish(run.runToken,3,1000,'独立玩家',headers)).status,200);
  }
  const rows=(await (await f.board()).json() as any).entries;assert.equal(rows.length,3);assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM endurance_players').get()?.n,3);
 }finally{f.sqlite.close();}
});
test('parallel challenges for the same player choose the best score and failed projections repair on retry',async()=>{
 const f=fixture();try{
  const a=await f.start(),b=await f.start();const replies=await Promise.all([f.finish(a,2,900,'并行玩家'),f.finish(b,5,1200,'并行玩家')]);assert.deepEqual(replies.map(r=>r.status),[200,200]);let rows=(await (await f.board()).json() as any).entries;assert.equal(rows.length,1);assert.equal(rows[0].kills,5);
  f.sqlite.prepare('DELETE FROM endurance_scores').run();await f.finish(b,5,1200,'并行玩家');rows=(await (await f.board()).json() as any).entries;assert.equal(rows.length,1);assert.equal(rows[0].kills,5);
 }finally{f.sqlite.close();}
});

test('enabled character forms are accepted and frozen before the run completes',async()=>{
 const f=fixture();try{
  const pairs=[['strawberry','thorn_queen','aurora'],['peach','demolition','rocket_rider'],['trash','scrap_fortress','recycler'],['coffee','double_espresso','cold_brew'],['default','magnetic_core','storm_core'],['aubergine','sword_master','shadow_ronin']] as const;
  for(const [character,...forms] of pairs){
   for(const form of forms)await f.start({character,form});
   const rows=f.sqlite.prepare('SELECT form FROM endurance_runs WHERE character=? ORDER BY rowid').all(character);
   assert.deepEqual(rows.map(row=>row.form),forms);
  }
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM endurance_runs WHERE completed_at IS NOT NULL').get()?.n,0);
 }finally{f.sqlite.close();}
});

test('finish and retries retain the frozen form in both finish and legacy entries',async()=>{
 const f=fixture();try{
  const token=await f.start({form:'double_espresso'});
  const response=await f.call('/api/endurance/finish',{runToken:token,kills:3,durationMs:1000,name:'Player',character:'peach',form:'classic'});
  assert.equal(response.status,200);const saved=await response.json() as any;
  assert.equal(saved.entry.character,'coffee');assert.equal(saved.entry.form,'double_espresso');
  assert.equal(f.sqlite.prepare('SELECT form FROM endurance_runs').get()?.form,'double_espresso');
  const retry=await f.finish(token,3,1000,'Player');assert.equal(retry.status,200);assert.deepEqual(await retry.json(),saved);
  const conflict=await f.finish(token,4,1000,'Player');assert.equal(conflict.status,409);
  assert.equal((await conflict.json() as any).entry.form,'double_espresso');
  const lower=await f.start({form:'classic'});assert.equal((await f.finish(lower,2,1000,'Player')).status,200);
  const entries=(await (await f.board()).json() as any).entries;
  assert.equal(entries.length,1);assert.equal(entries[0].id,saved.entry.id);assert.equal(entries[0].form,'double_espresso');
  assert.ok(f.sqlite.prepare('SELECT board_key FROM endurance_runs').all().every(row=>row.board_key===boardKey(rules)));
 }finally{f.sqlite.close();}
});

test('unknown, mismatched and malformed forms reject the whole start before writes',async()=>{
 const f=fixture();try{
  await f.start();f.sqlite.prepare('UPDATE endurance_runs SET started_at=?').run(Date.now()-90000000);
  const before=f.sqlite.prepare('SELECT * FROM endurance_runs').all();
  const invalid=[{form:'unknown'},{form:'thorn_queen'},{form:'rocket_rider'},{form:null},{form:''},{form:3},{form:{}},{form:[]}];
  for(const overrides of invalid){
   const response=await f.call('/api/endurance/start',{...rules,character:'coffee',...overrides});
   assert.equal(response.status,400);
   assert.deepEqual(f.sqlite.prepare('SELECT * FROM endurance_runs').all(),before);
  }
  for(const [character,form] of [['strawberry','rocket_rider'],['peach','recycler'],['trash','storm_core'],['default','shadow_ronin'],['aubergine','aurora']]){
   assert.equal((await f.call('/api/endurance/start',{...rules,character,form})).status,400);
  }
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM endurance_runs').all(),before);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM endurance_scores').get()?.n,0);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM endurance_players').get()?.n,0);
 }finally{f.sqlite.close();}
});

test('old requests without form remain classic in the run and public entries',async()=>{
 const f=fixture();try{
  const token=await f.start();assert.equal(f.sqlite.prepare('SELECT form FROM endurance_runs').get()?.form,'classic');
  const response=await f.finish(token);assert.equal(response.status,200);
  assert.equal((await response.json() as any).entry.form,'classic');
  assert.equal((await (await f.board()).json() as any).entries[0].form,'classic');
 }finally{f.sqlite.close();}
});
