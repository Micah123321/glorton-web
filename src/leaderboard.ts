import type {CharacterId} from './game/model';
import type {FormId} from './game/forms';
import type {BoardRules, ScoreEntry} from './leaderboard-rules';
export type {BoardRules, ScoreEntry} from './leaderboard-rules';

export class LeaderboardApiError extends Error {constructor(message:string,public status:number){super(message);}}
let browserId:string|undefined;
function playerBrowserId(){
 if(browserId)return browserId;
 try{const stored=localStorage.getItem('glorton-player-browser-v1');if(stored&&/^[a-f0-9-]{36}$/.test(stored))return browserId=stored;}catch{}
 browserId=crypto.randomUUID();try{localStorage.setItem('glorton-player-browser-v1',browserId);}catch{}return browserId;
}
async function api<T>(path:string,body?:unknown):Promise<T>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{
  const response=await fetch(path,{method:body===undefined?'GET':'POST',headers:{'X-Player-ID':playerBrowserId(),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:controller.signal,cache:'no-store'});
  const result=await response.json() as {error?:string;entry?:ScoreEntry};
  if(response.status===409&&path==='/api/endurance/finish'&&result.entry)return result as T;
  if(!response.ok)throw new LeaderboardApiError(result.error??'排行榜暂时未连接，请稍后重试。',response.status);
  return result as T;
 }catch(error){
  if(error instanceof Error&&error.name==='AbortError')throw new Error('排行榜连接超时，请重试。');
  if(error instanceof TypeError||error instanceof SyntaxError)throw new Error('排行榜暂时未连接，请稍后重试。');
  throw error;
 }finally{clearTimeout(timer);}
}
export function startRun(rules:BoardRules,character:CharacterId,form?:FormId){return api<{runToken:string;playerName?:string}>('/api/endurance/start',{...rules,character,form});}
export function savePlayerName(name:string){return api<{name:string}>('/api/player',{name});}
export function finishRun(runToken:string,name:string,kills:number,durationMs:number){return api<{entry:ScoreEntry}>('/api/endurance/finish',{runToken,name,kills,durationMs});}
export function loadLeaderboard(rules:BoardRules){return api<{entries:ScoreEntry[]}>('/api/leaderboard?'+new URLSearchParams({opponents:String(rules.opponents),stage:rules.stage,stocks:String(rules.stocks),itemFrequency:String(rules.itemFrequency),starItems:String(rules.starItems)}));}
export function escapeHtml(value:string){return value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));}
export function loadGlobalLeaderboard(){return api<import('./leaderboard-rules').GlobalLeaderboard>('/api/leaderboard');}
