import {ArenaEngine} from '../src/game/engine';
import {isEnabledForm,type FormId} from '../src/game/forms';
import {idleInput, STEP_MS, type ControlInput, type MatchConfig} from '../src/game/model';
import {ONLINE_VERSION, DEFAULT_CPU_LEVEL, validCpuLevel, INPUT_GRACE_MS, MAX_PREDICTION, ROOM_CHARACTERS, cleanName, cleanInput, validRoomRules, type RoomRules, type RoomMember, type RoomState, type RoomTicket, type ServerMessage} from '../src/online-protocol';

export interface RoomNamespace {idFromName(name:string):unknown;get(id:unknown):{fetch(request:Request):Promise<Response>}}
export interface RoomSocket {send(data:string):void;close(code?:number,reason?:string):void;serializeAttachment(value:unknown):void;deserializeAttachment():unknown}
export interface RoomStorage {get<T>(key:string):Promise<T|undefined>;put(key:string,value:unknown):Promise<void>;deleteAll():Promise<void>;setAlarm(time:number):Promise<void>;deleteAlarm():Promise<void>}
export interface RoomContext {storage:RoomStorage;blockConcurrencyWhile<T>(fn:()=>Promise<T>):Promise<T>;acceptWebSocket(socket:RoomSocket):void;getWebSockets():RoomSocket[]}
interface Attachment {relayEnabled?:boolean;closed?:boolean;memberId?:string;generation?:number;opened:number;window:number;count:number;controlWindow:number;controlCount:number}
interface PrivateMember {token:string;generation:number;disconnectedAt:number|null;window:number;count:number}
interface SavedRoom {room:RoomState;members:Record<string,PrivateMember>;emptySince:number|null;loadingUntil:number;forfeited?:number[];finalState?:ReturnType<ArenaEngine['exportState']>;finalFrame?:number}
const DISCONNECT_MS=10000, EMPTY_MS=300000, LOADING_MS=30000, MAX_BYTES=8192;
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
class RoomError extends Error {constructor(public status:number,message:string){super(message);}}
function checkedForm(character:RoomMember['character'],value:unknown):FormId {if(!isEnabledForm(character,value))throw new RoomError(400,'角色形态不存在或尚未启用。');return value;}
export function randomRoomCode():string {return Array.from(crypto.getRandomValues(new Uint8Array(8)),v=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[v&31]).join('');}
export function realTimeFrame(startAt:number,now:number):number {return Math.max(0,Math.floor((now-startAt)/STEP_MS));}
export function confirmableFrame(startAt:number,now:number):number {return realTimeFrame(startAt,now-INPUT_GRACE_MS);}
export function matchConfig(rules:RoomRules,members:RoomMember[],seed:number):MatchConfig {
 const players=[...members].sort((a,b)=>a.seat-b.seat);
 return {mode:'versus',characters:players.map(p=>p.character),forms:players.map(p=>checkedForm(p.character,p.form===undefined?'classic':p.form)),ai:players.map(p=>p.cpu===true),aiLevels:players.map(p=>p.cpu?p.aiLevel??DEFAULT_CPU_LEVEL:DEFAULT_CPU_LEVEL),skins:players.map((p,i)=>['red','blue','green','orange'][rules.teams?p.team:i]),stocks:rules.stocks,seed,stage:rules.stage,rule:rules.rule,timeLimitMs:rules.timeLimitMs,itemFrequency:rules.itemFrequency,starItems:rules.starItems,...(rules.teams?{teams:players.map(p=>p.team)}:{})};
}
export function acceptInputs(pending:Map<number,ControlInput>,frames:unknown,confirmed:number,realtime:number):{frame:number;input:ControlInput}[] {
 if(!Array.isArray(frames)||frames.length<1||frames.length>16)throw new RoomError(400,'Input batch must contain 1-16 frames.');
 const clean=frames.map(value=>{if(!value||typeof value!=='object')throw new RoomError(400,'Invalid input.');const input=cleanInput(value.input);if(!Number.isSafeInteger(value.frame)||value.frame<1||value.frame>realtime+MAX_PREDICTION||!input)throw new RoomError(400,'Invalid input frame.');return {frame:value.frame as number,input};});
 const accepted:{frame:number;input:ControlInput}[]=[];
 for(const {frame,input} of clean)if(frame>confirmed&&!pending.has(frame)){pending.set(frame,input);accepted.push({frame,input});}
 return accepted;
}
async function readBody(request:Request):Promise<Record<string,unknown>> {
 if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')throw new RoomError(415,'JSON required.');
 const reader=request.body?.getReader();if(!reader)throw new RoomError(400,'Missing body.');const chunks:Uint8Array[]=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES){await reader.cancel();throw new RoomError(413,'Body too large.');}chunks.push(value);}
 const bytes=new Uint8Array(size);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length;}
 try{const value=JSON.parse(new TextDecoder().decode(bytes));if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}catch{throw new RoomError(400,'Invalid JSON.');}
}
export async function handleRooms(request:Request,env:{ROOMS?:RoomNamespace}):Promise<Response> {
 try {
  const url=new URL(request.url),match=new RegExp('^/api/rooms(?:/([A-Z2-7]{8})/(join|socket))?$').exec(url.pathname);
  if(!match)return json({error:'房间不存在或已过期。'},404);
  const action=match[2]??'create';if(request.method!==(action==='socket'?'GET':'POST'))return json({error:'请求方式有误。'},405);
  if(request.headers.get('Origin')!==url.origin||request.headers.get('Sec-Fetch-Site')==='cross-site')return json({error:'请从游戏页面连接房间。'},403);
  if(!env.ROOMS)return json({error:'房间服务尚未配置。'},503);
  if(action==='socket'&&request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return json({error:'请使用实时连接进入房间。'},426);
  const data=action==='socket'?null:await readBody(request);
  if(data&&(!cleanName(data.name)||data.version!==ONLINE_VERSION||(action==='create'&&!validRoomRules(data.rules))))return json({error:'昵称、规则或游戏版本有误，请刷新后重试。'},400);
  const ip=request.headers.get('CF-Connecting-IP')??'local';
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip))),b=>b.toString(16).padStart(2,'0')).join('');
  const gate=await env.ROOMS.get(env.ROOMS.idFromName('rate:'+digest)).fetch(new Request('https://room.internal/gate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})}));
  if(!gate.ok)return gate;
  for(let attempt=0;attempt<5;attempt++){
   const code=match[1]??randomRoomCode();const endpoint=new URL(request.url);endpoint.pathname='/'+action;
   const headers=new Headers(request.headers);headers.delete('Content-Length');headers.set('X-Room-Code',code);
   const forwarded=new Request(endpoint,{method:request.method,headers,...(data?{body:JSON.stringify(data)}:{})});
   const response=await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(forwarded);
   if(action!=='create'||response.status!==409)return response;
  }
  return json({error:'房间创建暂时繁忙，请重试。'},503);
 }catch(error){return json({error:error instanceof RoomError?error.message:'房间服务暂时未连接，请稍后重试。'},error instanceof RoomError?error.status:503);}
}

export class GameRoom {
 private saved:SavedRoom|null=null;
 private engine:ArenaEngine|null=null;
 private confirmed=0;
 private pending=new Map<string,Map<number,ControlInput>>();
 private loaded=new Set<string>();
 private timer:ReturnType<typeof setInterval>|null=null;
 private ticking=false;
 private tail:Promise<unknown>=Promise.resolve();
 private initialized:Promise<void>;
 constructor(private ctx:RoomContext,_env?:unknown){
  this.initialized=ctx.blockConcurrencyWhile(async()=>{
   this.saved=await ctx.storage.get<SavedRoom>('room')??null;
   if(!this.saved)return;
   const now=Date.now(),room=this.saved.room;
   for(const member of room.members){
    if(member.cpu){member.connected=false;member.ready=true;continue;}
    const secret=this.saved.members[member.id];
    member.connected=ctx.getWebSockets().some(ws=>{const a=this.attachment(ws);return !a.closed&&a.memberId===member.id&&a.generation===secret?.generation;});
    if(!member.connected&&secret&&secret.disconnectedAt===null)secret.disconnectedAt=now;
   }
   if(room.phase==='finished'&&room.match&&this.saved.finalState){
    try{if(this.saved.finalState.version!==5)throw new RangeError('Incompatible engine snapshot');this.engine=new ArenaEngine(room.match.config);this.engine.importState(this.saved.finalState);this.confirmed=this.saved.finalFrame??0;}catch{this.resetLobby('服务器重新连接，本局已中断，请重新准备。');}
   }else if(room.phase!=='lobby')this.resetLobby('服务器重新连接，本局已中断，请重新准备。');
   this.migrateHost();await this.persist();this.broadcastRoom();
  });
 }
 // Serialize across storage awaits, including websocket messages and simulation ticks.
 private exclusive<T>(fn:()=>Promise<T>):Promise<T>{const next=this.tail.then(()=>this.initialized).then(fn);this.tail=next.catch(()=>{});return next;}
 private attachment(ws:RoomSocket):Attachment {try{return ws.deserializeAttachment() as Attachment??{opened:Date.now(),window:0,count:0,controlWindow:0,controlCount:0};}catch{return {opened:Date.now(),window:0,count:0,controlWindow:0,controlCount:0};}}
 private send(ws:RoomSocket,message:ServerMessage){try{ws.send(JSON.stringify(message));}catch{try{ws.close(1011,'Send failed');}catch{/* Already closed. */}}}
 private broadcast(message:ServerMessage){for(const ws of this.ctx.getWebSockets())if(this.current(ws))this.send(ws,message);}
 private current(ws:RoomSocket):RoomMember|undefined {const a=this.attachment(ws),s=a.memberId&&this.saved?.members[a.memberId];if(a.closed||!s||a.generation!==s.generation)return;return this.saved?.room.members.find(m=>m.id===a.memberId&&m.connected);}
 private broadcastRoom(){if(this.saved)this.broadcast({type:'room',room:this.saved.room,serverTime:Date.now()});}
 private stopTimer(){if(this.timer!==null)clearInterval(this.timer);this.timer=null;}
 private resetLobby(message?:string){if(!this.saved)return;this.stopTimer();this.engine=null;this.pending.clear();this.loaded.clear();this.confirmed=0;this.saved.loadingUntil=0;delete this.saved.forfeited;delete this.saved.finalState;delete this.saved.finalFrame;const room=this.saved.room;room.phase='lobby';room.match=null;room.message=message;for(const p of room.members)p.ready=p.cpu===true;room.revision++;this.migrateHost();}
 private migrateHost(){if(!this.saved)return;const r=this.saved.room;if(r.phase==='playing'||r.phase==='loading')return;const humans=r.members.filter(m=>!m.cpu).sort((a,b)=>a.seat-b.seat);if(!humans.some(m=>m.id===r.hostId&&m.connected))r.hostId=(humans.find(m=>m.connected)??humans[0])?.id??'';}
 private async persist(){if(!this.saved)return;if(this.saved.room.phase==='finished'&&this.engine){this.saved.finalState=this.engine.exportState();this.saved.finalFrame=this.confirmed;}const now=Date.now();if(this.saved.room.members.some(m=>!m.cpu&&m.connected))this.saved.emptySince=null;else this.saved.emptySince??=now;await this.ctx.storage.put('room',this.saved);await this.scheduleAlarm();}
 private async scheduleAlarm(){if(!this.saved)return;const deadlines:number[]=[];const s=this.saved;
  if(s.emptySince!==null)deadlines.push(s.emptySince+EMPTY_MS);
  if(s.loadingUntil)deadlines.push(s.loadingUntil);
  if(s.room.phase==='lobby'||s.room.phase==='finished')for(const m of Object.values(s.members))if(m.disconnectedAt!==null)deadlines.push(m.disconnectedAt+DISCONNECT_MS);
  for(const ws of this.ctx.getWebSockets()){const a=this.attachment(ws);if(!a.memberId&&!a.closed)deadlines.push(a.opened+5000);}
  if(deadlines.length)await this.ctx.storage.setAlarm(Math.max(Date.now()+10,Math.min(...deadlines)));else await this.ctx.storage.deleteAlarm();
 }
 private addMember(name:string):RoomTicket {
  const s=this.saved!,id=crypto.randomUUID(),token=crypto.randomUUID()+crypto.randomUUID();const seat=[0,1,2,3].find(n=>n<s.room.rules.capacity&&!s.room.members.some(m=>m.seat===n))!;
  s.members[id]={token,generation:0,disconnectedAt:Date.now(),window:0,count:0};s.room.members.push({id,name,character:ROOM_CHARACTERS[seat],form:'classic',team:seat%2,ready:false,connected:false,seat});s.room.hostId||=id;s.room.revision++;
  return {code:s.room.code,memberId:id,token,version:ONLINE_VERSION};
 }
 fetch(request:Request):Promise<Response>{return this.exclusive(async()=>{
  try{
   const path=new URL(request.url).pathname;
   if(path==='/gate'){
    const data=await readBody(request),now=Date.now(),old=await this.ctx.storage.get<{at:number;create:boolean}[]>('rate')??[];
    const recent=old.filter(x=>x.at>now-60000);if(recent.length>=60||(data.action==='create'&&recent.filter(x=>x.create).length>=8))return json({error:'房间操作较频繁，请稍后重试。'},429);
    recent.push({at:now,create:data.action==='create'});await this.ctx.storage.put('rate',recent);await this.ctx.storage.setAlarm(now+60000);return json({ok:true});
   }
   if(path==='/create'){
    if(this.saved)return json({error:'Room code occupied.'},409);
    const data=await readBody(request),name=cleanName(data.name),code=request.headers.get('X-Room-Code');
    if(!name||!code||!/^[A-Z2-7]{8}$/.test(code)||data.version!==ONLINE_VERSION||!validRoomRules(data.rules))throw new RoomError(400,'Invalid room.');
    this.saved={room:{code,revision:0,hostId:'',phase:'lobby',members:[],rules:structuredClone(data.rules),match:null},members:{},emptySince:Date.now(),loadingUntil:0};
    const ticket=this.addMember(name);await this.persist();return json(ticket,201);
   }
   if(!this.saved)return json({error:'房间不存在或已过期。'},404);
   if(path==='/join'){
    const data=await readBody(request),name=cleanName(data.name);if(!name||data.version!==ONLINE_VERSION)throw new RoomError(400,'昵称或游戏版本有误，请刷新后重试。');
    if(this.saved.room.phase!=='lobby')throw new RoomError(409,'房间正在对战，请等待下一局。');
    if(this.saved.room.members.length>=this.saved.room.rules.capacity)throw new RoomError(409,'房间已满，请联系房主。');
    const ticket=this.addMember(name);for(const m of this.saved.room.members)m.ready=m.cpu===true;await this.persist();this.broadcastRoom();return json(ticket,201);
   }
   if(path==='/socket'){
    if(request.method!=='GET'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket')throw new RoomError(426,'请使用实时连接进入房间。');
    if(this.ctx.getWebSockets().length>=12)throw new RoomError(429,'连接较频繁，请稍后重试。');
    const Pair=(globalThis as unknown as {WebSocketPair:new()=>{0:RoomSocket;1:RoomSocket}}).WebSocketPair;
    const pair=new Pair();this.ctx.acceptWebSocket(pair[1]);pair[1].serializeAttachment({opened:Date.now(),window:0,count:0,controlWindow:0,controlCount:0} satisfies Attachment);await this.scheduleAlarm();
    return new Response(null,{status:101,webSocket:pair[0]} as ResponseInit);
   }
   return json({error:'Not found.'},404);
  }catch(error){return json({error:error instanceof RoomError?error.message:'房间操作失败，请重试。'},error instanceof RoomError?error.status:500);}
 });}
 webSocketMessage(ws:RoomSocket,message:string|ArrayBuffer):Promise<void>{return this.exclusive(async()=>{
  try{
   if(!this.saved)throw new RoomError(404,'房间已过期，请重新创建。');
   if(typeof message!=='string'||new TextEncoder().encode(message).length>MAX_BYTES)throw new RoomError(413,'Message too large.');
   const a=this.attachment(ws),now=Date.now();if(a.closed)return;if(now-a.window>=1000){a.window=now;a.count=0;}if(++a.count>100)throw new RoomError(429,'连接消息过于频繁，请重新加入。');ws.serializeAttachment(a);
   let data:Record<string,unknown>;try{data=JSON.parse(message);if(!data||typeof data!=='object'||Array.isArray(data))throw Error();}catch{throw new RoomError(400,'Invalid JSON.');}
   if(data.type==='hello'){
    if(a.memberId)throw new RoomError(400,'Already authenticated.');if(now-a.opened>=5000)throw new RoomError(401,'Hello timeout.');
    if(data.version!==ONLINE_VERSION||typeof data.token!=='string')throw new RoomError(401,'游戏版本不同，请刷新后重试。');
    const member=this.saved.room.members.find(m=>!m.cpu&&this.saved!.members[m.id]?.token===data.token);if(!member)throw new RoomError(401,'席位已失效，请重新加入房间。');
    const secret=this.saved.members[member.id];if(secret.disconnectedAt!==null&&now-secret.disconnectedAt>=DISCONNECT_MS)throw new RoomError(401,'重连时间已过，请重新加入房间。');
    if(now-secret.window>=1000){secret.window=now;secret.count=0;}if(++secret.count>100)throw new RoomError(429,'操作过于频繁，请重新加入。');
    secret.generation++;secret.disconnectedAt=null;member.connected=true;a.memberId=member.id;a.generation=secret.generation;ws.serializeAttachment(a);
    for(const old of this.ctx.getWebSockets())if(old!==ws&&this.attachment(old).memberId===member.id)old.close(4001,'Seat reconnected');
    this.saved.room.revision++;this.migrateHost();await this.persist();this.broadcastRoom();
    if(await this.beginLoadedMatch())return;
    if(this.saved.room.match&&this.saved.room.phase!=='loading'){this.send(ws,{type:'start',match:this.saved.room.match,serverTime:now});if(this.engine)this.snapshot(ws);}
    return;
   }
   const member=this.current(ws);if(!member)throw new RoomError(401,'Authenticate with hello.');
   const secret=this.saved.members[member.id];if(now-secret.window>=1000){secret.window=now;secret.count=0;}if(++secret.count>100)throw new RoomError(429,'操作过于频繁，请重新加入。');
   if(data.type==='relayMode'){if(typeof data.enabled!=='boolean')throw new RoomError(400,'Invalid relay preference.');a.relayEnabled=data.enabled;ws.serializeAttachment(a);return;}
   if(data.type==='ping'){if(typeof data.sent!=='number'||!Number.isFinite(data.sent))throw new RoomError(400,'Invalid ping.');this.send(ws,{type:'pong',sent:data.sent,serverTime:now});return;}
   if(data.type==='input'){
    const r=this.saved.room;if(r.phase!=='playing'||!r.match||data.matchId!==r.match.id)throw new RoomError(409,'Match is not playing.');
    const pending=this.pending.get(member.id);if(!pending)throw new RoomError(409,'Not a match player.');const frames=acceptInputs(pending,data.frames,this.confirmed,realTimeFrame(r.match.startAt,now));
    if(frames.length){const seat=r.match.players.findIndex(p=>p.id===member.id);for(const other of this.ctx.getWebSockets()){const peer=this.current(other);if(peer&&peer.id!==member.id&&this.attachment(other).relayEnabled!==false)this.send(other,{type:'relay',matchId:r.match.id,seat,frames,serverTime:now});}}return;
   }
   if(now-a.controlWindow>=1000){a.controlWindow=now;a.controlCount=0;}if(++a.controlCount>12)throw new RoomError(429,'操作过于频繁，请稍后重试。');ws.serializeAttachment(a);
   await this.control(ws,member,data);
  }catch(error){const fatal=error instanceof RoomError&&[401,413,429].includes(error.status);this.send(ws,{type:'error',message:error instanceof RoomError?error.message:'房间消息处理失败，请重试。',fatal});if(fatal){ws.close(4002,'Protocol error');await this.disconnect(ws);}}
 });}
 private async control(ws:RoomSocket,member:RoomMember,data:Record<string,unknown>){
  const s=this.saved!,r=s.room,isHost=member.id===r.hostId;
  if(data.type==='sync'){if(!r.match||data.matchId!==r.match.id||!this.engine)throw new RoomError(409,'Match unavailable.');this.send(ws,{type:'start',match:r.match,serverTime:Date.now()});this.snapshot(ws);return;}
  if(data.type==='leave'){
   if(r.phase==='lobby'||r.phase==='finished')this.removeMember(member.id);else{member.connected=false;member.ready=false;s.members[member.id].disconnectedAt=Date.now()-DISCONNECT_MS;s.members[member.id].token='';if(r.phase==='loading')this.resetLobby('有玩家退出，已返回房间。');}
   ws.close(1000,'Left room');await this.persist();this.broadcastRoom();return;
  }
  if(data.type==='loaded'){
   if(r.phase!=='loading'||!r.match||data.matchId!==r.match.id)throw new RoomError(409,'No matching loading phase.');this.loaded.add(member.id);
   await this.beginLoadedMatch();return;
  }
  if(data.type==='rematch'){if(!isHost||r.phase!=='finished')throw new RoomError(409,'对局结束后由房主开启下一局。');this.resetLobby();await this.persist();this.broadcastRoom();return;}
  if(r.phase!=='lobby')throw new RoomError(409,'对局准备中，房间规则已锁定。');
  switch(data.type){
   case 'cpu': {
    if(!isHost||data.revision!==r.revision)throw new RoomError(409,'仅房主可设置 CPU，请确认房间状态。');
    if(!Number.isInteger(data.seat)||Number(data.seat)<0||Number(data.seat)>=r.rules.capacity||!['add','update','remove'].includes(data.action as string))throw new RoomError(400,'CPU 席位设置有误。');
    const seat=data.seat as number,current=r.members.find(m=>m.seat===seat);
    if(data.action==='add'?!!current||r.members.length>=r.rules.capacity:!current?.cpu)throw new RoomError(409,'该席位已更新，请重新设置。');
    if(data.character!==undefined&&!ROOM_CHARACTERS.includes(data.character as never)||data.aiLevel!==undefined&&!validCpuLevel(data.aiLevel)||data.team!==undefined&&(!Number.isInteger(data.team)||Number(data.team)<0||Number(data.team)>3))throw new RoomError(400,'CPU 角色、难度或队伍有误。');
    const character=(data.character??current?.character??ROOM_CHARACTERS[seat]) as RoomMember['character'];
    const form=checkedForm(character,data.form!==undefined?data.form:character!==current?.character?'classic':current?.form===undefined?'classic':current.form);
    if(data.action==='remove')this.removeMember(current!.id);
    else {
     const cpu:RoomMember=current??{id:crypto.randomUUID(),name:'CPU '+(seat+1),character:ROOM_CHARACTERS[seat],form:'classic',team:seat%2,ready:true,connected:false,seat,cpu:true,aiLevel:DEFAULT_CPU_LEVEL};
     cpu.character=character;cpu.form=form;if(data.aiLevel!==undefined)cpu.aiLevel=data.aiLevel as number;if(data.team!==undefined)cpu.team=data.team as number;
     if(!current)r.members.push(cpu);
    }
    for(const m of r.members)m.ready=m.cpu===true;break;
   }
   case 'member': {
    if(data.cpu!==undefined||data.aiLevel!==undefined)throw new RoomError(400,'真人席位类型由服务器管理。');
    if(data.character!==undefined&&!ROOM_CHARACTERS.includes(data.character as never)||data.team!==undefined&&(!Number.isInteger(data.team)||Number(data.team)<0||Number(data.team)>3)||data.name!==undefined&&!cleanName(data.name))throw new RoomError(400,'角色或队伍设置有误。');
    const character=(data.character??member.character) as RoomMember['character'];
    const form=checkedForm(character,data.form!==undefined?data.form:character!==member.character?'classic':member.form===undefined?'classic':member.form);
    member.character=character;member.form=form;if(data.team!==undefined)member.team=data.team as number;if(data.name!==undefined)member.name=cleanName(data.name)!;
    if(isHost)for(const m of r.members)m.ready=m.cpu===true;else member.ready=false;break;
   }
   case 'rules':if(!isHost||data.revision!==r.revision)throw new RoomError(409,'房间状态已更新，请重新设置。');if(!validRoomRules(data.rules)||data.rules.capacity<r.members.length||r.members.some(m=>m.seat>=(data.rules as RoomRules).capacity))throw new RoomError(400,'房间规则有误。');r.rules=structuredClone(data.rules);for(const m of r.members)m.ready=m.cpu===true;break;
   case 'ready':if(typeof data.ready!=='boolean')throw new RoomError(400,'Invalid ready state.');member.ready=data.ready;break;
   case 'start':{
    if(!isHost||r.members.length<2||!r.members.every(m=>m.cpu||m.connected&&m.ready)||r.rules.teams&&new Set(r.members.map(m=>m.team)).size<2)throw new RoomError(409,'请等待全员准备，并确保至少两个对立队伍。');
    const players=structuredClone(r.members).sort((a,b)=>a.seat-b.seat),seed=crypto.getRandomValues(new Uint32Array(1))[0];r.match={id:crypto.randomUUID(),config:matchConfig(r.rules,players,seed),players,startAt:0};r.phase='loading';r.message=undefined;s.loadingUntil=Date.now()+LOADING_MS;this.loaded.clear();break;
   }
   default:throw new RoomError(400,'Unknown message type.');
  }
  r.revision++;await this.persist();this.broadcastRoom();
 }
 private async beginLoadedMatch():Promise<boolean>{
  const s=this.saved,r=s?.room;if(!s||!r?.match||r.phase!=='loading'||!r.members.every(m=>m.cpu||m.connected&&this.loaded.has(m.id)))return false;
  this.engine=new ArenaEngine(r.match.config);r.match.startAt=Date.now()+1000;r.phase='playing';s.loadingUntil=0;s.forfeited=[];this.confirmed=0;this.pending=new Map(r.match.players.filter(m=>!m.cpu).map(m=>[m.id,new Map()]));r.revision++;
  await this.persist();this.broadcastRoom();this.broadcast({type:'start',match:r.match,serverTime:Date.now()});this.snapshot();this.startTimer();return true;
 }
 private startTimer(){this.stopTimer();this.timer=setInterval(()=>{if(this.ticking)return;this.ticking=true;void this.exclusive(()=>this.advance(Date.now())).catch(async()=>{this.resetLobby('本局连接异常，已返回房间，请重新准备。');await this.persist();this.broadcastRoom();}).finally(()=>{this.ticking=false;});},16);}
 private snapshot(ws?:RoomSocket){if(!this.saved?.room.match||!this.engine)return;const message:ServerMessage={type:'snapshot',matchId:this.saved.room.match.id,frame:this.confirmed,state:this.engine.exportState(),serverTime:Date.now(),finished:this.engine.phase==='finished'};if(ws)this.send(ws,message);else this.broadcast(message);}
 private async advance(now:number){
  const s=this.saved,r=s?.room,engine=this.engine;if(!s||!r?.match||r.phase!=='playing'||!engine)return;
  const target=Math.min(confirmableFrame(r.match.startAt,now),this.confirmed+8);
  while(this.confirmed<target&&r.phase==='playing'){
   // Apply disconnect expiry at a simulation boundary, then publish a correcting snapshot.
   const frame=this.confirmed+1,frameTime=r.match.startAt+frame*STEP_MS,forfeited=s.forfeited??=[];let eliminated=false;
   const eliminate=(index:number)=>{const f=engine.fighters[index];if(f.stocks<=0)return;f.stocks=0;const nextTime=engine.timeMs+STEP_MS;f.eliminatedAtMs=Math.abs(nextTime-Math.round(nextTime))<1e-7?Math.round(nextTime):nextTime;f.state='eliminated';f.action='none';f.vx=f.vy=f.spawnMs=f.invulnerableMs=0;f.targetId=null;eliminated=true;};
   const inputs=r.match.players.map((player,index)=>{
    // CPU decisions are generated by the seeded engine, never by a socket.
    if(player.cpu)return idleInput();
    const secret=s.members[player.id],member=r.members.find(m=>m.id===player.id),pending=this.pending.get(player.id)!;
    const input=member?.connected?pending.get(frame)??idleInput():idleInput();pending.delete(frame);
    if(secret?.disconnectedAt!==null&&secret?.disconnectedAt!==undefined&&frameTime>=secret.disconnectedAt+DISCONNECT_MS&&engine.fighters[index].stocks>0){if(!forfeited.includes(index))forfeited.push(index);eliminate(index);}
    return input;
   });
   engine.events.length=0;engine.step(inputs);this.confirmed=frame;
   // Sudden death respawns its participants; an expired seat must stay forfeited.
   for(const index of forfeited)eliminate(index);
   if(eliminated&&engine.phase!=='finished'){
    const alive=engine.fighters.filter(f=>f.stocks>0),sides=new Set(alive.map(f=>r.rules.teams?f.team:f.id));
    if(sides.size<=1){engine.phase='finished';engine.winners=alive.map(f=>f.id);engine.winner=engine.winners[0]??null;engine.winningTeam=alive[0]?.team??null;engine.events.push({kind:'win',...(engine.winner===null?{}:{player:engine.winner})});}
   }
   // A timed score leader who forfeited is ineligible for the final result.
   if(engine.phase==='finished'&&r.rules.rule==='time'&&!engine.suddenDeath&&forfeited.length){
    const sides=new Map<number,{score:number;players:number[]}>();
    for(const f of engine.fighters.filter(f=>!forfeited.includes(f.id))){const key=r.rules.teams?f.team!:f.id,side=sides.get(key)??{score:0,players:[]};side.score+=f.score??0;side.players.push(f.id);sides.set(key,side);}
    const ranked=[...sides.values()].sort((a,b)=>b.score-a.score);engine.winners=ranked.length>1&&ranked[0].score===ranked[1].score?[]:ranked[0]?.players??[];engine.winner=engine.winners[0]??null;engine.winningTeam=engine.winner===null?null:engine.fighters[engine.winner].team??null;
   }
   this.broadcast({type:'frame',matchId:r.match.id,frame,inputs,serverTime:now});
   if(engine.phase==='finished'){r.phase='finished';r.revision++;this.stopTimer();this.pending.clear();this.migrateHost();this.snapshot();await this.persist();this.broadcastRoom();}
   else if(frame%6===0||eliminated)this.snapshot();
  }
 }
 private removeMember(id:string){if(!this.saved)return;delete this.saved.members[id];this.saved.room.members=this.saved.room.members.filter(m=>m.id!==id);for(const m of this.saved.room.members)m.ready=m.cpu===true;this.saved.room.revision++;this.migrateHost();}
 private async disconnect(ws:RoomSocket){if(!this.saved)return;const member=this.current(ws);const a=this.attachment(ws);a.closed=true;ws.serializeAttachment(a);if(!member)return;member.connected=false;member.ready=false;this.saved.members[member.id].disconnectedAt=Date.now();this.saved.room.revision++;this.migrateHost();await this.persist();this.broadcastRoom();}
 webSocketClose(ws:RoomSocket,_code?:number,_reason?:string,_wasClean?:boolean):Promise<void>{return this.exclusive(async()=>{await this.disconnect(ws);try{ws.close(1000,'Closed');}catch{/* Already closed. */}});}
 webSocketError(ws:RoomSocket,_error?:unknown):Promise<void>{return this.exclusive(async()=>{await this.disconnect(ws);try{ws.close(1011,'Socket error');}catch{/* Already closed. */}});}
 alarm():Promise<void>{return this.exclusive(async()=>{
  if(!this.saved){await this.ctx.storage.deleteAll();await this.ctx.storage.deleteAlarm();return;}
  const now=Date.now(),s=this.saved;
  for(const ws of this.ctx.getWebSockets()){const a=this.attachment(ws);if(!a.memberId&&!a.closed&&now>=a.opened+5000){a.closed=true;ws.serializeAttachment(a);ws.close(4002,'Hello timeout');}}
  if(s.loadingUntil&&now>=s.loadingUntil)this.resetLobby('资源加载超时，请全员重新准备。');
  if(s.room.phase==='lobby'||s.room.phase==='finished')for(const m of [...s.room.members]){const secret=s.members[m.id];if(!m.cpu&&!m.connected&&secret?.disconnectedAt!==null&&secret?.disconnectedAt!==undefined&&now>=secret.disconnectedAt+DISCONNECT_MS)this.removeMember(m.id);}
  if(s.emptySince!==null&&now>=s.emptySince+EMPTY_MS){this.stopTimer();for(const ws of this.ctx.getWebSockets())ws.close(1000,'Room expired');this.saved=null;this.engine=null;await this.ctx.storage.deleteAll();await this.ctx.storage.deleteAlarm();return;}
  await this.persist();this.broadcastRoom();
 });}
}
