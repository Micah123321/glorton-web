import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from '../src/game/engine';
import {reconcileOnlineEliminations,stockRankingOrder} from '../src/online-ranking';
import {idleInput,STEP_MS,type ControlInput} from '../src/game/model';
import {ONLINE_VERSION,defaultRoomRules,type RoomTicket,type RoomState,type ServerMessage} from '../src/online-protocol';
import {GameRoom,acceptInputs,confirmableFrame,realTimeFrame,randomRoomCode,matchConfig,handleRooms,type RoomStorage,type RoomSocket,type RoomContext,type RoomNamespace} from './rooms';

class MemoryStorage implements RoomStorage {
 values=new Map<string,unknown>();alarm:number|null=null;
 async get<T>(key:string){return structuredClone(this.values.get(key)) as T|undefined;}
 async put(key:string,value:unknown){this.values.set(key,structuredClone(value));}
 async deleteAll(){this.values.clear();}
 async setAlarm(time:number){this.alarm=time;}
 async deleteAlarm(){this.alarm=null;}
}
class Socket implements RoomSocket {
 messages:ServerMessage[]=[];closed=false;attachment:unknown={opened:Date.now(),window:0,count:0,controlWindow:0,controlCount:0};
 send(text:string){if(this.closed)throw Error('Closed');this.messages.push(JSON.parse(text));}
 close(){this.closed=true;}
 serializeAttachment(value:unknown){this.attachment=structuredClone(value);}
 deserializeAttachment(){return structuredClone(this.attachment);}
}
function fixture(){
 const storage=new MemoryStorage(),sockets:Socket[]=[];
 const ctx:RoomContext={storage,blockConcurrencyWhile:fn=>fn(),acceptWebSocket:ws=>sockets.push(ws as Socket),getWebSockets:()=>sockets.filter(s=>!s.closed)};
 const room=new GameRoom(ctx);
 const request=(path:string,data:unknown)=>new Request('https://game.test/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Room-Code':'ABCDEFG2'},body:JSON.stringify(data)});
 const create=()=>room.fetch(request('create',{name:'Host',version:ONLINE_VERSION,rules:defaultRoomRules()}));
 const join=(name='Guest')=>room.fetch(request('join',{name,version:ONLINE_VERSION}));
 const message=(ws:Socket,data:unknown)=>room.webSocketMessage(ws,JSON.stringify(data));
 const connect=async(ticket:RoomTicket)=>{const ws=new Socket();sockets.push(ws);await message(ws,{type:'hello',token:ticket.token,version:ONLINE_VERSION});return ws;};
 const state=()=>((room as any).saved.room as RoomState);
 const stop=()=>{(room as any).stopTimer();};
 return {storage,sockets,ctx,room,request,create,join,message,connect,state,stop};
}
test('forms: member changes reset the existing readiness scope and preserve forms for team edits',async()=>{
 const f=fixture(),host=await(await f.create()).json() as RoomTicket,guest=await(await f.join()).json() as RoomTicket,a=await f.connect(host),b=await f.connect(guest);
 assert.deepEqual(f.state().members.map(m=>m.form),['classic','classic']);
 await f.message(a,{type:'ready',ready:true});await f.message(b,{type:'ready',ready:true});
 await f.message(a,{type:'member',form:'thorn_queen'});assert.ok(f.state().members.every(m=>!m.ready));
 await f.message(a,{type:'ready',ready:true});await f.message(b,{type:'ready',ready:true});
 await f.message(b,{type:'member',form:'demolition'});assert.equal(f.state().members[0].ready,true);assert.equal(f.state().members[1].ready,false);
 await f.message(b,{type:'member',team:2});assert.equal(f.state().members[1].form,'demolition');
 await f.message(b,{type:'member',character:'coffee'});assert.equal(f.state().members[1].form,'classic');
 await f.message(b,{type:'member',form:'double_espresso'});await f.message(b,{type:'member',character:'coffee'});assert.equal(f.state().members[1].form,'double_espresso');
});
test('forms: unknown, mismatched and malformed human forms reject the whole update',async()=>{
 const f=fixture(),host=await(await f.create()).json() as RoomTicket,a=await f.connect(host);await f.message(a,{type:'ready',ready:true});const before=structuredClone(f.state());
 for(const form of ['unknown','thorn_queen','cold_brew',null,5]){
  await f.message(a,{type:'member',character:'peach',form,team:3,name:'Changed'});assert.deepEqual(f.state(),before);assert.equal(a.messages.at(-1)?.type,'error');
 }
});
test('forms: CPU defaults, validation, character reset and readiness are authoritative',async()=>{
 const f=fixture(),host=await(await f.create()).json() as RoomTicket,a=await f.connect(host);await cpu(f,a,'add',3);const bot=f.state().members.find(m=>m.cpu)!;assert.equal(bot.form,'classic');
 await cpu(f,a,'update',3,{form:'double_espresso'});assert.equal(bot.form,'double_espresso');await f.message(a,{type:'ready',ready:true});const before=structuredClone(f.state());
 for(const form of ['unknown','thorn_queen','cold_brew',null,5]){await cpu(f,a,'update',3,{character:'peach',form,aiLevel:1,team:2});assert.deepEqual(f.state(),before);}
 await cpu(f,a,'update',3,{character:'peach'});assert.equal(bot.form,'classic');assert.equal(f.state().members[0].ready,false);assert.equal(bot.ready,true);
 await cpu(f,a,'update',3,{form:'demolition'});await cpu(f,a,'update',3,{team:2});assert.equal(bot.form,'demolition');
});
test('forms: sparse human and CPU match config follows seats and rejects invalid persisted forms',()=>{
 const members=[{id:'cpu',name:'CPU',character:'coffee' as const,form:'double_espresso' as const,team:1,seat:3,ready:true,connected:false,cpu:true},{id:'human',name:'Human',character:'peach' as const,form:'demolition' as const,team:0,seat:1,ready:true,connected:true}];
 const config=matchConfig(defaultRoomRules(),members,3);assert.deepEqual(config.forms,['demolition','double_espresso']);assert.deepEqual(config.ai,[false,true]);
 assert.deepEqual(matchConfig(defaultRoomRules(),members.map(m=>({...m,form:undefined})),3).forms,['classic','classic']);
 assert.throws(()=>matchConfig(defaultRoomRules(),[{...members[0],form:'demolition'}],3),/形态/);
});
test('forms: selections survive persistence, reconnect and lobby hibernation',async()=>{
 const f=fixture(),host=await(await f.create()).json() as RoomTicket,a=await f.connect(host);await f.message(a,{type:'member',form:'thorn_queen'});await cpu(f,a,'add',3,{character:'coffee',form:'double_espresso'});
 await f.room.webSocketClose(a);const replacement=await f.connect(host);const check=(room:RoomState)=>assert.deepEqual(room.members.map(m=>m.form),['thorn_queen','double_espresso']);
 check(f.state());check((await f.storage.get<any>('room')).room);assert.ok(replacement.messages.some(m=>m.type==='room'&&m.room.members[0].form==='thorn_queen'));
 const restarted=new GameRoom(f.ctx);await restarted.webSocketMessage(replacement,JSON.stringify({type:'ping',sent:1}));check((await f.storage.get<any>('room')).room);
});
test('forms: loading and playing lock selections and reconnect carries frozen match forms',async()=>{
 const f=fixture();try{
  const host=await(await f.create()).json() as RoomTicket,a=await f.connect(host);await f.message(a,{type:'member',form:'thorn_queen'});await cpu(f,a,'add',3,{character:'coffee',form:'double_espresso'});await f.message(a,{type:'ready',ready:true});await f.message(a,{type:'start'});
  const match=f.state().match!,before=structuredClone(f.state());await f.message(a,{type:'member',form:'classic'});await cpu(f,a,'update',3,{form:'classic'});assert.deepEqual(f.state(),before);
  await f.message(a,{type:'loaded',matchId:match.id});f.stop();assert.equal(f.state().phase,'playing');await f.message(a,{type:'member',form:'classic'});await cpu(f,a,'update',3,{form:'classic'});
  assert.deepEqual(match.config.forms,['thorn_queen','double_espresso']);assert.deepEqual(f.state().members.map(m=>m.form),match.config.forms);
  await f.room.webSocketClose(a);const replacement=await f.connect(host),start=replacement.messages.find(m=>m.type==='start'),snapshot=replacement.messages.find(m=>m.type==='snapshot');
  assert.ok(start?.type==='start');assert.deepEqual(start.match.config.forms,match.config.forms);assert.deepEqual(start.match.players.map(m=>m.form),match.config.forms);
  assert.ok(snapshot?.type==='snapshot');assert.deepEqual((snapshot.state as ReturnType<ArenaEngine['exportState']>).config.forms,match.config.forms);
 }finally{f.stop();}
});

async function playing(f:ReturnType<typeof fixture>){
 const host=await (await f.create()).json() as RoomTicket,guest=await (await f.join()).json() as RoomTicket;
 const a=await f.connect(host),b=await f.connect(guest);
 await f.message(a,{type:'ready',ready:true});await f.message(b,{type:'ready',ready:true});await f.message(a,{type:'start'});
 const id=f.state().match!.id;await f.message(a,{type:'loaded',matchId:id});await f.message(b,{type:'loaded',matchId:id});f.stop();
 assert.equal(f.state().phase,'playing');return {host,guest,a,b,id};
}

test('frame timing applies a fixed grace and input batches are immutable, bounded and atomic',()=>{
 const start=10000;assert.equal(realTimeFrame(start,start-1),0);assert.equal(confirmableFrame(start,start+100),0);assert.equal(confirmableFrame(start,start+100+STEP_MS+0.001),1);
 const pending=new Map<number,ControlInput>();acceptInputs(pending,[{frame:1,input:{right:true}}],0,0);acceptInputs(pending,[{frame:1,input:{left:true}}],0,0);assert.equal(pending.get(1)?.right,true);
 acceptInputs(pending,[{frame:2,input:{}}],2,2);assert.equal(pending.has(2),false);
 for(const frames of [[{frame:0,input:{}}],[{frame:13,input:{}}],Array(17).fill({frame:1,input:{}}),[{frame:3,input:{right:'yes'}}]])assert.throws(()=>acceptInputs(pending,frames,0,0));
 assert.throws(()=>acceptInputs(pending,[{frame:4,input:{}},{frame:99,input:{}}],0,0));assert.equal(pending.has(4),false);
});
test('room codes are uppercase base32 and sparse seats become consecutive engine IDs',()=>{
 for(let i=0;i<20;i++)assert.match(randomRoomCode(),/^[A-Z2-7]{8}$/);
 const players=[{id:'b',name:'B',character:'coffee' as const,team:1,seat:3,ready:true,connected:true},{id:'a',name:'A',character:'peach' as const,team:0,seat:1,ready:true,connected:true}];
 const config=matchConfig(defaultRoomRules(),players,123);assert.deepEqual(config.characters,['peach','coffee']);assert.deepEqual(config.ai,[false,false]);assert.equal(config.seed,123);assert.equal(config.mode,'versus');assert.deepEqual(new ArenaEngine(config).fighters.map(f=>f.id),[0,1]);
});
test('atomic creation, room capacity, hello authentication and generation takeover',async()=>{
 const f=fixture();const replies=await Promise.all([f.create(),f.create()]);assert.deepEqual(replies.map(r=>r.status),[201,409]);const ticket=await replies[0].json() as RoomTicket;
 const unauth=new Socket();f.sockets.push(unauth);const a=await f.connect(ticket);assert.equal(unauth.messages.length,0);assert.ok(a.messages.some(m=>m.type==='room'));assert.ok(!JSON.stringify(a.messages).includes(ticket.token));
 const replacement=await f.connect(ticket);assert.equal(a.closed,true);await f.room.webSocketClose(a);assert.equal(f.state().members[0].connected,true);assert.equal(replacement.closed,false);
 await f.message(unauth,{type:'hello',token:ticket.code,version:ONLINE_VERSION});assert.equal(unauth.closed,true);
 await f.join('B');await f.join('C');await f.join('D');assert.equal((await f.join('E')).status,409);
});
test('host rule changes reset readiness; config freezes during loading; wrong match IDs fail',async()=>{
 const f=fixture(),h=await (await f.create()).json() as RoomTicket,g=await (await f.join()).json() as RoomTicket;
 const a=await f.connect(h),b=await f.connect(g);await f.message(a,{type:'ready',ready:true});await f.message(b,{type:'ready',ready:true});
 await f.message(a,{type:'rules',rules:{...defaultRoomRules(),stocks:4},revision:f.state().revision});assert.ok(f.state().members.every(m=>!m.ready));
 await f.message(a,{type:'ready',ready:true});await f.message(b,{type:'ready',ready:true});await f.message(a,{type:'start'});assert.equal(f.state().phase,'loading');
 await f.message(a,{type:'rules',rules:defaultRoomRules(),revision:f.state().revision});assert.equal(f.state().rules.stocks,4);
 await f.message(b,{type:'loaded',matchId:'wrong'});assert.equal((f.room as any).loaded.size,0);
 (f.room as any).saved.loadingUntil=Date.now()-1;await f.room.alarm();assert.equal(f.state().phase,'lobby');assert.match(f.state().message!,/加载超时/);f.stop();
});
test('authoritative frames use neutral missing inputs, periodic snapshots and bounded catchup',async()=>{
 const f=fixture();try{const {a,b,id}=await playing(f);const start=f.state().match!.startAt;
 await f.message(a,{type:'input',matchId:id,frames:[{frame:1,input:{right:true}}]});await f.message(a,{type:'input',matchId:id,frames:[{frame:1,input:{left:true}}]});
 await (f.room as any).advance(start+100+STEP_MS*20);assert.equal((f.room as any).confirmed,8);
 const frames=a.messages.filter(m=>m.type==='frame');assert.equal(frames.length,8);assert.equal(frames[0].inputs[0].right,true);assert.deepEqual(frames[0].inputs[1],idleInput());assert.deepEqual(frames[1].inputs[0],idleInput());
 assert.ok(b.messages.some(m=>m.type==='snapshot'&&m.frame===6));assert.equal((f.room as any).engine.config.ai.some(Boolean),false);
 const previous=(f.room as any).engine.stateHash();await f.message(a,{type:'snapshot',state:{phase:'finished'}});assert.equal((f.room as any).engine.stateHash(),previous);
 }finally{f.stop();}
});
test('reconnect receives start and snapshot, stale close cannot disconnect replacement',async()=>{
 const f=fixture();try{const {a,host}=await playing(f);await f.room.webSocketClose(a);const replacement=await f.connect(host);assert.ok(replacement.messages.some(m=>m.type==='start'));assert.ok(replacement.messages.some(m=>m.type==='snapshot'));await f.room.webSocketClose(a);assert.equal(f.state().members.find(m=>m.id===host.memberId)?.connected,true);}finally{f.stop();}
});
test('disconnect is neutral for ten seconds then emits correcting terminal snapshot; host rematches',async()=>{
 const f=fixture();try{const {a,b,guest}=await playing(f);await f.room.webSocketClose(b);const internal=f.room as any,start=f.state().match!.startAt;
 internal.saved.members[guest.memberId].disconnectedAt=start-9000;await internal.advance(start+100+STEP_MS+0.001);assert.equal(internal.engine.fighters[1].stocks,3);
 internal.saved.members[guest.memberId].disconnectedAt=start-10000;await internal.advance(start+100+STEP_MS*2+0.001);
 assert.equal(f.state().phase,'finished');assert.equal(internal.engine.fighters[1].stocks,0);const snapshot=[...a.messages].reverse().find(m=>m.type==='snapshot');assert.equal(snapshot?.type,'snapshot');if(snapshot?.type==='snapshot'){assert.equal(snapshot.finished,true);assert.equal((snapshot.state as any).fighters[1].stocks,0);}
 await f.message(a,{type:'rematch'});assert.equal(f.state().phase,'lobby');assert.equal(f.state().match,null);assert.ok(f.state().members.every(m=>!m.ready));
 }finally{f.stop();}
});
test('lobby hibernation restores attachments and restart of an active match explicitly resets lobby',async()=>{
 const f=fixture();try{const {host,a}=await playing(f);const restarted=new GameRoom(f.ctx);await restarted.webSocketMessage(a,JSON.stringify({type:'ping',sent:1}));const saved=await f.storage.get<any>('room');assert.equal(saved.room.phase,'lobby');assert.match(saved.room.message,/中断/);assert.equal(saved.members[host.memberId].token,host.token);assert.equal(saved.room.members.find((m:any)=>m.id===host.memberId).connected,true);}finally{f.stop();}
});
test('lobby host migration, rate limits and empty-room expiry release resources',async()=>{
 const f=fixture(),host=await (await f.create()).json() as RoomTicket,guest=await (await f.join()).json() as RoomTicket,a=await f.connect(host),b=await f.connect(guest);
 await f.room.webSocketClose(a);assert.equal(f.state().hostId,guest.memberId);
 for(let i=0;i<102;i++)await f.message(b,{type:'ping',sent:i});assert.equal(b.closed,true);
 const internal=f.room as any;internal.saved.emptySince=Date.now()-300001;await f.room.alarm();assert.equal(internal.saved,null);assert.equal(f.storage.values.size,0);assert.equal(f.storage.alarm,null);
});
test('HTTP routes enforce origin, bounded JSON, method and version before reaching storage',async()=>{
 let calls=0;const namespace:RoomNamespace={idFromName:name=>name,get:()=>({async fetch(){calls++;return new Response('{}');}})};
 const call=(body:unknown,origin='https://game.test')=>handleRooms(new Request('https://game.test/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),{ROOMS:namespace});
 const valid={name:'A',version:ONLINE_VERSION,rules:defaultRoomRules()};
 assert.equal((await call(valid,'https://other.test')).status,403);assert.equal((await call({...valid,version:'old'})).status,400);assert.equal((await call({...valid,name:'x'.repeat(17)})).status,400);assert.equal((await call({...valid,padding:'x'.repeat(9000)})).status,413);assert.equal(calls,0);
 assert.equal((await handleRooms(new Request('https://game.test/api/rooms',{headers:{Origin:'https://game.test'}}),{ROOMS:namespace})).status,405);
});
test('finished hibernation preserves its terminal snapshot and explicit host rematch',async()=>{
 const f=fixture();try{const {a,b,guest}=await playing(f);await f.room.webSocketClose(b);const internal=f.room as any,start=f.state().match!.startAt;
 internal.saved.members[guest.memberId].disconnectedAt=start-10000;await internal.advance(start+100+STEP_MS+0.001);assert.equal(f.state().phase,'finished');
 const restarted=new GameRoom(f.ctx);await restarted.webSocketMessage(a,JSON.stringify({type:'sync',matchId:f.state().match!.id}));assert.equal((await f.storage.get<any>('room')).room.phase,'finished');
 assert.ok(a.messages.some(m=>m.type==='snapshot'&&m.finished));await restarted.webSocketMessage(a,JSON.stringify({type:'rematch'}));assert.equal((await f.storage.get<any>('room')).room.phase,'lobby');
 }finally{f.stop();}
});
test('already-loaded players reconnect during loading without receiving a zero startAt',async()=>{
 const f=fixture();try{const host=await (await f.create()).json() as RoomTicket,guest=await (await f.join()).json() as RoomTicket,a=await f.connect(host),b=await f.connect(guest);
 await f.message(a,{type:'ready',ready:true});await f.message(b,{type:'ready',ready:true});await f.message(a,{type:'start'});const id=f.state().match!.id;
 await f.message(b,{type:'loaded',matchId:id});await f.room.webSocketClose(b);await f.message(a,{type:'loaded',matchId:id});assert.equal(f.state().phase,'loading');
 const replacement=await f.connect(guest);f.stop();assert.equal(f.state().phase,'playing');assert.ok(replacement.messages.some(m=>m.type==='start'&&m.match.startAt>Date.now()));assert.ok(!replacement.messages.some(m=>m.type==='start'&&m.match.startAt===0));
 }finally{f.stop();}
});
test('unauthenticated socket timeout does not schedule an endless immediate alarm',async()=>{
 const f=fixture();await f.create();const ws=new Socket();ws.attachment={opened:Date.now()-6000,window:0,count:0,controlWindow:0,controlCount:0};f.sockets.push(ws);await f.room.alarm();assert.equal(ws.closed,true);assert.ok(f.storage.alarm!>Date.now()+1000);
});
test('gateway routes via idFromName and retries atomic code collisions without touching D1',async()=>{
 const ids:string[]=[];let collisions=0;const namespace:RoomNamespace={idFromName(name){ids.push(name);return name;},get(id){return {async fetch(request){if(String(id).startsWith('rate:'))return new Response('{}');assert.equal(new URL(request.url).pathname,'/create');assert.equal(request.headers.get('X-Room-Code'),id);if(collisions++===0)return new Response('{}',{status:409});return new Response(JSON.stringify({code:id}),{status:201});}};}};
 const result=await handleRooms(new Request('https://game.test/api/rooms',{method:'POST',headers:{Origin:'https://game.test','Content-Type':'application/json'},body:JSON.stringify({name:'A',version:ONLINE_VERSION,rules:defaultRoomRules()})}),{ROOMS:namespace});assert.equal(result.status,201);assert.equal(ids.length,3);assert.match(ids[1],/^[A-Z2-7]{8}$/);
});

test('validated input relays precede authority, bind the actual seat, and never repeat duplicates',async()=>{
 const f=fixture();try{const {a,b,id}=await playing(f);const before=(f.room as any).engine.stateHash();
 await f.message(b,{type:'input',matchId:id,seat:0,frames:[{frame:1,input:{punch:true,punchPressed:true}}]});
 const relay=a.messages.filter(m=>m.type==='relay');assert.equal(relay.length,1);assert.equal(relay[0].seat,1);assert.equal(relay[0].frames[0].input.punch,true);assert.equal(a.messages.filter(m=>m.type==='frame').length,0);assert.equal(b.messages.filter(m=>m.type==='relay').length,0);assert.equal((f.room as any).engine.stateHash(),before);
 await f.message(b,{type:'input',matchId:id,frames:[{frame:1,input:{left:true}}]});await f.message(b,{type:'input',matchId:id,frames:[{frame:2,input:{}},{frame:99999,input:{}}]});assert.equal(a.messages.filter(m=>m.type==='relay').length,1);
 await (f.room as any).advance(f.state().match!.startAt+100+STEP_MS+.001);const frame=a.messages.find(m=>m.type==='frame')!;assert.equal(frame.type,'frame');if(frame.type==='frame')assert.deepEqual(frame.inputs[1],relay[0].frames[0].input);
 await f.message(b,{type:'input',matchId:id,frames:[{frame:1,input:{right:true}}]});assert.equal(a.messages.filter(m=>m.type==='relay').length,1);
 }finally{f.stop();}
});
test('relay preference suppresses early traffic without dropping authoritative inputs',async()=>{
 const f=fixture();try{const {a,b,id}=await playing(f);await f.message(a,{type:'relayMode',enabled:false});await f.message(b,{type:'input',matchId:id,frames:[{frame:1,input:{right:true}}]});assert.equal(a.messages.filter(m=>m.type==='relay').length,0);
 await (f.room as any).advance(f.state().match!.startAt+100+STEP_MS+.001);const frame=a.messages.find(m=>m.type==='frame');assert.ok(frame&&frame.type==='frame'&&frame.inputs[1].right);
 await f.message(a,{type:'relayMode',enabled:true});await f.message(b,{type:'input',matchId:id,frames:[{frame:2,input:{left:true}}]});assert.equal(a.messages.filter(m=>m.type==='relay').length,1);
 }finally{f.stop();}
});

async function cpu(f:ReturnType<typeof fixture>,ws:Socket,action:'add'|'update'|'remove',seat:number,patch:Record<string,unknown>={}){
 await f.message(ws,{type:'cpu',action,seat,revision:f.state().revision,...patch});
}
test('only the current host can add or configure CPU seats and invalid updates are atomic',async()=>{
 const f=fixture(),host=await(await f.create()).json() as RoomTicket,guest=await(await f.join()).json() as RoomTicket,a=await f.connect(host),b=await f.connect(guest);
 const revision=f.state().revision;await cpu(f,b,'add',3);assert.equal(f.state().revision,revision);
 await cpu(f,a,'add',3,{character:'coffee',aiLevel:20,team:2});const bot=f.state().members.find(m=>m.cpu)!;
 assert.ok(bot);assert.equal(bot.seat,3);assert.equal(bot.character,'coffee');assert.equal(bot.aiLevel,20);assert.equal(bot.team,2);assert.equal(bot.ready,true);assert.equal(bot.connected,false);assert.equal((f.room as any).saved.members[bot.id],undefined);
 const before=structuredClone(f.state());
 for(const aiLevel of [0,21,1.5,'5']){await cpu(f,a,'update',3,{character:'peach',aiLevel});assert.deepEqual(f.state(),before);}
 await f.message(a,{type:'cpu',action:'remove',seat:3,revision:before.revision-1});assert.deepEqual(f.state(),before);
 await cpu(f,b,'update',3,{aiLevel:1});await cpu(f,b,'remove',3);assert.deepEqual(f.state(),before);
 await cpu(f,a,'update',3,{character:'peach',aiLevel:1,team:1});assert.equal(bot.aiLevel,1);assert.equal(bot.character,'peach');assert.equal(bot.team,1);
 await f.message(b,{type:'member',cpu:true,aiLevel:20});assert.equal(f.state().members.find(m=>m.id===guest.memberId)?.cpu,undefined);
});
test('CPU seats occupy capacity, cannot replace humans, and removal releases the exact seat',async()=>{
 const f=fixture(),host=await(await f.room.fetch(f.request('create',{name:'Host',version:ONLINE_VERSION,rules:{...defaultRoomRules(),capacity:2}}))).json() as RoomTicket,a=await f.connect(host);
 await cpu(f,a,'add',1);assert.equal((await f.join()).status,409);assert.equal(f.state().members.length,2);
 const before=structuredClone(f.state());await cpu(f,a,'add',0);await cpu(f,a,'add',2);await cpu(f,a,'remove',0);await cpu(f,a,'update',1,{team:4});await cpu(f,a,'update',1,{character:'other'});assert.deepEqual(f.state(),before);
 await cpu(f,a,'remove',1);assert.equal(f.state().members.length,1);const guest=await(await f.join()).json() as RoomTicket;assert.equal(f.state().members.find(m=>m.id===guest.memberId)?.seat,1);
});
test('one human and CPU start with identical seeded configs without CPU loading or input',async()=>{
 const f=fixture();try{
  const host=await(await f.create()).json() as RoomTicket,a=await f.connect(host);await cpu(f,a,'add',3,{character:'coffee',aiLevel:17,team:1});
  await f.message(a,{type:'rules',rules:{...defaultRoomRules(),teams:true},revision:f.state().revision});await f.message(a,{type:'ready',ready:true});await f.message(a,{type:'start'});
  const match=f.state().match!;assert.equal(f.state().phase,'loading');assert.deepEqual(match.players.map(p=>p.seat),[0,3]);assert.deepEqual(match.config.ai,[false,true]);assert.deepEqual(match.config.aiLevels,[5,17]);assert.deepEqual(match.config.teams,[0,1]);
  await f.message(a,{type:'loaded',matchId:match.id});f.stop();assert.equal(f.state().phase,'playing');assert.deepEqual([...(f.room as any).pending.keys()],[host.memberId]);
  const replica=new ArenaEngine(match.config),internal=f.room as any;
  const locked=structuredClone(match.config);await cpu(f,a,'update',3,{aiLevel:1});assert.deepEqual(match.config,locked);
  for(let frame=1;frame<=240;frame++){
   await internal.advance(match.startAt+100+frame*STEP_MS+.001);
   const authority=a.messages.filter(m=>m.type==='frame').at(-1)!;assert.equal(authority.type,'frame');if(authority.type!=='frame')throw Error('Missing frame');
   assert.equal(authority.frame,frame);assert.deepEqual(authority.inputs[1],idleInput());replica.step(authority.inputs);
   assert.equal(replica.stateHash(),internal.engine.stateHash(),'CPU deterministic frame '+frame);
  }
  assert.equal(internal.engine.fighters[1].stocks>0,true);assert.ok(a.messages.some(m=>m.type==='snapshot'&&m.frame===240));
  await f.room.webSocketClose(a);const reconnect=await f.connect(host);assert.ok(reconnect.messages.some(m=>m.type==='start'));assert.ok(reconnect.messages.some(m=>m.type==='snapshot'&&m.frame===240));
 }finally{f.stop();}
});
test('CPU has no hello credential, old clients fail version checks, and forged input remains human-owned',async()=>{
 const f=fixture();try{
  const host=await(await f.create()).json() as RoomTicket,a=await f.connect(host);await cpu(f,a,'add',1);const bot=f.state().members.find(m=>m.cpu)!;
  const forged=new Socket();f.sockets.push(forged);await f.message(forged,{type:'hello',version:ONLINE_VERSION,token:bot.id});assert.equal(forged.closed,true);
  const outdated=new Socket();f.sockets.push(outdated);await f.message(outdated,{type:'hello',version:'glorton-online-8',token:host.token});assert.equal(outdated.closed,true);assert.equal(f.state().members.find(m=>m.id===host.memberId)?.connected,true);
  await f.message(a,{type:'ready',ready:true});await f.message(a,{type:'start'});const match=f.state().match!;await f.message(a,{type:'loaded',matchId:match.id});f.stop();
  await f.message(a,{type:'input',matchId:match.id,seat:1,memberId:bot.id,frames:[{frame:1,input:{right:true}}]});await(f.room as any).advance(match.startAt+100+STEP_MS+.001);
  const frame=a.messages.find(m=>m.type==='frame');assert.ok(frame&&frame.type==='frame'&&frame.inputs[0].right&&!frame.inputs[1].right);assert.equal((f.room as any).pending.has(bot.id),false);
 }finally{f.stop();}
});
test('CPU never inherits host and survives lobby alarms and hibernation without a socket',async()=>{
 const f=fixture(),host=await(await f.create()).json() as RoomTicket,a=await f.connect(host);await cpu(f,a,'add',1,{aiLevel:9});const guest=await(await f.join()).json() as RoomTicket,b=await f.connect(guest);
 await f.room.webSocketClose(a);assert.equal(f.state().hostId,guest.memberId);
 const restarted=new GameRoom(f.ctx);await restarted.webSocketMessage(b,JSON.stringify({type:'ping',sent:1}));const internal=restarted as any;
 assert.equal(internal.saved.room.hostId,guest.memberId);assert.equal(internal.saved.room.members.find((m:any)=>m.cpu).aiLevel,9);
 internal.saved.members[host.memberId].disconnectedAt=Date.now()-11000;await restarted.alarm();assert.equal(internal.saved.room.members.length,2);assert.ok(internal.saved.room.members.some((m:any)=>m.cpu));
 await restarted.webSocketMessage(b,JSON.stringify({type:'leave'}));assert.equal(internal.saved.room.hostId,'');assert.equal(internal.saved.room.members.length,1);assert.ok(internal.saved.emptySince!==null);
 internal.saved.emptySince=Date.now()-300001;await restarted.alarm();assert.equal(internal.saved,null);assert.equal(f.storage.values.size,0);
});
test('CPU loading ignores only CPU, human reconnect resumes loading, and rematch preserves CPU settings',async()=>{
 const f=fixture();try{
  const host=await(await f.create()).json() as RoomTicket,a=await f.connect(host);await cpu(f,a,'add',1,{aiLevel:11,character:'trash'});const guest=await(await f.join()).json() as RoomTicket,b=await f.connect(guest);
  await f.message(a,{type:'rules',rules:{...defaultRoomRules(),teams:true},revision:f.state().revision});await f.message(b,{type:'member',team:1});await f.message(a,{type:'ready',ready:true});await f.message(b,{type:'ready',ready:true});await f.message(a,{type:'start'});const match=f.state().match!;
  await f.message(b,{type:'loaded',matchId:match.id});await f.room.webSocketClose(b);await f.message(a,{type:'loaded',matchId:match.id});assert.equal(f.state().phase,'loading');
  const replacement=await f.connect(guest);f.stop();assert.equal(f.state().phase,'playing');assert.ok(replacement.messages.some(m=>m.type==='start'));
  await f.room.webSocketClose(a);const internal=f.room as any;internal.saved.members[host.memberId].disconnectedAt=match.startAt-10000;
  await internal.advance(match.startAt+100+STEP_MS+.001);assert.equal(f.state().phase,'finished');assert.equal(internal.engine.fighters[1].stocks,3);assert.equal(f.state().hostId,guest.memberId);
  const restarted=new GameRoom(f.ctx);await restarted.webSocketMessage(replacement,JSON.stringify({type:'sync',matchId:match.id}));assert.equal((restarted as any).saved.room.phase,'finished');
  await restarted.webSocketMessage(replacement,JSON.stringify({type:'rematch'}));const state=(restarted as any).saved.room as RoomState;assert.equal(state.phase,'lobby');assert.ok(state.members.filter(m=>!m.cpu).every(m=>!m.ready));assert.ok(state.members.find(m=>m.cpu)?.ready);assert.equal(state.members.find(m=>m.cpu)?.aiLevel,11);
 }finally{f.stop();}
});

async function timedPlaying(f:ReturnType<typeof fixture>,teams=false){
 const tickets=[await(await f.create()).json() as RoomTicket,await(await f.join('B')).json() as RoomTicket,await(await f.join('C')).json() as RoomTicket];
 const sockets=[] as Socket[];for(const ticket of tickets)sockets.push(await f.connect(ticket));
 await f.message(sockets[0],{type:'rules',rules:{...defaultRoomRules(),rule:'time',timeLimitMs:30000,itemFrequency:0,teams},revision:f.state().revision});
 for(const socket of sockets)await f.message(socket,{type:'ready',ready:true});await f.message(sockets[0],{type:'start'});
 for(const socket of sockets)await f.message(socket,{type:'loaded',matchId:f.state().match!.id});f.stop();
 const internal=f.room as any,start=f.state().match!.startAt;
 while(internal.engine.phase==='countdown')await internal.advance(start+100+(internal.confirmed+8)*STEP_MS+.001);
 assert.equal(internal.engine.phase,'playing');return {tickets,sockets,internal,start:start+internal.confirmed*STEP_MS};
}
async function restoredResult(f:ReturnType<typeof fixture>,socket:Socket){
 const restarted=new GameRoom(f.ctx);await restarted.webSocketMessage(socket,JSON.stringify({type:'sync',matchId:f.state().match!.id}));
 const state=(restarted as any).engine.exportState();assert.equal((restarted as any).saved.room.phase,'finished');return state;
}
test('three-player sudden death timeout keeps the engine draw despite natural zero stocks and unequal scores',async()=>{
 const f=fixture();try{
  const {internal,start,sockets}=await timedPlaying(f),engine=internal.engine as ArenaEngine;
  engine.fighters.forEach((fighter,i)=>fighter.score=i<2?1:-1);engine.remainingMs=STEP_MS;
  await internal.advance(start+100+STEP_MS+.001);assert.deepEqual(engine.suddenDeath?.participants,[0,1]);assert.equal(engine.fighters[2].stocks,0);
  // A score can diverge during overtime while both finalists survive until its hard deadline.
  engine.fighters.forEach((fighter,i)=>fighter.score=[1,0,-1][i]);engine.remainingMs=STEP_MS;
  const replica=new ArenaEngine(engine.config);replica.importState(engine.exportState());replica.step(engine.fighters.map(()=>idleInput()));
  await internal.advance(start+100+STEP_MS*2+.001);assert.equal(engine.phase,'finished');assert.deepEqual(replica.winners,[]);assert.deepEqual(engine.exportState(),replica.exportState());
  assert.deepEqual(internal.saved.forfeited,[]);assert.deepEqual((await restoredResult(f,sockets[0])).winners,[]);
 }finally{f.stop();}
});
test('sudden death knockout winner stays authoritative when a lower-scoring side was excluded',async()=>{
 const f=fixture();try{
  const {internal,start,sockets}=await timedPlaying(f),engine=internal.engine as ArenaEngine;
  engine.fighters.forEach((fighter,i)=>fighter.score=i<2?0:-1);engine.remainingMs=STEP_MS;await internal.advance(start+100+STEP_MS+.001);
  const loser=engine.fighters[0];loser.x=-10000;loser.y=10000;loser.spawnMs=0;loser.invulnerableMs=0;
  await internal.advance(start+100+STEP_MS*2+.001);assert.equal(engine.phase,'finished');assert.deepEqual(engine.winners,[1]);assert.deepEqual(internal.saved.forfeited,[]);
  assert.deepEqual((await restoredResult(f,sockets[1])).winners,[1]);
 }finally{f.stop();}
});
test('expired timed score leader stays ineligible, including finished-state recovery',async()=>{
 const f=fixture();try{
  const {internal,start,sockets,tickets}=await timedPlaying(f),engine=internal.engine as ArenaEngine;
  engine.fighters.forEach((fighter,i)=>fighter.score=[5,2,1][i]);await f.room.webSocketClose(sockets[0]);internal.saved.members[tickets[0].memberId].disconnectedAt=start-10000;
  await internal.advance(start+100+STEP_MS+.001);assert.equal(engine.phase,'playing');assert.deepEqual(internal.saved.forfeited,[0]);
  engine.remainingMs=STEP_MS;await internal.advance(start+100+STEP_MS*2+.001);assert.deepEqual(engine.winners,[1]);assert.deepEqual((await restoredResult(f,sockets[1])).winners,[1]);
  await f.message(sockets[1],{type:'rematch'});assert.equal(internal.saved.forfeited,undefined);
 }finally{f.stop();}
});
test('expired seats cannot respawn into sudden death and overtime timeout is still a draw',async()=>{
 const f=fixture();try{
  const {internal,start,sockets,tickets}=await timedPlaying(f),engine=internal.engine as ArenaEngine;
  await f.room.webSocketClose(sockets[0]);internal.saved.members[tickets[0].memberId].disconnectedAt=start-10000;
  engine.fighters.forEach(fighter=>fighter.score=0);engine.remainingMs=STEP_MS;await internal.advance(start+100+STEP_MS+.001);
  assert.ok(engine.suddenDeath);assert.equal(engine.fighters[0].stocks,0);assert.deepEqual(internal.saved.forfeited,[0]);
  engine.fighters[1].score=1;engine.remainingMs=STEP_MS;await internal.advance(start+100+STEP_MS*2+.001);assert.deepEqual(engine.winners,[]);
  assert.deepEqual((await restoredResult(f,sockets[1])).winners,[]);
 }finally{f.stop();}
});
test('timed teams retain connected teammates when a score leader forfeits',async()=>{
 const f=fixture();try{
  const {internal,start,sockets,tickets}=await timedPlaying(f,true),engine=internal.engine as ArenaEngine;
  engine.fighters.forEach((fighter,i)=>fighter.score=[9,2,1][i]);await f.room.webSocketClose(sockets[0]);internal.saved.members[tickets[0].memberId].disconnectedAt=start-10000;
  await internal.advance(start+100+STEP_MS+.001);engine.remainingMs=STEP_MS;await internal.advance(start+100+STEP_MS*2+.001);
  assert.deepEqual(engine.winners,[1]);assert.equal(engine.winningTeam,1);assert.deepEqual((await restoredResult(f,sockets[1])).winners,[1]);
 }finally{f.stop();}
});

test('a forfeited score leader leaves tied connected players in sudden death instead of an immediate draw',async()=>{
 const f=fixture();try{
  const {internal,start,sockets,tickets}=await timedPlaying(f),engine=internal.engine as ArenaEngine;
  engine.fighters.forEach((fighter,i)=>fighter.score=[9,2,2][i]);await f.room.webSocketClose(sockets[0]);internal.saved.members[tickets[0].memberId].disconnectedAt=start-10000;engine.remainingMs=STEP_MS;
  await internal.advance(start+100+STEP_MS+.001);assert.equal(engine.phase,'playing');assert.deepEqual(engine.winners,[]);assert.deepEqual(engine.suddenDeath?.participants,[1,2]);assert.equal(engine.fighters[0].stocks,0);
  engine.remainingMs=STEP_MS;await internal.advance(start+100+STEP_MS*2+.001);assert.equal(engine.phase,'finished');assert.deepEqual(engine.winners,[]);
 }finally{f.stop();}
});

test('three-player forfeits retain authoritative order through reconnect, repeated sync and hibernation',async()=>{
 const f=fixture();try{
  const tickets=[await(await f.create()).json() as RoomTicket,await(await f.join('B')).json() as RoomTicket,await(await f.join('C')).json() as RoomTicket];
  const sockets=[] as Socket[];for(const ticket of tickets)sockets.push(await f.connect(ticket));
  await f.message(sockets[0],{type:'rules',rules:{...defaultRoomRules(),stocks:1,itemFrequency:0},revision:f.state().revision});
  for(const socket of sockets)await f.message(socket,{type:'ready',ready:true});await f.message(sockets[0],{type:'start'});
  const match=f.state().match!;for(const socket of sockets)await f.message(socket,{type:'loaded',matchId:match.id});f.stop();
  const internal=f.room as any,engine=internal.engine as ArenaEngine;
  engine.phase='playing';engine.countdownMs=0;engine.timeMs=5000;
  await f.room.webSocketClose(sockets[2]);internal.saved.members[tickets[2].memberId].disconnectedAt=match.startAt-10000;
  const firstTime=engine.timeMs+STEP_MS;
  await internal.advance(match.startAt+100+STEP_MS+.001);
  assert.equal(engine.fighters[2].eliminatedAtMs,firstTime);assert.equal(f.state().phase,'playing');
  engine.step();assert.equal(engine.fighters[2].eliminatedAtMs,firstTime);
  await f.room.webSocketClose(sockets[1]);internal.saved.members[tickets[1].memberId].disconnectedAt=match.startAt-10000;
  const secondTime=5050;await internal.advance(match.startAt+100+2*STEP_MS+.001);
  assert.ok(secondTime>firstTime);assert.equal(engine.fighters[1].eliminatedAtMs,secondTime);assert.equal(f.state().phase,'finished');
  const check=(socket:Socket)=>{
   const snapshot=socket.messages.filter(m=>m.type==='snapshot').at(-1);
   assert.ok(snapshot&&snapshot.type==='snapshot');assert.equal(snapshot.finished,true);
   const state=snapshot.state as ReturnType<ArenaEngine['exportState']>;
   const times=reconcileOnlineEliminations([],[{frame:snapshot.frame,fighters:state.fighters}]);
   assert.deepEqual(times,[undefined,secondTime,firstTime]);
   assert.deepEqual(state.fighters.map((f,i)=>({seat:i,order:stockRankingOrder(f.stocks,times[i])})).sort((a,b)=>b.order-a.order).map(row=>row.seat),[0,1,2]);
  };
  const reconnect=await f.connect(tickets[2]);check(reconnect);
  await f.message(reconnect,{type:'sync',matchId:match.id});await f.message(reconnect,{type:'sync',matchId:match.id});check(reconnect);
  const restarted=new GameRoom(f.ctx),afterRestart=new Socket();f.sockets.push(afterRestart);
  await restarted.webSocketMessage(afterRestart,JSON.stringify({type:'hello',token:tickets[1].token,version:ONLINE_VERSION}));check(afterRestart);
 }finally{f.stop();}
});

test('a next-frame forfeit ranks after a previous-frame natural knockout',async()=>{
 const f=fixture();try{
  const {internal,start,sockets,tickets}=await timedPlaying(f),engine=internal.engine as ArenaEngine;
  engine.config.rule='stock';internal.saved.room.rules.rule='stock';engine.fighters.forEach(fighter=>{fighter.stocks=1;fighter.spawnMs=0;fighter.invulnerableMs=0;});
  Object.assign(engine.fighters[2],{x:engine.bounds.right+100,y:100});await internal.advance(start+100+STEP_MS+.001);
  const natural=engine.fighters[2].eliminatedAtMs;assert.equal(engine.fighters[2].stocks,0);assert.ok(natural!==undefined);
  await f.room.webSocketClose(sockets[1]);internal.saved.members[tickets[1].memberId].disconnectedAt=start-10000;await internal.advance(start+100+2*STEP_MS+.001);
  assert.ok(engine.fighters[1].eliminatedAtMs!>natural!);const times=reconcileOnlineEliminations([],[{frame:internal.confirmed,fighters:engine.fighters}]);
  assert.deepEqual(engine.fighters.map((fighter,i)=>({i,order:stockRankingOrder(fighter.stocks,times[i])})).sort((a,b)=>b.order-a.order).map(row=>row.i),[0,1,2]);
 }finally{f.stop();}
});

test('same-frame forfeit and natural knockout have exactly equal elimination time',async()=>{
 const f=fixture();try{
  const {internal,start,sockets,tickets}=await timedPlaying(f),engine=internal.engine as ArenaEngine;
  engine.config.rule='stock';internal.saved.room.rules.rule='stock';engine.fighters.forEach(fighter=>{fighter.stocks=1;fighter.spawnMs=0;fighter.invulnerableMs=0;});
  await f.room.webSocketClose(sockets[1]);internal.saved.members[tickets[1].memberId].disconnectedAt=start-10000;Object.assign(engine.fighters[2],{x:engine.bounds.right+100,y:100});
  await internal.advance(start+100+STEP_MS+.001);assert.equal(engine.fighters[1].eliminatedAtMs,engine.fighters[2].eliminatedAtMs);assert.ok(engine.fighters[1].eliminatedAtMs!==undefined);
 }finally{f.stop();}
});

test('protocol 15 rejects version 14 at create, join and hello without changing membership',async()=>{
 const f=fixture(),old='glorton-online-14';assert.equal(ONLINE_VERSION,'glorton-online-15');
 assert.equal((await f.room.fetch(f.request('create',{name:'Host',version:old,rules:defaultRoomRules()}))).status,400);assert.equal(f.storage.values.size,0);
 const host=await(await f.create()).json() as RoomTicket;assert.equal(host.version,ONLINE_VERSION);const a=await f.connect(host),before=await f.storage.get('room');
 assert.equal((await f.room.fetch(f.request('join',{name:'Guest',version:old}))).status,400);assert.deepEqual(await f.storage.get('room'),before);
 const outdated=new Socket();f.sockets.push(outdated);await f.message(outdated,{type:'hello',version:old,token:host.token});assert.equal(outdated.closed,true);assert.ok(outdated.messages.some(m=>m.type==='error'&&m.fatal));assert.equal(f.state().members[0].connected,true);assert.equal(a.closed,false);
 let calls=0;const namespace:RoomNamespace={idFromName:name=>name,get:()=>({async fetch(){calls++;return new Response('{}');}})};
 for(const path of ['/api/rooms','/api/rooms/ABCDEFG2/join'])assert.equal((await handleRooms(new Request('https://game.test'+path,{method:'POST',headers:{Origin:'https://game.test','Content-Type':'application/json'},body:JSON.stringify({name:'Old',version:old,rules:defaultRoomRules()})}),{ROOMS:namespace})).status,400);
 assert.equal(calls,0);const guest=await(await f.join()).json() as RoomTicket;assert.equal(guest.version,ONLINE_VERSION);assert.equal((await f.connect(guest)).closed,false);
});
test('all batch B human and CPU selections persist with readiness and ownership intact',async()=>{
 const pairs=[['strawberry','aurora'],['peach','rocket_rider'],['trash','recycler'],['coffee','cold_brew'],['default','storm_core'],['aubergine','shadow_ronin']] as const;
 for(const [character,form] of pairs){
  const f=fixture(),host=await(await f.create()).json() as RoomTicket,a=await f.connect(host);await f.message(a,{type:'ready',ready:true});await f.message(a,{type:'member',character,form});
  assert.equal(f.state().members[0].form,form);assert.equal(f.state().members[0].ready,false);await cpu(f,a,'add',3,{character,form});assert.equal(f.state().members[1].form,form);assert.equal(f.state().members[1].ready,true);
  assert.deepEqual(matchConfig(f.state().rules,f.state().members,1).forms,[form,form]);
  const restarted=new GameRoom(f.ctx);await restarted.webSocketMessage(a,JSON.stringify({type:'ping',sent:1}));const saved=await f.storage.get<any>('room');assert.deepEqual(saved.room.members.map((m:any)=>m.form),[form,form]);assert.equal(a.messages.some(m=>m.type==='error'),false);
 }
});
for(const version of [4,5])test('finished snapshot v'+version+' hibernation '+(version===4?'resets to a recoverable lobby':'preserves terminal state'),async()=>{
 const f=fixture();try{
  const host=await(await f.create()).json() as RoomTicket,a=await f.connect(host);await f.message(a,{type:'member',form:'aurora'});await cpu(f,a,'add',3,{character:'coffee',form:'cold_brew'});await f.message(a,{type:'ready',ready:true});await f.message(a,{type:'start'});const match=f.state().match!;
  await f.message(a,{type:'loaded',matchId:match.id});f.stop();const internal=f.room as any;internal.engine.phase='finished';internal.engine.winners=[0];internal.engine.winner=0;internal.saved.room.phase='finished';internal.confirmed=12;await internal.persist();
  const saved=await f.storage.get<any>('room');assert.equal(saved.finalState.version,5);saved.finalState.version=version;const stored=JSON.parse(JSON.stringify(saved));await f.storage.put('room',stored);a.messages=[];
  const restarted=new GameRoom(f.ctx);await restarted.webSocketMessage(a,JSON.stringify({type:'sync',matchId:match.id}));const recovered=await f.storage.get<any>('room');
  assert.deepEqual(recovered.room.members.map((m:any)=>m.form),['aurora','cold_brew']);assert.equal(recovered.members[host.memberId].token,host.token);
  if(version===4){
   assert.equal(recovered.room.phase,'lobby');assert.equal(recovered.room.match,null);assert.match(recovered.room.message,/中断/);assert.equal(recovered.finalState,undefined);assert.equal(recovered.finalFrame,undefined);assert.deepEqual(recovered.room.members.map((m:any)=>m.ready),[false,true]);assert.equal((restarted as any).engine,null);assert.equal(a.messages.some(m=>m.type==='snapshot'||m.type==='start'),false);
   await restarted.webSocketMessage(a,JSON.stringify({type:'ready',ready:true}));await restarted.webSocketMessage(a,JSON.stringify({type:'start'}));const next=(restarted as any).saved.room.match;assert.ok(next);assert.notEqual(next.id,match.id);assert.deepEqual(next.config.forms,['aurora','cold_brew']);
   const again=new GameRoom(f.ctx);await again.webSocketMessage(a,JSON.stringify({type:'ping',sent:2}));assert.equal((await f.storage.get<any>('room')).room.phase,'lobby');
  }else{
   assert.equal(recovered.room.phase,'finished');assert.deepEqual(recovered.finalState,stored.finalState);assert.equal(recovered.finalFrame,12);const snapshot=a.messages.find(m=>m.type==='snapshot');assert.ok(snapshot&&snapshot.type==='snapshot');assert.equal(snapshot.frame,12);assert.equal(snapshot.finished,true);assert.deepEqual(snapshot.state,stored.finalState);
  }
 }finally{f.stop();}
});
