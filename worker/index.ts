import {handleRooms, type RoomNamespace} from './rooms';
import {isEnabledForm} from '../src/game/forms';
import {frozenScore, globalLeaderboard, type FrozenRun} from './global-board';
export {GameRoom} from './rooms';
import {BOARD_VERSION, CHARACTERS, boardKey, validRules, type BoardRules, type ScoreEntry} from '../src/leaderboard-rules';

interface Statement {bind(...values:unknown[]):Statement;first<T>():Promise<T|null>;all<T>():Promise<{results:T[]}>;run():Promise<unknown>}
export interface Database {prepare(sql:string):Statement}
export interface Env {DB:Database;ROOMS?:RoomNamespace;ASSETS?:{fetch(request:Request):Promise<Response>}}
interface RunRow extends FrozenRun {id:string;character:ScoreEntry['character'];form?:ScoreEntry['form'];started_at:number;completed_at:number|null;name:string|null;kills:number|null;duration_ms:number|null;player_id:string;board_key:string}
class ApiError extends Error {constructor(public status:number,message:string){super(message);}}
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const hash=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('');
const entry=(r:RunRow):ScoreEntry=>({id:r.id,name:r.name!,character:r.character,form:r.form??'classic',kills:r.kills!,durationMs:r.duration_ms!,createdAt:r.completed_at!});
async function body(request:Request):Promise<Record<string,unknown>>{
 if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')throw new ApiError(415,'请使用 JSON 提交。');
 const reader=request.body?.getReader();if(!reader)throw new ApiError(400,'缺少提交内容。');
 const chunks:Uint8Array[]=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048){await reader.cancel();throw new ApiError(413,'提交内容过长。');}chunks.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 try{const parsed=JSON.parse(new TextDecoder().decode(bytes));if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error();return parsed;}catch{throw new ApiError(400,'提交内容格式有误。');}
}
function queryRules(url:URL):BoardRules{
 const p=url.searchParams;const integer=(key:string)=>{const v=p.get(key);return v!==null&&/^\d+$/.test(v)&&p.getAll(key).length===1?Number(v):NaN;};
 const r={opponents:integer('opponents'),stage:p.get('stage'),stocks:integer('stocks'),itemFrequency:integer('itemFrequency'),starItems:p.get('starItems')==='true'?true:p.get('starItems')==='false'?false:null};
 if(!validRules(r))throw new ApiError(400,'排行榜条件有误。');return r;
}
const getRun=(db:Database,tokenHash:string)=>db.prepare('SELECT id,character,form,started_at,completed_at,name,kills,duration_ms,player_id,board_key,rules_version,opponents,stage,stocks,item_frequency,star_items FROM endurance_runs WHERE token_hash = ?').bind(tokenHash).first<RunRow>();
function playerName(value:unknown){
 if(typeof value!=='string')throw new ApiError(400,'请输入名称。');
 const name=value.normalize('NFC').trim();if(!name||[...name].length>16||/[\p{Cc}\p{Cf}]/u.test(name))throw new ApiError(400,'名称请使用 1 至 16 个可见字符。');return name;
}
async function playerIdentity(request:Request){
 const browser=request.headers.get('X-Player-ID');if(!browser||!/^[-a-f0-9]{36}$/.test(browser))throw new ApiError(400,'浏览器标识有误，请刷新游戏。');
 return hash(browser+'|'+(request.headers.get('CF-Connecting-IP')??'local'));
}
const getPlayer=(db:Database,id:string)=>db.prepare('SELECT name FROM endurance_players WHERE id=?').bind(id).first<{name:string}>();
async function saveName(db:Database,id:string,name:string,when:number){
 await db.prepare('INSERT INTO endurance_players(id,name,created_at,updated_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at WHERE excluded.updated_at>=endurance_players.updated_at').bind(id,name,when,when).run();
}
async function recordBest(db:Database,run:RunRow){
 await saveName(db,run.player_id,run.name!,run.completed_at!);
 // Retrying after a partial failure repairs the projection without replacing a better result.
 await db.prepare('INSERT INTO endurance_scores(player_id,board_key,run_id,kills,duration_ms,created_at) SELECT player_id,board_key,id,kills,duration_ms,completed_at FROM endurance_runs WHERE id=? AND completed_at IS NOT NULL ON CONFLICT(player_id,board_key) DO UPDATE SET run_id=excluded.run_id,kills=excluded.kills,duration_ms=excluded.duration_ms,created_at=excluded.created_at WHERE excluded.kills>endurance_scores.kills OR (excluded.kills=endurance_scores.kills AND excluded.duration_ms<endurance_scores.duration_ms)').bind(run.id).run();
 const player=await getPlayer(db,run.player_id);return entry({...run,name:player?.name??run.name});
}
export async function handleApi(request:Request,env:Env):Promise<Response>{
 try{
  const url=new URL(request.url),path=url.pathname,now=Date.now();
  if(path==='/api/rooms'||path.startsWith('/api/rooms/'))return handleRooms(request,env);
  if(!['/api/leaderboard','/api/endurance/start','/api/endurance/finish','/api/player'].includes(path))return json({error:'接口不存在。'},404);
  const expected=path==='/api/leaderboard'?'GET':'POST';if(request.method!==expected)return json({error:'请求方式有误。'},405);
  if(expected==='POST'){const origin=request.headers.get('Origin');if((origin&&origin!==url.origin)||request.headers.get('Sec-Fetch-Site')==='cross-site')throw new ApiError(403,'请在游戏页面提交成绩。');}
  if(path==='/api/leaderboard'){
   if(url.searchParams.size===0){
    const playerId=request.headers.has('X-Player-ID')?await playerIdentity(request):null;
    return json(await globalLeaderboard(env.DB,playerId));
   }
   const r=queryRules(url);
   const {results}=await env.DB.prepare('SELECT r.id,p.name,r.character,r.form,s.kills,s.duration_ms,s.created_at AS completed_at FROM endurance_scores s JOIN endurance_players p ON p.id=s.player_id JOIN endurance_runs r ON r.id=s.run_id WHERE s.board_key=? ORDER BY s.kills DESC,s.duration_ms ASC,s.created_at ASC,s.run_id ASC LIMIT 20').bind(boardKey(r)).all<RunRow>();
   return json({entries:results.map(entry),rulesVersion:BOARD_VERSION,verified:false});
  }
  const data=await body(request);
  const playerId=await playerIdentity(request);
  if(path==='/api/player'){const name=playerName(data.name);await saveName(env.DB,playerId,name,now);return json({name});}
  if(path==='/api/endurance/start'){
   if(!validRules(data)||!CHARACTERS.includes(data.character as never))throw new ApiError(400,'挑战规则有误。');
   const form=data.form===undefined?'classic':data.form;
   if(!isEnabledForm(data.character as ScoreEntry['character'],form))throw new ApiError(400,'角色形态不存在或尚未启用。');
   const clientHash=await hash((request.headers.get('CF-Connecting-IP')??'local')+':'+Math.floor(now/86400000));
   const recent=await env.DB.prepare('SELECT COUNT(*) AS n FROM endurance_runs WHERE client_hash=? AND started_at>?').bind(clientHash,now-3600000).first<{n:number}>();
   if((recent?.n??0)>=60)throw new ApiError(429,'挑战创建较频繁，请稍后再试。');
   await env.DB.prepare('DELETE FROM endurance_runs WHERE completed_at IS NULL AND started_at < ?').bind(now-86400000).run();
   const runToken=crypto.randomUUID(),id=crypto.randomUUID();
   await env.DB.prepare('INSERT INTO endurance_runs(id,token_hash,client_hash,rules_version,opponents,stage,stocks,item_frequency,star_items,character,form,started_at,player_id,board_key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,await hash(runToken),clientHash,BOARD_VERSION,data.opponents,data.stage,data.stocks,data.itemFrequency,Number(data.starItems),data.character,form,now,playerId,boardKey(data)).run();
   const player=await getPlayer(env.DB,playerId);return json({runToken,playerName:player?.name??''},201);
  }
  const {runToken,kills,durationMs}=data;
  if(typeof runToken!=='string'||!/^[-a-f0-9]{36}$/.test(runToken))throw new ApiError(400,'挑战凭据有误。');
  const name=playerName(data.name);
  if(typeof kills!=='number'||!Number.isInteger(kills)||kills<0||kills>100000||typeof durationMs!=='number'||!Number.isInteger(durationMs)||durationMs<1||durationMs>43200000||kills>Math.floor(durationMs/100)+3)throw new ApiError(400,'成绩数据有误。');
  const tokenHash=await hash(runToken),run=await getRun(env.DB,tokenHash);
  if(!run)throw new ApiError(404,'挑战记录已失效，请开始新一局。');
  if(run.player_id!==playerId)throw new ApiError(403,'浏览器或网络已变更，请在原环境提交或开始新挑战。');
  if(run.completed_at!==null){const savedEntry=await recordBest(env.DB,run),score=frozenScore(run);if(run.name!==name||run.kills!==kills||run.duration_ms!==durationMs)return json({error:'本局成绩已提交。',entry:savedEntry,...score},409);return json({entry:savedEntry,...score});}
  if(now-run.started_at>86400000||durationMs>now-run.started_at+5000)throw new ApiError(400,'挑战时长校验失败，请开始新一局。');
  // One conditional write makes retries and simultaneous submissions immutable.
  await env.DB.prepare('UPDATE endurance_runs SET name=?,kills=?,duration_ms=?,completed_at=? WHERE token_hash=? AND completed_at IS NULL').bind(name,kills,durationMs,now,tokenHash).run();
  const saved=(await getRun(env.DB,tokenHash))!;
  const savedEntry=await recordBest(env.DB,saved),score=frozenScore(saved);
  if(saved.name!==name||saved.kills!==kills||saved.duration_ms!==durationMs)return json({error:'本局成绩已提交。',entry:savedEntry,...score},409);
  return json({entry:savedEntry,...score});
 }catch(error){
  if(error instanceof ApiError)return json({error:error.message},error.status);
  console.error('Leaderboard request failed',error instanceof Error?error.message:'unknown');
  return json({error:'排行榜暂时未连接，请稍后重试。'},503);
 }
}
export default {async fetch(request:Request,env:Env){if(new URL(request.url).pathname.startsWith('/api/'))return handleApi(request,env);return env.ASSETS?env.ASSETS.fetch(request):new Response('Not found',{status:404});}};
